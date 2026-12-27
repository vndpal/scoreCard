// Fixes overs where the app saved two overs under one over number.
//
// What happened: the over-end was marked on the 6th legal ball (isOverEnd),
// but the app did not start a new over, so the next over's balls were saved
// in the same matchScores document, credited to the same bowler. The innings
// is then one over short.
//
// What this does for each case below:
//   1. Splits the over at its first isOverEnd ball.
//   2. Puts the second half in its own over, credited to the bowler who
//      really bowled it, and renumbers the overs after it.
//   3. Moves the bowling figures for those balls from the original bowler to
//      the real one in playerMatchStats, playerCareerStats and
//      playerTournamentStats, using the app's own rules
//      (utils/rebuildPlayerMatchStats.ts).
//
// Safety:
//   node fixMergedOvers.js            dry run: shows every change, writes nothing
//   node fixMergedOvers.js --apply    saves a backup file, then writes each case
//                                     in one atomic batch
//   node fixMergedOvers.js --restore=<backup file>   puts everything back
//   --case=1                          only that case
// Each case first checks the over still looks exactly as expected (two halves
// of 6 legal balls, one bowler, no legacy overSummary data). If anything is
// different, that case is skipped and nothing in it is written.
//
// After applying, run the BigQuery sync with FULL_REFRESH=true so the moved
// and deleted balls are mirrored there (an incremental run cannot see deletes).

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import dotenv from "dotenv";
import { readFileSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config();

// Same sign-in as the other backend scripts.
let serviceAccountPath;
if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) serviceAccountPath = join(__dirname, process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
else serviceAccountPath = join(__dirname, "serviceAccountKey.json");
if (getApps().length === 0) {
  let serviceAccount;
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  else {
    try {
      serviceAccount = JSON.parse(readFileSync(serviceAccountPath, "utf8"));
    } catch {}
  }
  if (serviceAccount) initializeApp({ credential: cert(serviceAccount) });
  else initializeApp();
}
const db = getFirestore();

// ── The overs to fix (from the BigQuery check on 24 Dec 2026) ──────────────
const CASES = [
  { label: "22 Mar 2026, Warriors vs Legends, innings 1, over 4 (Mali)", overDoc: "pmuRRb4lp5vbU0TqKmf6_WRR_1_4", realBowler: "Ashok" },
  { label: "15 Jun 2025, Legends vs Warriors, innings 1, over 1 (Nagya)", overDoc: "xHV5HvMCmAB8fTxOzvJ6_LGD_1_1", realBowler: "Manish" },
  { label: "26 Jan 2026, Shivshambhoo Elevens vs Aai Ekvira Packers, innings 2, over 1 (Pankaj Deshmukh)", overDoc: "SB5HWkRVV76WKbOJXP27_AEP_2_1", realBowler: "Tanmay Bhosale" },
];

const APPLY = process.argv.includes("--apply");
const RESTORE = process.argv.find((a) => a.startsWith("--restore="))?.split("=")[1];
const ONLY = Number(process.argv.find((a) => a.startsWith("--case="))?.split("=")[1] || 0);

// ── Helpers ────────────────────────────────────────────────────────────────

class Skip extends Error {}
const ballNo = (id) => parseInt(String(id).split("_").pop(), 10) || 0;
const isLegal = (b) => !b.isNoBall && !b.isWideBall;
const overDocId = (matchId, teamId, inning, over) => `${matchId}_${teamId}_${inning}_${over}`;

/** Firestore values to plain JSON and back (for backups and comparisons). */
function toPlain(v) {
  if (v instanceof Timestamp) return { __ts: v.toMillis() };
  if (Array.isArray(v)) return v.map(toPlain);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, toPlain(v[k])]));
  return v;
}
function fromPlain(v) {
  if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && "__ts" in v) return Timestamp.fromMillis(v.__ts);
  if (Array.isArray(v)) return v.map(fromPlain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromPlain(x)]));
  return v;
}
const same = (a, b) => {
  const strip = ({ updatedAt: _u, ...rest } = {}) => rest;
  return JSON.stringify(toPlain(strip(a))) === JSON.stringify(toPlain(strip(b)));
};

/** Bowling figures per bowler, replaying balls exactly as the app does. */
function replay(overs) {
  const by = new Map();
  for (const over of overs) {
    for (const { data: b } of over.balls) {
      const id = b.bowler?.id;
      if (!id) continue;
      const s = by.get(id) ?? { overs: 0, ballsBowled: 0, runsConceded: 0, extras: 0, foursConceded: 0, sixesConceded: 0, wickets: 0, dotBalls: 0 };
      s.runsConceded += b.totalRun || 0;
      s.ballsBowled += isLegal(b) ? 1 : 0;
      if (b.isOverEnd) {
        s.ballsBowled = 0;
        s.overs += 1;
      }
      s.extras += b.extra || 0;
      s.foursConceded += b.run == 4 ? 1 : 0;
      s.sixesConceded += b.run == 6 ? 1 : 0;
      s.wickets += b.isWicket && b.outType !== "runout" ? 1 : 0;
      s.dotBalls += (b.run || 0) == 0 ? 1 : 0;
      by.set(id, s);
    }
  }
  return by;
}
const FIELDS = ["overs", "ballsBowled", "runsConceded", "extras", "foursConceded", "sixesConceded", "wickets", "dotBalls"];
const ZERO = Object.fromEntries(FIELDS.map((f) => [f, 0]));

/** The app's season-total economy (utils/updatePlayerCareerStats.ts). */
const seasonEconomy = (overs, balls, runs) => {
  const o = overs + balls / 6;
  return o > 0 ? parseFloat((runs / o).toFixed(2)) : 0;
};

/** Adds a bowling delta to a totals doc (career or tournament), carrying balls into overs. */
function addToTotals(doc, delta) {
  const out = { ...doc };
  for (const f of FIELDS) if ((doc[f] || 0) + delta[f] < 0 && f !== "ballsBowled") throw new Skip(`a season total (${f}) would go below zero`);
  for (const f of ["runsConceded", "extras", "foursConceded", "sixesConceded", "wickets", "dotBalls"]) out[f] = (doc[f] || 0) + delta[f];
  const balls = ((doc.overs || 0) + delta.overs) * 6 + (doc.ballsBowled || 0) + delta.ballsBowled;
  out.overs = Math.floor(balls / 6);
  out.ballsBowled = balls % 6;
  out.bowlingEconomy = seasonEconomy(out.overs, out.ballsBowled, out.runsConceded);
  return out;
}

async function loadInnings(matchId, teamId, inning) {
  const snap = await db.collection("matchScores").where("matchId", "==", matchId).where("teamId", "==", teamId).where("inningNumber", "==", inning).get();
  const overs = [];
  for (const d of snap.docs) {
    const balls = await d.ref.collection("balls").get();
    overs.push({ id: d.id, data: d.data(), balls: balls.docs.map((b) => ({ id: b.id, data: b.data() })).sort((a, b) => ballNo(a.id) - ballNo(b.id)) });
  }
  return overs.sort((a, b) => a.data.overNumber - b.data.overNumber);
}

async function onlyDoc(query, what) {
  const snap = await query.get();
  if (snap.size !== 1) throw new Skip(`expected exactly one ${what}, found ${snap.size}`);
  return snap.docs[0];
}

// ── Plan one case ──────────────────────────────────────────────────────────

async function plan(c) {
  const badRef = db.collection("matchScores").doc(c.overDoc);
  const bad = await badRef.get();
  if (!bad.exists) throw new Skip("over document not found (already fixed?)");
  const { matchId, teamId, inningNumber } = bad.data();
  const overs = await loadInnings(matchId, teamId, inningNumber);
  const now = Timestamp.now();

  // The innings must be numbered 1..n with the usual ids.
  overs.forEach((o, i) => {
    if (o.data.overNumber !== i + 1) throw new Skip(`overs are not numbered 1..${overs.length}`);
    if (o.id !== overDocId(matchId, teamId, inningNumber, o.data.overNumber)) throw new Skip(`unexpected over id ${o.id}`);
  });

  const badIdx = overs.findIndex((o) => o.id === c.overDoc);
  const badOver = overs[badIdx];
  for (const o of overs.slice(badIdx)) {
    if (Array.isArray(o.data.overSummary) && o.data.overSummary.length > 0) throw new Skip(`${o.id} has legacy overSummary data; fix by hand`);
  }

  // Split at the first over-end ball: 6 legal balls on each side.
  const balls = badOver.balls;
  const cut = balls.findIndex((b) => b.data.isOverEnd);
  const first = balls.slice(0, cut + 1);
  const second = balls.slice(cut + 1);
  const legal = (list) => list.filter((b) => isLegal(b.data)).length;
  if (cut < 0 || legal(first) !== 6 || legal(second) !== 6 || !second.at(-1)?.data.isOverEnd) {
    throw new Skip(`over does not split into two halves of 6 legal balls (found ${legal(first)} + ${legal(second)})`);
  }
  const bowlerIds = new Set(balls.map((b) => b.data.bowler?.id));
  if (bowlerIds.size !== 1) throw new Skip("the over already has more than one bowler");
  const original = balls[0].data.bowler;

  // Find the real bowler in this match's player list, on the same team.
  const match = (await db.collection("matches").doc(matchId).get()).data();
  if (!match) throw new Skip("match not found");
  const pmsDoc = await onlyDoc(db.collection("playerMatchStats").where("matchId", "==", matchId), "playerMatchStats document for the match");
  const players = pmsDoc.data().playerMatchStats || [];
  const origEntry = players.find((p) => p.playerId === original.id);
  if (!origEntry) throw new Skip(`${original.name} is not in the match's player stats`);
  const want = c.realBowler.trim().toLowerCase();
  const matches = players.filter((p) => String(p.name || "").trim().toLowerCase() === want && p.team === origEntry.team);
  if (matches.length !== 1) throw new Skip(`found ${matches.length} players named "${c.realBowler}" in team ${origEntry.team}`);
  const real = matches[0];
  if (real.playerId === original.id) throw new Skip("real bowler is the same as the original bowler");

  // Desired innings: the bad over becomes two overs; later overs move up by one.
  const desired = [];
  overs.forEach((o, i) => {
    if (i !== badIdx) {
      desired.push({ from: o, data: o.data, balls: o.balls.map((b) => b.data) });
      return;
    }
    desired.push({ from: o, data: o.data, balls: first.map((b) => b.data) });
    desired.push({
      from: null,
      data: { ...o.data },
      balls: second.map((b) => ({ ...b.data, bowler: { ...(b.data.bowler || {}), id: real.playerId, name: real.name } })),
    });
  });
  desired.forEach((d, i) => {
    d.overNumber = i + 1;
    d.id = overDocId(matchId, teamId, inningNumber, d.overNumber);
    d.data = { ...d.data, overNumber: d.overNumber };
    d.ballDocs = d.balls.map((b, j) => ({ id: `ball_${j + 1}`, data: b }));
  });

  // Writes: each document touched at most once.
  const ops = [];
  const current = new Map(overs.map((o) => [o.id, o]));
  for (const d of desired) {
    const cur = current.get(d.id);
    let changed = !cur || !same(cur.data, d.data);
    const curBalls = new Map((cur?.balls || []).map((b) => [b.id, b.data]));
    for (const b of d.ballDocs) {
      if (!curBalls.has(b.id) || !same(curBalls.get(b.id), b.data)) {
        ops.push({ kind: "set", path: `matchScores/${d.id}/balls/${b.id}`, data: { ...b.data, updatedAt: now }, before: curBalls.get(b.id) ?? null });
        changed = true;
      }
    }
    for (const [id, data] of curBalls) {
      if (!d.ballDocs.some((b) => b.id === id)) {
        ops.push({ kind: "delete", path: `matchScores/${d.id}/balls/${id}`, before: data });
        changed = true;
      }
    }
    if (changed) ops.push({ kind: "set", path: `matchScores/${d.id}`, data: { ...d.data, updatedAt: now }, before: cur?.data ?? null });
  }

  // Bowling figures: replay before and after, move only the difference.
  const before = replay(overs);
  const after = replay(desired.map((d) => ({ balls: d.ballDocs })));
  const delta = new Map();
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(id) ?? ZERO;
    const a = after.get(id) ?? ZERO;
    const d = Object.fromEntries(FIELDS.map((f) => [f, a[f] - b[f]]));
    if (FIELDS.some((f) => d[f] !== 0)) delta.set(id, d);
  }
  const changedIds = [...delta.keys()].sort();
  if (changedIds.length !== 2 || !delta.has(original.id) || !delta.has(real.playerId)) {
    throw new Skip(`expected figures to move between exactly two bowlers, got ${changedIds.length}`);
  }

  // The stored match figures must agree with the balls before we touch them.
  const origBefore = before.get(original.id);
  for (const f of ["overs", "runsConceded", "wickets"]) {
    if ((origEntry[f] || 0) !== origBefore[f]) throw new Skip(`${original.name}'s stored ${f} (${origEntry[f]}) does not match the balls (${origBefore[f]})`);
  }

  const newPlayers = players.map((p) => {
    const d = delta.get(p.playerId);
    if (!d) return p;
    const q = { ...p };
    for (const f of FIELDS) q[f] = (p[f] || 0) + d[f];
    q.bowlingEconomy = q.runsConceded / (q.ballsBowled > 0 ? q.ballsBowled / 6 : 1); // the app's per-match formula
    for (const f of FIELDS) if (q[f] < 0) throw new Skip(`${p.name}'s ${f} would go below zero; stored figures don't match the balls`);
    return q;
  });
  ops.push({ kind: "set", path: `playerMatchStats/${pmsDoc.id}`, data: { ...pmsDoc.data(), playerMatchStats: newPlayers, updatedAt: now }, before: pmsDoc.data() });

  // Career and tournament totals are only updated by the app for finished, non-quick matches.
  const totalsNotes = [];
  if (!match.quickMatch && ["completed", "tied"].includes(String(match.status))) {
    for (const p of [origEntry, real]) {
      const d = delta.get(p.playerId);
      const career = await onlyDoc(db.collection("playerCareerStats").where("playerId", "==", p.playerId), `career stats for ${p.name}`);
      ops.push({ kind: "set", path: `playerCareerStats/${career.id}`, data: { ...addToTotals(career.data(), d), updatedAt: now }, before: career.data() });
      if (match.tournamentId) {
        const t = await onlyDoc(
          db.collection("playerTournamentStats").where("playerId", "==", p.playerId).where("tournamentId", "==", match.tournamentId),
          `tournament stats for ${p.name}`,
        );
        ops.push({ kind: "set", path: `playerTournamentStats/${t.id}`, data: { ...addToTotals(t.data(), d), updatedAt: now }, before: t.data() });
      }
    }
  } else totalsNotes.push("match is quick or not finished: career and tournament totals left alone");

  const fmt = (d) => `${d.overs >= 0 ? "+" : ""}${d.overs} over(s), ${d.runsConceded >= 0 ? "+" : ""}${d.runsConceded} runs, ${d.wickets >= 0 ? "+" : ""}${d.wickets} wkts`;
  const summary = [
    `  over ${badOver.data.overNumber} keeps ${first[0].id}..${first.at(-1).id} (${original.name})`,
    `  ${second[0].id}..${second.at(-1).id} become over ${badOver.data.overNumber + 1} bowled by ${real.name}`,
    ...(overs.length > badIdx + 1 ? [`  overs ${badIdx + 2}..${overs.length} move up to ${badIdx + 3}..${overs.length + 1}`] : []),
    `  ${original.name}: ${fmt(delta.get(original.id))}   ${real.name}: ${fmt(delta.get(real.playerId))}`,
    ...totalsNotes.map((n) => `  ${n}`),
  ];
  return { ops, summary };
}

// ── Run ────────────────────────────────────────────────────────────────────

async function writeOps(ops) {
  const batch = db.batch();
  for (const op of ops) {
    const ref = db.doc(op.path);
    if (op.kind === "delete") batch.delete(ref);
    else batch.set(ref, op.data);
  }
  await batch.commit();
}

async function restore(file) {
  const saved = JSON.parse(readFileSync(file, "utf8"));
  for (const c of saved.cases) {
    const undo = c.ops.map((op) => (op.before === null ? { kind: "delete", path: op.path } : { kind: "set", path: op.path, data: fromPlain(op.before) }));
    await writeOps(undo);
    console.log(`restored: ${c.label} (${undo.length} documents)`);
  }
}

async function main() {
  if (RESTORE) return restore(RESTORE);
  console.log(APPLY ? "APPLY mode: changes will be written.\n" : "DRY RUN: nothing will be written. Add --apply to write.\n");
  const done = [];
  for (const [i, c] of CASES.entries()) {
    if (ONLY && ONLY !== i + 1) continue;
    console.log(`Case ${i + 1}: ${c.label}`);
    try {
      const { ops, summary } = await plan(c);
      summary.forEach((l) => console.log(l));
      const sets = ops.filter((o) => o.kind === "set").length;
      const dels = ops.length - sets;
      console.log(`  ${sets} documents written, ${dels} deleted`);
      for (const op of ops) console.log(`    ${op.kind === "set" ? (op.before ? "update" : "create") : "delete"} ${op.path}`);
      done.push({ label: c.label, ops });
    } catch (err) {
      if (err instanceof Skip) console.log(`  SKIPPED: ${err.message}`);
      else throw err;
    }
    console.log("");
  }
  if (!APPLY || done.length === 0) return;

  const file = join(__dirname, `fixMergedOvers-backup-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ cases: done.map((d) => ({ label: d.label, ops: d.ops.map((o) => ({ ...o, data: undefined, before: o.before === null ? null : toPlain(o.before) })) })) }, null, 2));
  console.log(`Backup saved: ${file}`);
  for (const d of done) {
    await writeOps(d.ops);
    console.log(`written: ${d.label}`);
  }
  console.log(`\nTo undo: node fixMergedOvers.js --restore=${file}`);
  console.log("Next: run the BigQuery sync with FULL_REFRESH=true.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

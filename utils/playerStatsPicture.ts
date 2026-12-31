import {
  bestAt,
  Discipline,
  displayStat,
  medalsFor,
  RankedPlayer,
  StatDef,
  STATS,
} from "@/utils/playerRanking";

/** "all" is batting and bowling together, without fielding. */
export type PictureType = Discipline | "all";

/** What the page posts back when it couldn't draw the picture. */
export const PICTURE_FAILED = "picture-failed";
/** Run in the page to make it draw itself and post the PNG back. */
export const MAKE_PICTURE = "window.makePicture(); true;";

const TITLES: Record<PictureType, string> = {
  batting: "Batting stats",
  bowling: "Bowling stats",
  fielding: "Fielding stats",
  all: "Player stats",
};

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!,
  );

/**
 * The page behind a shared stats picture. The share sheet shows it as the
 * preview, and it turns itself into a PNG when asked to.
 */
export const playerStatsPictureHtml = ({
  type,
  players,
  sortedBy,
  playersMap,
  playerTeamMap,
  tournamentName,
  isDark,
}: {
  type: PictureType;
  /** In the order to show them. */
  players: Record<Discipline, RankedPlayer[]>;
  /** undefined = by name, so no medals. */
  sortedBy: Record<Discipline, StatDef | undefined>;
  playersMap: Map<string, string>;
  playerTeamMap: Map<string, string>;
  tournamentName: string;
  isDark: boolean;
}): string => {
  const table = (discipline: Discipline) => {
    const columns = STATS[discipline];
    const ranked = players[discipline];
    const rows = ranked.map((p) => p.row);
    const best = new Map(
      columns.map((s) => [s.key, bestAt(rows, discipline, s)]),
    );
    const sorted = sortedBy[discipline];
    const medals = medalsFor(ranked, sorted);
    return `
      ${type === "all" ? `<h2>${TITLES[discipline]}</h2>` : ""}
      <table>
        <tr>
          <th></th><th class="left">Player</th><th class="left">Team</th>
          ${columns.map((s) => `<th>${s.label}</th>`).join("")}
        </tr>
        ${ranked
          .slice(0, 50)
          .map(({ row, rank }) => {
            const medal = medals.get(row.playerId);
            return `<tr>
              <td class="rank"><span class="${medal ? `medal m${medal}` : ""}">${rank ?? "-"}</span></td>
              <td class="left name">${escapeHtml(playersMap.get(row.playerId) || row.playerId)}</td>
              <td class="left team">${escapeHtml(playerTeamMap.get(row.playerId) || "-")}</td>
              ${columns
                .map((s) => {
                  const isBest = best.get(s.key)?.has(row.playerId);
                  const cell = s.key === sorted?.key ? "sorted" : "";
                  return `<td class="${cell}"><span class="${isBest ? "best" : ""}">${displayStat(s, row)}</span></td>`;
                })
                .join("")}
            </tr>`;
          })
          .join("")}
      </table>`;
  };

  const tables =
    type === "all"
      ? (["batting", "bowling"] as const).map(table).join("")
      : table(type);

  const ink = isDark ? "#ffffff" : "#1f2429";
  const soft = isDark ? "#b0b6bd" : "#5f666d";
  const rule = isDark ? "#34383f" : "#e3e7ea";

  return `
    <html>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=1200">
        <style>
          * { box-sizing: border-box; }
          body { margin: 0; font-family: Roboto, Arial, sans-serif; color: ${ink}; }
          .container { width: 1200px; background: ${isDark ? "#1e1e1e" : "#ffffff"}; padding-bottom: 28px; }
          .top { background: #086a8b; color: #ffffff; padding: 32px 36px; }
          .title { font-size: 46px; font-weight: 800; }
          .tournament { font-size: 26px; margin-top: 6px; color: #cfe8f1; }
          h2 { font-size: 30px; margin: 32px 36px 4px; }
          table { width: 1160px; margin: 14px 20px 0; border-collapse: collapse; font-size: 21px; }
          th { color: ${soft}; font-size: 18px; padding: 14px 6px; border-bottom: 2px solid ${rule}; }
          td { text-align: center; height: 54px; padding: 0 6px; border-bottom: 1px solid ${rule}; }
          .left { text-align: left; }
          .name { font-weight: 700; font-size: 23px; }
          .team { color: ${soft}; font-size: 18px; }
          .rank { width: 56px; color: ${soft}; font-weight: 700; }
          .medal { display: inline-block; width: 36px; height: 36px; line-height: 36px; border-radius: 18px; color: #3b2a00; }
          .m1 { background: #f6c445; }
          .m2 { background: #c9d0d6; }
          .m3 { background: #dd9a62; }
          .sorted { background: ${isDark ? "#25363e" : "#e6f2f6"}; font-weight: 800; }
          .best { display: inline-block; height: 34px; line-height: 34px; padding: 0 10px; border-radius: 17px; background: #f6c445; color: #3b2a00; font-weight: 800; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="top">
            <div class="title">${TITLES[type]}</div>
            <div class="tournament">${escapeHtml(tournamentName)}</div>
          </div>
          ${tables}
        </div>
        <script src="https://html2canvas.hertzen.com/dist/html2canvas.min.js" async></script>
        <script>
          const post = (message) => window.ReactNativeWebView.postMessage(message);
          const fail = () => post("${PICTURE_FAILED}");
          // The drawing library may still be loading when the button is pressed.
          window.makePicture = (triesLeft = 40) => {
            if (!window.html2canvas) {
              if (triesLeft === 0) return fail();
              setTimeout(() => window.makePicture(triesLeft - 1), 250);
              return;
            }
            const content = document.querySelector(".container");
            window.html2canvas(content, {
              scale: 2,
              backgroundColor: null,
              logging: false,
              width: content.offsetWidth,
              height: content.offsetHeight,
            })
              .then((canvas) => post(canvas.toDataURL("image/png")))
              .catch(fail);
          };
        </script>
      </body>
    </html>
  `;
};

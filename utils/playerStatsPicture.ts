import {
  bestAt,
  Discipline,
  displayStat,
  formatRate,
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
  batting: "Batting Stats",
  bowling: "Bowling Stats",
  fielding: "Fielding Stats",
  all: "Player Stats",
};

const HEADINGS: Record<Discipline, string> = {
  batting: "Batting Records",
  bowling: "Bowling Records",
  fielding: "Fielding Records",
};

/** The picture has its own column order and headings, wider than the screen's. */
const column = (
  discipline: Discipline,
  key: string,
  label: string,
  format?: StatDef["format"],
): StatDef => {
  const stat = STATS[discipline].find((s) => s.key === key)!;
  return { ...stat, label, format: format ?? stat.format };
};

const COLUMNS: Record<Discipline, StatDef[]> = {
  batting: [
    column("batting", "runs", "Runs"),
    column("batting", "ballsFaced", "Balls"),
    column("batting", "sixes", "Sixes"),
    column("batting", "fours", "Fours"),
    column("batting", "strikeRate", "SR", (row) =>
      formatRate(row.strikeRate, 2),
    ),
    column("batting", "average", "Avg", (row) => formatRate(row.average, 2)),
    column("batting", "notOuts", "NO"),
    column("batting", "fielding", "Catches"),
    column("batting", "innings", "Innings"),
    column("batting", "matchesWon", "Wins"),
    column("batting", "matches", "Matches"),
  ],
  bowling: [
    column("bowling", "overs", "Overs"),
    column("bowling", "runsConceded", "Runs"),
    column("bowling", "wickets", "Wickets"),
    column("bowling", "bowlingEconomy", "Eco"),
    column("bowling", "extras", "Extras"),
    column("bowling", "sixesConceded", "6s"),
    column("bowling", "foursConceded", "4s"),
    column("bowling", "fielding", "Catches"),
    column("bowling", "matchesWon", "Wins"),
    column("bowling", "matches", "Matches"),
  ],
  fielding: STATS.fielding,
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
  playersMap,
  playerTeamMap,
  tournamentName,
  isDark,
}: {
  type: PictureType;
  /** In the order to show them. */
  players: Record<Discipline, RankedPlayer[]>;
  playersMap: Map<string, string>;
  playerTeamMap: Map<string, string>;
  tournamentName: string;
  isDark: boolean;
}): string => {
  const table = (discipline: Discipline) => {
    const columns = COLUMNS[discipline];
    const rows = players[discipline].map((p) => p.row);
    const best = new Map(
      columns.map((s) => [s.key, bestAt(rows, discipline, s)]),
    );
    return `
      <h2>${HEADINGS[discipline]}</h2>
      <table>
        <tr>
          <th>Player</th>
          <th>Team</th>
          ${columns.map((s) => `<th>${s.label}</th>`).join("")}
        </tr>
        ${rows
          .slice(0, 50)
          .map(
            (row) => `<tr>
              <td>${escapeHtml(playersMap.get(row.playerId) || row.playerId)}</td>
              <td>${escapeHtml(playerTeamMap.get(row.playerId) || "-")}</td>
              ${columns
                .map((s) => {
                  const isBest = best.get(s.key)?.has(row.playerId);
                  return `<td${isBest ? ' class="best"' : ""}>${displayStat(s, row)}${isBest ? ' <span class="star">★</span>' : ""}</td>`;
                })
                .join("")}
            </tr>`,
          )
          .join("")}
      </table>`;
  };

  const tables =
    type === "all"
      ? (["batting", "bowling"] as const).map(table).join("")
      : table(type);

  return `
    <html>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=1258">
        <style>
          body {
            font-family: Arial, sans-serif;
            background-color: ${isDark ? "#1a1a1a" : "#e8ebe8"};
            color: ${isDark ? "#d0d6d0" : "#2d3d2d"};
          }

          .container {
            width: 1200px;
            padding: 20px;
            background-color: ${isDark ? "#242824" : "#ffffff"};
            border: 1px solid ${isDark ? "#2d3d2d" : "#c8d6c8"};
            box-shadow: 0 6px 12px ${isDark ? "rgba(0, 0, 0, 0.7)" : "rgba(45, 61, 45, 0.1)"};
          }

          h1 {
            text-align: center;
            color: ${isDark ? "#8ba88b" : "#3c4f3c"};
            margin: 24px 0;
            padding-bottom: 12px;
            border-bottom: 3px solid ${isDark ? "#5c715c" : "#3c4f3c"};
          }

          h1 .main-title {
            display: block;
            font-size: 36px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 2px;
            margin-bottom: 8px;
          }

          h1 .tournament-name {
            display: block;
            font-size: 24px;
            font-weight: 600;
            letter-spacing: 1px;
            color: ${isDark ? "#7a917a" : "#4a5d4a"};
          }

          h2 {
            color: ${isDark ? "#8ba88b" : "#3c4f3c"};
            font-size: 24px;
            font-weight: 600;
            margin: 20px 0;
            padding-left: 12px;
            border-left: 4px solid ${isDark ? "#5c715c" : "#3c4f3c"};
          }

          table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 20px;
            border: 1px solid ${isDark ? "#2d3d2d" : "#c8d6c8"};
          }

          th, td {
            border: 1px solid ${isDark ? "#3d4d3d" : "#c8d6c8"};
            padding: 12px;
            text-align: left;
          }

          th {
            background-color: ${isDark ? "#3c4f3c" : "#4a5d4a"};
            color: #d0d6d0;
          }

          tr:nth-child(even) {
            background-color: ${isDark ? "#2a332a" : "#f2f4f2"};
          }

          td.best {
            font-weight: 700;
            white-space: nowrap;
          }

          .star {
            color: ${isDark ? "#d9b45a" : "#b98a1e"};
            font-size: 13px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>
            <span class="main-title">${TITLES[type]}</span>
            <span class="tournament-name">${escapeHtml(tournamentName)}</span>
          </h1>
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

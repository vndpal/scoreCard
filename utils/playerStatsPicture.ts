import type { playerCareerStats } from "@/types/playerCareerStats";
import { fieldingTotal } from "@/utils/playerRanking";

export type PictureType = "all" | "batting" | "bowling";

/**
 * The page behind a shared stats picture: it draws the tables, turns itself
 * into a PNG and posts that back to the WebView it runs in.
 */
export const playerStatsPictureHtml = ({
  type,
  batting,
  bowling,
  playersMap,
  playerTeamMap,
  tournamentName,
  isDark,
}: {
  type: PictureType;
  batting: playerCareerStats[];
  bowling: playerCareerStats[];
  playersMap: Map<string, string>;
  playerTeamMap: Map<string, string>;
  tournamentName: string;
  isDark: boolean;
}): string => {
  const generateTableHTML = (
    stats: playerCareerStats[],
    tableType: "batting" | "bowling",
  ) => {
    if (tableType === "batting") {
      return `
        <h2>Batting Records</h2>
        <table>
          <tr>
            <th>Player</th>
            <th>Team</th>
            <th>Runs</th>
            <th>Balls</th>
            <th>Sixes</th>
            <th>Fours</th>
            <th>SR</th>
            <th>Avg</th>
            <th>NO</th>
            <th>Catches</th>
            <th>Innings</th>
            <th>Wins</th>
            <th>Matches</th>
          </tr>
          ${stats
            .slice(0, 50)
            .map(
              (player) => `
            <tr>
              <td>${playersMap.get(player.playerId) || player.playerId}</td>
              <td>${playerTeamMap.get(player.playerId) || "-"}</td>
              <td>${player.runs}</td>
              <td>${player.ballsFaced}</td>
              <td>${player.sixes}</td>
              <td>${player.fours}</td>
              <td>${player.strikeRate ? player.strikeRate.toFixed(2) : "-"}</td>
              <td>${player.average ? player.average.toFixed(2) : "-"}</td>
              <td>${player.notOuts}</td>
              <td>${fieldingTotal(player)}</td>
              <td>${player.innings}</td>
              <td>${isNaN(player.matchesWon) ? "-" : player.matchesWon}</td>
              <td>${player.matches}</td>
            </tr>
          `,
            )
            .join("")}
        </table>
      `;
    } else {
      return `
        <h2>Bowling Records</h2>
        <table>
          <tr>
            <th>Player</th>
            <th>Team</th>
            <th>Overs</th>
            <th>Runs</th>
            <th>Wickets</th>
            <th>Eco</th>
            <th>Extras</th>
            <th>6s</th>
            <th>4s</th>
            <th>Catches</th>
            <th>Wins</th>
            <th>Matches</th>
          </tr>
          ${stats
            .slice(0, 50)
            .map(
              (player) => `
            <tr>
              <td>${playersMap.get(player.playerId) || player.playerId}</td>
              <td>${playerTeamMap.get(player.playerId) || "-"}</td>
              <td>${player.overs}${player.ballsBowled > 0 ? "." + player.ballsBowled : ""}</td>
              <td>${player.runsConceded}</td>
              <td>${player.wickets}</td>
              <td>${player.bowlingEconomy ? player.bowlingEconomy.toFixed(2) : "-"}</td>
              <td>${player.extras}</td>
              <td>${player.sixesConceded}</td>
              <td>${player.foursConceded}</td>
              <td>${fieldingTotal(player)}</td>
              <td>${isNaN(player.matchesWon) ? "-" : player.matchesWon}</td>
              <td>${player.matches}</td>
            </tr>
          `,
            )
            .join("")}
        </table>
      `;
    }
  };

  let tableContent = "";
  let title = "";

  if (type === "batting") {
    tableContent = generateTableHTML(batting, "batting");
    title = "Batting Stats";
  } else if (type === "bowling") {
    tableContent = generateTableHTML(bowling, "bowling");
    title = "Bowling Stats";
  } else {
    tableContent = `
      ${generateTableHTML(batting, "batting")}
      ${generateTableHTML(bowling, "bowling")}
    `;
    title = "Player Stats";
  }

  return `
    <html>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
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

          tr:hover {
            background-color: ${isDark ? "#313931" : "#e0e6e0"};
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>
            <span class="main-title">${title}</span>
            <span class="tournament-name">${tournamentName}</span>
          </h1>

          ${tableContent}
        </div>
        <script src="https://html2canvas.hertzen.com/dist/html2canvas.min.js"></script>
        <script>
          const content = document.querySelector('.container');
          const sendImage = () => {
            html2canvas(content, {
              scale: 2,
              useCORS: true,
              allowTaint: true,
              backgroundColor: null,
              logging: false,
              width: content.offsetWidth,
              height: content.offsetHeight
            }).then(canvas => {
              const imageData = canvas.toDataURL('image/png', 1.0);
              window.ReactNativeWebView.postMessage(imageData);
            });
          };
          window.onload = () => {
            setTimeout(sendImage, 500);
          };
        </script>
      </body>
    </html>
  `;
};

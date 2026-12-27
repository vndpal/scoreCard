// Shows one ScoreCard AI chart. The website draws it (/ai/chart), so chart
// changes there reach the app without an update and no SVG library is needed.
import React, { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { WebView } from "react-native-webview";
import { STATS_SITE, type AiChart } from "@/utils/statsApi";

interface Props {
  chart: AiChart;
  dark: boolean;
  colors: { line: string; muted: string; bg: string };
}

// The page draws a 640x300 SVG at full width, with a title, an optional
// legend and a value line under it. This works out the height it needs.
function heightFor(width: number, chart: AiChart) {
  const inner = Math.max(200, width - 24);
  return Math.round(24 + 30 + (chart.series.length > 1 ? 24 : 0) + (inner * 300) / 640 + 28);
}

export default function AiChartView({ chart, dark, colors }: Props) {
  const [width, setWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const uri = `${STATS_SITE}${chart.path}&theme=${dark ? "dark" : "light"}`;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ marginTop: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 16, overflow: "hidden", backgroundColor: colors.bg }}
    >
      {width > 0 && (
        <View style={{ height: heightFor(width, chart) }}>
          <WebView
            source={{ uri }}
            originWhitelist={["https://*"]}
            scrollEnabled={false}
            setSupportMultipleWindows={false}
            onLoadEnd={() => setLoading(false)}
            onShouldStartLoadWithRequest={(req) => req.url.startsWith(`${STATS_SITE}/ai/chart`)}
            style={{ backgroundColor: "transparent" }}
          />
          {loading && (
            <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}>
              <ActivityIndicator color={colors.muted} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

// A small markdown renderer for ScoreCard AI answers: paragraphs, headings,
// bullet and numbered lists, tables, **bold**, *italic* and `code`.
// Enough for what the AI writes, with no extra library.
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

interface Colors {
  text: string;
  muted: string;
  line: string;
  codeBg: string;
}

type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string; level: number }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "table"; header: string[]; rows: string[][] };

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

const isTableDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

function parse(md: string): Block[] {
  const lines = md.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      continue;
    }
    // Table: a row of cells followed by a --- divider.
    if (line.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      flush();
      const header = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      i--;
      blocks.push({ kind: "table", header, rows });
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: "h", text: h[2], level: h[1].length });
      continue;
    }
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flush();
      const kind = ul ? "ul" : "ol";
      const last = blocks[blocks.length - 1];
      const item = (ul ?? ol)![1];
      if (last && last.kind === kind) last.items.push(item);
      else blocks.push(kind === "ul" ? { kind: "ul", items: [item] } : { kind: "ol", items: [item] });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** **bold**, *italic*, `code` inside one line. */
function Inline({ text, style, colors }: { text: string; style?: object; colors: Colors }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).filter(Boolean);
  return (
    <Text style={style}>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <Text key={i} style={{ fontWeight: "700" }}>
              {part.slice(2, -2)}
            </Text>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <Text key={i} style={{ fontFamily: "monospace", backgroundColor: colors.codeBg }}>
              {part.slice(1, -1)}
            </Text>
          );
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <Text key={i} style={{ fontStyle: "italic" }}>
              {part.slice(1, -1)}
            </Text>
          );
        }
        return part;
      })}
    </Text>
  );
}

export default function AiMarkdown({ text, colors }: { text: string; colors: Colors }) {
  const blocks = parse(text);
  const body = { color: colors.text, fontSize: 16, lineHeight: 26 };
  return (
    <View style={{ gap: 10 }}>
      {blocks.map((b, i) => {
        if (b.kind === "p") return <Inline key={i} text={b.text} style={body} colors={colors} />;
        if (b.kind === "h")
          return <Inline key={i} text={b.text} style={[body, { fontWeight: "700", fontSize: b.level <= 2 ? 18 : 16 }]} colors={colors} />;
        if (b.kind === "ul" || b.kind === "ol")
          return (
            <View key={i} style={{ gap: 4 }}>
              {b.items.map((item, j) => (
                <View key={j} style={{ flexDirection: "row", gap: 8 }}>
                  <Text style={[body, { color: colors.muted }]}>{b.kind === "ul" ? "•" : `${j + 1}.`}</Text>
                  <View style={{ flex: 1 }}>
                    <Inline text={item} style={body} colors={colors} />
                  </View>
                </View>
              ))}
            </View>
          );
        // Table: scrolls sideways when wide. Numbers are right-aligned.
        const numeric = b.header.map((_, c) => b.rows.length > 0 && b.rows.every((r) => /^[\d.,%\-/*()\s]+$/.test(r[c] ?? "")));
        // One fixed width per column, from its longest text, so header and rows line up.
        const widths = b.header.map((h, c) => {
          const longest = Math.max(h.length, ...b.rows.map((r) => (r[c] ?? "").replace(/\*\*/g, "").length));
          return Math.min(220, Math.max(c === 0 ? 96 : 56, longest * 8.5 + 16));
        });
        return (
          <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false}>
            <View>
              <View style={[styles.row, { borderBottomColor: colors.line }]}>
                {b.header.map((h, c) => (
                  <Text key={c} style={[styles.cell, styles.head, { width: widths[c], color: colors.muted, textAlign: numeric[c] ? "right" : "left" }, c === 0 && styles.first]}>
                    {h.replace(/\*\*/g, "")}
                  </Text>
                ))}
              </View>
              {b.rows.map((r, ri) => (
                <View key={ri} style={[styles.row, { borderBottomColor: colors.line }]}>
                  {b.header.map((_, c) => (
                    <View key={c} style={[styles.cell, { width: widths[c] }, c === 0 && styles.first]}>
                      <Inline
                        text={r[c] ?? ""}
                        style={{ color: colors.text, fontSize: 14, textAlign: numeric[c] ? "right" : "left", fontVariant: ["tabular-nums"] }}
                        colors={colors}
                      />
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  cell: { paddingVertical: 8, paddingHorizontal: 8 },
  first: { paddingLeft: 0 },
  head: { fontSize: 12, fontWeight: "600" },
});

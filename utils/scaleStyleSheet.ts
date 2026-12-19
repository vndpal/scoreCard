/** Style keys that hold spacing values. */
export const SPACING_KEYS = [
  "padding",
  "paddingVertical",
  "paddingHorizontal",
  "paddingTop",
  "paddingBottom",
  "margin",
  "marginVertical",
  "marginTop",
  "marginBottom",
] as const;

/** Spacing keys plus text and icon sizing. */
export const SPACING_AND_TEXT_KEYS = [
  ...SPACING_KEYS,
  "fontSize",
  "lineHeight",
] as const;

/**
 * Returns a copy of a style sheet with the given numeric keys multiplied by
 * `scale`. Returns the original sheet untouched when scale is 1, so large
 * screens keep exactly the existing look.
 */
export function scaleStyleSheet<T extends Record<string, any>>(
  styles: T,
  scale: number,
  keys: readonly string[] = SPACING_AND_TEXT_KEYS
): T {
  if (scale >= 1) return styles;
  const scaled: Record<string, any> = {};
  for (const [name, style] of Object.entries(styles)) {
    const next: Record<string, any> = { ...style };
    for (const key of keys) {
      if (typeof next[key] === "number" && next[key] > 0) {
        next[key] = Math.round(next[key] * scale * 10) / 10;
      }
    }
    scaled[name] = next;
  }
  return scaled as T;
}

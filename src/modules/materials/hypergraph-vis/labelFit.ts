/**
 * Label fitting for the vis hypergraph.
 *
 * vis-network only knows `LabelSplitter`, which breaks a label on spaces into
 * as many lines as it needs (and an internally drawn label then grows its shape
 * to fit). There is no ellipsis truncation, so a single long label — Chinese
 * labels have no spaces to break on at all — produces a very wide label, or a
 * very wide `box` node. `fitGraphLabel` closes that gap.
 *
 * The measuring function is injected: measurement needs a canvas 2D context,
 * and keeping it out of this module is what lets the binary search be unit
 * tested (and used from a non-DOM context) with a fake measurer. When no
 * measurer is available, `estimateGraphLabelWidth` approximates the advance
 * width instead.
 *
 * Codepoint safety matters here: labels are user data and can contain emoji, so
 * everything iterates with `Array.from` / `for...of` rather than by UTF-16
 * index (`'😀😀😀😀'` truncates to `'😀…'`, never to a lone surrogate).
 */

/**
 * Widest node label, in unscaled canvas pixels (vis-network draws labels at
 * `font.size * zoom`, so this is the width at zoom 1). The node font is 14px,
 * which makes this roughly 11 CJK glyphs or 20 latin characters — enough for a
 * material or process name without the labels of neighbouring nodes running
 * into each other.
 */
export const NODE_LABEL_MAX_WIDTH_PX = 160;

/** Widest edge label, in unscaled canvas pixels. Edge labels sit on the line. */
export const EDGE_LABEL_MAX_WIDTH_PX = 128;

export const NODE_LABEL_FONT_SIZE_PX = 14;
export const EDGE_LABEL_FONT_SIZE_PX = 12;

export const LABEL_ELLIPSIS = '…';

/**
 * Fallback advance width per glyph, as a fraction of the font size, for the
 * proportional sans stack the canvas uses. Only consulted when no canvas
 * measurement is possible (SSR, a detached document, a browser refusing a 2D
 * context): a real `measureText` result always wins.
 */
export const ESTIMATED_LATIN_GLYPH_RATIO = 0.58;

/** Advance width of one glyph, in the same units as the font size. */
function estimatedGlyphWidth(character: string, fontSizePx: number) {
  const codePoint = character.codePointAt(0) ?? 0;

  // Full-width scripts (CJK, Hangul), full-width punctuation and emoji all
  // advance by roughly one em.
  const isFullWidth =
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd);

  return isFullWidth ? fontSizePx : fontSizePx * ESTIMATED_LATIN_GLYPH_RATIO;
}

/** Width estimate used when no canvas measurer is available. */
export function estimateGraphLabelWidth(label: string, fontSizePx: number): number {
  let width = 0;
  for (const character of label) {
    width += estimatedGlyphWidth(character, fontSizePx);
  }
  return width;
}

export type GraphLabelMeasurer = (label: string) => number;

/**
 * Truncates `label` to `maximumWidth` with a trailing ellipsis.
 *
 * Binary search over the *codepoint* count: `minimum` is always a prefix length
 * that fits together with the ellipsis, `maximum` one that may not, and the
 * loop narrows the range by half each step. Returns an empty string when even
 * the ellipsis alone is wider than the budget, and the label unchanged when it
 * already fits.
 *
 * Same algorithm as relationship-graph-react/src/canvas-renderer.ts:279-298.
 */
export function fitGraphLabel(
  label: string,
  maximumWidth: number,
  measure: GraphLabelMeasurer,
): string {
  if (!(maximumWidth > 0)) return '';
  if (measure(label) <= maximumWidth) return label;

  const characters = Array.from(label);
  if (measure(LABEL_ELLIPSIS) > maximumWidth) return '';

  let minimum = 0;
  let maximum = characters.length;
  while (minimum < maximum) {
    const middle = Math.ceil((minimum + maximum) / 2);
    const candidate = `${characters.slice(0, middle).join('')}${LABEL_ELLIPSIS}`;
    if (measure(candidate) <= maximumWidth) minimum = middle;
    else maximum = middle - 1;
  }

  return `${characters.slice(0, minimum).join('')}${LABEL_ELLIPSIS}`;
}

/**
 * Colour arithmetic for the vis hypergraph.
 *
 * Everything in this module is pure and DOM-free: the hex-parsing, the mixing
 * and the WCAG maths are what the node/edge records use to build their
 * hover/selected/label colours, and they can be unit tested without a canvas.
 *
 * Contrast numbers below are WCAG 2.1 (relative luminance and the
 * `(L1 + 0.05) / (L2 + 0.05)` ratio), which is also what the comments in
 * `utils.ts` cite when a colour is chosen for readability.
 */

export type RgbColor = {
  r: number;
  g: number;
  b: number;
};

/** WCAG 2.1 minimum contrast ratio for normal body text. */
export const WCAG_TEXT_CONTRAST_MIN = 4.5;

/**
 * Canvas background per theme. Mirrors `--vis-bg` in
 * `MaterialsHypergraphVisViewer.module.css` (and the PNG export fallback), and
 * is the colour every node/edge colour is contrasted against below.
 */
export const HYPERGRAPH_CANVAS_BACKGROUND: Record<'light' | 'dark', string> = {
  light: '#f8fafc',
  dark: '#020617',
};

/** Label colour per theme; mirrors `--vis-text`. */
export const HYPERGRAPH_LABEL_COLOR: Record<'light' | 'dark', string> = {
  light: '#0f172a',
  dark: '#f8fafc',
};

const HEX_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function clampUnitInterval(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Parses `#rgb` / `#rrggbb` (with or without the hash) into 0-255 channels. */
export function parseHexColor(value: string): RgbColor | null {
  const match = HEX_PATTERN.exec(value.trim());
  if (!match) return null;

  const digits = match[1] ?? '';
  const expanded = digits.length === 3 ? digits.replace(/./g, (digit) => digit + digit) : digits;
  const numeric = Number.parseInt(expanded, 16);
  if (!Number.isFinite(numeric)) return null;

  return {
    r: (numeric >> 16) & 0xff,
    g: (numeric >> 8) & 0xff,
    b: numeric & 0xff,
  };
}

export function toHexColor(color: RgbColor): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

/**
 * Linear mix between two hex colours. `amount` 0 keeps `from`, 1 returns `to`.
 * Unparsable input is passed through unchanged, so a caller can never end up
 * with an invalid `fillStyle`.
 */
export function mixHexColors(from: string, to: string, amount: number): string {
  const source = parseHexColor(from);
  const target = parseHexColor(to);
  if (!source || !target) return from;

  const ratio = clampUnitInterval(amount);
  return toHexColor({
    r: source.r + (target.r - source.r) * ratio,
    g: source.g + (target.g - source.g) * ratio,
    b: source.b + (target.b - source.b) * ratio,
  });
}

/**
 * Composite `foreground` over `background` at `alpha`, which is what the canvas
 * does when a translucent scrim is painted on top of a node. Used to state the
 * *effective* colour that a muted node ends up with.
 */
export function compositeHexColors(foreground: string, alpha: number, background: string): string {
  return mixHexColors(background, foreground, clampUnitInterval(alpha));
}

/** WCAG 2.1 relative luminance of a hex colour (0 for unparsable input). */
export function relativeLuminance(value: string): number {
  const color = parseHexColor(value);
  if (!color) return 0;

  const channel = (raw: number) => {
    const scaled = raw / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG 2.1 contrast ratio between two hex colours, between 1 and 21. */
export function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);

  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks whichever of `light` / `dark` reads better on `background`. Used for
 * the labels vis-network draws *inside* a shape (see `drawsLabelInsideShape`):
 * those sit on the node fill, not on the canvas, so the theme label colour is
 * not automatically the readable one.
 */
export function pickReadableHexColor(background: string, light: string, dark: string): string {
  return contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark;
}

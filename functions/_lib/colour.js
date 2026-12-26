// Reads colours and works out their contrast (WCAG 2.1 formula).
const COLOUR = `#[0-9a-f]{3,8}\\b|rgba?\\([^)]{5,40}\\)|white|black`;

export function parseColour(text) {
  const s = String(text).trim().toLowerCase();
  if (s === "white") return [255, 255, 255];
  if (s === "black") return [0, 0, 0];
  const hex = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/.exec(s);
  if (hex) {
    const full = hex[2] ?? [...hex[1]].map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  }
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*(1|1\.0+|100%)\s*)?\)$/.exec(s);
  return rgb && rgb.slice(1, 4).every((n) => n <= 255) ? rgb.slice(1, 4).map(Number) : null;
}

export const toHex = (rgb) => "#" + rgb.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");

const light = (rgb) => {
  const [r, g, b] = rgb.map((n) => (n /= 255) <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Text and background colour named in an element's source or its context, if both are plain.
export function findPair(html, context) {
  const all = `${context}\n${html}`; // the context holds the colours as shown
  const find = (names) => parseColour(new RegExp(`(?:^|[^\\w-])(?:${names})["']?\\s*[:=]?\\s*["']?(${COLOUR})`, "i").exec(all)?.[1] ?? "");
  const text = find("color|colour|foreground|fg|text");
  const back = find("background-color|background|bg|on");
  return text && back ? { text, back } : null;
}

// Moves the text colour towards black or white in small steps until it reads well.
export function readable({ text, back }) {
  const goal = contrast([0, 0, 0], back) >= contrast([255, 255, 255], back) ? 0 : 255;
  for (let step = 0; step <= 20; step++) {
    const next = text.map((n) => Math.round(n + (goal - n) * step / 20));
    if (contrast(next, back) >= 4.6) return toHex(next);
  }
  return null;
}

// Prints WCAG 2.1 contrast ratios for the design tokens. Run: node scripts/contrast.mjs
// The numbers in src/styles/tokens.css come from this script.
const channel = (c) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const over = (fg, alpha, bg) =>
  '#' +
  rgb(fg)
    .map((c, i) => Math.round(c * alpha + rgb(bg)[i] * (1 - alpha)).toString(16).padStart(2, '0'))
    .join('');

const bgEnd = '#141033';
const panel = over('#ffffff', 0.07, bgEnd); // glass panel over the lightest background
const panelGlow = over('#ffffff', 0.07, over('#ff3ea5', 0.1, bgEnd)); // panel over a 10% magenta glow

const colours = {
  'text-1': '#f4f1ff',
  'text-2': '#c4bee6',
  'text-3': '#a39dcc',
  magenta: '#ff3ea5',
  pink: '#f472b6',
  violet: '#8b5cf6',
  'violet-text': '#b79bff',
  cyan: '#22d3ee',
  critical: '#ff7b96',
  high: '#ff9f5a',
  medium: '#ffd166',
  low: '#5eead4',
  info: '#a5b4fc',
  pass: '#4ade80',
};

console.log(`panel ${panel}  panel-over-glow ${panelGlow}`);
for (const [name, hex] of Object.entries(colours)) {
  console.log(
    `${name.padEnd(12)} ${hex}  panel ${ratio(hex, panel).toFixed(2)}  glow ${ratio(hex, panelGlow).toFixed(2)}  page-bg ${ratio(hex, '#0b0820').toFixed(2)}`,
  );
}
console.log(`dark-text-on-magenta ${ratio('#0b0820', '#ff3ea5').toFixed(2)}`);

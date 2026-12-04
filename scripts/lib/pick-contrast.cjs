/**
 * A scratch helper used while choosing token values.
 *
 * It prints the WCAG contrast ratio of every candidate pair so a value is
 * picked from a measurement instead of by eye. Run it with:
 *   node scripts/lib/pick-contrast.cjs
 */
const {
  parseColor,
  composite,
  contrastRatio
} = require("./admin-audit.cjs");

const WHITE = parseColor("#ffffff");

function over(color, backdrop = WHITE) {
  return composite(parseColor(color), backdrop);
}

function ratio(fg, bg, backdrop = WHITE) {
  return contrastRatio(over(fg, backdrop), over(bg, backdrop));
}

console.log("=== admin accent (console subtitle) candidates ===");
for (const value of ["#b62034", "#a81d2f", "#9c0f19", "#a01b2b"]) {
  console.log(
    value,
    "white:",
    ratio(value, "#ffffff").toFixed(2),
    "admin-surface:",
    ratio(value, "#f3f5f8").toFixed(2)
  );
}

console.log("");
console.log("=== quiet ink on admin-surface ===");
for (const value of ["#6b7280", "#5f6d80", "#667180"]) {
  console.log(
    value,
    "white:",
    ratio(value, "#ffffff").toFixed(2),
    "admin-surface:",
    ratio(value, "#f3f5f8").toFixed(2)
  );
}

console.log("");
console.log("=== info-strong as a LINK ===");
console.log(
  "#3d6dcc on white:",
  ratio("#3d6dcc", "#ffffff").toFixed(2),
  "on admin-surface:",
  ratio("#3d6dcc", "#f3f5f8").toFixed(2)
);

console.log("");
console.log("=== info chip on info-soft (old) ===");
console.log(
  "#3d6dcc on #e9edf9:",
  ratio("#3d6dcc", "#e9edf9").toFixed(2),
  "#2f5aa8 on #e9edf9:",
  ratio("#2f5aa8", "#e9edf9").toFixed(2)
);

console.log("");
console.log("=== white on on-ink-tint over admin-ink ===");
const overInk = composite(
  parseColor("rgba(255, 255, 255, 0.15)"),
  parseColor("#162130")
);
console.log(
  "white on composited:",
  contrastRatio(parseColor("#ffffff"), overInk).toFixed(2)
);

console.log("");
console.log("=== brand-deep on brand-soft (login subtitle) ===");
console.log(
  "#2c6e49 on #f0f6f4:",
  ratio("#2c6e49", "#f0f6f4").toFixed(2)
);

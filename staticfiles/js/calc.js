/* calc.js — pure calculation functions (no DOM access). */

// Standard E-series mantissas for one decade.
const SERIES = {
  E12: [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2],
  E24: [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0,
        3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1]
};

// SI prefixes used by formatValue, from smallest to largest.
const PREFIXES = [
  { exp: -12, sym: "p" }, { exp: -9, sym: "n" }, { exp: -6, sym: "µ" },
  { exp: -3, sym: "m" }, { exp: 0, sym: "" }, { exp: 3, sym: "k" },
  { exp: 6, sym: "M" }, { exp: 9, sym: "G" }
];

// Converts a value in a given unit to base SI units (multiplier = unit factor).
function toBase(value, multiplier) {
  return value * multiplier;
}

// Converts a base SI value back to a given unit.
function fromBase(value, multiplier) {
  return value / multiplier;
}

// Rounds a number to a given count of significant digits and removes float noise.
function roundSig(value, digits) {
  if (!isFinite(value) || value === 0) return 0;
  return parseFloat(value.toPrecision(digits));
}

// Formats a base SI value with an automatic prefix, e.g. 1591.5 Ω -> "1.59 kΩ".
function formatValue(value, unit, digits = 3) {
  if (!isFinite(value)) return "—";
  if (value === 0) return "0 " + unit;
  const abs = Math.abs(value);
  let chosen = PREFIXES[0];
  for (const p of PREFIXES) {
    if (abs >= Math.pow(10, p.exp) * 0.9995) chosen = p;
  }
  const scaled = roundSig(value / Math.pow(10, chosen.exp), digits);
  return scaled + " " + chosen.sym + unit;
}

// Finds the nearest standard value using logarithmic distance, checking neighbour decades.
function nearestStandard(value, seriesName) {
  const mantissas = SERIES[seriesName] || SERIES.E12;
  const exp = Math.floor(Math.log10(value));
  let best = null;
  let bestDist = Infinity;
  for (let e = exp - 1; e <= exp + 1; e++) {
    for (const m of mantissas) {
      const candidate = roundSig(m * Math.pow(10, e), 6);
      const dist = Math.abs(Math.log(candidate / value));
      if (dist < bestDist) { bestDist = dist; best = candidate; }
    }
  }
  return best;
}

// Cutoff frequency fc = 1 / (2πRC).
function cutoffFreq(r, c) {
  return 1 / (2 * Math.PI * r * c);
}

// Resistance for a target fc and capacitance: R = 1 / (2π fc C).
function resistanceFor(fc, c) {
  return 1 / (2 * Math.PI * fc * c);
}

// Capacitance for a target fc and resistance: C = 1 / (2π fc R).
function capacitanceFor(fc, r) {
  return 1 / (2 * Math.PI * fc * r);
}

// Gain in dB of an RC filter at frequency f ("lpf" or "hpf").
function gainDb(f, fc, type) {
  const ratio = type === "lpf" ? f / fc : fc / f;
  return -10 * Math.log10(1 + ratio * ratio);
}

// Linear magnitude |H| (0..1) of an RC filter at frequency f.
function gainLinear(f, fc, type) {
  return Math.pow(10, gainDb(f, fc, type) / 20);
}

// Phase shift in degrees of an RC filter at frequency f.
function phaseDeg(f, fc, type) {
  const rad = type === "lpf" ? -Math.atan(f / fc) : Math.atan(fc / f);
  return rad * 180 / Math.PI;
}

// Relative error between target and actual value, in percent.
function errorPercent(target, actual) {
  return Math.abs(actual - target) / target * 100;
}

// Generates n logarithmically spaced points from min to max.
function logSpace(min, max, n) {
  const a = Math.log10(min), b = Math.log10(max);
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.pow(10, a + (b - a) * i / (n - 1)));
  return out;
}

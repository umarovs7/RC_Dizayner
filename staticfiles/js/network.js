/* network.js — RC network tree model, validation and helpers (DOM-free). */

// Hard limits for every network (enforced by the builder and fromJSON).
const NET_LIMITS = {
  maxLeaves: 10,   // max elements per network
  maxDepth: 3,     // root group = depth 1
  rMin: 1,         rMax: 1e8,    // ohm
  cMin: 1e-12,     cMax: 1e-3    // farad (1 pF .. 1000 uF)
};

// Node factories: element leaf or group branch.
function createElement(value) {
  return { type: "element", value: value, name: null };
}
function createGroup(mode, children) {
  return { type: "group", mode: mode, children: children || [] };
}

// Equivalent value of a subtree for the given kind ("R" or "C").
// R: series sums, parallel reciprocals. C is the exact opposite.
// Returns null for empty groups, invalid nodes or non-positive values.
function equivalent(node, kind) {
  if (!node) return null;
  if (node.type === "element") {
    const v = node.value;
    return (isFinite(v) && v > 0) ? v : null;
  }
  if (node.type !== "group" || !Array.isArray(node.children) || !node.children.length) {
    return null;
  }
  const vals = node.children.map((c) => equivalent(c, kind));
  if (vals.some((v) => v === null)) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  const inv = vals.reduce((a, b) => a + 1 / b, 0);
  if (kind === "R") {
    return node.mode === "series" ? sum : 1 / inv;
  }
  return node.mode === "series" ? 1 / inv : sum;
}

// Number of element leaves in the tree.
function countLeaves(node) {
  if (!node) return 0;
  if (node.type === "element") return 1;
  return (node.children || []).reduce((s, c) => s + countLeaves(c), 0);
}

// Maximum nesting depth; the root group counts as depth 1.
function maxDepth(node, depth = 1) {
  if (!node || node.type === "element") return depth;
  const ch = node.children || [];
  if (!ch.length) return depth;
  return Math.max(...ch.map((c) => maxDepth(c, depth + 1)));
}

// Assigns display names R1..Rn / C1..Cn depth-first, left to right.
// Stores the name on each element node; returns the element count.
function assignNames(root, kind) {
  let i = 0;
  const prefix = kind === "R" ? "R" : "C";
  (function walk(n) {
    if (n.type === "element") { n.name = prefix + (++i); return; }
    (n.children || []).forEach(walk);
  })(root);
  return i;
}

// Validates a network tree; returns { ok, message } with a Uzbek message.
function validateTree(root, kind) {
  const lim = NET_LIMITS;
  if (!root || root.type !== "group") {
    return { ok: false, message: "Tarmoq guruhi yo'q" };
  }
  const leaves = countLeaves(root);
  if (leaves < 1) {
    return { ok: false, message: "Guruhda kamida bitta element bo'lsin" };
  }
  if (leaves > lim.maxLeaves) {
    return { ok: false, message: `Elementlar soni ${lim.maxLeaves} tadan oshmasligi kerak` };
  }
  if (maxDepth(root) > lim.maxDepth) {
    return { ok: false, message: `Ichma-ich chuqurlik ${lim.maxDepth} darajadan oshmasligi kerak` };
  }
  const unit = kind === "R" ? "Ω" : "F";
  const lo = kind === "R" ? lim.rMin : lim.cMin;
  const hi = kind === "R" ? lim.rMax : lim.cMax;
  let bad = null;
  (function walk(n) {
    if (bad) return;
    if (n.type === "element") {
      const v = n.value;
      if (!isFinite(v) || v <= 0) { bad = "Musbat son kiriting"; return; }
      if (v < lo || v > hi) {
        bad = `Qiymat ${formatValue(lo, unit)}–${formatValue(hi, unit)} oralig'ida bo'lishi kerak`;
        return;
      }
      return;
    }
    if (n.type !== "group" || (n.mode !== "series" && n.mode !== "parallel")) {
      bad = "Noto'g'ri tarmoq tuzilmasi"; return;
    }
    if (!Array.isArray(n.children) || !n.children.length) {
      bad = "Guruhda kamida bitta element bo'lsin"; return;
    }
    n.children.forEach(walk);
  })(root);
  return bad ? { ok: false, message: bad } : { ok: true, message: "" };
}

// Text expression of the network, e.g. "(R1 || R2) + R3".
// Names are assigned first so the output is deterministic.
function describe(node, kind) {
  assignNames(node, kind);
  function inner(n) {
    if (n.type === "element") return n.name || "?";
    const parts = (n.children || []).map(inner);
    if (parts.length <= 1) return parts[0] || "?";
    const op = n.mode === "series" ? " + " : " || ";
    return "(" + parts.join(op) + ")";
  }
  return inner(node);
}

// Step-by-step evaluation trace in Uzbek, inner groups first.
// Example: "Guruh 1 (parallel): R1 || R2 = 500 Ω"
function explainSteps(root, kind) {
  assignNames(root, kind);
  const unit = kind === "R" ? "Ω" : "F";
  let g = 0;
  const lines = [];
  function expr(n) {
    if (n.type === "element") return n.name || "?";
    const parts = n.children.map(expr);
    if (parts.length <= 1) return parts[0] || "?";
    const op = n.mode === "series" ? " + " : " || ";
    return "(" + parts.join(op) + ")";
  }
  (function walk(n, isRoot) {
    if (n.type === "element") {
      lines.push(`${n.name} = ${formatValue(n.value, unit)}`);
      return;
    }
    if (!isRoot) n._gid = ++g;
    (n.children || []).forEach((c) => walk(c, false));
    const eq = equivalent(n, kind);
    const label = isRoot ? "Ildiz" : `Guruh ${n._gid}`;
    const modeTxt = n.mode === "series" ? "ketma-ket" : "parallel";
    if (eq === null) {
      lines.push(`${label} (${modeTxt}): hisoblab bo'lmadi`);
    } else {
      lines.push(`${label} (${modeTxt}): ${expr(n)} = ${formatValue(eq, unit)}`);
    }
    delete n._gid;
  })(root, true);
  return lines;
}

// Serializes a tree to a plain JSON-safe object (names stripped).
function toJSON(node) {
  if (node.type === "element") return { type: "element", value: node.value };
  return {
    type: "group",
    mode: node.mode,
    children: (node.children || []).map(toJSON),
  };
}

// Safely parses a JSON string back into a tree; returns null on any problem.
// Enforces structure, limits and per-kind value ranges.
function fromJSON(text, kind) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return null; }
  const lim = NET_LIMITS;
  const [lo, hi] = kind === "R" ? [lim.rMin, lim.rMax] : [lim.cMin, lim.cMax];

  function build(d, depth) {
    if (!d || typeof d !== "object" || depth > lim.maxDepth) return null;
    if (d.type === "element") {
      if (typeof d.value !== "number" || !isFinite(d.value)) return null;
      if (d.value < lo || d.value > hi) return null;
      return createElement(d.value);
    }
    if (d.type === "group") {
      if (d.mode !== "series" && d.mode !== "parallel") return null;
      if (!Array.isArray(d.children) || !d.children.length) return null;
      if (d.children.length > lim.maxLeaves) return null;
      const ch = d.children.map((c) => build(c, depth + 1));
      if (ch.some((c) => c === null)) return null;
      return createGroup(d.mode, ch);
    }
    return null;
  }

  const root = build(data, 1);
  if (!root || root.type !== "group") return null;
  if (countLeaves(root) > lim.maxLeaves) return null;
  return root;
}

// Finds the best two-element standard combos (series AND parallel) for a
// target value using the chosen E-series over 5 decades.
// Returns up to topN unique results sorted by error: {a,b,mode,equivalent,errorPercent}
function bestTwoElementCombos(target, kind, seriesName, topN = 3) {
  const mantissas = SERIES[seriesName] || SERIES.E12;
  const exp = Math.floor(Math.log10(target));
  const values = new Set();
  for (let e = exp - 2; e <= exp + 2; e++) {
    for (const m of mantissas) {
      const v = roundSig(m * Math.pow(10, e), 6);
      if (v > 0 && isFinite(v)) values.add(v);
    }
  }
  const arr = [...values].sort((a, b) => a - b);
  const results = [];
  for (let i = 0; i < arr.length; i++) {
    for (let j = i; j < arr.length; j++) {
      for (const mode of ["series", "parallel"]) {
        let eq;
        if (kind === "R") {
          eq = mode === "series" ? arr[i] + arr[j] : 1 / (1 / arr[i] + 1 / arr[j]);
        } else {
          eq = mode === "series" ? 1 / (1 / arr[i] + 1 / arr[j]) : arr[i] + arr[j];
        }
        if (eq > 0 && isFinite(eq)) {
          results.push({
            a: arr[i], b: arr[j], mode, equivalent: eq,
            errorPercent: Math.abs(eq - target) / target * 100,
          });
        }
      }
    }
  }
  results.sort((x, y) => x.errorPercent - y.errorPercent);
  const seen = new Set();
  const out = [];
  for (const r of results) {
    const key = `${r.a}|${r.b}|${r.mode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= topN) break;
  }
  return out;
}

// Ready-made sample networks for the builder buttons.
// kind "R": 1 kΩ values; kind "C": 100 nF values.
const NETWORK_PRESETS = {
  series2: (kind) => createGroup("series",
    createElement(kind === "R" ? 1000 : 1e-7),
    createElement(kind === "R" ? 1000 : 1e-7)),
  parallel2: (kind) => createGroup("parallel",
    createElement(kind === "R" ? 1000 : 1e-7),
    createElement(kind === "R" ? 1000 : 1e-7)),
  mixed: (kind) => createGroup("series",
    createGroup("parallel",
      createElement(kind === "R" ? 1000 : 1e-7),
      createElement(kind === "R" ? 1000 : 1e-7)),
    createElement(kind === "R" ? 1000 : 1e-7)),
};

// Namespace export for tests and modules that prefer a single object.
window.Network = {
  NET_LIMITS, createElement, createGroup, equivalent, countLeaves,
  maxDepth, assignNames, validateTree, describe, explainSteps,
  toJSON, fromJSON, bestTwoElementCombos,
  presets: NETWORK_PRESETS,
};

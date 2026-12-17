/* circuit.js — draws the RC filter schematic as inline SVG. */

// Returns SVG markup for a horizontal resistor (rectangle) centred at (cx, y).
function svgResistorH(cx, y) {
  return `<line x1="${cx - 60}" y1="${y}" x2="${cx - 35}" y2="${y}"/>
    <rect x="${cx - 35}" y="${y - 12}" width="70" height="24" rx="2" class="comp"/>
    <line x1="${cx + 35}" y1="${y}" x2="${cx + 60}" y2="${y}"/>`;
}

// Returns SVG markup for a vertical resistor between y1 and y2 at x.
function svgResistorV(x, y1, y2) {
  const mid = (y1 + y2) / 2;
  return `<line x1="${x}" y1="${y1}" x2="${x}" y2="${mid - 30}"/>
    <rect x="${x - 12}" y="${mid - 30}" width="24" height="60" rx="2" class="comp"/>
    <line x1="${x}" y1="${mid + 30}" x2="${x}" y2="${y2}"/>`;
}

// Returns SVG markup for a horizontal capacitor (two vertical plates) centred at (cx, y).
function svgCapacitorH(cx, y) {
  return `<line x1="${cx - 60}" y1="${y}" x2="${cx - 7}" y2="${y}"/>
    <line x1="${cx - 7}" y1="${y - 20}" x2="${cx - 7}" y2="${y + 20}" class="plate"/>
    <line x1="${cx + 7}" y1="${y - 20}" x2="${cx + 7}" y2="${y + 20}" class="plate"/>
    <line x1="${cx + 7}" y1="${y}" x2="${cx + 60}" y2="${y}"/>`;
}

// Returns SVG markup for a vertical capacitor (two horizontal plates) between y1 and y2.
function svgCapacitorV(x, y1, y2) {
  const mid = (y1 + y2) / 2;
  return `<line x1="${x}" y1="${y1}" x2="${x}" y2="${mid - 7}"/>
    <line x1="${x - 20}" y1="${mid - 7}" x2="${x + 20}" y2="${mid - 7}" class="plate"/>
    <line x1="${x - 20}" y1="${mid + 7}" x2="${x + 20}" y2="${mid + 7}" class="plate"/>
    <line x1="${x}" y1="${mid + 7}" x2="${x}" y2="${y2}"/>`;
}

// Returns SVG markup for a ground symbol whose top is at (x, y).
function svgGround(x, y) {
  return `<line x1="${x - 18}" y1="${y}" x2="${x + 18}" y2="${y}"/>
    <line x1="${x - 11}" y1="${y + 6}" x2="${x + 11}" y2="${y + 6}"/>
    <line x1="${x - 4}" y1="${y + 12}" x2="${x + 4}" y2="${y + 12}"/>`;
}

// Draws the full schematic for the given filter type and labels into a container element.
function drawCircuit(container, type, rLabel, cLabel) {
  const top = 70, nodeX = 340, gndY = 200;
  const series = type === "lpf" ? svgResistorH(220, top) : svgCapacitorH(220, top);
  const shunt = type === "lpf" ? svgCapacitorV(nodeX, top, gndY) : svgResistorV(nodeX, top, gndY);
  const seriesLabel = type === "lpf" ? rLabel : cLabel;
  const shuntLabel = type === "lpf" ? cLabel : rLabel;

  container.innerHTML = `
  <svg viewBox="0 0 520 240" role="img" aria-label="${type === "lpf" ? "Past" : "Yuqori"} chastotali RC filtr sxemasi">
    <style>
      .wire line, .wire rect { stroke: currentColor; stroke-width: 2.5; fill: none; }
      .wire .comp { fill: var(--bs-body-bg); }
      .wire .plate { stroke-width: 4; }
      .lbl { fill: currentColor; font: 600 15px system-ui, sans-serif; }
      .val { fill: #06b6d4; font: 700 15px system-ui, sans-serif; }
      .term { fill: var(--bs-body-bg); stroke: #06b6d4; stroke-width: 2.5; }
      .node { fill: currentColor; }
    </style>
    <g class="wire">
      <line x1="60" y1="${top}" x2="160" y2="${top}"/>
      ${series}
      <line x1="280" y1="${top}" x2="460" y2="${top}"/>
      ${shunt}
      ${svgGround(nodeX, gndY)}
    </g>
    <circle cx="${nodeX}" cy="${top}" r="5" class="node"/>
    <circle cx="60" cy="${top}" r="7" class="term"/>
    <circle cx="460" cy="${top}" r="7" class="term"/>
    <text x="60" y="${top + 32}" text-anchor="middle" class="lbl">Kirish</text>
    <text x="460" y="${top + 32}" text-anchor="middle" class="lbl">Chiqish</text>
    <text x="220" y="${top - 30}" text-anchor="middle" class="val">${seriesLabel}</text>
    <text x="${nodeX + 32}" y="${(top + gndY) / 2 + 5}" class="val">${shuntLabel}</text>
  </svg>`;
}

/* ------------------------------------------------------------------ */
/* Network-mode schematic: recursive measure + draw for R/C trees.     */
/* ------------------------------------------------------------------ */

// Layout constants for network elements and groups.
const NW = 120, NH = 96;    // element box, horizontal orientation (terminals at edges)
const VW = 104, VH = 150;   // element box, vertical orientation
const NGAP = 18;            // gap between series children
const NRIN = 12;            // parallel rail inset from group edge
const NRCH = 30;            // parallel child area inset
const NROWGAP = 16;         // gap between parallel rows/columns

// Measures a network node; returns { w, h } in svg units.
function nmeasure(node, orient) {
  if (node.type === "element") {
    return orient === "h" ? { w: NW, h: NH } : { w: VW, h: VH };
  }
  const kids = node.children || [];
  if (!kids.length) return { w: NW, h: NH };
  const sizes = kids.map((c) => nmeasure(c, orient));
  if (node.mode === "series") {
    if (orient === "h") {
      return {
        w: sizes.reduce((s, c) => s + c.w, 0) + NGAP * (sizes.length - 1),
        h: Math.max(...sizes.map((c) => c.h)),
      };
    }
    return {
      w: Math.max(...sizes.map((c) => c.w)),
      h: sizes.reduce((s, c) => s + c.h, 0) + NGAP * (sizes.length - 1),
    };
  }
  // parallel
  if (orient === "h") {
    const w = Math.max(...sizes.map((c) => c.w)) + 2 * (NRIN + NRCH);
    const rowH = Math.max(...sizes.map((c) => c.h));
    const h = sizes.length * rowH + NROWGAP * (sizes.length - 1);
    return { w, h };
  }
  const h = Math.max(...sizes.map((c) => c.h)) + 2 * (NRIN + NRCH);
  const colW = Math.max(...sizes.map((c) => c.w));
  const w = sizes.length * colW + NROWGAP * (sizes.length - 1);
  return { w, h };
}

// Draws one element node; returns svg markup.
function ndrawElement(node, x, y, orient, kind) {
  const isR = kind === "R";
  const name = node.name || "";
  if (orient === "h") {
    const cx = x + NW / 2, cy = y + NH / 2;
    const body = isR ? svgResistorH(cx, cy) : svgCapacitorH(cx, cy);
    return `<g>
      ${body}
      <text x="${cx}" y="${cy - 34}" text-anchor="middle" class="lbl">${name}</text>
      <text x="${cx}" y="${cy + 42}" text-anchor="middle" class="val nval">${formatValue(node.value, isR ? "Ω" : "F")}</text>
    </g>`;
  }
  const ex = x + VW / 2, y1 = y, y2 = y + VH, mid = (y1 + y2) / 2;
  const body = isR ? svgResistorV(ex, y1, y2) : svgCapacitorV(ex, y1, y2);
  return `<g>
    ${body}
    <text x="${ex - 14}" y="${mid - 4}" text-anchor="end" class="lbl">${name}</text>
    <text x="${ex + 14}" y="${mid + 16}" text-anchor="start" class="val nval">${formatValue(node.value, isR ? "Ω" : "F")}</text>
  </g>`;
}

// Recursively draws a network node inside box (x, y, w, h) with terminals
// on the main axis ends. Returns svg markup.
function ndraw(node, x, y, orient, kind) {
  const m = nmeasure(node, orient);
  if (node.type === "element") return ndrawElement(node, x, y, orient, kind);

  let out = "";
  const cy = y + m.h / 2;
  const cx = x + m.w / 2;
  const kids = node.children || [];
  if (!kids.length) return "";

  if (node.mode === "series") {
    if (orient === "h") {
      let cur = x;
      kids.forEach((c, i) => {
        const cs = nmeasure(c, "h");
        const cy0 = y + (m.h - cs.h) / 2;
        out += ndraw(c, cur, cy0, "h", kind);
        cur += cs.w;
        if (i < node.children.length - 1) {
          out += `<line x1="${cur}" y1="${cy}" x2="${cur + NGAP}" y2="${cy}"/>` +
                 `<circle cx="${cur + NGAP / 2}" cy="${cy}" r="3.5" class="node"/>`;
          cur += NGAP;
        }
      });
    } else {
      let cur = y;
      kids.forEach((c, i) => {
        const cs = nmeasure(c, "v");
        const cx0 = x + (m.w - cs.w) / 2;
        out += ndraw(c, cx0, cur, "v", kind);
        cur += cs.h;
        if (i < node.children.length - 1) {
          out += `<line x1="${cx}" y1="${cur}" x2="${cx}" y2="${cur + NGAP}"/>` +
                 `<circle cx="${cx}" cy="${cur + NGAP / 2}" r="3.5" class="node"/>`;
          cur += NGAP;
        }
      });
    }
    return out;
  }

  // parallel
  if (orient === "h") {
    const railL = x + NRIN, railR = x + m.w - NRIN;
    const innerL = x + NRIN + NRCH, innerR = x + m.w - NRIN - NRCH;
    const innerW = innerR - innerL;
    const rowH = Math.max(...kids.map((c) => nmeasure(c, "h").h));
    const midY = y + m.h / 2;
    out += `<line x1="${x}" y1="${midY}" x2="${railL}" y2="${midY}"/>` +
           `<line x1="${railR}" y1="${midY}" x2="${x + m.w}" y2="${midY}"/>` +
           `<line x1="${railL}" y1="${y}" x2="${railL}" y2="${y + m.h}"/>` +
           `<line x1="${railR}" y1="${y}" x2="${railR}" y2="${y + m.h}"/>` +
           `<circle cx="${x}" cy="${midY}" r="3.5" class="node"/>` +
           `<circle cx="${x + m.w}" cy="${midY}" r="3.5" class="node"/>`;
    kids.forEach((c, i) => {
      const cs = nmeasure(c, "h");
      const cX = innerL + (innerW - cs.w) / 2;
      const cY = y + i * (rowH + NROWGAP) + (rowH - cs.h) / 2;
      const cCy = cY + cs.h / 2;
      out += ndraw(c, cX, cY, "h", kind);
      out += `<line x1="${railL}" y1="${cCy}" x2="${cX}" y2="${cCy}"/>` +
             `<line x1="${cX + cs.w}" y1="${cCy}" x2="${railR}" y2="${cCy}"/>` +
             `<circle cx="${railL}" cy="${cCy}" r="3.5" class="node"/>` +
             `<circle cx="${railR}" cy="${cCy}" r="3.5" class="node"/>`;
    });
  } else {
    const railT = y + NRIN, railB = y + m.h - NRIN;
    const innerT = y + NRIN + NRCH, innerB = y + m.h - NRIN - NRCH;
    const innerH = innerB - innerT;
    const colW = Math.max(...kids.map((c) => nmeasure(c, "v").w));
    const midX = x + m.w / 2;
    out += `<line x1="${midX}" y1="${y}" x2="${midX}" y2="${railT}"/>` +
           `<line x1="${midX}" y1="${railB}" x2="${midX}" y2="${y + m.h}"/>` +
           `<line x1="${x}" y1="${railT}" x2="${x + m.w}" y2="${railT}"/>` +
           `<line x1="${x}" y1="${railB}" x2="${x + m.w}" y2="${railB}"/>` +
           `<circle cx="${midX}" cy="${y}" r="3.5" class="node"/>` +
           `<circle cx="${midX}" cy="${y + m.h}" r="3.5" class="node"/>`;
    kids.forEach((c, i) => {
      const cs = nmeasure(c, "v");
      const cX = x + i * (colW + NROWGAP) + (colW - cs.w) / 2;
      const cY = innerT + (innerH - cs.h) / 2;
      const cCx = cX + cs.w / 2;
      out += ndraw(c, cX, cY, "v", kind);
      out += `<line x1="${cCx}" y1="${railT}" x2="${cCx}" y2="${cY}"/>` +
             `<line x1="${cCx}" y1="${cY + cs.h}" x2="${cCx}" y2="${railB}"/>` +
             `<circle cx="${cCx}" cy="${railT}" r="3.5" class="node"/>` +
             `<circle cx="${cCx}" cy="${railB}" r="3.5" class="node"/>`;
    });
  }
  return out;
}

// Collects every element node with its assigned name (for the legend).
function collectElements(root, kind, out = []) {
  if (root.type === "element") {
    out.push({ name: root.name || "?", value: root.value, kind });
    return out;
  }
  (root.children || []).forEach((c) => collectElements(c, kind, out));
  return out;
}

// Draws the full network-mode schematic: series path element inline,
// shunt element to ground. filterType "lpf" or "hpf".
function drawNetworkCircuit(container, filterType, rNetwork, cNetwork) {
  assignNames(rNetwork, "R");
  assignNames(cNetwork, "C");

  const isLpf = filterType === "lpf";
  const pathNet = isLpf ? rNetwork : cNetwork;
  const gndNet = isLpf ? cNetwork : rNetwork;
  const pathKind = isLpf ? "R" : "C";
  const gndKind = isLpf ? "C" : "R";

  const pm = nmeasure(pathNet, "h");
  const gm = nmeasure(gndNet, "v");
  const topY = 110;
  const xIn = 60, xPath = 150;
  const outX = xPath + pm.w + 80;
  const totalW = outX + 100;
  const totalH = topY + gm.h + 80;

  const pathSvg = ndraw(pathNet, xPath, topY - pm.h / 2, "h", pathKind);
  const gndX = outX - gm.w / 2;
  const gndSvg = ndraw(gndNet, gndX, topY, "v", gndKind);
  const gndBottom = topY + gm.h;

  const all = collectElements(rNetwork, "R").concat(collectElements(cNetwork, "C"));
  const leafCount = all.length;
  const showValues = leafCount <= 6;

  // When there are many elements, hide per-element values inside the svg.
  let svg = pathSvg + gndSvg;
  if (!showValues) {
    svg = svg.replace(/<text[^>]*class="val nval"[^>]*>[^<]*<\/text>/g, "");
  }

  container.innerHTML = `
  <svg viewBox="0 0 ${totalW} ${totalH}" role="img"
       aria-label="${isLpf ? "Past" : "Yuqori"} chastotali RC filtr tarmoq sxemasi">
    <style>
      .wire line, .wire rect { stroke: currentColor; stroke-width: 2.5; fill: none; }
      .wire .comp { fill: var(--bs-body-bg); }
      .wire .plate { stroke-width: 4; }
      .lbl { fill: currentColor; font: 600 15px system-ui, sans-serif; }
      .val { fill: #06b6d4; font: 700 15px system-ui, sans-serif; }
      .term { fill: var(--bs-body-bg); stroke: #06b6d4; stroke-width: 2.5; }
      .node { fill: currentColor; }
    </style>
    <g class="wire">
      <line x1="${xIn}" y1="${topY}" x2="${xPath}" y2="${topY}"/>
      ${svg}
      <line x1="${xPath + pm.w}" y1="${topY}" x2="${outX + 40}" y2="${topY}"/>
      <line x1="${outX}" y1="${gndBottom}" x2="${outX}" y2="${gndBottom + 8}"/>
      ${svgGround(outX, gndBottom + 8)}
    </g>
    <circle cx="${xIn}" cy="${topY}" r="7" class="term"/>
    <circle cx="${outX + 40}" cy="${topY}" r="7" class="term"/>
    <circle cx="${outX}" cy="${topY}" r="4" class="node"/>
    <text x="${xIn}" y="${topY + 34}" text-anchor="middle" class="lbl">Kirish</text>
    <text x="${outX + 40}" y="${topY + 34}" text-anchor="middle" class="lbl">Chiqish</text>
  </svg>` +
  (showValues ? "" :
    `<div class="net-legend">` +
    all.map((e) => `${e.name} = ${formatValue(e.value, e.kind === "R" ? "Ω" : "F")}`).join(" · ") +
    `</div>`);
}

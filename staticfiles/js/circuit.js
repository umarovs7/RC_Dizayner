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

/* builder.js — interactive RC network builder (vanilla JS, DOM-safe). */

// Default networks shown on first load.
const rNetwork = createGroup("series", [createElement(1500)]);   // 1.5 kOhm
const cNetwork = createGroup("series", [createElement(1e-7)]);   // 100 nF

const R_UNITS = [["1", "Ω"], ["1e3", "kΩ"], ["1e6", "MΩ"]];
const C_UNITS = [["1e-12", "pF"], ["1e-9", "nF"], ["1e-6", "µF"]];

const PRESETS = [
  { label: "Ketma-ket (2 ta)", build: (v) => createGroup("series", [createElement(v), createElement(v)]) },
  { label: "Parallel (2 ta)", build: (v) => createGroup("parallel", [createElement(v), createElement(v)]) },
  { label: "Aralash: (1 || 2) + 3", build: (v) => createGroup("series", [
      createGroup("parallel", [createElement(v), createElement(v)]), createElement(v)]) },
];

let builderRoot = null;
let onNetworksChange = null; // callback set by app.js -> update()

// Small DOM helper (does not clash with network.js createElement).
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Picks the nicest unit option for a base-SI value (same rule as app.js).
function pickUnitOption(select, baseValue) {
  const candidates = [];
  for (const opt of select.options) {
    const m = Number(opt.value);
    if (!m) continue;
    const s = baseValue / m;
    if (s > 0 && isFinite(s)) candidates.push({ opt, s });
  }
  if (!candidates.length) return null;
  const good = candidates.filter((c) => c.s >= 1 && c.s < 1000)
                        .sort((a, b) => a.s - b.s);
  if (good.length) return good[0];
  candidates.sort((a, b) => Math.abs(Math.log10(a.s)) - Math.abs(Math.log10(b.s)));
  return candidates[0];
}

// Sets input+select pair from a base-SI value.
function setUnitPair(input, select, baseValue) {
  const chosen = pickUnitOption(select, baseValue);
  if (!chosen) return;
  input.value = parseFloat(chosen.s.toPrecision(4));
  select.value = chosen.opt.value;
}

// Reads input+select pair into a base-SI value; null when invalid.
function readUnitPair(input, select) {
  const raw = input.value.trim();
  const num = Number(raw);
  if (raw === "" || !isFinite(num) || num <= 0) return null;
  return num * Number(select.value);
}

// Default element value per kind when adding new parts.
function defaultValue(kind) { return kind === "R" ? 1000 : 1e-7; }

// Checks whether a structural change stays within NET_LIMITS.
function canGrow(root) {
  if (countLeaves(root) >= NET_LIMITS.maxLeaves) {
    return "Elementlar soni " + NET_LIMITS.maxLeaves + " tadan oshmasligi kerak";
  }
  if (maxDepth(root) >= NET_LIMITS.maxDepth) {
    return "Ichma-ich chuqurlik " + NET_LIMITS.maxDepth + " darajadan oshmasligi kerak";
  }
  return null;
}

// Re-renders one network block and refreshes validation + live values.
function renderBlock(block) {
  const root = block.__root;
  const kind = block.dataset.kind;
  const treeBox = block.querySelector(".net-tree");
  treeBox.innerHTML = "";
  renderNode(root, kind, 0, treeBox, null, root, true);
  refreshBlock(block);
}

// Recursively builds DOM for a node.
// parentInfo: { parent, canDelete } — used for the delete button.
// isRoot: the top-level group has no delete button.
function renderNode(node, kind, depth, container, parentInfo, root, isRoot) {
  if (node.type === "element") {
    container.appendChild(buildElementRow(node, kind, parentInfo, root));
    return;
  }
  const groupBox = h("div", "net-group net-depth-" + Math.min(depth + 1, 3));
  groupBox.__node = node;
  const head = h("div", "net-group-head");

  const modeSel = h("select", "form-select form-select-sm net-mode");
  [["series", "Ketma-ket"], ["parallel", "Parallel"]].forEach(([v, t]) => {
    const o = h("option", null, t); o.value = v; modeSel.appendChild(o);
  });
  modeSel.value = node.mode;
  modeSel.addEventListener("change", () => {
    node.mode = modeSel.value;
    renderBlock(container.closest(".net-block"));
    notifyChange();
  });

  const eq = h("span", "net-eq small text-body-secondary");
  const btnAddEl = h("button", "btn btn-sm btn-outline-primary", "+ Element");
  const btnAddGrp = h("button", "btn btn-sm btn-outline-primary", "+ Guruh");
  head.append(modeSel, eq, btnAddEl, btnAddGrp);

  if (!isRoot) {
    const btnDel = h("button", "btn btn-sm btn-outline-danger", "O'chirish");
    btnDel.addEventListener("click", () => {
      const arr = parentInfo.parent.children;
      arr.splice(arr.indexOf(node), 1);
      renderBlock(container.closest(".net-block"));
      notifyChange();
    });
    head.appendChild(btnDel);
  }
  groupBox.appendChild(head);

  const kids = h("div", "net-children");
  node.children.forEach((child) => {
    renderNode(child, kind, depth + 1, kids, { parent: node }, root, false);
  });
  groupBox.appendChild(kids);
  container.appendChild(groupBox);

  btnAddEl.addEventListener("click", () => {
    const msg = canGrow(root);
    if (msg) { showBlockError(container.closest(".net-block"), msg); return; }
    node.children.push(createElement(defaultValue(kind)));
    renderBlock(container.closest(".net-block"));
    notifyChange();
  });
  btnAddGrp.addEventListener("click", () => {
    const msg = canGrow(root);
    if (msg) { showBlockError(container.closest(".net-block"), msg); return; }
    node.children.push(createGroup("series", [createElement(defaultValue(kind))]));
    renderBlock(container.closest(".net-block"));
    notifyChange();
  });
}

// Builds one element row: name, value input, unit select, delete button.
function buildElementRow(node, kind, parentInfo, root) {
  const row = h("div", "net-elem");
  row.appendChild(h("span", "net-name", node.name || "?"));

  const input = h("input", "form-control form-control-sm net-val");
  input.type = "number"; input.step = "any"; input.min = "0";
  const unitSel = h("select", "form-select form-select-sm net-unit");
  (kind === "R" ? R_UNITS : C_UNITS).forEach(([v, t]) => {
    const o = h("option", null, t); o.value = v; unitSel.appendChild(o);
  });
  setUnitPair(input, unitSel, node.value);

  // Live value edits: update state only, keep focus, no re-render.
  const apply = () => {
    const v = readUnitPair(input, unitSel);
    if (v === null) {
      input.classList.add("is-invalid");
    } else {
      input.classList.remove("is-invalid");
      node.value = v;
    }
    refreshAll();
    notifyChange();
  };
  input.addEventListener("input", apply);
  unitSel.addEventListener("change", () => {
    // Keep the SI value, just re-display it in the new unit.
    setUnitPair(input, unitSel, node.value);
    apply();
  });

  row.append(input, unitSel);
  if (parentInfo) {
    const del = h("button", "btn btn-sm btn-outline-danger net-del", "✕");
    del.title = "O'chirish";
    del.addEventListener("click", () => {
      const arr = parentInfo.parent.children;
      arr.splice(arr.indexOf(node), 1);
      renderBlock(row.closest(".net-block"));
      notifyChange();
    });
    row.appendChild(del);
  }
  return row;
}

// Shows a short Uzbek error inside a block.
function showBlockError(block, msg) {
  const err = block.querySelector(".net-error");
  if (err) { err.textContent = msg; err.classList.remove("d-none"); }
}

// Recomputes names, equivalents and validation for both blocks.
function refreshAll() {
  if (!builderRoot) return;
  builderRoot.querySelectorAll(".net-block").forEach((block) => refreshBlock(block));
}

// Updates one block's header/group equivalents, names and error text
// without rebuilding inputs (keeps focus while typing).
function refreshBlock(block) {
  const root = block.__root;
  const kind = block.dataset.kind;
  assignNames(root, kind);

  const eqHead = block.querySelector(".net-eq-head");
  if (eqHead) {
    const eq = equivalent(root, kind);
    eqHead.textContent = eq === null ? "—" : formatValue(eq, kind === "R" ? "Ω" : "F");
  }
  block.querySelectorAll(".net-name").forEach((nEl) => { /* names stable */ });
  block.querySelectorAll(".net-group").forEach((g) => {
    const label = g.querySelector(".net-eq");
    if (label && g.__node) {
      const v = equivalent(g.__node, kind);
      label.textContent = v === null ? "" : "= " + formatValue(v, kind === "R" ? "Ω" : "F");
    }
  });
  const res = validateTree(root, kind);
  const err = block.querySelector(".net-error");
  if (err) {
    err.textContent = res.ok ? "" : res.message;
    err.classList.toggle("d-none", res.ok);
  }
}

// Notifies app.js that networks changed (structure or values).
function notifyChange() {
  if (onNetworksChange) onNetworksChange();
}

// Renders the preset buttons row; applies the same topology to both networks.
function buildPresets(blockR, blockC) {
  const wrap = h("div", "d-flex flex-wrap gap-2 my-2");
  PRESETS.forEach((p) => {
    const b = h("button", "btn btn-sm btn-outline-secondary", p.label);
    b.type = "button";
    b.addEventListener("click", () => {
      replaceRoot("R", p.build(1000));
      replaceRoot("C", p.build(1e-7));
      renderBlock(blockR);
      renderBlock(blockC);
      notifyChange();
    });
    wrap.appendChild(b);
  });
  return wrap;
}

// Builds one network block (title + equiv + controls + tree + error).
function buildBlock(root, kind, title) {
  const block = h("div", "net-block card app-card mb-3");
  block.dataset.kind = kind;
  block.__root = root;

  const body = h("div", "card-body p-3");
  const head = h("div", "d-flex flex-wrap align-items-center gap-2 mb-2");
  head.appendChild(h("h3", "h6 mb-0", title));
  const eqHead = h("span", "net-eq-head fw-bold text-primary ms-auto");
  head.appendChild(eqHead);
  body.appendChild(head);

  const tree = h("div", "net-tree");
  body.appendChild(tree);
  const err = h("div", "net-error text-danger small mt-2 d-none");
  body.appendChild(err);
  block.appendChild(body);
  return block;
}

// Public API ------------------------------------------------------------

// Initializes the builder inside containerEl; onChange fires after edits.
function initBuilder(containerEl, onChange) {
  builderRoot = containerEl;
  onNetworksChange = onChange || null;
  containerEl.innerHTML = "";

  const blockR = buildBlock(rNetwork, "R", "Rezistorlar tarmog'i (R ekv)");
  const blockC = buildBlock(cNetwork, "C", "Kondensatorlar tarmog'i (C ekv)");
  containerEl.appendChild(blockR);
  containerEl.appendChild(blockC);
  containerEl.appendChild(buildPresets(blockR, blockC));

  renderBlock(blockR);
  renderBlock(blockC);
}

// Returns the current network roots.
function getNetworks() {
  return { r: rNetwork, c: cNetwork };
}

// Validates both networks; returns { ok, message }.
function validateNetworks() {
  const nets = getNetworks();
  const r = validateTree(nets.r, "R");
  if (!r.ok) return { ok: false, message: "R tarmoq: " + r.message };
  const c = validateTree(nets.c, "C");
  if (!c.ok) return { ok: false, message: "C tarmoq: " + c.message };
  return { ok: true, message: "" };
}

// Re-renders every block after a structural root replacement.
function renderAllBlocks() {
  if (!builderRoot) return;
  builderRoot.querySelectorAll(".net-block").forEach(renderBlock);
}

// Loads networks from JSON strings (prefill); falls back to defaults.
function loadNetworks(rJSON, cJSON) {
  const r = (typeof rJSON === "string" && rJSON) ? fromJSON(rJSON, "R") : null;
  const c = (typeof cJSON === "string" && cJSON) ? fromJSON(cJSON, "C") : null;
  replaceRoot("R", r || createGroup("series", [createElement(1500)]));
  replaceRoot("C", c || createGroup("series", [createElement(1e-7)]));
  renderAllBlocks();
  notifyChange();
}

// Replaces a module-level root object's contents in place.
function replaceRoot(kind, node) {
  const target = kind === "R" ? rNetwork : cNetwork;
  Object.keys(target).forEach((k) => delete target[k]);
  Object.assign(target, node);
}

// Loads a two-element combo into the builder ("Aniqroq yig'ish" button).
// kind: "R" or "C" receives the combo; the other network gets otherValue.
function loadCombo(kind, combo, otherValue) {
  const comboNode = createGroup(combo.mode === "series" ? "series" : "parallel",
    [createElement(combo.a), createElement(combo.b)]);
  const otherNode = createGroup("series", [createElement(otherValue)]);
  if (kind === "R") { replaceRoot("R", comboNode); replaceRoot("C", otherNode); }
  else { replaceRoot("C", comboNode); replaceRoot("R", otherNode); }
  renderAllBlocks();
  notifyChange();
}

/* app.js — DOM events, validation, network mode, history wiring, prefill. */

const $ = (id) => document.getElementById(id);
let current = null; // last valid calculation result

// Current input mode: "design" (single R/C) or "network" (R/C trees).
function getMode() {
  const el = $("modeRoot");
  return el ? el.dataset.mode : "design";
}

// Switches the input mode tab and refreshes everything.
function setMode(mode, skipUpdate) {
  const root = $("modeRoot");
  if (!root) return;
  root.dataset.mode = mode;
  document.querySelectorAll("#modeTabs [data-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === mode);
  });
  document.querySelectorAll("[data-pane]").forEach((p) => {
    p.classList.toggle("d-none", p.dataset.pane !== mode);
  });
  if (!skipUpdate) update();
}

// Reads a positive number from an input; marks it invalid and returns null otherwise.
function readPositive(input) {
  const raw = input.value.trim();
  const num = Number(raw);
  const ok = raw !== "" && isFinite(num) && num > 0;
  input.classList.toggle("is-invalid", !ok);
  return ok ? num : null;
}

// Returns the currently selected filter type ("lpf" or "hpf").
function getType() {
  return document.querySelector('input[name="filterType"]:checked').value;
}

// Shows the C or R input depending on the calculation mode.
function updateModeVisibility() {
  const findR = $("calcMode").value === "findR";
  $("capGroup").classList.toggle("d-none", !findR);
  $("resGroup").classList.toggle("d-none", findR);
}

// Validates inputs and performs the full design-mode calculation.
function calculate() {
  const mode = $("calcMode").value;
  const type = getType();
  const series = $("series").value;
  const fcNum = readPositive($("fcValue"));
  const knownInput = mode === "findR" ? $("cValue") : $("rValue");
  const knownNum = readPositive(knownInput);
  if (fcNum === null || knownNum === null) return null;

  const fc = toBase(fcNum, Number($("fcUnit").value));
  let r, c, exact, std;
  if (mode === "findR") {
    c = toBase(knownNum, Number($("cUnit").value));
    exact = resistanceFor(fc, c);
    std = nearestStandard(exact, series);
    r = std;
  } else {
    r = toBase(knownNum, Number($("rUnit").value));
    exact = capacitanceFor(fc, r);
    std = nearestStandard(exact, series);
    c = std;
  }
  const actualFc = cutoffFreq(r, c);
  const values = [fc, exact, std, actualFc, r * c];
  if (!values.every((v) => isFinite(v) && v > 0)) return null;

  return { mode, type, series, fc, r, c, exact, std, actualFc,
           error: errorPercent(fc, actualFc), tau: r * c };
}

// Builds the one-sentence Uzbek summary of what the filter does.
function summarySentence(res) {
  const f = formatValue(res.actualFc, "Hz");
  return res.type === "lpf"
    ? `${f} dan yuqori chastotali signallar so'ndiriladi, pastroq chastotalar esa o'tkaziladi.`
    : `${f} dan past chastotali signallar so'ndiriladi, yuqoriroq chastotalar esa o'tkaziladi.`;
}

// Writes the design-mode result into the Results card.
function renderResults(res) {
  const unit = res.mode === "findR" ? "Ω" : "F";
  const name = res.mode === "findR" ? "R" : "C";
  const rawExact = res.mode === "findR" ? roundSig(res.exact, 5) + " Ω" : formatValue(res.exact, "F", 5);
  $("exactLabel").textContent = `Hisoblangan aniq ${name}`;
  $("exactValue").innerHTML = `${formatValue(res.exact, unit)} <small class="text-body-secondary fs-6">(${rawExact})</small>`;
  $("stdLabel").textContent = `Eng yaqin ${res.series} qiymati`;
  $("stdValue").textContent = formatValue(res.std, unit);
  $("actualFc").innerHTML = `${formatValue(res.actualFc, "Hz")} <small class="text-body-secondary fs-6">(${Math.round(res.actualFc)} Hz)</small>`;

  const badge = $("errorBadge");
  badge.textContent = res.error.toFixed(1) + " %";
  badge.className = "badge " + (res.error <= 5 ? "text-bg-success" : res.error <= 10 ? "text-bg-warning" : "text-bg-danger");
  $("tauValue").textContent = formatValue(res.tau, "s");
  $("summaryText").textContent = summarySentence(res);

  $("resultsEmpty").classList.add("d-none");
  $("resultsList").classList.remove("d-none");
  $("summaryText").classList.remove("d-none");
  $("networkResults").classList.add("d-none");
  $("copyBtn").disabled = false;
}

// Writes the network-mode result into its dedicated block.
function renderNetworkResults(res) {
  $("rEqValue").textContent = formatValue(res.r, "Ω");
  $("rEqDesc").textContent = res.rDesc;
  $("cEqValue").textContent = formatValue(res.c, "F");
  $("cEqDesc").textContent = res.cDesc;
  $("netFcValue").innerHTML = `${formatValue(res.fc, "Hz")} <small class="text-body-secondary fs-6">(${formatValue(res.fc, "Hz", 5)})</small>`;
  $("netTauValue").textContent = formatValue(res.tau, "s");
  $("netSummary").textContent = summarySentence(res);

  const steps = $("netSteps");
  steps.innerHTML = "";
  [...explainSteps(res.rNet, "R"), ...explainSteps(res.cNet, "C")].forEach((line) => {
    const li = document.createElement("li");
    li.className = "list-group-item py-1 small";
    li.textContent = line;
    steps.appendChild(li);
  });

  $("resultsEmpty").classList.add("d-none");
  $("resultsList").classList.add("d-none");
  $("summaryText").classList.add("d-none");
  $("networkResults").classList.remove("d-none");
  $("comboCard").classList.add("d-none");
  $("copyBtn").disabled = false;
}

// Hides all results when inputs are invalid.
function clearResults() {
  current = null;
  $("resultsEmpty").classList.remove("d-none");
  $("resultsList").classList.add("d-none");
  $("summaryText").classList.add("d-none");
  $("networkResults").classList.add("d-none");
  $("comboCard").classList.add("d-none");
  $("copyBtn").disabled = true;
}

// Returns the slider's frequency in Hz (log scale around the actual fc).
function sliderFreq() {
  return current.actualFc * Math.pow(10, Number($("freqSlider").value));
}

// Updates the signal test section for the slider's current frequency.
function updateSignalTest() {
  if (!current) return;
  const f = sliderFreq();
  const { actualFc: fc, type } = current;
  const amp = gainLinear(f, fc, type);
  const ph = phaseDeg(f, fc, type);
  const pct = amp * 100;

  $("sliderValue").textContent = formatValue(f, "Hz");
  $("outAmp").textContent = pct.toFixed(1) + " %";
  $("outGain").textContent = gainDb(f, fc, type).toFixed(2) + " dB";
  $("outPhase").textContent = (ph > 0 ? "+" : "") + ph.toFixed(1) + "°";
  $("passBar").style.width = pct.toFixed(1) + "%";
  $("passBar").textContent = Math.round(pct) + "%";
  $("passProgress").setAttribute("aria-valuenow", Math.round(pct));

  updateTestPoint(f, fc, type);
  renderSignal(amp, ph);
}

// Fills the hidden inputs of the save form with the latest valid result.
function updateSaveFields(res) {
  const form = $("saveForm");
  if (!form) return;
  const set = (name, value) => {
    const el = form.querySelector(`[name="${name}"]`);
    if (el) el.value = value;
  };
  set("filter_type", res.type.toUpperCase());
  set("mode", res.mode);
  set("series", res.series || "");
  set("fc_hz", res.fc);
  set("c_farad", res.c);
  set("r_ohm", res.r);
  set("actual_fc_hz", res.actualFc);
  set("error_percent", res.error);
  set("r_network", res.rNet ? JSON.stringify(toJSON(res.rNet)) : "");
  set("c_network", res.cNet ? JSON.stringify(toJSON(res.cNet)) : "");
}

// Design-mode pipeline: calculate, show results, combo card, schematic, charts.
function updateDesign() {
  const res = calculate();
  if (!res) { clearResults(); return; }
  current = res;
  renderResults(res);
  updateSaveFields(res);
  updateComboCard(res);
  drawCircuit($("circuit"), res.type, "R = " + formatValue(res.r, "Ω"), "C = " + formatValue(res.c, "F"));
  renderBode(res.actualFc, res.type, sliderFreq());
  updateSignalTest();
}

// Network-mode pipeline: validate trees, compute equivalents, render all.
function updateNetwork() {
  const check = validateNetworks();
  if (!check.ok) { clearResults(); return; }
  const nets = getNetworks();
  const r = equivalent(nets.r, "R");
  const c = equivalent(nets.c, "C");
  const fc = cutoffFreq(r, c);
  const tau = r * c;
  const res = {
    mode: "network", type: getType(), series: "",
    fc, r, c, actualFc: fc, error: 0, tau,
    rDesc: describe(nets.r, "R"), cDesc: describe(nets.c, "C"),
    rNet: nets.r, cNet: nets.c,
    saveBlocked: fc < 0.01 || fc > 1e9,
  };
  current = res;
  renderNetworkResults(res);
  updateSaveFields(res);
  const warn = $("netWarn");
  if (warn) warn.classList.toggle("d-none", !res.saveBlocked);
  drawNetworkCircuit($("circuit"), res.type, nets.r, nets.c);
  renderBode(fc, res.type, sliderFreq());
  updateSignalTest();
}

// Main dispatcher.
function update() {
  if (getMode() === "network") { updateNetwork(); return; }
  updateDesign();
}

// Shows better two-element standard combos under the design results.
function updateComboCard(res) {
  const card = $("comboCard");
  const list = $("comboList");
  if (!card || !list) return;
  const kind = res.mode === "findR" ? "R" : "C";
  const combos = bestTwoElementCombos(res.exact, kind, res.series, 3)
    .filter((cb) => cb.errorPercent < res.error - 1e-9);
  if (!combos.length) { card.classList.add("d-none"); return; }

  list.innerHTML = "";
  combos.forEach((cb) => {
    const li = document.createElement("li");
    li.className = "list-group-item d-flex flex-wrap align-items-center gap-2";
    const modeTxt = cb.mode === "series" ? "ketma-ket" : "parallel";
    const txt = document.createElement("span");
    txt.className = "small";
    txt.textContent = `${formatValue(cb.a, kind === "R" ? "Ω" : "F")} ${modeTxt} ${formatValue(cb.b, kind === "R" ? "Ω" : "F")} = ${formatValue(cb.equivalent, kind === "R" ? "Ω" : "F")}, xatolik ${cb.errorPercent.toFixed(1)} %`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-sm btn-outline-info ms-auto";
    btn.textContent = "Tarmoq rejimida ochish";
    btn.addEventListener("click", () => {
      const other = res.mode === "findR" ? res.c : res.r;
      loadCombo(kind, cb, other);
      setMode("network");
    });
    li.append(txt, btn);
    list.appendChild(li);
  });
  card.classList.remove("d-none");
}

// Fills the form with the default example (LPF, 1 kHz, 100 nF, E12).
function setDefaults() {
  $("typeLpf").checked = true;
  $("calcMode").value = "findR";
  $("fcValue").value = "1";
  $("fcUnit").value = "1e3";
  $("cValue").value = "100";
  $("cUnit").value = "1e-9";
  $("rValue").value = "1";
  $("rUnit").value = "1e3";
  $("series").value = "E12";
  $("freqSlider").value = "0";
  document.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  updateModeVisibility();
}

// Picks the nicest unit option for a base-SI value.
function chooseUnit(select, baseValue) {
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
  candidates.sort((a, b) =>
    Math.abs(Math.log10(a.s)) - Math.abs(Math.log10(b.s)));
  return candidates[0];
}

// Sets an input+unit-select pair from a base-SI value.
function setPrefixed(input, select, baseValue) {
  if (baseValue == null || !isFinite(baseValue) || baseValue <= 0) return;
  const chosen = chooseUnit(select, baseValue);
  if (!chosen) return;
  input.value = parseFloat(chosen.s.toPrecision(4));
  select.value = chosen.opt.value;
}

// Fills the design-mode form from a prefill object.
function applyDesignPrefill(d) {
  const isHpf = (d.filter_type || "").toLowerCase() === "hpf";
  $("typeLpf").checked = !isHpf;
  $("typeHpf").checked = isHpf;
  $("calcMode").value = d.mode === "findC" ? "findC" : "findR";
  $("series").value = d.series === "E24" ? "E24" : "E12";
  setPrefixed($("fcValue"), $("fcUnit"), d.fc_hz);
  setPrefixed($("cValue"), $("cUnit"), d.c_farad);
  setPrefixed($("rValue"), $("rUnit"), d.r_ohm);
  $("freqSlider").value = "0";
  document.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  updateModeVisibility();
}

// Fills the whole UI from a prefill object (load / shared views).
function applyPrefill(d) {
  if (!d) return false;
  if (d.mode === "network") {
    const isHpf = (d.filter_type || "").toLowerCase() === "hpf";
    $("typeLpf").checked = !isHpf;
    $("typeHpf").checked = isHpf;
    loadNetworks(d.r_network, d.c_network);
    setMode("network", true);
    return true;
  }
  applyDesignPrefill(d);
  return true;
}

// Generic clipboard copy with a legacy fallback.
function clipboardCopy(text, onOk, onFail) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(onOk, () => fallbackCopy(text, onOk, onFail));
  } else {
    fallbackCopy(text, onOk, onFail);
  }
}

// Clipboard fallback for file:// pages where the Clipboard API is unavailable.
function fallbackCopy(text, onOk, onFail) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); onOk(); }
  catch (e) { if (onFail) onFail(); }
  ta.remove();
}

// Builds a plain-text summary and copies it to the clipboard.
function copyResults() {
  if (!current) return;
  const isNet = current.mode === "network";
  const unit = current.mode === "findR" ? "Ω" : "F";
  const name = current.mode === "findR" ? "R" : "C";
  const lines = [
    "FiltrLab — " + (current.type === "lpf" ? "Past chastotali filtr (LPF)" : "Yuqori chastotali filtr (HPF)"),
  ];
  if (isNet) {
    lines.push("R tarmoq: " + current.rDesc + " = " + formatValue(current.r, "Ω"));
    lines.push("C tarmoq: " + current.cDesc + " = " + formatValue(current.c, "F"));
  } else {
    lines.push("Kerakli fc: " + formatValue(current.fc, "Hz"));
    lines.push(`Aniq ${name}: ${formatValue(current.exact, unit)}`);
    lines.push(`Standart ${name} (${current.series}): ${formatValue(current.std, unit)}`);
    lines.push("Xatolik: " + current.error.toFixed(1) + " %");
  }
  lines.push(
    "R ekv = " + formatValue(current.r, "Ω") + ", C ekv = " + formatValue(current.c, "F"),
    "Haqiqiy fc: " + formatValue(current.actualFc, "Hz"),
    "τ = " + formatValue(current.tau, "s"),
    summarySentence(current)
  );
  const text = lines.join("\n");
  const done = () => { $("copyStatus").textContent = "Nusxalandi!"; setTimeout(() => ($("copyStatus").textContent = ""), 2000); };
  clipboardCopy(text, done, () => { $("copyStatus").textContent = "Nusxalab bo'lmadi"; });
}

// Copies the share URL of the latest saved calculation.
function copyShareLink() {
  const btn = $("shareBtn");
  const status = $("saveStatus");
  const url = btn && btn.dataset.url;
  if (!url) {
    if (status) {
      status.textContent = "Avval hisoblashni saqlang";
      status.className = "small text-warning";
    }
    return;
  }
  const done = () => {
    if (status) {
      status.textContent = "Havola nusxalandi!";
      status.className = "small text-success";
      setTimeout(() => (status.textContent = ""), 2000);
    }
  };
  clipboardCopy(url, done, () => {
    if (status) { status.textContent = "Nusxalab bo'lmadi"; status.className = "small text-danger"; }
  });
}

// Switches between light and dark theme and redraws charts with new colours.
function toggleTheme() {
  const html = document.documentElement;
  const dark = html.getAttribute("data-bs-theme") !== "dark";
  html.setAttribute("data-bs-theme", dark ? "dark" : "light");
  try { localStorage.setItem("fl-theme", dark ? "dark" : "light"); } catch (e) {}
  $("themeToggle").textContent = dark ? "☀ Yorug'" : "☾ Qorong'i";
  resetSignalChart();
  update();
}

// Fades out Django messages a few seconds after page load.
function autoDismissAlerts() {
  document.querySelectorAll("[data-auto-dismiss]").forEach((el) => {
    setTimeout(() => {
      el.style.transition = "opacity .3s";
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 350);
    }, 5000);
  });
}

// Attaches all event listeners.
function bindEvents() {
  $("filterForm").addEventListener("submit", (e) => { e.preventDefault(); update(); });
  $("filterForm").addEventListener("input", update);
  $("calcMode").addEventListener("change", () => { updateModeVisibility(); update(); });
  $("resetBtn").addEventListener("click", () => { setDefaults(); update(); });
  $("copyBtn").addEventListener("click", copyResults);
  $("themeToggle").addEventListener("click", toggleTheme);
  $("freqSlider").addEventListener("input", updateSignalTest);

  document.querySelectorAll("#modeTabs [data-tab]").forEach((b) => {
    b.addEventListener("click", () => setMode(b.dataset.tab));
  });

  const saveForm = $("saveForm");
  if (saveForm) {
    saveForm.addEventListener("submit", (e) => {
      if (!current || current.saveBlocked) {
        e.preventDefault();
        const s = $("saveStatus");
        if (s) {
          s.textContent = "Avval to'g'ri qiymat kiriting";
          s.className = "small text-danger";
        }
      }
    });
  }

  const shareBtn = $("shareBtn");
  if (shareBtn) shareBtn.addEventListener("click", copyShareLink);

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".copy-share");
    if (!btn) return;
    clipboardCopy(btn.dataset.url,
      () => {
        const label = btn.textContent;
        btn.textContent = "Nusxalandi!";
        setTimeout(() => (btn.textContent = label), 2000);
      },
      () => { btn.textContent = "Xato"; });
  });

  document.querySelectorAll(".quick-c").forEach((b) => b.addEventListener("click", () => {
    $("cValue").value = b.dataset.value; $("cUnit").value = b.dataset.unit; update();
  }));
  document.querySelectorAll(".quick-r").forEach((b) => b.addEventListener("click", () => {
    $("rValue").value = b.dataset.value; $("rUnit").value = b.dataset.unit; update();
  }));
}

// Start: pre-fill from server data when present (load / shared views),
// otherwise fall back to the default example.
initBuilder($("networkBuilder"), () => update());

const prefillEl = document.getElementById("prefill-data");
let prefill = null;
if (prefillEl) {
  try { prefill = JSON.parse(prefillEl.textContent); } catch (e) { prefill = null; }
}
if (!applyPrefill(prefill)) setDefaults();
bindEvents();
autoDismissAlerts();
$("themeToggle").textContent =
  document.documentElement.getAttribute("data-bs-theme") === "dark"
    ? "☀ Yorug'" : "☾ Qorong'i";
update();

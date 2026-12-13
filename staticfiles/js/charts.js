/* charts.js — all Chart.js code (Bode plots and signal test chart). */

const chartInstances = { gain: null, phase: null, signal: null };

// Reads theme-dependent colours so charts look good in light and dark mode.
function themeColors() {
  const dark = document.documentElement.getAttribute("data-bs-theme") === "dark";
  return {
    text: dark ? "#cbd5e1" : "#334155",
    grid: dark ? "rgba(148,163,184,0.18)" : "rgba(15,23,42,0.08)",
    main: "#06b6d4",
    accent: dark ? "#fbbf24" : "#f59e0b",
    test: dark ? "#f472b6" : "#db2777",
    muted: dark ? "#94a3b8" : "#64748b"
  };
}

// Plugin that writes a text label next to points that have a "pointLabel" option.
const pointLabelPlugin = {
  id: "pointLabel",
  afterDatasetsDraw(chart) {
    const ctx = chart.ctx;
    chart.data.datasets.forEach((ds, i) => {
      if (!ds.pointLabel || !chart.isDatasetVisible(i)) return;
      const meta = chart.getDatasetMeta(i);
      const el = meta.data[0];
      if (!el) return;
      ctx.save();
      ctx.fillStyle = ds.borderColor;
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillText(ds.pointLabel, el.x + 10, el.y - 10);
      ctx.restore();
    });
  }
};

// Formats a frequency for axes and tooltips.
function freqText(f) {
  return formatValue(f, "Hz");
}

// Builds common options for a log-frequency chart.
function logFreqOptions(yTitle, yMin, yMax, c) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    parsing: false,
    interaction: { mode: "nearest", intersect: false },
    plugins: {
      legend: { labels: { color: c.text, boxWidth: 14 } },
      tooltip: {
        callbacks: {
          title: (items) => "Chastota: " + freqText(items[0].parsed.x),
          label: (item) => item.dataset.label + ": " + item.parsed.y.toFixed(2)
        }
      }
    },
    scales: {
      x: {
        type: "logarithmic",
        title: { display: true, text: "Chastota (Hz)", color: c.text },
        ticks: {
          color: c.text,
          callback: (v) => (Math.abs(Math.log10(v) % 1) < 1e-9 ? freqText(v) : "")
        },
        grid: { color: c.grid }
      },
      y: {
        min: yMin, max: yMax,
        title: { display: true, text: yTitle, color: c.text },
        ticks: { color: c.text },
        grid: { color: c.grid }
      }
    }
  };
}

// Creates (or recreates) the gain and phase Bode charts for a given actual fc.
function renderBode(fc, type, testF) {
  const c = themeColors();
  const freqs = logSpace(fc / 100, fc * 100, 241);
  const gainData = freqs.map((f) => ({ x: f, y: gainDb(f, fc, type) }));
  const phaseData = freqs.map((f) => ({ x: f, y: phaseDeg(f, fc, type) }));
  const fcPhase = phaseDeg(fc, fc, type);

  if (chartInstances.gain) chartInstances.gain.destroy();
  if (chartInstances.phase) chartInstances.phase.destroy();

  chartInstances.gain = new Chart(document.getElementById("gainChart"), {
    type: "line",
    data: {
      datasets: [
        { label: "Kuchaytirish (dB)", data: gainData, borderColor: c.main, backgroundColor: c.main, borderWidth: 2.5, pointRadius: 0 },
        { label: "−3 dB darajasi", data: [{ x: fc / 100, y: -3 }, { x: fc * 100, y: -3 }], borderColor: c.muted, borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0 },
        { label: "fc (−3 dB)", data: [{ x: fc, y: -3 }], borderColor: c.accent, backgroundColor: c.accent, pointRadius: 7, pointHoverRadius: 9, showLine: false, pointLabel: "fc (−3 dB)" },
        { label: "Sinov chastotasi", data: [{ x: testF, y: gainDb(testF, fc, type) }], borderColor: c.test, backgroundColor: c.test, pointRadius: 6, pointStyle: "rectRot", showLine: false }
      ]
    },
    options: logFreqOptions("Kuchaytirish (dB)", -60, 5, c),
    plugins: [pointLabelPlugin]
  });

  const phaseMin = type === "lpf" ? -90 : 0;
  const phaseMax = type === "lpf" ? 0 : 90;
  chartInstances.phase = new Chart(document.getElementById("phaseChart"), {
    type: "line",
    data: {
      datasets: [
        { label: "Faza (gradus)", data: phaseData, borderColor: c.main, backgroundColor: c.main, borderWidth: 2.5, pointRadius: 0 },
        { label: "fc dagi faza", data: [{ x: fc, y: fcPhase }], borderColor: c.accent, backgroundColor: c.accent, pointRadius: 7, showLine: false, pointLabel: (fcPhase > 0 ? "+" : "") + fcPhase.toFixed(0) + "°" }
      ]
    },
    options: logFreqOptions("Faza (gradus)", phaseMin, phaseMax, c),
    plugins: [pointLabelPlugin]
  });
}

// Moves the test-frequency marker on the gain chart without recreating it.
function updateTestPoint(testF, fc, type) {
  const chart = chartInstances.gain;
  if (!chart) return;
  chart.data.datasets[3].data = [{ x: testF, y: gainDb(testF, fc, type) }];
  chart.update("none");
}

// Draws input and output sine waves over exactly 3 periods of the input signal.
function renderSignal(amplitude, phaseDegrees) {
  const c = themeColors();
  const points = 300;
  const phaseRad = phaseDegrees * Math.PI / 180;
  const input = [], output = [];
  for (let i = 0; i <= points; i++) {
    const t = 3 * i / points; // time measured in input periods
    input.push({ x: t, y: Math.sin(2 * Math.PI * t) });
    output.push({ x: t, y: amplitude * Math.sin(2 * Math.PI * t + phaseRad) });
  }

  if (chartInstances.signal) {
    chartInstances.signal.data.datasets[0].data = input;
    chartInstances.signal.data.datasets[1].data = output;
    chartInstances.signal.update("none");
    return;
  }

  chartInstances.signal = new Chart(document.getElementById("signalChart"), {
    type: "line",
    data: {
      datasets: [
        { label: "Kirish signali", data: input, borderColor: c.muted, borderWidth: 2, pointRadius: 0 },
        { label: "Chiqish signali", data: output, borderColor: c.main, borderWidth: 2.5, pointRadius: 0 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: c.text, boxWidth: 14 } },
        tooltip: {
          callbacks: {
            title: (items) => "Vaqt: " + items[0].parsed.x.toFixed(2) + " T",
            label: (item) => item.dataset.label + ": " + item.parsed.y.toFixed(3)
          }
        }
      },
      scales: {
        x: { type: "linear", min: 0, max: 3, title: { display: true, text: "Vaqt (kirish signali davrlarida, T)", color: c.text }, ticks: { color: c.text, stepSize: 0.5 }, grid: { color: c.grid } },
        y: { min: -1.1, max: 1.1, title: { display: true, text: "Amplituda", color: c.text }, ticks: { color: c.text }, grid: { color: c.grid } }
      }
    }
  });
}

// Destroys the signal chart so it is rebuilt with new theme colours.
function resetSignalChart() {
  if (chartInstances.signal) { chartInstances.signal.destroy(); chartInstances.signal = null; }
}

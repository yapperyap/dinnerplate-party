/* Track waveform editor: drag points on one cycle of the sound, hear it, apply it with Undo. */
(() => {
  "use strict";
  const W = window.DAWWorkspace, C = window.DAWCore, $ = (id) => document.getElementById(id);
  if (!W || !C || !$("dawWaveDialog")) return;
  const dialog = $("dawWaveDialog"), svg = $("dawWaveSvg"), spectrum = $("dawWaveSpectrum"), NS = "http://www.w3.org/2000/svg";
  const VW = 640, VH = 260, box = { l: 46, r: 622, t: 18, b: 240 };
  const plotW = box.r - box.l, plotH = box.b - box.t, midY = (box.t + box.b) / 2;
  const sx = (x) => box.l + x * plotW, sy = (y) => midY - y * plotH / 2;
  const unx = (px) => (px - box.l) / plotW, uny = (py) => (midY - py) / (plotH / 2);
  const GAP = 0.004, MAX_X = 0.995, MIN_POINTS = 3;
  const round = (v, step) => Math.round(v / step) * step;
  const clone = (x) => structuredClone(x);
  let state = null;

  const node = (tag, attrs = {}, parent = null) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent?.append(n);
    return n;
  };
  const clean = (w) => ({ points: [...w.points].sort((a, b) => a.x - b.x).map((p) => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4) })), smooth: w.smooth !== false });
  const pointAt = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: (e.clientX - r.left) * VW / r.width, y: (e.clientY - r.top) * VH / r.height };
  };
  const limits = (i) => {
    const pts = state.wave.points;
    return [i === 0 ? 0 : pts[i - 1].x + GAP, i === pts.length - 1 ? MAX_X : pts[i + 1].x - GAP];
  };

  function drawGraph() {
    svg.replaceChildren();
    const defs = node("defs", {}, svg);
    const grad = node("linearGradient", { id: "dawWaveFill", x1: "0", y1: "0", x2: "0", y2: "1" }, defs);
    node("stop", { offset: "0", "stop-color": "var(--wave-accent)", "stop-opacity": ".42" }, grad);
    node("stop", { offset: "1", "stop-color": "var(--wave-accent)", "stop-opacity": ".04" }, grad);
    node("rect", { class: "wave-plot", x: box.l, y: box.t, width: plotW, height: plotH, rx: 6 }, svg);
    for (const v of [1, 0.5, 0, -0.5, -1]) {
      node("line", { class: "wave-grid" + (v === 0 ? " wave-zero" : ""), x1: box.l, x2: box.r, y1: sy(v), y2: sy(v) }, svg);
      const t = node("text", { class: "wave-axis", x: box.l - 8, y: sy(v) + 3.5, "text-anchor": "end" }, svg);
      t.textContent = v > 0 ? "+" + v : v < 0 ? "−" + Math.abs(v) : "0";
    }
    ["0", "¼", "½", "¾", "1"].forEach((label, i) => {
      node("line", { class: "wave-grid wave-grid-v", x1: sx(i / 4), x2: sx(i / 4), y1: box.t, y2: box.b }, svg);
      const t = node("text", { class: "wave-axis", x: sx(i / 4), y: box.b + 15, "text-anchor": i === 0 ? "start" : i === 4 ? "end" : "middle" }, svg);
      t.textContent = label;
    });
    const samples = C.waveSamples(state.wave, 288);
    let d = "";
    samples.forEach((y, i) => { d += (i ? "L" : "M") + sx(i / samples.length).toFixed(1) + " " + sy(y).toFixed(1); });
    d += "L" + sx(1).toFixed(1) + " " + sy(samples[0]).toFixed(1);
    node("path", { class: "wave-area", d: d + "L" + sx(1) + " " + sy(0) + "L" + sx(0) + " " + sy(0) + "Z", fill: "url(#dawWaveFill)" }, svg);
    node("path", { class: "wave-curve", d }, svg);
    state.wave.points.forEach((p, i) => {
      const g = node("g", { class: "wave-point" + (state.selected === i ? " is-selected" : ""), tabindex: 0, role: "slider", "data-index": i, "aria-label": "Point " + (i + 1) + ", time " + p.x.toFixed(3) + ", level " + p.y.toFixed(2), "aria-valuetext": "level " + p.y.toFixed(2), transform: "translate(" + sx(p.x) + " " + sy(p.y) + ")" }, svg);
      node("circle", { class: "wave-hit", r: 15 }, g);
      node("circle", { class: "wave-ring", r: 10 }, g);
      node("circle", { class: "wave-dot", r: 6 }, g);
    });
    $("dawWavePointCount").textContent = state.wave.points.length + " points";
    drawSpectrum();
  }

  function drawSpectrum() {
    spectrum.replaceChildren();
    const h = C.waveHarmonics(state.wave, 32);
    const mags = Array.from({ length: 32 }, (_, i) => Math.hypot(h.real[i + 1], h.imag[i + 1]));
    const peak = Math.max(1e-6, ...mags), bw = VW / 32;
    mags.forEach((m, i) => {
      const bar = Math.max(1.5, Math.pow(m / peak, 0.7) * 44);
      node("rect", { class: "wave-bar", x: i * bw + 3, y: 50 - bar, width: bw - 6, height: bar, rx: 2 }, spectrum);
    });
  }

  function drawRows(force = false) {
    const host = $("dawWaveRows"), pts = state.wave.points;
    if (force || host.children.length !== pts.length) {
      host.replaceChildren();
      pts.forEach((p, i) => {
        const row = document.createElement("div");
        row.className = "wave-row";
        row.innerHTML = '<span class="wave-row-index"></span><input type="number" step="0.005" min="0" max="0.995" data-field="x"><input type="number" step="0.01" min="-1" max="1" data-field="y"><button type="button" class="wave-row-remove" title="Remove this point" aria-label="Remove this point">×</button>';
        row.querySelector(".wave-row-index").textContent = i + 1;
        for (const input of row.querySelectorAll("input")) {
          input.setAttribute("aria-label", "Point " + (i + 1) + (input.dataset.field === "x" ? " time" : " level"));
          input.onchange = () => {
            const v = Number(input.value);
            if (!Number.isFinite(v)) { drawRows(true); return; }
            const pt = state.wave.points[i];
            if (input.dataset.field === "x") { const [lo, hi] = limits(i); pt.x = C.clamp(v, lo, hi); } else pt.y = C.clamp(v, -1, 1);
            state.usingDefault = false;
            redraw(true);
            audition(0.4);
          };
        }
        row.querySelector("button").onclick = () => removePoint(i);
        host.append(row);
      });
    }
    [...host.children].forEach((row, i) => {
      for (const input of row.querySelectorAll("input")) if (document.activeElement !== input) input.value = pts[i][input.dataset.field].toFixed(input.dataset.field === "x" ? 3 : 2);
      row.querySelector("button").disabled = pts.length <= MIN_POINTS;
    });
  }

  function redraw(rows = false) { drawGraph(); drawRows(rows); }

  function addPoint(x, y) {
    const pts = state.wave.points;
    if (pts.length >= 64) { W.status("A waveform can have up to 64 points.", true); return; }
    const nx = C.clamp(round(x, 0.005), 0, MAX_X);
    if (pts.some((p) => Math.abs(p.x - nx) < GAP)) { W.status("There is already a point there. Drag it instead.", true); return; }
    pts.push({ x: nx, y: C.clamp(round(y, 0.01), -1, 1) });
    pts.sort((a, b) => a.x - b.x);
    state.selected = pts.findIndex((p) => p.x === nx);
    state.usingDefault = false;
    redraw(true);
    audition(0.4);
  }
  function removePoint(i) {
    const pts = state.wave.points;
    if (pts.length <= MIN_POINTS) { W.status("Keep at least " + MIN_POINTS + " points so the cycle stays a shape.", true); return; }
    pts.splice(i, 1);
    state.selected = Math.min(i, pts.length - 1);
    state.usingDefault = false;
    redraw(true);
    svg.querySelector('[data-index="' + state.selected + '"]')?.focus({ preventScroll: true });
  }

  let drag = null;
  svg.addEventListener("pointerdown", (e) => {
    const g = e.target.closest?.(".wave-point");
    if (!g || e.button !== 0) return;
    e.preventDefault();
    const i = +g.dataset.index;
    state.selected = i;
    drag = { id: e.pointerId, i, moved: false };
    svg.setPointerCapture?.(e.pointerId);
    g.focus({ preventScroll: true });
    g.classList.add("is-dragging");
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = pointAt(e), [lo, hi] = limits(drag.i), pt = state.wave.points[drag.i];
    const nx = e.shiftKey ? pt.x : C.clamp(round(unx(p.x), 0.005), lo, hi), ny = C.clamp(round(uny(p.y), 0.01), -1, 1);
    if (nx !== pt.x || ny !== pt.y) { drag.moved = true; pt.x = nx; pt.y = ny; state.usingDefault = false; drawGraph(); drawRows(); svg.querySelector('[data-index="' + drag.i + '"]')?.classList.add("is-dragging"); }
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    svg.querySelector(".is-dragging")?.classList.remove("is-dragging");
    if (d.moved && e.type === "pointerup") audition(0.45);
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) svg.addEventListener(type, endDrag);
  svg.addEventListener("dblclick", (e) => {
    if (e.target.closest(".wave-point")) return;
    const p = pointAt(e);
    if (p.x < box.l - 4 || p.x > box.r + 4 || p.y < box.t - 4 || p.y > box.b + 4) return;
    addPoint(unx(p.x), uny(p.y));
  });
  svg.addEventListener("contextmenu", (e) => {
    const g = e.target.closest?.(".wave-point");
    if (!g) return;
    e.preventDefault();
    removePoint(+g.dataset.index);
  });
  svg.addEventListener("keydown", (e) => {
    const g = e.target.closest?.(".wave-point");
    if (!g) return;
    const i = +g.dataset.index, pt = state.wave.points[i], big = e.shiftKey;
    let handled = true;
    if (e.key === "ArrowUp") pt.y = C.clamp(round(pt.y + (big ? 0.1 : 0.02), 0.01), -1, 1);
    else if (e.key === "ArrowDown") pt.y = C.clamp(round(pt.y - (big ? 0.1 : 0.02), 0.01), -1, 1);
    else if (e.key === "ArrowLeft") { const [lo, hi] = limits(i); pt.x = C.clamp(round(pt.x - (big ? 0.025 : 0.005), 0.005), lo, hi); }
    else if (e.key === "ArrowRight") { const [lo, hi] = limits(i); pt.x = C.clamp(round(pt.x + (big ? 0.025 : 0.005), 0.005), lo, hi); }
    else if (e.key === "Delete" || e.key === "Backspace") { removePoint(i); e.preventDefault(); return; }
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    state.usingDefault = false;
    state.selected = i;
    redraw();
    svg.querySelector('[data-index="' + i + '"]')?.focus({ preventScroll: true });
  });

  /* Short audition through the real instrument engine, on a throwaway copy of the song (never the live project). */
  let auditionTimer = 0;
  function audition(length = 0.8) {
    if (!state) return;
    clearTimeout(auditionTimer);
    auditionTimer = setTimeout(async () => {
      if (!state) return;
      try {
        await W.previewTrackPatch({ wave: state.usingDefault ? undefined : clean(state.wave) }, 60, 100, length);
      } catch (e) {
        W.status(e.message, true);
      }
    }, 40);
  }

  function setShape(name) {
    state.wave = name === "instrument" ? C.defaultWave(state.track) : C.WAVE_SHAPES[name]();
    state.usingDefault = name === "instrument";
    state.selected = null;
    $("dawWaveSmooth").checked = state.wave.smooth !== false;
    redraw(true);
    audition(0.6);
  }
  const shapes = [["instrument", "Instrument"], ["sine", "Sine"], ["triangle", "Triangle"], ["sawtooth", "Saw"], ["square", "Square"], ["pulse", "Pulse"]];
  for (const [id, label] of shapes) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.dataset.shape = id;
    b.onclick = () => setShape(id);
    $("dawWaveShapes").append(b);
  }
  $("dawWaveSmooth").onchange = () => { state.wave.smooth = $("dawWaveSmooth").checked; state.usingDefault = false; redraw(); audition(0.5); };
  $("dawWaveAdd").onclick = () => {
    const pts = [...state.wave.points].sort((a, b) => a.x - b.x);
    let best = { gap: 0, x: 0.5 };
    pts.forEach((p, i) => { const next = i === pts.length - 1 ? 1 : pts[i + 1].x, gap = next - p.x; if (gap > best.gap) best = { gap, x: p.x + gap / 2 }; });
    const samples = C.waveSamples(state.wave, 1024);
    addPoint(best.x, samples[Math.floor(best.x * 1024) % 1024]);
  };
  $("dawWavePreview").onclick = () => audition(1);
  $("dawWaveReset").onclick = () => setShape("instrument");
  $("dawWaveCancel").onclick = () => dialog.close();
  $("dawWaveApply").onclick = () => {
    const t = state.track, apply = state.usingDefault ? null : clean(state.wave);
    try {
      W.edit(() => { if (apply) t.wave = apply; else delete t.wave; }, true);
      W.status(apply ? "Custom waveform applied to " + t.name + ". Undo restores the instrument's own sound." : "Track is using the instrument's own waveform again.");
      dialog.close();
    } catch (e) {
      W.status(e.message, true);
    }
  };
  dialog.addEventListener("close", () => { clearTimeout(auditionTimer); state = null; drag = null; });

  $("dawEditWaveform").onclick = () => {
    const t = W.track;
    if (!t || t.type !== "instrument" || $("dawEditWaveform").disabled) return;
    const instrument = window.DAWPresets?.instruments?.[t.program]?.name || "Instrument";
    state = { track: t, wave: t.wave ? clone(t.wave) : C.defaultWave(t), usingDefault: !t.wave, selected: null };
    $("dawWaveSub").textContent = t.name + " · " + instrument;
    $("dawWaveSmooth").checked = state.wave.smooth !== false;
    redraw(true);
    $("dawWaveNumbers").open = false;
    dialog.showModal();
    svg.querySelector(".wave-point")?.focus({ preventScroll: true });
  };
})();

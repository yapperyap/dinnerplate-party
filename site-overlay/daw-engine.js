(() => {
  "use strict";
  const C = window.DAWCore, noiseCache = /* @__PURE__ */ new WeakMap(), waveCache = /* @__PURE__ */ new WeakMap(), moduleCache = /* @__PURE__ */ new Map(), groups = /* @__PURE__ */ new WeakMap(), trusted = /* @__PURE__ */ new Set();
  const hash = (s) => {
    let n = 2166136261;
    for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619);
    return (n >>> 0).toString(16) + ":" + s.length;
  };
  function trust(source) {
    trusted.add(source);
  }
  function assertPlugins(p) {
    for (const t of p.tracks) for (const s of t.plugins) if (!s.bypass && !trusted.has(s.source)) throw Error("Review and enable imported plugins in Plugins before playback or export.");
  }
  async function plugin(ctx, slot) {
    if (!trusted.has(slot.source)) throw Error("Plugin has not been trusted in this session.");
    if (!ctx.audioWorklet || !window.DinnerWamSDK) throw Error("This context cannot run WAM plugins. Bypass the plugin or use a browser with AudioWorklet support.");
    let group = groups.get(ctx);
    if (!group) {
      group = window.DinnerWamSDK.initializeWamHost(ctx);
      groups.set(ctx, group);
    }
    const [groupId] = await group;
    let ctor = moduleCache.get(slot.source);
    if (!ctor) {
      if (/\bimport\s*(?:\(|[{'"*])/.test(slot.source) || /\bexport\s+[^;]*\bfrom\s*['"]/.test(slot.source)) throw Error("Import a self-contained WAM 2 ES module with all dependencies bundled.");
      const url = URL.createObjectURL(new Blob([slot.source], { type: "text/javascript" }));
      try {
        ctor = (await import(url)).default;
        if (!ctor?.isWebAudioModuleConstructor || typeof ctor.createInstance !== "function") throw Error("Choose a WAM 2 plugin module, not a native VST binary.");
        if (moduleCache.size >= 16) moduleCache.delete(moduleCache.keys().next().value);
        moduleCache.set(slot.source, ctor);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const instance = await ctor.createInstance(groupId, ctx, slot.state);
    if (slot.parameters && instance.audioNode.setParameterValues) await instance.audioNode.setParameterValues(Object.fromEntries(Object.entries(slot.parameters).map(([id, value]) => [id, { id, value, normalized: false }])));
    return instance;
  }
  const customWaves = /* @__PURE__ */ new WeakMap();
  function customWave(ctx, wave) {
    let cache = customWaves.get(ctx);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      customWaves.set(ctx, cache);
    }
    const key = JSON.stringify(wave);
    let periodic = cache.get(key);
    if (!periodic) {
      const h = C.waveHarmonics(wave, 48);
      periodic = ctx.createPeriodicWave(h.real, h.imag);
      if (cache.size >= 32) cache.delete(cache.keys().next().value);
      cache.set(key, periodic);
    }
    return periodic;
  }
  /* Soft limiter curve: untouched below 0.85, smoothly rounded above, topping out at 0.97 so the 2x oversampling filter can never push a sample past full scale. */
  function softClipCurve() {
    const n = 2049, a = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = (i / (n - 1) * 2 - 1) * 4, m = Math.abs(v);
      a[i] = m <= 0.85 ? v : Math.sign(v) * (0.85 + 0.12 * Math.tanh((m - 0.85) / 0.12));
    }
    return a;
  }
  function noise(ctx, kind) {
    let cache = noiseCache.get(ctx);
    if (!cache) {
      cache = {};
      noiseCache.set(ctx, cache);
    }
    if (!cache[kind]) {
      const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate), a = b.getChannelData(0);
      let seed = 1234567;
      for (let i = 0; i < a.length; i++) {
        seed = Math.imul(seed, 1664525) + 1013904223 | 0;
        a[i] = (seed >>> 0) / 2147483648 - 1;
        if (kind === "n1") a[i] *= Math.sin(i * 0.062) * Math.sin(i * 0.19);
      }
      cache[kind] = b;
    }
    return cache[kind];
  }
  function voice(ctx, target, t, pitch, velocity, when, duration, assets, economy = false) {
    const nodes = [], output = ctx.createGain();
    output.gain.value = 0.22;
    output.connect(target);
    nodes.push(output);
    if (t.type === "sampler") {
      const a = assets.get(t.sampleId);
      if (!a) throw Error("Choose a sample for the Sampler track.");
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = a.buffer;
      src.playbackRate.value = 2 ** ((pitch - t.root) / 12);
      g.gain.setValueAtTime((velocity / 127) ** 2, when);
      g.gain.setTargetAtTime(0, when + duration, 0.04 * t.release);
      src.connect(g);
      g.connect(output);
      src.start(when);
      src.stop(when + duration + 0.2 * t.release);
      nodes.push(src, g);
      return nodes;
    }
    let preset = t.type === "drums" ? window.DAWPresets.drums[C.clamp(pitch, 35, 81) - 35]?.p : window.DAWPresets.instruments[t.program]?.p;
    if (!preset) return nodes;
    if (economy) preset = preset.slice(0, 1);
    const oscillators = [], gains = [], frequencies = [], f = 440 * 2 ** ((pitch - 69) / 12), drum = t.type === "drums", kit = t.kit || "standard", tune = drum ? ({ deep: 0.8, tight: 1.2, brush: 1.06, lofi: 0.9 }[kit] || 1) * 2 ** (C.clamp(+t.transpose || 0, -48, 48) / 12) : 1;
    for (let i = 0; i < preset.length; i++) {
      const p = preset[i], g = ctx.createGain();
      let destination = output, scale = (velocity / 127) ** 2, frequency = f * p.t + p.f;
      if (p.g > 10 && gains[p.g - 11]) {
        destination = gains[p.g - 11].gain;
        frequency = frequencies[p.g - 11] * p.t + p.f;
        scale = 1;
      } else if (p.g > 0 && oscillators[p.g - 1]) {
        destination = oscillators[p.g - 1].frequency || oscillators[p.g - 1].playbackRate;
        frequency = frequencies[p.g - 1] * p.t + p.f;
        scale = oscillators[p.g - 1].frequency ? frequencies[p.g - 1] : frequencies[p.g - 1] / 440;
      }
      frequency = Math.max(0.01, frequency * tune);
      let o;
      if (p.w[0] === "n") {
        o = ctx.createBufferSource();
        o.buffer = noise(ctx, p.w);
        o.loop = true;
        o.playbackRate.value = frequency / 440;
        if (p.p !== 1) o.playbackRate.setTargetAtTime(frequency / 440 * p.p, when, Math.max(1e-3, p.q));
      } else {
        o = ctx.createOscillator();
        if (t.wave && !drum && !p.g) o.setPeriodicWave(customWave(ctx, t.wave));
        else if (p.w[0] === "w") {
          let waves = waveCache.get(ctx);
          if (!waves) {
            waves = {};
            waveCache.set(ctx, waves);
          }
          if (!waves[p.w]) {
            const real = new Float32Array(32), imag = new Float32Array(32);
            for (let k = 1; k < 32; k++) imag[k] = Number(p.w[k] || 0) / 9;
            waves[p.w] = ctx.createPeriodicWave(real, imag);
          }
          o.setPeriodicWave(waves[p.w]);
        } else o.type = p.w;
        o.frequency.value = frequency;
        if (p.p !== 1) o.frequency.setTargetAtTime(frequency * p.p, when, Math.max(1e-3, p.q));
      }
      let peak = C.clamp(scale * p.v * 2 ** ((pitch - 60) / 12 * (p.k || 0)), 0, 500), attack = p.a + t.attack, decay = p.d * (kit === "deep" ? 1.6 : kit === "tight" ? 0.65 : 1), release = Math.max(0.01, p.r * t.release);
      if (p.g > 0 && p.g <= 10 && oscillators[p.g - 1]?.type !== "sine") peak = Math.min(peak, frequencies[p.g - 1] * (oscillators[p.g - 1]?.frequency ? 1 : 1 / 440) * 0.95);
      if (drum && kit === "brush") peak *= 0.6;
      const off = when + (drum ? Math.max(0.08, decay * 3.5) : Math.max(0.02, duration));
      g.gain.setValueAtTime(attack ? 0 : peak, when);
      if (attack) g.gain.linearRampToValueAtTime(peak * Math.min(1, (off - when) / attack), Math.min(off, when + attack));
      if (when + attack + p.h < off) g.gain.setTargetAtTime(peak * p.s, when + attack + p.h, Math.max(3e-3, decay));
      g.gain.setTargetAtTime(0, off, release);
      o.connect(g);
      g.connect(destination);
      o.start(when);
      o.stop(off + Math.min(4, release * 6) + 0.05);
      oscillators.push(o);
      gains.push(g);
      frequencies.push(frequency);
      nodes.push(o, g);
    }
    return nodes;
  }
  function automate(param, points, base, from, to, when, sec) {
    const a = [...points || []].sort((a2, b) => a2.beat - b.beat);
    let value = base;
    for (let i = 0; i < a.length; i++) {
      if (a[i].beat <= from) value = a[i].value;
      if (a[i].beat > from) {
        const prev = a[i - 1];
        if (prev && prev.beat < from) value = prev.value + (a[i].value - prev.value) * (from - prev.beat) / (a[i].beat - prev.beat);
        break;
      }
    }
    param.setValueAtTime(value, when);
    for (const p of a) if (p.beat > from && p.beat <= to) param.linearRampToValueAtTime(p.value, when + (p.beat - from) * sec);
  }
  async function graph(ctx, p, assets, from, to, destination, when = ctx.currentTime || 0, options = {}) {
    assertPlugins(p);
    const nodes = [], sources = [], tracks = /* @__PURE__ */ new Map(), plugins = [];
    try {
      let schedule = function(e) {
        const t = p.tracks.find((t2) => t2.id === e.trackId), out = tracks.get(t.id);
        if (out.instrument) {
          const ch = t.type === "drums" ? 9 : 0;
          out.instrument.audioNode.scheduleEvents({ type: "wam-midi", time: when + (e.start - from) * sec, data: { bytes: [144 | ch, e.pitch, e.velocity] } }, { type: "wam-midi", time: when + (e.start - from + e.duration) * sec, data: { bytes: [128 | ch, e.pitch, 0] } });
        } else {
          const g = ctx.createGain();
          g.gain.value = e.gain;
          g.connect(out.input);
          const n = voice(ctx, g, t, e.pitch, e.velocity, when + (e.start - from) * sec, e.duration * sec, assets, options.economy);
          sources.push(...n.filter((n2) => typeof n2.stop === "function"));
          nodes.push(g, ...n);
        }
      }, pump = function(until) {
        while (cursor < ev.length && ev[cursor].start <= until) schedule(ev[cursor++]);
        through = Math.max(through, until);
      }, refresh = function() {
        ev = C.events(p, from, to);
        cursor = ev.findIndex((e) => e.start > through);
        if (cursor < 0) cursor = ev.length;
      };
      const sec = 60 / p.tempo, master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
      master.gain.value = p.master;
      // Gain staging keeps big arrangements out of the limiter: every extra pair of tracks lowers the bus a little.
      const soloed = p.tracks.some((t) => t.solo), audible = p.tracks.filter((t) => !t.muted && (!soloed || t.solo)).length;
      const trim = ctx.createGain(), pre = ctx.createGain(), softClip = ctx.createWaveShaper();
      trim.gain.value = 1 / Math.sqrt(Math.max(1, audible / 4));
      limiter.threshold.value = -3;
      limiter.knee.value = 6;
      limiter.ratio.value = 20;
      limiter.attack.value = 1e-3;
      limiter.release.value = 0.12;
      pre.gain.value = 0.25;
      softClip.curve = softClipCurve();
      softClip.oversample = "2x";
      master.connect(trim);
      trim.connect(limiter);
      limiter.connect(pre);
      pre.connect(softClip);
      const meter = ctx.createAnalyser();
      meter.fftSize = 256;
      softClip.connect(meter);
      meter.connect(destination);
      nodes.push(master, trim, limiter, pre, softClip, meter);
      const buses=window.DAWMixer?.createGraph(ctx,p,master,nodes)||new Map();
      const solo = p.tracks.some((t) => t.solo);
      for (const t of p.tracks) {
        const input = ctx.createGain(), gain = ctx.createGain(), pan = ctx.createStereoPanner(), f = t.fx;
        input.gain.value = t.muted || solo && !t.solo ? 0 : 1;
        let tail = input;
        const add = (node) => {
          tail.connect(node);
          tail = node;
          nodes.push(node);
        };
        const clean = await window.AudioCleanup?.create(ctx, t.cleanup);
        if (clean) add(clean);
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = C.clamp(f.highpass, 20, ctx.sampleRate * 0.49);
        add(hp);
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        automate(lp.frequency, t.automation.lowpass.map((p2) => ({ ...p2, value: Math.min(p2.value, ctx.sampleRate * 0.49) })), Math.min(f.lowpass, ctx.sampleRate * 0.49), from, to, when, sec);
        add(lp);
        for (const [type, hz, v] of [["lowshelf", 180, f.low], ["peaking", 1e3, f.mid], ["highshelf", 4500, f.high]]) {
          const eq = ctx.createBiquadFilter();
          eq.type = type;
          eq.frequency.value = hz;
          eq.gain.value = C.clamp(v, -24, 24);
          eq.Q.value = 0.7;
          add(eq);
        }
        if (f.drive > 0) {
          const d = ctx.createWaveShaper(), a = new Float32Array(2048), k = f.drive * 80;
          for (let i = 0; i < a.length; i++) {
            const x = i * 2 / (a.length - 1) - 1;
            a[i] = (1 + k) * x / (1 + k * Math.abs(x));
          }
          d.curve = a;
          add(d);
        }
        if (f.compress > 0) {
          const d = ctx.createDynamicsCompressor();
          d.threshold.value = -6 - f.compress * 36;
          d.ratio.value = 2 + f.compress * 10;
          add(d);
        }
        let instrument = null;
        for (const slot of t.plugins.filter((s) => !s.bypass)) {
          const instance = await plugin(ctx, slot);
          plugins.push({ trackId: t.id, slotId: slot.id, instance });
          if (slot.type === "instrument") {
            instrument = instance;
            instance.audioNode.connect(input);
          } else add(instance.audioNode);
        }
        if (f.chorus > 0) {
          const delay = ctx.createDelay(0.1), wet = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain(), sum = ctx.createGain();
          delay.delayTime.value = 0.018;
          wet.gain.value = f.chorus * 0.4;
          lfo.frequency.value = 0.8;
          depth.gain.value = 6e-3;
          tail.connect(sum);
          tail.connect(delay);
          delay.connect(wet);
          wet.connect(sum);
          lfo.connect(depth);
          depth.connect(delay.delayTime);
          lfo.start(when);
          lfo.stop(when + (to - from) * sec + 5);
          nodes.push(delay, wet, lfo, depth, sum);
          tail = sum;
        }
        if (f.delay > 0) {
          const d = ctx.createDelay(4), feedback = ctx.createGain(), wet = ctx.createGain(), sum = ctx.createGain();
          d.delayTime.value = sec * 0.75;
          feedback.gain.value = C.clamp(f.feedback, 0, 0.8);
          wet.gain.value = f.delay;
          tail.connect(sum);
          tail.connect(d);
          d.connect(feedback);
          feedback.connect(d);
          d.connect(wet);
          wet.connect(sum);
          nodes.push(d, feedback, wet, sum);
          tail = sum;
        }
        if (f.reverb > 0) {
          const conv = ctx.createConvolver(), wet = ctx.createGain(), sum = ctx.createGain(), b = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const a = b.getChannelData(ch);
            let seed = 1234 + ch;
            for (let i = 0; i < a.length; i++) {
              seed = Math.imul(seed, 1664525) + 1013904223 | 0;
              a[i] = ((seed >>> 0) / 2147483648 - 1) * (1 - i / a.length) ** 3;
            }
          }
          conv.buffer = b;
          wet.gain.value = f.reverb;
          tail.connect(sum);
          tail.connect(conv);
          conv.connect(wet);
          wet.connect(sum);
          nodes.push(conv, wet, sum);
          tail = sum;
        }
        automate(gain.gain, t.automation.gain, t.gain, from, to, when, sec);
        automate(pan.pan, t.automation.pan, t.pan, from, to, when, sec);
        tail.connect(gain);
        gain.connect(pan);
        pan.connect(buses.get(t.bus)?.input||master);
        for(const [id,amount]of Object.entries(t.sends||{})){const bus=buses.get(id);if(!bus||!amount)continue;const send=ctx.createGain();send.gain.value=amount;pan.connect(send);send.connect(bus.input);nodes.push(send)}
        nodes.push(input, gain, pan);
        tracks.set(t.id, { input, gain, pan, lp, instrument });
        for (const c of p.clips.filter((c2) => c2.trackId === t.id && c2.type === "audio")) {
          const begin = Math.max(from, c.start), end = Math.min(to, c.start + c.length), asset = assets.get(c.assetId);
          if (!asset) throw Error("An audio clip needs its embedded source.");
          if (end <= begin) continue;
          const src = ctx.createBufferSource(), g = ctx.createGain();
          src.buffer = asset.buffer;
          const d = (end - begin) * sec, values = new Float32Array(128);
          for (let i = 0; i < values.length; i++) {
            const beat = begin - c.start + (end - begin) * i / (values.length - 1);
            values[i] = c.gain * (c.fadeIn ? C.clamp(beat / c.fadeIn, 0, 1) : 1) * (c.fadeOut ? C.clamp((c.length - beat) / c.fadeOut, 0, 1) : 1);
          }
          g.gain.setValueCurveAtTime(values, when + (begin - from) * sec, Math.max(1e-3, d));
          src.connect(g);
          g.connect(input);
          src.start(when + (begin - from) * sec, c.offset + (begin - c.start) * sec, Math.min(d, Math.max(1e-3, asset.buffer.duration - c.offset - (begin - c.start) * sec)));
          sources.push(src);
          nodes.push(g);
        }
      }
      let ev = C.events(p, from, to), through = from - 1e-8;
      let cursor = 0;
      return { master, meter, tracks, plugins, pump, refresh, sources, noteOff(trackId, pitch) {
        const t = p.tracks.find((t2) => t2.id === trackId), out = tracks.get(trackId);
        if (out?.instrument) out.instrument.audioNode.scheduleEvents({ type: "wam-midi", time: ctx.currentTime, data: { bytes: [128 | (t.type === "drums" ? 9 : 0), t.type === "drums" ? pitch : C.clamp(pitch + (t.transpose || 0), 0, 127), 0] } });
      }, note(trackId, pitch, velocity, length = 0.35) {
        const t = p.tracks.find((t2) => t2.id === trackId), out = tracks.get(trackId);
        if (!out || t.type === "audio") return [];
        pitch = t.type === "drums" ? pitch : C.clamp(pitch + (t.transpose || 0), 0, 127);
        if (out.instrument) {
          const ch = t.type === "drums" ? 9 : 0;
          out.instrument.audioNode.scheduleEvents({ type: "wam-midi", time: ctx.currentTime, data: { bytes: [144 | ch, pitch, velocity] } }, { type: "wam-midi", time: ctx.currentTime + length, data: { bytes: [128 | ch, pitch, 0] } });
          return [];
        }
        const n = voice(ctx, out.input, t, pitch, velocity, ctx.currentTime + 5e-3, length, assets, options.economy);
        sources.push(...n.filter((n2) => typeof n2.stop === "function"));
        nodes.push(...n);
        return n;
      }, dispose() {
        for (const n of sources) try {
          n.stop();
        } catch {
        }
        for (const n of nodes) try {
          n.disconnect();
        } catch {
        }
        for (const p2 of plugins) try {
          p2.instance.audioNode.destroy?.();
          p2.instance.destroy?.();
        } catch {
        }
      } };
    } catch (error) {
      for (const n of sources) try {
        n.stop();
      } catch {
      }
      for (const n of nodes) try {
        n.disconnect();
      } catch {
      }
      for (const p2 of plugins) try {
        p2.instance.audioNode.destroy?.();
        p2.instance.destroy?.();
      } catch {
      }
      throw error;
    }
  }
  window.DAWEngine = { graph, voice, trust, hash, plugin, assertPlugins };
})();

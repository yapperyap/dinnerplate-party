(() => {
  "use strict";
  const MAXG = 1000;
  const id = () => crypto.randomUUID?.() || "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function track(type = "instrument", name) {
    return { id: id(), name: name || { instrument: "Piano", drums: "Drum kit", audio: "Audio", sampler: "Sampler" }[type], type, program: 0, kit: "standard", gain: 0.8, pan: 0, muted: false, solo: false, color: type === "drums" ? "#fd971f" : type === "audio" ? "#66d9ef" : "#ae81ff", attack: 0, release: 1, transpose: 0, sampleId: null, root: 60, fx: { highpass: 20, lowpass: 2e4, low: 0, mid: 0, high: 0, drive: 0, compress: 0, delay: 0, feedback: 0.3, reverb: 0, chorus: 0 }, automation: { gain: [], pan: [], lowpass: [] }, plugins: [] };
  }
  function clip(t, start = 0, length = 4) {
    return { id: id(), name: t.type === "drums" ? "Beat pattern" : "Piano pattern", type: "midi", trackId: t.id, start, length, notes: [], gain: 1, offset: 0, fadeIn: 0, fadeOut: 0 };
  }
  function blank() {
    const piano = track(), drums = track("drums");
    return { format: "dinnerplate-daw", version: 1, name: "Untitled song", tempo: 120, meter: 4, bars: 8, swing: 0, master: 0.8, loop: false, loopStart: 0, loopEnd: 16, tracks: [piano, drums], clips: [clip(piano), clip(drums)] };
  }
  function validate(p) {
    if (p?.format !== "dinnerplate-daw" || p.version !== 1 || typeof p.name !== "string" || p.name.length > 150 || !Number.isFinite(p.tempo) || p.tempo < 30 || p.tempo > 300 || ![3, 4, 5, 6, 7].includes(p.meter) || !Number.isInteger(p.bars) || p.bars < 1 || p.bars > 128 || !Number.isFinite(p.master) || p.master < 0 || p.master > MAXG || !Number.isFinite(p.swing) || p.swing < 0 || p.swing > 0.7 || !Array.isArray(p.tracks) || p.tracks.length > 32 || !Array.isArray(p.clips) || p.clips.length > 1e3) throw Error("Invalid DAW project.");
    window.DAWMixer?.validate(p);
    const ids = /* @__PURE__ */ new Set(), tracks = /* @__PURE__ */ new Map();
    let notes = 0, pluginBytes = 0;
    for (const t of p.tracks) {
      if (ids.has(t.id) || typeof t.id !== "string" || typeof t.name !== "string" || t.name.length > 150 || !["instrument", "drums", "audio", "sampler"].includes(t.type) || !Number.isInteger(t.program) || t.program < 0 || t.program > 133 || !Number.isFinite(t.gain) || t.gain < 0 || t.gain > MAXG || !Number.isFinite(t.pan) || Math.abs(t.pan) > 1 || !Number.isFinite(t.attack) || t.attack < 0 || t.attack > 5 || !Number.isFinite(t.release) || t.release < 0.1 || t.release > 4 || !Number.isFinite(t.transpose) || Math.abs(t.transpose) > 48 || !Number.isFinite(t.root) || t.root < 0 || t.root > 127) throw Error("Invalid track.");
      ids.add(t.id);
      tracks.set(t.id, t);
      if (!["standard", "deep", "tight", "brush", "lofi"].includes(t.kit) || !t.fx || Object.entries({ highpass: [20, 2e4], lowpass: [20, 2e4], low: [-24, 24], mid: [-24, 24], high: [-24, 24], drive: [0, 1], compress: [0, 1], delay: [0, 1], feedback: [0, 0.8], reverb: [0, 1], chorus: [0, 1] }).some(([k, [lo, hi]]) => !Number.isFinite(t.fx[k]) || t.fx[k] < lo || t.fx[k] > hi)) throw Error("Invalid effects or kit.");
      if(t.sidechain!==undefined&&(!t.sidechain||typeof t.sidechain.sourceId!=="string"||t.sidechain.sourceId===t.id||Object.entries({threshold:[-60,0],ratio:[1,20],attack:[.001,1],release:[.01,2],mix:[0,1]}).some(([k,[lo,hi]])=>!Number.isFinite(t.sidechain[k])||t.sidechain[k]<lo||t.sidechain[k]>hi)))throw Error("Invalid sidechain compressor.");
      if(t.recordArmed!==undefined&&typeof t.recordArmed!=="boolean")throw Error("Invalid recording arm.");
      if (t.envelope!==undefined && (!t.envelope || typeof t.envelope.enabled!=="boolean" || Object.entries({attack:[0,5],decay:[0,5],sustain:[0,1],release:[.001,4]}).some(([k,[lo,hi]])=>!Number.isFinite(t.envelope[k])||t.envelope[k]<lo||t.envelope[k]>hi))) throw Error("Invalid envelope.");
      for (const [key,[lo,hi]] of Object.entries({lowHz:[20,20000],midHz:[20,20000],highHz:[20,20000],midQ:[.1,20],compThreshold:[-100,0],compRatio:[1,20],compAttack:[.001,1],compRelease:[.01,1]})) if(t.fx[key]!==undefined&&(!Number.isFinite(t.fx[key])||t.fx[key]<lo||t.fx[key]>hi))throw Error("Invalid advanced effect parameter.");
      if (!t.automation || !["gain", "pan", "lowpass"].every((k) => Array.isArray(t.automation[k]))) throw Error("Invalid automation.");
      if (t.wave !== void 0 && (!t.wave || !Array.isArray(t.wave.points) || t.wave.points.length < 2 || t.wave.points.length > 256 || t.wave.points.some((q) => !q || !Number.isFinite(q.x) || q.x < 0 || q.x >= 1 || !Number.isFinite(q.y) || q.y < -1 || q.y > 1) || t.wave.smooth !== void 0 && typeof t.wave.smooth !== "boolean")) throw Error("Invalid custom waveform.");
      for (const [k, a] of Object.entries(t.automation || {})) {
        if (!["gain", "pan", "lowpass", "highpass", "low", "mid", "high"].includes(k) || !Array.isArray(a) || a.length > 2e3 || a.some((v) => !Number.isFinite(v.beat) || v.beat < 0 || v.beat > 4096 || !Number.isFinite(v.value) || v.value < { gain: 0, pan: -1, lowpass: 20, highpass:20,low:-24,mid:-24,high:-24 }[k] || v.value > { gain: MAXG, pan: 1, lowpass: 2e4, highpass:2e4,low:24,mid:24,high:24 }[k])) throw Error("Invalid automation.");
      }
      if (!Array.isArray(t.plugins) || t.plugins.length > 4 || t.plugins.filter((s) => s.type === "instrument").length > 1 || t.plugins.some((x) => typeof x.source !== "string" || x.source.length > 2e6 || typeof x.name !== "string" || !["effect", "instrument"].includes(x.type))) throw Error("Invalid plugin data.");
      pluginBytes += t.plugins.reduce((n, s) => n + s.source.length, 0);
      if (pluginBytes > 16e6) throw Error("Project plugin code exceeds 16 MB.");
    }
    for(const t of p.tracks)if(t.sidechain?.sourceId&&!tracks.has(t.sidechain.sourceId))throw Error("Sidechain source track is missing.");
    for (const c of p.clips) {
      if (ids.has(c.id) || typeof c.id !== "string" || !tracks.has(c.trackId) || !["midi", "audio"].includes(c.type) || !Number.isFinite(c.start) || c.start < 0 || !Number.isFinite(c.length) || c.length <= 0 || c.start + c.length > 4096 || !Number.isFinite(c.gain) || c.gain < 0 || c.gain > MAXG || typeof c.name !== "string" || c.name.length > 150) throw Error("Invalid clip.");
      ids.add(c.id);
      if (c.type === "midi") {
        if(c.repeat!==undefined&&typeof c.repeat!=='boolean'||c.manualLength!==undefined&&typeof c.manualLength!=='boolean'||c.repeatPeriod!==undefined&&(!Number.isFinite(c.repeatPeriod)||c.repeatPeriod<.0625||c.repeatPeriod>4096))throw Error('Invalid repeat settings.');
        if(c.loopBar!==undefined&&(!Number.isInteger(c.loopBar)||c.loopBar<0||c.loopBar*p.meter>=4096))throw Error('Invalid loop bar.');
        if(c.beatColumns!==undefined&&(!Number.isInteger(c.beatColumns)||c.beatColumns<1||c.beatColumns>128))throw Error('Invalid beat columns.');
        if (c.editorView !== void 0 && !["beat", "piano"].includes(c.editorView)) throw Error("Invalid pattern editor.");
        if (c.beatRows !== void 0 && (!Array.isArray(c.beatRows) || c.beatRows.length > 128 || c.beatRows.some((p2) => !Number.isInteger(p2) || p2 < 0 || p2 > 127))) throw Error("Invalid beat maker rows.");
        if (c.editorLength !== void 0 && (!Number.isFinite(c.editorLength) || c.editorLength < 0.25 || c.editorLength > 4096)) throw Error("Invalid editor span.");
        if (!Array.isArray(c.notes) || c.notes.length > 4096) throw Error("Too many notes in a pattern.");
        for (const n of c.notes) {
          if (!Number.isInteger(n.pitch) || n.pitch < 0 || n.pitch > 127 || !Number.isFinite(n.start) || n.start < 0 || n.start > 4096 || !Number.isFinite(n.duration) || n.duration <= 0 || n.duration > 4096 || !Number.isFinite(n.velocity) || n.velocity < 1 || n.velocity > 127) throw Error("Invalid piano-roll note.");
        }
        notes += c.notes.length;
        if(c.repeat){const end=Math.max(.0625,...c.notes.map(n=>n.start+n.duration+(Math.round(n.start*4)%2?p.swing*.25:0))),period=c.repeatPeriod||end;if(c.loopBar===undefined&&period+1e-6<end)throw Error('Repeat length must include all notes.');if(Math.ceil(c.length/period)*(c.loopBar===undefined?c.notes:c.notes.filter(n=>n.start>=c.loopBar*p.meter&&n.start<(c.loopBar+1)*p.meter)).length>200000)throw Error('Repeated pattern exceeds 200,000 events.');}
      } else if (typeof c.assetId !== "string" || !Number.isFinite(c.offset) || c.offset < 0 || !Number.isFinite(c.fadeIn) || c.fadeIn < 0 || !Number.isFinite(c.fadeOut) || c.fadeOut < 0) throw Error("Invalid audio clip.");
    }
    if (notes > 2e4) throw Error("A song supports up to 20,000 MIDI notes.");
    if (!Number.isFinite(p.loopStart) || !Number.isFinite(p.loopEnd) || p.loopStart < 0 || p.loopEnd <= p.loopStart || p.loopEnd > 4096) throw Error("Invalid loop range.");
    return p;
  }
  const end = (p) => Math.max(p.bars * p.meter, ...p.clips.map((c) => c.start + c.length)), snap = (n, step) => step ? Math.round(n / step) * step : n;
  function wav(buffer, bits = 24) {
    const channels = Math.min(2, buffer.numberOfChannels), bytes = bits / 8, frames = buffer.length, out = new ArrayBuffer(44 + frames * channels * bytes), v = new DataView(out), str = (at2, s) => {
      for (let i = 0; i < s.length; i++) v.setUint8(at2 + i, s.charCodeAt(i));
    };
    str(0, "RIFF");
    v.setUint32(4, out.byteLength - 8, true);
    str(8, "WAVEfmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, bits === 32 ? 3 : 1, true);
    v.setUint16(22, channels, true);
    v.setUint32(24, buffer.sampleRate, true);
    v.setUint32(28, buffer.sampleRate * channels * bytes, true);
    v.setUint16(32, channels * bytes, true);
    v.setUint16(34, bits, true);
    str(36, "data");
    v.setUint32(40, out.byteLength - 44, true);
    let at = 44;
    const planes = Array.from({ length: channels }, (_, i) => buffer.getChannelData(i));
    for (let i = 0; i < frames; i++) for (let ch = 0; ch < channels; ch++) {
      const f = bits === 32 ? planes[ch][i] : clamp(planes[ch][i], -1, 1);
      if (bits === 32) v.setFloat32(at, f, true);
      else if (bits === 24) {
        let n = Math.round(f * (f < 0 ? 8388608 : 8388607));
        v.setUint8(at, n & 255);
        v.setUint8(at + 1, n >> 8 & 255);
        v.setUint8(at + 2, n >> 16 & 255);
      } else v.setInt16(at, Math.round(f * (f < 0 ? 32768 : 32767)), true);
      at += bytes;
    }
    return out;
  }
  function clipEvents(p,c,from=0,to=c.start+c.length){
    const barLoop=c.repeat&&c.loopBar!==undefined, offset=barLoop?c.loopBar*p.meter:0, notes=barLoop?c.notes.filter(n=>n.start>=offset&&n.start<offset+p.meter):c.notes;
    const out=[],period=barLoop?p.meter:c.repeat?(c.repeatPeriod||Math.max(.0625,...c.notes.map(n=>n.start+n.duration+(Math.round(n.start*4)%2?p.swing*.25:0)))):c.length;
    if(!Number.isFinite(period)||period<=0)throw Error('Invalid repeat length.');
    const first=c.repeat?Math.max(0,Math.floor((from-c.start)/period)-1):0,last=c.repeat?Math.ceil(Math.min(c.length,to-c.start)/period):1;
    if((last-first)*notes.length>200000)throw Error('Repeated pattern exceeds 200,000 events.');
    for(let cycle=first;cycle<last;cycle++)for(const n of notes){const start=c.start+cycle*period+n.start-offset+(Math.round(n.start*4)%2?p.swing*.25:0),stop=Math.min(c.start+c.length,barLoop?c.start+(cycle+1)*period:Infinity,start+n.duration);if(stop>Math.max(start,from)&&start<to)out.push({...n,start:Math.max(start,from),duration:Math.min(stop,to)-Math.max(start,from)});}
    return out;
  }
  function events(p,from=0,to=end(p)){
    const out=[],solo=p.tracks.some(t=>t.solo);
    for(const c of p.clips){const t=p.tracks.find(t=>t.id===c.trackId);if(!t||t.muted||solo&&!t.solo||c.type!=='midi')continue;for(const n of clipEvents(p,c,from,to))out.push({...n,trackId:t.id,clipId:c.id,pitch:t.type==='drums'?n.pitch:clamp(n.pitch+t.transpose,0,127),gain:c.gain});}
    return out.sort((a,b)=>a.start-b.start);
  }
  function midi(p) {
    const tpq = 480, vl = (n) => {
      n = Math.max(0, Math.round(n));
      const a = [n & 127];
      while (n >>= 7) a.unshift(n & 127 | 128);
      return a;
    }, be = (n, count) => Array.from({ length: count }, (_, i) => n >> (count - 1 - i) * 8 & 255), str = (s) => Array.from(s, (c) => c.charCodeAt(0)), chunk = (name, data) => [...str(name), ...be(data.length, 4), ...data], all = [];
    const tempo = Math.round(6e7 / p.tempo);
    all.push(chunk("MTrk", [0, 255, 81, 3, ...be(tempo, 3), 0, 255, 88, 4, p.meter, 2, 24, 8, 0, 255, 47, 0]));
    p.tracks.filter((t) => t.type !== "audio").forEach((t, i) => {
      const ch = t.type === "drums" ? 9 : i % 15 >= 9 ? i % 15 + 1 : i % 15, ev = [{ tick: 0, data: [192 | ch, t.program < 128 ? t.program : 38] }];
      for (const c of p.clips.filter((c2) => c2.trackId === t.id && c2.type === "midi")) for (const n of clipEvents(p,c)) {
        const start = n.start;
        if (start >= c.start + c.length) continue;
        ev.push({ tick: Math.round(start * tpq), data: [144 | ch, clamp(n.pitch + (t.type === "drums" ? 0 : t.transpose), 0, 127), Math.round(n.velocity)] }, { tick: Math.round(Math.min(c.start + c.length, start + n.duration) * tpq), data: [128 | ch, clamp(n.pitch + (t.type === "drums" ? 0 : t.transpose), 0, 127), 0] });
      }
      ev.sort((a, b) => a.tick - b.tick || (a.data[0] & 240) - (b.data[0] & 240));
      let last = 0, bytes = [];
      for (const e of ev) {
        bytes.push(...vl(e.tick - last), ...e.data);
        last = e.tick;
      }
      bytes.push(0, 255, 47, 0);
      all.push(chunk("MTrk", bytes));
    });
    return new Uint8Array([...str("MThd"), ...be(6, 4), ...be(1, 2), ...be(all.length, 2), ...be(tpq, 2), ...all.flat()]);
  }
  function parseMidi(buffer) {
    const a = new Uint8Array(buffer), v = new DataView(buffer), text = (at, n) => String.fromCharCode(...a.slice(at, at + n));
    if (a.length < 14 || text(0, 4) !== "MThd") throw Error("Choose a Standard MIDI file.");
    const division = v.getUint16(12);
    if (division & 32768 || !division) throw Error("SMPTE MIDI timebases are not supported.");
    let pos = 8 + v.getUint32(4), tempo = 120, meter = 4, tempoSeen = false;
    const channels = /* @__PURE__ */ new Map();
    while (pos + 8 <= a.length) {
      const len = v.getUint32(pos + 4), stop = pos + 8 + len;
      if (stop > a.length) throw Error("Truncated MIDI file.");
      if (text(pos, 4) !== "MTrk") {
        pos = stop;
        continue;
      }
      pos += 8;
      let tick = 0, running = 0, pending = /* @__PURE__ */ new Map();
      const vl = () => {
        let n = 0, b, count = 0;
        do {
          if (pos >= stop || count++ > 4) throw Error("Invalid MIDI event.");
          b = a[pos++];
          n = n * 128 + (b & 127);
        } while (b & 128);
        return n;
      };
      while (pos < stop) {
        tick += vl();
        let status = a[pos];
        if (status & 128) {
          pos++;
          if (status < 240) running = status;
        } else status = running;
        if (!status) throw Error("Invalid MIDI running status.");
        if (status === 255) {
          const type = a[pos++], n = vl();
          if (type === 81 && !tempoSeen && n === 3) {
            tempo = clamp(Math.round(6e7 / (a[pos] << 16 | a[pos + 1] << 8 | a[pos + 2])), 30, 300);
            tempoSeen = true;
          }
          if (type === 88) meter = [3, 4, 5, 6, 7].includes(a[pos]) ? a[pos] : 4;
          pos += n;
          if (type === 47) break;
          continue;
        }
        if (status === 240 || status === 247) {
          const n = vl();
          pos += n;
          continue;
        }
        const cmd = status & 240, ch = status & 15, key = a[pos++], value = cmd === 192 || cmd === 208 ? 0 : a[pos++];
        if (!channels.has(ch)) channels.set(ch, { program: 0, notes: [] });
        const out = channels.get(ch);
        if (cmd === 192) out.program = key;
        if (cmd === 144 && value) pending.set(ch + ":" + key, { start: tick, pitch: key, velocity: value });
        else if (cmd === 128 || cmd === 144) {
          const k = ch + ":" + key, n = pending.get(k);
          if (n) {
            out.notes.push({ id: id(), pitch: n.pitch, start: n.start / division, duration: Math.max(0.0625, (tick - n.start) / division), velocity: n.velocity });
            pending.delete(k);
          }
        }
      }
      pos = stop;
    }
    const p = blank();
    p.tracks = [];
    p.clips = [];
    p.tempo = tempo;
    p.meter = meter;
    for (const [ch, data] of channels) {
      if (!data.notes.length) continue;
      const t = track(ch === 9 ? "drums" : "instrument", "MIDI " + (ch + 1));
      t.program = data.program;
      p.tracks.push(t);
      const c = clip(t, 0, Math.max(meter, ...data.notes.map((n) => n.start + n.duration)));
      c.notes = data.notes;
      p.clips.push(c);
    }
    p.bars = clamp(Math.ceil(Math.max(4, ...p.clips.map((c) => c.length)) / meter), 1, 128);
    return validate(p);
  }
  /* Custom waveforms: one cycle described by draggable points, rendered to samples and harmonics. */
  const WAVE_SHAPES = {
    sine: () => ({ points: Array.from({ length: 16 }, (_, i) => ({ x: i / 16, y: +Math.sin(2 * Math.PI * i / 16).toFixed(4) })), smooth: true }),
    triangle: () => ({ points: [{ x: 0, y: 0 }, { x: 0.25, y: 1 }, { x: 0.75, y: -1 }], smooth: false }),
    sawtooth: () => ({ points: [{ x: 0, y: -1 }, { x: 0.99, y: 1 }], smooth: false }),
    square: () => ({ points: [{ x: 0, y: 1 }, { x: 0.49, y: 1 }, { x: 0.5, y: -1 }, { x: 0.99, y: -1 }], smooth: false }),
    pulse: () => ({ points: [{ x: 0, y: 1 }, { x: 0.24, y: 1 }, { x: 0.25, y: -1 }, { x: 0.99, y: -1 }], smooth: false })
  };
  function waveSamples(w, n = 1024) {
    const P = [...w.points].sort((a, b) => a.x - b.x), m = P.length, out = new Float32Array(n), smooth = w.smooth !== false, ext = [];
    for (let k = -2; k < m + 2; k++) {
      const q = P[(k % m + m) % m];
      ext.push({ x: q.x + Math.floor(k / m), y: q.y });
    }
    let s = 1;
    for (let i = 0; i < n; i++) {
      const x = i / n;
      while (s < m + 1 && ext[s + 1].x <= x) s++;
      const a = ext[s], b = ext[s + 1], h = b.x - a.x;
      let y = a.y;
      if (h > 1e-9) {
        const t = (x - a.x) / h;
        if (smooth) {
          const p = ext[s - 1], q = ext[s + 2];
          const m0 = (b.y - p.y) / Math.max(1e-9, b.x - p.x), m1 = (q.y - a.y) / Math.max(1e-9, q.x - a.x), t2 = t * t, t3 = t2 * t;
          y = (2 * t3 - 3 * t2 + 1) * a.y + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * b.y + (t3 - t2) * h * m1;
        } else y = a.y + (b.y - a.y) * t;
      }
      out[i] = clamp(y, -1, 1);
    }
    return out;
  }
  function waveHarmonics(w, count = 48) {
    const n = 2048, s = waveSamples(w, n), real = new Float32Array(count + 1), imag = new Float32Array(count + 1);
    for (let k = 1; k <= count; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) {
        const a = 2 * Math.PI * k * i / n;
        re += s[i] * Math.cos(a);
        im += s[i] * Math.sin(a);
      }
      real[k] = re * 2 / n;
      imag[k] = im * 2 / n;
    }
    return { real, imag };
  }
  function defaultWave(t) {
    const pre = window.DAWPresets?.instruments?.[t.program]?.p || [];
    const osc = pre.find((o) => !o.g && o.w && o.w[0] !== "n") || pre.find((o) => o.w && o.w[0] !== "n");
    const name = osc?.w || "sine";
    if (WAVE_SHAPES[name]) return WAVE_SHAPES[name]();
    if (name === "sawtooth" || name === "square" || name === "triangle") return WAVE_SHAPES[name]();
    if (name[0] === "w") {
      const count = 32, raw = Array.from({ length: count }, (_, i) => {
        let y = 0;
        for (let k = 1; k < 32; k++) y += Number(name[k] || 0) / 9 * Math.sin(2 * Math.PI * k * i / count);
        return y;
      });
      const peak = Math.max(1e-6, ...raw.map(Math.abs));
      return { points: raw.map((y, i) => ({ x: i / count, y: +(y / peak).toFixed(4) })), smooth: true };
    }
    return WAVE_SHAPES.sine();
  }
  // BS.1770-style K-weighted integrated loudness for mono/stereo PCM. The
  // 400 ms blocks, 75% overlap, absolute gate and relative gate use the
  // published algorithm. True peak is a 4× cubic interpolation estimate,
  // not a certified broadcast true-peak meter.
  function kWeightCoefficients(rate){
    const k1=Math.tan(Math.PI*1681.974450955533/rate),q1=.7071752369554196,g=3.999843853973347,vh=10**(g/20),vb=vh**.4996667741545416;
    const a1=1+k1/q1+k1*k1;
    const shelf={b0:(vh+vb*k1/q1+k1*k1)/a1,b1:2*(k1*k1-vh)/a1,b2:(vh-vb*k1/q1+k1*k1)/a1,a1:2*(k1*k1-1)/a1,a2:(1-k1/q1+k1*k1)/a1};
    const k2=Math.tan(Math.PI*38.13547087602444/rate),q2=.5003270373238773,a2=1+k2/q2+k2*k2;
    const highpass={b0:1,b1:-2,b2:1,a1:2*(k2*k2-1)/a2,a2:(1-k2/q2+k2*k2)/a2};
    return [shelf,highpass];
  }
  function integratedLoudness(blocks,gainDb=0){
    const gainEnergy=10**(gainDb/10),lu=e=>e>0?-0.691+10*Math.log10(e*gainEnergy):-Infinity,mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
    const absolute=blocks.filter(e=>lu(e)>-70),relative=lu(mean(absolute))-10,gated=absolute.filter(e=>lu(e)>relative);
    return lu(mean(gated));
  }
  async function loudness(buffer,onProgress=()=>{}){
    const rate=buffer.sampleRate,frames=buffer.length,channels=Math.min(2,buffer.numberOfChannels),blockStep=Math.round(rate*.1);
    if(!Number.isFinite(rate)||rate<8000||!Number.isInteger(frames)||frames<1||channels<1)throw Error("Invalid audio buffer for loudness measurement.");
    const [f,g]=kWeightCoefficients(rate),energies=new Float64Array(Math.floor(frames/blockStep));
    let samplePeak=0,estimatedTruePeak=0,sumSq=0;
    for(let ch=0;ch<channels;ch++){
      const x=buffer.getChannelData(ch);let s1=0,s2=0,h1=0,h2=0,power=0,block=0;
      for(let i=0;i<frames;i++){
        const v=x[i];if(!Number.isFinite(v))throw Error("Audio contains invalid samples.");
        const y=f.b0*v+s1;s1=f.b1*v-f.a1*y+s2;s2=f.b2*v-f.a2*y;
        const z=g.b0*y+h1;h1=g.b1*y-g.a1*z+h2;h2=g.b2*y-g.a2*z;
        power+=z*z;sumSq+=v*v;samplePeak=Math.max(samplePeak,Math.abs(v));estimatedTruePeak=Math.max(estimatedTruePeak,Math.abs(v));
        // Four fractional positions using a local cubic polynomial; PCM
        // sample peak is always included. Estimate, not a compliance guarantee.
        if(i+1<frames){const a=x[Math.max(0,i-1)],b=v,c=x[i+1],d=x[Math.min(frames-1,i+2)],m=.5*(c-a),n=.5*(d-b);
          // Hermite's interpolation overshoot bound lets quiet intervals skip work.
          if(Math.max(Math.abs(b),Math.abs(c))+.25*(Math.abs(m)+Math.abs(n))>estimatedTruePeak)for(let j=1;j<4;j++){const t=j*.25,t2=t*t,t3=t2*t;const p=(2*t3-3*t2+1)*b+(t3-2*t2+t)*m+(-2*t3+3*t2)*c+(t3-t2)*n;estimatedTruePeak=Math.max(estimatedTruePeak,Math.abs(p))}
        }
        if((i+1)%blockStep===0){energies[block++]+=power/blockStep;power=0}
        if(i&&i%262144===0){onProgress((ch*frames+i)/(channels*frames));await new Promise(resolve=>setTimeout(resolve,0))}
      }
    }
    const blocks=[];for(let i=3;i<energies.length;i++)blocks.push((energies[i]+energies[i-1]+energies[i-2]+energies[i-3])*.25);
    const db=x=>x>0?20*Math.log10(x):-Infinity;
    onProgress(1);return {lufs:integratedLoudness(blocks),samplePeak:db(samplePeak),truePeakEstimate:db(estimatedTruePeak),rms:db(Math.sqrt(sumSq/(frames*channels))),duration:frames/rate,blocks:blocks.length,blockEnergies:blocks};
  }
  function normalizationGain(report,target=-14,ceiling=-1){
    if(!Number.isFinite(report.lufs)||!Number.isFinite(report.truePeakEstimate))return{gain:1,db:0,limited:false,available:false};
    if(!Number.isFinite(target)||target< -36||target> -5||!Number.isFinite(ceiling)||ceiling>0||ceiling< -12)throw Error("Invalid loudness target or peak ceiling.");
    let requested=target-report.lufs;
    // Raising the signal can bring additional windows through the absolute
    // gate. Re-evaluate the same energy blocks at the proposed gain until
    // the integrated target converges, without filtering audio a second time.
    if(report.blockEnergies?.length)for(let i=0;i<12;i++){const predicted=integratedLoudness(report.blockEnergies,requested),error=target-predicted;if(!Number.isFinite(error)||Math.abs(error)<.01)break;requested+=error}
    // The interpolation estimate isn't a certified true peak: keep an extra
    // 0.2 dB safety margin. Explicitly guarantee sample PCM cannot clip.
    const peakGain=Math.min(ceiling-.2-report.truePeakEstimate, -0.1-report.samplePeak);
    const db=Math.min(requested,peakGain);
    return{gain:10**(db/20),db,limited:peakGain<requested,available:true,integrated:report.blockEnergies?.length?integratedLoudness(report.blockEnergies,db):report.lufs+db};
  }
  window.DAWCore = { MAXG, WAVE_SHAPES, waveSamples, waveHarmonics, defaultWave, id, clamp, track, clip, blank, validate, end, snap, wav, clipEvents, events, midi, parseMidi, loudness, normalizationGain, kWeightCoefficients };
})();

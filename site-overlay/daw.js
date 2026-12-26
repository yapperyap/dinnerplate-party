(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), C = window.DAWCore, P = window.TimelinePlacement, E = window.DAWEngine, clone = (x) => structuredClone(x), assets = /* @__PURE__ */ new Map(), wavePeaks = /* @__PURE__ */ new WeakMap(), undo = [], redo = [], selection = /* @__PURE__ */ new Set(), noteSelection = /* @__PURE__ */ new Set();
  let project = C.blank(), trackId = project.tracks[1].id, clipId = project.clips[1].id, beat = 0, px = 36, view = "beat", octave = 4, library = null, context = null, graph = null, liveGraph = null, playing = false, startBeat = 0, startTime = 0, stopBeat = 0, pumpTimer, frame = 0, lastStep = -1, playToken = 0, busy = false, recorder = null, mic = null, monitor = null, recordChunks = [], recordAt = 0, recordTrack = null, recordPending = false, finishingRecording = false, recordTicket = 0, clipboard = null, noteClipboard = null, drag = null, commands = [], commandIndex = 0, revision = 0, restartTimer, midiAccess = null, presetFilter = "", lastMetronome = -1;
  let inputMeterSource=null,inputMeterAnalyser=null,inputMeterFrame=0,punchRecordingEnd=null,recordingDurationLimit=null;
  let previewClipId = null, preparingClipId = null, songBeat = 0, transportScope = "song", pianoPx = 60;
  let loopNext = null, pianoRuler = null, pianoRulerTrack = null, lastRulerStep = null, resumeAfterRuler = false, instSearch = null, keyboardKind = null;
  const retiring = new Set();
  let trackHeightZoom=100, beatHeightZoom=100, pianoHeightZoom=100, verticalFrame=0;
  const pianoRowHeight=()=>Math.max(8,(mobile()?22:18)*pianoHeightZoom/100);
  const trackHeight=()=>Math.max(mobile()?88:70,(mobile()?100:88)*trackHeightZoom/100);
  const MAXG = C.MAXG || 1000, RULER_H = 38;
  let beatStepZoom = 100;
  // Slider travel 0-1000 maps to 0-1000%: the first 60% of the track covers 0-100% so ordinary mixing stays precise.
  const volFromSlider = (v) => { v = C.clamp(+v || 0, 0, 1000); return v <= 600 ? v / 6 : 100 * Math.pow(10, (v - 600) / 400); };
  const sliderFromVol = (p) => { p = Math.max(0, +p || 0); return Math.round(p <= 100 ? p * 6 : C.clamp(600 + 400 * Math.log10(p / 100), 600, 1000)); };
  const contentLength=c=>!c?.notes?.length?0:Math.max(.0625,...c.notes.map(n=>n.start+n.duration+(Math.round(n.start*4)%2?project.swing*.25:0)));
  const previewLength=c=>c?.type==='midi'?Math.min(4096-c.start,c.length):(c?.length||.0625);
  const clipCursors = new Map();
  let pianoScrollClip = null;
  const editorSpan = c => Math.min(4096-(c?.start||0), Math.max(project.meter, c?.editorLength || 16, c?.length || 0, Math.ceil((c?.type==="midi"?contentLength(c):c?.length||0)/project.meter)*project.meter));
  function fitPatterns(p) {
    for (const c of p.clips) if (c.type === "midi") {
      c.editorLength = Math.max(c.editorLength || 16, p.meter);
      const end=!c.notes.length?4:Math.max(.0625,...c.notes.map(n=>n.start+n.duration+(Math.round(n.start*4)%2?p.swing*.25:0)));
      if(c.repeat){
        if(c.loopBar===undefined)c.loopBar=0;
        c.repeatPeriod=p.meter;
      } else if(!c.manualLength)c.length=Math.max(c.length,end);
      c.editorLength=Math.max(c.editorLength,Math.ceil(c.length/p.meter)*p.meter);
      c.beatColumns??=16;
      c.beatRows=beatPitches(c,p.tracks.find(t=>t.id===c.trackId));
    }
  }
  function clearLaneOverlaps(p){
    for(const t of p.tracks){let end=0;for(const c of p.clips.filter(c=>c.trackId===t.id).sort((a,b)=>a.start-b.start)){c.start=Math.max(c.start,end);end=c.start+c.length;if(end>4096)throw Error('Not enough space after this pattern. Move the following clips to another track.');}}
  }
  const keysHeld = /* @__PURE__ */ new Map(), captured = /* @__PURE__ */ new Map(), kits = [["standard", "Standard acoustic"], ["deep", "Deep electronic"], ["tight", "Tight electronic"], ["brush", "Soft brush"], ["lofi", "Lo-fi kit"]], drumRows = [[36, "Kick"], [38, "Snare"], [42, "Closed hat"], [46, "Open hat"], [39, "Clap"], [45, "Low tom"], [49, "Crash"], [51, "Ride"]], effectSpecs = [["highpass", "High-pass (Hz)", 20, 2e4, 1], ["lowpass", "Low-pass (Hz)", 20, 2e4, 1], ["low", "Low EQ (dB)", -24, 24, 0.1], ["mid", "Mid EQ (dB)", -24, 24, 0.1], ["high", "High EQ (dB)", -24, 24, 0.1], ["drive", "Distortion", 0, 1, 0.01], ["compress", "Compression", 0, 1, 0.01], ["chorus", "Chorus", 0, 1, 0.01], ["delay", "Delay wet", 0, 1, 0.01], ["feedback", "Delay feedback", 0, 0.8, 0.01], ["reverb", "Reverb wet", 0, 1, 0.01]];
  const track = () => project.tracks.find((t) => t.id === trackId), clip = () => project.clips.find((c) => c.id === clipId), currentBeat = () => playing ? C.clamp(startBeat + (context.currentTime - startTime) * project.tempo / 60, 0, 4096) : beat, mobile = () => window.innerWidth <= 900, headWidth = () => window.innerWidth <= 480 ? 120 : mobile() ? 135 : 170, gridStep = (e) => window.KitSnap?.enabled($("dawSnap").checked, e) ?? $("dawSnap").checked !== !!e?.altKey ? +$("dawGrid").value : 0;
  function status(s, error = false) {
    const output=$("dawStatus");
    if(window.KitEditorNotice)window.KitEditorNotice.report(output,s,error);
    else output.textContent=s;
  }
  function safe(fn) {
    return async (...args) => {
      if (busy || finishingRecording) return;
      try {
        return await fn(...args);
      } catch (e) {
        status(e.message, true);
      }
    };
  }
  function on(id, fn) {
    $(id).onclick = safe(fn);
  }
  async function ctx() {
    if (!context) context = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    return context;
  }
  let drawerReturnFocus=null;
  function setPanel(name="",restoreFocus=false) {
    const previous=document.body.dataset.panel;
    if(name&&!previous&&mobile())drawerReturnFocus=document.activeElement;
    document.body.dataset.panel=name;
    $("dawShade").hidden=!name;
    $("dawMobileSounds").setAttribute("aria-expanded",String(name==="instruments"));
    if(name==="projects"||name==="instruments")$("dawDrawerTitle").textContent=name==="projects"?"Projects":"Instruments";
    if(name&&mobile())$(name==="inspector"?"dawCloseInspector":"dawCloseLibrary").focus();
    if(!name&&previous){
      if(restoreFocus)drawerReturnFocus?.focus();
      drawerReturnFocus=null;
    }
  }
  function panel(name) {
    setPanel(document.body.dataset.panel===name?"":name,true);
  }
  let mobileScreen="arrange", mobileMove=false, mobileKeys=false, mobilePianoScroll=false;
  function showMobileScreen(name,redraw=true) {
    if(!mobile())return;
    mobileScreen=name;
    document.body.dataset.dawScreen=name;
    $("dawMobileArrangeView").setAttribute("aria-pressed",String(name==="arrange"));
    $("dawMobilePatternView").setAttribute("aria-pressed",String(name==="pattern"));
    setPanel();
    if(name==="pattern"&&redraw)renderPattern();
  }
  function syncMobileMove() {
    document.body.dataset.dawMove=String(mobileMove);
    $("dawMobileMove").setAttribute("aria-pressed",String(mobileMove));
    $("dawMobileArrange").textContent=mobileMove?"Move on":"More";
    $("dawMobileArrange").setAttribute("aria-label",mobileMove?"Arrangement options · Move clips on":"Arrangement options");
  }
  function touchScroll(event) {
    return mobile()&&event.pointerType==="touch"&&!mobileMove&&$("dawBoxSelect").getAttribute("aria-pressed")!=="true";
  }
  function disposeLive() {
    liveGraph?.dispose();
    liveGraph = null;
  }
  function touch() {
    revision++;
    library?.changed();
  }
  function edit(fn, rebuild = false) {
    if (recorder || recordPending) throw Error("Stop recording before editing the arrangement.");
    const before = clone(project);
    try {
      for(const c of project.clips)if(c.type==='midi')c.beatRows=beatPitches(c,project.tracks.find(t=>t.id===c.trackId));
      fn();
      // A manual trim stays trimmed until notes are added or extended beyond its old content.
      for(const c of project.clips)if(c.type==='midi'&&!c.repeat){const old=before.clips.find(v=>v.id===c.id);if(old){const previous=new Map(old.notes.map(n=>[n.id,n]));for(const n of c.notes){const was=previous.get(n.id);if(!was||n.start+n.duration>was.start+was.duration+1e-6)c.length=Math.max(c.length,n.start+n.duration+(Math.round(n.start*4)%2?project.swing*.25:0));}}}
      for(const t of project.tracks)if(t.sidechain?.sourceId&&!project.tracks.some(k=>k.id===t.sidechain.sourceId))t.sidechain.sourceId="";
      fitPatterns(project);
      clearLaneOverlaps(project);
      C.validate(project);
      P.assertClear(project.clips,"length");
    } catch (e) {
      project = before;
      render();
      throw e;
    }
    undo.push(before);
    if (undo.length > 40) undo.shift();
    redo.length = 0;
    touch();
    render();
    if (playing) {
      if (rebuild || previewClipId) {
        clearTimeout(restartTimer);
        restartTimer = setTimeout(() => safe(restart)(), 100);
      } else { graph?.refresh?.(); loopNext?.refresh?.(); }
    } else disposeLive();
  }
  async function restart() {
    if (!playing) return;
    const at = currentBeat(), scope = previewClipId;
    pause();
    if (!scope) beat = at;
    await play(scope, at);
  }
  function history(forward = false) {
    if (recorder) return;
    pause();
    const a = forward ? redo : undo, b = forward ? undo : redo;
    if (!a.length) return;
    b.push(clone(project));
    project = a.pop();syncRecordingOptions();
    trackId = project.tracks.some((t) => t.id === trackId) ? trackId : project.tracks[0]?.id;
    clipId = project.clips.some((c) => c.id === clipId) ? clipId : project.clips[0]?.id;
    selection.clear();
    noteSelection.clear();
    touch();
    render();
  }
  function chooseClip(id, extend = false) {
    const c = project.clips.find((c2) => c2.id === id);
    if (!c) return;
    if ((previewClipId && previewClipId !== id) || (preparingClipId && preparingClipId !== id)) pause();
    if (!extend) selection.clear();
    if (extend && selection.has(id)) selection.delete(id);
    else selection.add(id);
    clipId = id;
    trackId = c.trackId;
    pasteAnchor = null;
    noteSelection.clear();
    view=c.type === "audio" ? "piano" : c.editorView || track()?.editorView || (track()?.type==="drums"?"beat":"piano");
    render();
    if (c.type === "audio") view = "piano";
    renderPattern();
  }
  function durationLabel() {
    const actual = currentBeat(), active = project.clips.find(c => c.id === previewClipId), n = active ? songBeat : actual;
    const selected = clip(), local = active ? C.clamp(actual-active.start,0,previewLength(active)) : Math.min(clipCursors.get(selected?.id)||0, selected?previewLength(selected):0);
    $("dawPatternTime").textContent = local.toFixed(2) + " / " + (selected?previewLength(selected):0).toFixed(2) + " beats";
    $("dawPatternSeek").max = selected?previewLength(selected):.0625;
    $("dawPatternSeek").value = local;
    const cursor = $("dawPianoPlayhead");
    const displayLocal=selected?.repeat?(selected.loopBar||0)*project.meter+local%project.meter:local;
    if (cursor) cursor.style.left = 56 + displayLocal * pianoPx + "px";
    const bar = Math.floor(n / project.meter) + 1, b = Math.floor(n % project.meter) + 1, tick = Math.floor(n % 1 * 100);
    $("dawTime").textContent = bar + "." + b + "." + String(tick).padStart(2, "0");
    $("dawPlayhead").style.left = headWidth() + n * px + "px";
    if (view === "beat") {
      const songLocal=selected?actual-selected.start:-1;
      const relative = active ? displayLocal : playing&&songLocal>=0&&songLocal<selected?.length ? selected.repeat?(selected.loopBar||0)*project.meter+songLocal%project.meter:songLocal : -1;
      if (playing && selected && relative >= 0 && !selected.repeat && relative < previewLength(selected)) {
        const barIndex = Math.floor(relative/project.meter);
        if (+$("dawBeatBar").value !== barIndex) {
          $("dawBeatBar").value = barIndex;
          renderPattern();
        }
      }
      const shownBar = +$("dawBeatBar").value || 0;
      const step = playing && relative >= 0 && relative < (selected?.repeat?editorSpan(selected):selected?previewLength(selected):0) && Math.floor(relative/project.meter) === shownBar ? Math.floor((relative-shownBar*project.meter)/(project.meter/(selected?.beatColumns||16))) : -1;
      if (step !== lastStep) {
        lastStep = step;
        for (const b of $("dawBeatMaker").querySelectorAll("[data-step]")) b.classList.toggle("playing", +b.dataset.step === step);
      }
    }
    const songLocalNow = selected ? actual - selected.start : -1;
    syncRulerCursor(selected, active ? displayLocal : playing ? (selected && songLocalNow >= 0 && songLocalNow < selected.length ? (selected.repeat ? (selected.loopBar || 0) * project.meter + songLocalNow % project.meter : songLocalNow) : -1) : selected ? displayLocal : -1);
  }

  function waveform(c) {
    const a = assets.get(c.assetId);
    if (!a) return document.createTextNode("Source missing");
    const buffer = a.buffer;
    let peaks = wavePeaks.get(buffer);
    if (!peaks) {
      peaks = new Float32Array(2048);
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i));
      for (let i = 0; i < 2048; i++) {
        const start = Math.floor(i * buffer.length / 2048), end = Math.floor((i + 1) * buffer.length / 2048), step = Math.max(1, Math.floor((end - start) / 128));
        for (let j = start; j < end; j += step) for (const channel of channels) peaks[i] = Math.max(peaks[i], Math.abs(channel[j]));
      }
      wavePeaks.set(buffer, peaks);
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 128 27");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-label", "Audio waveform");
    let d = "";
    for (let i = 0; i < 128; i++) {
      const at = c.offset + c.length * 60 / project.tempo * (i + 0.5) / 128, index = Math.floor(at / buffer.duration * 2048), height = index < 2048 ? Math.min(13, peaks[Math.max(0, index)] * 13) : 0;
      d += "M" + i + " " + (13.5 - height) + "v" + height * 2;
    }
    path.setAttribute("d", d);
    path.setAttribute("stroke", "var(--cyan)");
    path.setAttribute("stroke-width", "1");
    svg.append(path);
    return svg;
  }
  function cloneTrack(id){const source=project.tracks.find(t=>t.id===id);if(!source)throw Error('Select a track first.');edit(()=>{if(project.tracks.length>=32)throw Error('This song supports up to 32 tracks.');const copy={...clone(source),id:C.id(),name:(source.name+' copy').slice(0,150)};copy.plugins=copy.plugins.map(p=>({...p,id:C.id()}));project.tracks.splice(project.tracks.indexOf(source)+1,0,copy);trackId=copy.id;selection.clear();for(const c of project.clips.filter(c=>c.trackId===id)){const next={...clone(c),id:C.id(),trackId:copy.id};if(next.notes)next.notes=next.notes.map(n=>({...n,id:C.id()}));project.clips.push(next);selection.add(next.id);clipId=next.id}noteSelection.clear()},true);status('Track cloned with its clips, instrument, automation and effects.');}
  function deleteTrack(id){if(!project.tracks.some(t=>t.id===id))return;edit(()=>{project.tracks=project.tracks.filter(t=>t.id!==id);project.clips=project.clips.filter(c=>c.trackId!==id);trackId=project.tracks[0]?.id;clipId=project.clips.find(c=>c.trackId===trackId)?.id||null;selection.clear();noteSelection.clear()},true);status('Track deleted. Undo restores the track and its clips.');}
  function renderTracks() { return keepView(renderTracksNow); }
  function renderTracksNow() {
    const width = Math.max(16, C.end(project)) * px;
    $("dawArrangement").style.setProperty("--beat", px + "px");
    $("dawArrangement").style.setProperty("--bar", px * project.meter + "px");
    $("dawRuler").style.width = headWidth() + width + "px";
    $("dawRuler").replaceChildren();
    const fixed = document.createElement("span");
    fixed.className = "ruler-label";
    fixed.textContent = mobile() ? "Bars" : "Arrangement";
    const ruler = document.createElement("div");
    ruler.className = "ruler-beats";
    ruler.style.width = width + "px";
    for (let i = 0; i <= Math.ceil(C.end(project) / project.meter); i++) {
      const s = document.createElement("span");
      const position = i * project.meter * px;
      if (position > width) break;
      s.style.left = position + "px";
      if (width - position < 24) s.classList.add("ruler-end");
      s.textContent = i + 1;
      ruler.append(s);
    }
    ruler.onclick = safe((e) => {
      const r = ruler.getBoundingClientRect(), scale = r.width / (width || 1), at = C.snap((e.clientX - r.left) / scale / px, gridStep(e));
      const was = playing && !previewClipId;
      pause();
      beat = C.clamp(at, 0, C.end(project));
      durationLabel();
      if (was) play();
    });
    buildLoopUI(ruler, fixed, width);
    $("dawRuler").append(fixed, ruler);
    $("dawTracks").replaceChildren();
    for (const t of project.tracks) {
      const row = document.createElement("div");
      row.className = "daw-track";
      row.style.width = headWidth() + width + "px";
      const head = document.createElement("div");
      head.className = "track-head" + (t.id === trackId ? " active" : "");
      const name = document.createElement("button");
      name.className = "track-name";
      name.textContent = (t.type === "drums" ? "\u25A6 " : t.type === "audio" ? "\u224B " : "\u266B ") + t.name;
      if (t.transpose) name.textContent += " (" + (t.transpose > 0 ? "+" : "−") + Math.abs(t.transpose) + ")";
      name.title = "Select track · use the pencil button to rename";
      name.ondblclick = safe(() => {
        const value=prompt('Instrument track name',t.name);
        if(value!==null)edit(()=>{t.name=value.trim().slice(0,150)||'Track';t.customName=true});
      });
      name.oncontextmenu=e=>{e.preventDefault();name.ondblclick();};
      name.onclick = () => {
        trackId = t.id;
        clipId = project.clips.find((c) => c.trackId === t.id)?.id || null;
        selection.clear();
        noteSelection.clear();
        if (clipId) selection.add(clipId);
        view=clip()?.editorView || track()?.editorView || (track()?.type==="drums"?"beat":"piano");
        render();
        if (mobile()) panel("inspector");
      };
      const buttons = document.createElement("div");
      buttons.className = "track-buttons";
      for (const [label, key] of [["M", "muted"], ["S", "solo"]]) {
        const b = document.createElement("button");
        b.textContent = mobile()?(key==="muted"?"Mute":"Solo"):label;
        b.title = key === "muted" ? "Mute " + t.name : "Solo " + t.name;
        b.setAttribute("aria-label", b.title);
        b.setAttribute("aria-pressed", String(!!t[key]));
        b.onclick = safe(() => edit(() => {
          t[key] = !t[key];
        }, true));
        buttons.append(b);
      }
      const volume=document.createElement('label');volume.className='track-volume-control';const label=document.createElement('span');label.textContent='Volume';const vol=document.createElement('input');Object.assign(vol,{type:'range',min:0,max:1000,step:1,value:sliderFromVol(t.gain*100)});vol.dataset.focusKey='vol-range-'+t.id;vol.title='0-1000% · the first 60% of the slider covers 0-100%';vol.setAttribute('aria-label',t.name+' volume');const value=document.createElement('input');Object.assign(value,{type:'number',min:0,step:1,value:Math.round(t.gain*100)});value.dataset.focusKey='vol-num-'+t.id;value.setAttribute('aria-label',t.name+' volume percent');let gainBefore=null;
      vol.oninput=()=>{if(recorder||busy)return;gainBefore??=t.gain;t.gain=C.clamp(volFromSlider(vol.value)/100,0,MAXG);value.value=Math.round(t.gain*100);if(trackId===t.id)$('dawGain').value=value.value;const live=playing?graph:liveGraph,node=live?.tracks.get(t.id)?.gain;if(node){node.gain.cancelScheduledValues?.(context.currentTime);node.gain.setValueAtTime?.(t.gain,context.currentTime)}};
      vol.onchange=safe(()=>{if(gainBefore===null)return;const next=t.gain;t.gain=gainBefore;gainBefore=null;edit(()=>{t.gain=next},true)});value.onchange=safe(()=>edit(()=>{t.gain=C.clamp((+value.value||0)/100,0,MAXG)},true));volume.append(label,vol,value);buttons.append(volume);
      for(const [action,label] of [['clone','Clone'],['delete','Delete']]){const b=document.createElement('button');b.textContent=label;b.dataset.trackAction=action;b.setAttribute('aria-label',label+' '+t.name+' track');b.onclick=safe(()=>action==='clone'?cloneTrack(t.id):deleteTrack(t.id));buttons.append(b)}
      const titleLine=document.createElement('div');titleLine.className='track-title';
      const rename=document.createElement('button');rename.textContent='✎';rename.setAttribute('aria-label','Rename '+t.name+' track');rename.onclick=name.ondblclick;
      titleLine.append(name,rename);head.append(titleLine, buttons);
      const lane = document.createElement("div");
      lane.className = "track-lane";
      lane.style.width = width + "px";
      lane.dataset.trackId = t.id;
      lane.ondblclick = safe((e) => {
        if (e.target !== lane || t.type === "audio") return;
        const r = lane.getBoundingClientRect(), at = Math.max(0, C.snap((e.clientX - r.left) / (r.width / width) / px, gridStep(e)));
        addPattern(t, at);
      });
      for (const c of project.clips.filter((c2) => c2.trackId === t.id)) {
        const b = document.createElement("div");
        b.className = "daw-clip" + (selection.has(c.id) ? " selected" : "");
        b.tabIndex = 0;
        b.setAttribute("role", "button");
        b.setAttribute("aria-label", c.name + " at beat " + c.start);
        b.dataset.clipId = c.id;
        b.style.left = c.start * px + "px";
        b.style.width = Math.max(2, c.length * px) + "px";
        b.style.padding = c.length * px < 24 ? "6px 0" : "6px";
        b.style.setProperty("--clip-color", t.color);
        const label = document.createElement("small");
        label.textContent = c.name+(c.repeat?" ∞":"");
        const mini = document.createElement("div");
        mini.className = "mini-notes";
        if (c.type === "midi") for (const n of C.clipEvents(project,c).slice(0, 200)) {
          const dot = document.createElement("i");
          dot.style.left = 100 * (n.start-c.start) / c.length + "%";
          dot.style.width = Math.max(1, 100 * n.duration / c.length) + "%";
          dot.style.top = (127 - n.pitch) % 24 + "px";
          mini.append(dot);
        }
        else {
          mini.append(waveform(c));
        }
        const edge = document.createElement("span");
        edge.className = "clip-edge";
        edge.title = "Resize clip";
        if(c.type === "midi") b.title="Drag the right edge to resize. Enable Loop to repeat the selected bar; other bars stay saved.";
        b.append(label, mini, edge);
        if (c.type === "midi" && c.length > project.meter + 1e-6) {
          const compact = project.meter * px < 30;
          for (let k = 1; k * project.meter < c.length - 1e-6; k++) {
            const mark = document.createElement("i");
            mark.className = "clip-bar-mark" + (compact ? " compact" : "");
            mark.style.left = k * project.meter * px + "px";
            mark.dataset.bar = k + 1;
            mark.setAttribute("aria-hidden", "true");
            b.append(mark);
          }
        }
        let tapToSelect=false;
        b.addEventListener("pointerdown", e=>{
          tapToSelect=touchScroll(e);
          if(!tapToSelect)beginClipDrag(e,c,lane);
        });
        b.onclick=()=>{if(tapToSelect){tapToSelect=false;chooseClip(c.id)}};
        b.ondblclick=()=>{if(mobile())showMobileScreen("pattern")};
        b.onkeydown = (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            chooseClip(c.id, e.shiftKey);
          }
        };
        lane.append(b);
      }
      row.append(head, lane);
      $("dawTracks").append(row);
    }
    verticalStyles();
    durationLabel();
  }
  function beginClipDrag(e, c, lane) {
    if (e.button !== 0 || recorder || busy) return;
    e.preventDefault();
    const extend = e.shiftKey;
    if (!selection.has(c.id) || extend) {
      chooseClip(c.id, extend);
      if (!selection.has(c.id)) return;
    }
    lane = document.querySelector('[data-track-id="' + c.trackId + '"]');
    const edge = !!e.target.closest(".clip-edge"), r = lane.getBoundingClientRect(), scale = r.width / parseFloat(lane.style.width), ghost = document.createElement("div");
    ghost.className = "daw-clip clip-ghost";
    ghost.style.left = c.start * px + "px";
    ghost.style.width = c.length * px + "px";
    ghost.textContent = c.name;
    lane.append(ghost);
    const chosen=project.clips.filter(c=>selection.has(c.id)).sort((a,b)=>(a.id===c.id?-1:b.id===c.id?1:0)),ghosts=[ghost];
    if(!edge)for(const other of chosen.filter(v=>v.id!==c.id)){const g=document.createElement('div');g.className='daw-clip clip-ghost';g.textContent=other.name;document.querySelector('[data-track-id="'+other.trackId+'"]')?.append(g);ghosts.push(g)}
    drag = { chosen:clone(chosen),ghosts,proposal:clone(chosen),kind: "clip", id: e.pointerId, x: e.clientX, y: e.clientY, clipId: c.id, edge, scale, delta: 0, target: c.trackId, ghost, lane, start: c.start, length: c.length, moved: false };
    $("dawArrangement").setPointerCapture?.(e.pointerId);
  }
  function noteDuration(note,wanted){const next=clip()?.notes.filter(n=>n.id!==note.id&&n.pitch===note.pitch&&n.start>note.start+1e-6).sort((a,b)=>a.start-b.start)[0];return Math.max(.001,Math.min(Math.max(.0625,wanted),next?next.start-note.start:4096-(clip()?.start||0)-note.start))}
  function beginNoteDrag(e, n) {
    if (e.button !== 0 || busy || recorder || mobile()&&mobilePianoScroll&&e.pointerType==="touch") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) {
      noteSelection.has(n.id) ? noteSelection.delete(n.id) : noteSelection.add(n.id);
      renderPattern();
      return;
    }
    if (!noteSelection.has(n.id)) {
      noteSelection.clear();
      noteSelection.add(n.id);
    }
    const r = $("dawPianoGrid").getBoundingClientRect(), scale = r.width / parseFloat($("dawPianoGrid").style.width);
    drag = { kind: "note", id: e.pointerId, x: e.clientX, y: e.clientY, scale, edge: e.target.closest(".note-edge") ? (e.target.closest(".note-edge-left") ? "left" : "right") : false, noteId: n.id, delta: 0, pitchDelta: 0, moved: false, dup: e.ctrlKey || e.metaKey };
    pasteAnchor = n.start;
    $("dawPianoRoll").setPointerCapture?.(e.pointerId);
  }
  function dragMove(e) {
    if (!drag || drag.id !== e.pointerId) return;
    e.preventDefault();
    const d = drag;
    d.moved ||= Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3;
    if (d.kind === "clip") {
      d.delta = C.snap((e.clientX - d.x) / d.scale / px, gridStep(e));
      const target = document.elementFromPoint?.(e.clientX, e.clientY)?.closest(".track-lane"), t = project.tracks.find((t2) => t2.id === target?.dataset.trackId), c = project.clips.find((c2) => c2.id === d.clipId);
      if (t && (c.type === "audio" ? t.type === "audio" : t.type !== "audio")) {
        d.target = t.id;
        if (target !== d.ghost.parentElement) target.append(d.ghost);
      }
      try{if(d.edge){const next=project.clips.filter(v=>v.id!==c.id&&v.trackId===c.trackId&&v.start>=c.start+c.length-1e-6).sort((a,b)=>a.start-b.start)[0];const max=Math.min(4096-c.start,next?next.start-c.start:4096,c.type==='audio'?(assets.get(c.assetId).buffer.duration-c.offset)*project.tempo/60:4096);d.proposal=[{...c,length:C.clamp(C.snap(d.length+d.delta,gridStep(e)),.0625,max),...(c.type==='midi'?{manualLength:true}:{})}]}
      else d.proposal=P.groupMove(project.clips,d.chosen,d.delta,d.target,'length',4096);
      d.proposal.forEach((v,i)=>{const g=d.ghosts[i];document.querySelector('[data-track-id="'+v.trackId+'"]')?.append(g);g.style.left=v.start*px+'px';g.style.width=v.length*px+'px';g.classList.remove('invalid')})}catch(e){d.proposal=null;d.ghosts.forEach(g=>g.classList.add('invalid'))}
    } else {
      d.delta = C.snap((e.clientX - d.x) / d.scale / pianoPx, gridStep(e));
      d.pitchDelta = d.edge ? 0 : Math.round(-(e.clientY - d.y) / d.scale / pianoRowHeight());
      const byId = new Map((clip()?.notes || []).map((n) => [n.id, n]));
      for (const node of $("dawPianoGrid").querySelectorAll(".piano-note:not(.note-dup-ghost)")) if (noteSelection.has(node.dataset.noteId)) {
        const n = byId.get(node.dataset.noteId);
        if (!n) continue;
        if (d.edge === "right") node.style.width = Math.max(5, Math.min(noteDuration(n, n.duration + d.delta), editorSpan(clip()) - n.start) * pianoPx) + "px";
        else if (d.edge === "left") { const s = leftEdgeStart(n, d.delta); node.style.left = 56 + s * pianoPx + "px"; node.style.width = Math.max(5, (n.start + n.duration - s) * pianoPx) + "px"; }
        else { let target = node; if (d.dup) { if (!node._dup) { node._dup = node.cloneNode(true); node._dup.classList.add("note-dup-ghost"); node.after(node._dup); } target = node._dup; } target.style.transform = "translate(" + d.delta * pianoPx + "px," + -d.pitchDelta * pianoRowHeight() + "px)"; }
      }
    }
  }
  function dragEnd(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    d.ghosts?.forEach(g=>g.remove());
    if (e.type !== "pointerup" || !d.moved) {
      renderPattern();
      return;
    }
    safe(() => edit(() => {
      if (d.kind === "clip") {
        if(!d.proposal)throw Error('No free space for that drop.');for(const value of d.proposal)Object.assign(project.clips.find(c=>c.id===value.id),value);trackId=project.clips.find(c=>c.id===d.clipId).trackId;
      } else {
        const chosen = clip()?.notes.filter((n) => noteSelection.has(n.id)) || [];
        if (d.edge === "right") chosen.forEach((n) => n.duration = noteDuration(n,n.duration+d.delta));
        else if (d.edge === "left") chosen.forEach((n) => { const s = leftEdgeStart(n, d.delta), end = n.start + n.duration; n.start = s; n.duration = Math.max(.001, end - s); });
        else {
          const min = Math.min(...chosen.map((n) => n.start)), delta = Math.max(-min, d.delta);
          if (d.dup) {
            const copies = chosen.map((n) => ({ ...clone(n), id: C.id(), start: n.start + delta, pitch: C.clamp(n.pitch + d.pitchDelta, 0, 127) })).filter((n) => !clip().notes.some((o) => o.pitch === n.pitch && Math.abs(o.start - n.start) < 1e-6));
            clip().notes.push(...copies);
            noteSelection.clear();
            for (const n of copies) noteSelection.add(n.id);
          } else chosen.forEach((n) => {
            n.start += delta;
            n.pitch = C.clamp(n.pitch + d.pitchDelta, 0, 127);
          });
        }
      }
    }))();
  }
  for (const el of [$("dawArrangement"), $("dawPianoRoll")]) {
    el.addEventListener("pointermove", dragMove);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(type, dragEnd);
  }
  function renderPattern() {
    const c = clip(), t = track();
    const beatHost=$('dawBeatMaker'), savedScroll={left:beatHost.scrollLeft,top:beatHost.scrollTop};
    if ((previewClipId || preparingClipId) && c?.id !== (previewClipId || preparingClipId)) pause();
    $("dawPatternPlay").disabled = !c;
    syncNoteControls(c);
    $("dawPatternStop").disabled = !c;
    $("dawPatternSeek").disabled = !c;
    $("dawMobilePianoScroll").hidden=view!=="piano"||c?.type!=="midi";
    $("dawBeatRows").hidden = view !== "beat" || c?.type !== "midi";
    $("dawBeatZoom").closest("label").hidden=view!=="beat";$("dawBeatWidth").closest("label").hidden=view!=="beat";$("dawBeatRestoreRows").hidden=view!=="beat";$("dawPianoHeight").closest("label").hidden=view!=="piano";$("dawPianoZoom").closest("label").hidden=view!=="piano";
    $('dawClipRepeat').disabled=c?.type!=='midi';$('dawClipRepeat').checked=!!c?.repeat;
    $('dawBeatColumns').disabled=c?.type!=='midi';$('dawBeatColumns').value=c?.beatColumns||16;
    $('dawLoopBarHint').textContent=c?.repeat?'Looping bar '+((c.loopBar||0)+1)+' · other bars saved; turn Loop off to switch bars':'';
    $('dawBeatBar').disabled=!!c?.repeat;
    $("dawPatternTitle").textContent = c?.name || "Choose or add a pattern";
    $("dawPatternLength").value = editorSpan(c);
    $("dawPatternLength").disabled = !c || c.type !== "midi";
    lastStep = -1;
    for (const b of document.querySelectorAll("[data-daw-view]")) b.setAttribute("aria-pressed", String(b.dataset.dawView === view));
    $("dawBeatMaker").hidden = view !== "beat";
    $("dawPianoRoll").hidden = view !== "piano";
    renderPianoRuler(c);
    const bar = c?.repeat ? c.loopBar||0 : +$("dawBeatBar").value || 0;
    $("dawBeatBar").replaceChildren();
    for (let i = 0; i < Math.max(1, Math.ceil(editorSpan(c) / project.meter)); i++) {
      const o = document.createElement("option");
      o.value = i;
      o.textContent = i + 1;
      $("dawBeatBar").append(o);
    }
    $("dawBeatBar").value = Math.min(bar, Math.max(0, $("dawBeatBar").options.length - 1));
    $("dawBeatMaker").style.overflowAnchor="none";
    refreshRowPicker(c,t);
    $("dawBeatMaker").replaceChildren();
    if (!c || c.type !== "midi") {
      $("dawBeatMaker").textContent = c ? "Audio clip selected \xB7 use Properties for trim, gain and fades." : "Select a MIDI pattern or add a track.";
      $("dawPianoGrid").replaceChildren();
      renderVelocityLane(c);return;
    }
    if (view === "beat") {
      const offset=(+$("dawBeatBar").value||0)*project.meter, stepSize=project.meter/(c.beatColumns||16), cells=new Map();
      for(const n of c.notes)if(n.start>=offset-1e-6 && n.start<offset+project.meter-1e-6){const key=n.pitch+":"+Math.floor((n.start-offset+1e-6)/stepSize);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(n);}
      $("dawBeatMaker").append(beatRulerRow(c,t,offset,stepSize,c.beatColumns||16));
      for(const pitch of beatPitches(c,t).slice().reverse()) {
        const label=t?.type === "drums" ? drumRows.find(r=>r[0]===pitch)?.[1] || (pitch>=35&&pitch<=81 ? window.DAWPresets.drums[pitch-35].name : pitchName(pitch)) : pitchName(pitch);
        const row=document.createElement("div");row.className="beat-row";row.dataset.pitch=pitch;row.oncontextmenu=e=>{if(e.defaultPrevented)return;e.preventDefault();openRowMenu(e.clientX,e.clientY,pitch)};
        const key=document.createElement("button");key.className="beat-label";key.textContent=label;key.title="Preview "+label+" with "+t.name+" · press and drag across rows to play · right-click for row options";key.dataset.pitch=pitch;key.onclick=e=>{if(e.detail===0)safe(()=>previewKey(pitch))()};key.oncontextmenu=e=>{e.preventDefault();openRowMenu(e.clientX,e.clientY,pitch)};row.append(key);
        const remove=document.createElement("button");remove.className="beat-row-remove";remove.textContent="×";remove.setAttribute("aria-label","Delete the "+label+" row");remove.title="Delete row";remove.onclick=safe(()=>deleteRow(pitch));remove.oncontextmenu=e=>{e.preventDefault();openRowMenu(e.clientX,e.clientY,pitch)};row.append(remove);
        for(let step=0;step<(c.beatColumns||16);step++) {
          const at=offset+step*stepSize;
          const cellNotes=cells.get(pitch+":"+step)||[], n=cellNotes[0], b=document.createElement("button");
          b.className="beat-step"+(n?" on":"")+(step%Math.max(1,1/stepSize)===0?" beat-accent":"");b.dataset.step=step;b.dataset.pitch=pitch;b.dataset.beat=at;if(n){b.dataset.noteIds=cellNotes.map(x=>x.id).join(",");if(cellNotes.some(x=>noteSelection.has(x.id)))b.classList.add("selected")}
          b.setAttribute("aria-label",label+", bar "+((+$("dawBeatBar").value||0)+1)+", step "+(step+1));b.setAttribute("aria-pressed",String(!!n));b.disabled=at>=editorSpan(c);
          b.title=n?cellNotes.map(n=>pitchName(pitch)+" · beat "+(n.start+1)+" · "+n.duration+" beats · velocity "+n.velocity).join("; "):"Add "+pitchName(pitch)+" at beat "+(at+1);
          b.onclick=safe(async(ev)=>{
            if(clickSuppressed())return;
            pasteAnchor=at;
            if(cellNotes.length&&(ev?.shiftKey||ev?.ctrlKey||ev?.metaKey)){const ids=cellNotes.map(x=>x.id),all=ids.every(id=>noteSelection.has(id));for(const id of ids)all?noteSelection.delete(id):noteSelection.add(id);refreshNoteUI();return}
            const adding=!cellNotes.length;
            edit(()=>{
              if(!adding) {const ids=new Set(cellNotes.map(n=>n.id));c.notes=c.notes.filter(n=>!ids.has(n.id));}
              else {const next=c.notes.filter(n=>n.pitch===pitch&&n.start>at).sort((a,b)=>a.start-b.start)[0];c.notes.push({id:C.id(),pitch,start:at,duration:Math.min(stepSize*.8,next?next.start-at:stepSize),velocity:C.clamp(+$("dawNoteVelocity").value||100,1,127)});}
            });
            if(adding)await previewKey(pitch,+$("dawNoteVelocity").value||100,stepSize*.8);
          });
          b.oncontextmenu=e=>{e.preventDefault();const ids=new Set(cellNotes.map(n=>n.id));if(ids.size)safe(()=>edit(()=>{c.notes=c.notes.filter(n=>!ids.has(n.id))}))();else openRowMenu(e.clientX,e.clientY,pitch);};row.append(b);
        }
        $("dawBeatMaker").append(row);
      }
    } else {
      if(mobile()&&mobileScreen!=="pattern"){pianoScrollClip=null;velocityHost.hidden=true;return}
      const host = $("dawPianoGrid"), roll = $("dawPianoRoll"), sameClip=pianoScrollClip===c.id, scroll = sameClip ? roll.scrollTop : 0, scrollX=roll.scrollLeft, rowHeight = pianoRowHeight();
      pianoScrollClip = c.id;
      host.replaceChildren();
      host.style.width = 56 + editorSpan(c) * pianoPx + "px";
      host.style.height = rowHeight * 128 + "px";
      host.style.setProperty("--piano-bar",project.meter*pianoPx+"px");
      host.style.setProperty("--note-grid", Math.max(0.0625, +$("dawGrid").value) * pianoPx + "px");
      for (let pitch = 127; pitch >= 0; pitch--) {
        const key = document.createElement("button");
        key.className = "piano-label" + ([1, 3, 6, 8, 10].includes(pitch % 12) ? " black" : "");
        key.textContent = t?.type === "drums" && pitch >= 35 && pitch <= 81 ? window.DAWPresets.drums[pitch - 35].name.slice(0, 8) : ["C", "C\u266F", "D", "D\u266F", "E", "F", "F\u266F", "G", "G\u266F", "A", "A\u266F", "B"][pitch % 12] + (Math.floor(pitch / 12) - 1);
        key.dataset.pitch = pitch;
        key.title = "Press and drag across keys to play · right-click for row options";
        key.onclick = (e) => { if (e.detail === 0) safe(() => previewKey(pitch))(); };
        key.oncontextmenu = (e) => { e.preventDefault(); openRowMenu(e.clientX, e.clientY, pitch); };
        host.append(key);
        const scale=$("dawScaleHighlight").value,root=+$("dawScaleRoot").value;
        if(scale!=="off"&&t?.type!=="drums"){
          const intervals=scale==="major"?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,10];
          if(intervals.includes((pitch-root+1200)%12)){const row=document.createElement("div");row.className="daw-scale-row";row.style.top=((127-pitch)*rowHeight)+"px";row.style.height=rowHeight+"px";host.append(row);key.classList.add("scale-note")}
        }
      }
      if($("dawGhostNotes").checked&&t?.type!=="drums"){
        let count=0;for(const other of project.clips){if(other.id===c.id||other.type!=="midi")continue;const ot=project.tracks.find(x=>x.id===other.trackId);if(!ot||ot.type==="drums"||ot.muted)continue;
          for(const n of C.clipEvents(project,other,c.start,c.start+editorSpan(c))){if(count++>=1500)break;const ghost=document.createElement("span");ghost.className="daw-note-ghost";ghost.style.left=56+(n.start-c.start)*pianoPx+"px";ghost.style.top=(127-C.clamp(n.pitch+ot.transpose-t.transpose,0,127))*rowHeight+1+"px";ghost.style.width=Math.max(4,n.duration*pianoPx)+"px";ghost.style.height=Math.max(4,rowHeight-2)+"px";host.append(ghost)}if(count>=1500)break;
        }
      }
      for (const n of c.notes) {
        if (n.start >= editorSpan(c)) continue;
        const b = document.createElement("button");
        b.className = "piano-note" + (noteSelection.has(n.id) ? " selected" : "");
        b.dataset.noteId = n.id;
        b.dataset.duration = n.duration;
        b.style.left = 56 + n.start * pianoPx + "px";
        b.style.top = (127 - n.pitch) * rowHeight + 1 + "px";
        b.style.width = Math.max(5, Math.min(n.duration, editorSpan(c) - n.start) * pianoPx) + "px";
        b.style.opacity = 0.35 + n.velocity / 127 * 0.65;
        b.setAttribute("aria-label", "MIDI " + n.pitch + " at " + n.start + " beats");
        const edge = document.createElement("span");
        edge.className = "note-edge";
        edge.title = "Drag to change the end";
        const startEdge = document.createElement("span");
        startEdge.className = "note-edge note-edge-left";
        startEdge.title = "Drag to change the start";
        b.append(startEdge, edge);
        b.addEventListener("pointerdown", (e) => beginNoteDrag(e, n));
        b.oncontextmenu = safe((e) => {
          e.preventDefault();
          edit(() => {
            c.notes = c.notes.filter((x) => x.id !== n.id);
            noteSelection.delete(n.id);
          });
        });
        host.append(b);
      }
      host.onclick = safe((e) => {
        if (e.target !== host || mobile()&&mobilePianoScroll) return;
        const r = host.getBoundingClientRect(), scale = r.width / parseFloat(host.style.width), x = (e.clientX - r.left) / scale - 56, y = (e.clientY - r.top) / scale;
        if (x < 0) return;
        const start = Math.max(0, C.snap(x / pianoPx, gridStep(e))), pitch = C.clamp(127 - Math.floor(y / rowHeight), 0, 127);
        if (start >= editorSpan(c)) return;
        edit(() => {
          const n = { id: C.id(), pitch, start, duration: Math.max(0.0625, +$("dawNoteLength").value || 0.25), velocity: C.clamp(+$("dawNoteVelocity").value || 100, 1, 127) };
          c.notes.push(n);
          noteSelection.clear();
          noteSelection.add(n.id);
        });
        previewKey(pitch);
      });
      const marker = document.createElement("div");
      marker.id = "dawPianoPlayhead";
      marker.setAttribute("aria-hidden", "true");
      marker.style.left = 56+(clipCursors.get(c.id)||0)*pianoPx+"px";
      host.append(marker);
      const pitches=c.notes.map(n=>n.pitch), center=pitches.length ? (Math.min(...pitches)+Math.max(...pitches))/2 : t?.type === "drums" ? 42 : 60;
      roll.scrollLeft=scrollX||0;
      roll.scrollTop = sameClip ? scroll : Math.max(0,(127-center)*rowHeight-(roll.clientHeight||150)/2+rowHeight/2);
    }
    renderVelocityLane(c);
    beatHost.scrollLeft=savedScroll.left||0;beatHost.scrollTop=savedScroll.top||0;
  }
  const velocityHost=$("dawVelocityLane");
  function renderVelocityLane(c){
    velocityHost.hidden=view!=="piano"||c?.type!=="midi"||!$("dawVelocityVisible").checked;
    if(velocityHost.hidden)return;
    const grid=document.createElement("div");grid.className="daw-velocity-grid";grid.style.width=56+editorSpan(c)*pianoPx+"px";
    for(const n of c.notes){if(n.start>=editorSpan(c))continue;const slider=document.createElement("input");Object.assign(slider,{type:"range",min:1,max:127,step:1,value:n.velocity});slider.className="daw-velocity-bar"+(noteSelection.has(n.id)?" selected":"");slider.style.left=56+n.start*pianoPx+"px";slider.style.setProperty("--velocity",n.velocity/127*100+"%");slider.setAttribute("aria-label","MIDI "+n.pitch+" at beat "+(n.start+1)+" velocity");slider.title="Velocity "+n.velocity+" · MIDI "+n.pitch;slider.oninput=()=>{slider.style.setProperty("--velocity",+slider.value/127*100+"%");slider.title="Velocity "+slider.value};slider.onchange=safe(()=>edit(()=>n.velocity=+slider.value));grid.append(slider)}
    velocityHost.replaceChildren(grid);velocityHost.scrollLeft=$("dawPianoRoll").scrollLeft;
  }
  $("dawPianoRoll").addEventListener("scroll",()=>{velocityHost.scrollLeft=$("dawPianoRoll").scrollLeft},{passive:true});
  velocityHost.addEventListener("scroll",()=>{$("dawPianoRoll").scrollLeft=velocityHost.scrollLeft},{passive:true});
  for(const id of ["dawVelocityVisible","dawScaleHighlight","dawScaleRoot","dawGhostNotes"])$(id).onchange=renderPattern;
  $("dawBuildChord").onclick=safe(()=>{const c=clip(),t=track();if(c?.type!=="midi"||t?.type==="drums")throw Error("Select pitched MIDI notes first.");const roots=c.notes.filter(n=>noteSelection.has(n.id));if(!roots.length)throw Error("Select one or more root notes in the piano roll.");const intervals={major:[4,7],minor:[3,7],dim:[3,6],sus2:[2,7],sus4:[5,7],dominant7:[4,7,10],major7:[4,7,11],minor7:[3,7,10]}[$("dawChordType").value];edit(()=>{for(const root of roots)for(const step of intervals){const pitch=root.pitch+step;if(pitch>127||c.notes.some(n=>n.pitch===pitch&&Math.abs(n.start-root.start)<1e-6))continue;const note={...root,id:C.id(),pitch};c.notes.push(note);noteSelection.add(note.id)}});status("Chord tones added to selected roots.")});
  const pitchName = pitch => ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"][pitch%12]+(Math.floor(pitch/12)-1);
  function setEditorMode(mode, remember=true) {
    if(!["beat","piano"].includes(mode)) return;
    view=mode;
    if(remember && clip()?.type === "midi") {clip().editorView=mode;if(track())track().editorView=mode;touch();}
    transportScope="clip";
    renderPattern(); durationLabel();
  }
  async function chooseInstrumentEditor(type) {
    if(recorder || recordPending) throw Error("Stop recording before adding an instrument.");
    return /drum|kit/i.test(type||"") ? "beat" : "piano";
  }
  function selectTrackPattern(t, mode) {
    trackId=t.id;
    let c=project.clips.find(c=>c.id===clipId && c.trackId===t.id && c.type==="midi") || project.clips.find(c=>c.trackId===t.id && c.type==="midi");
    if(!c) {c=C.clip(t,Math.max(0,beat));c.editorLength=16;c.length=4;c.start=P.freeStart(project.clips,t.id,c.start,c.length,[],"length",4096);project.clips.push(c);}
    clipId=c.id;c.editorView=mode;t.editorView=mode;view=mode;
    selection.clear();selection.add(c.id);noteSelection.clear();
    showMobileScreen("pattern",false);
  }
  async function addTrackWithEditor(type) {
    if(type === "audio") { edit(()=>addTrackInternal(type),true);return; }
    const mode=await chooseInstrumentEditor(type === "drums" ? "Drum kit" : type === "sampler" ? "Sample instrument" : "New instrument");
    if(!mode)return;
    edit(()=>selectTrackPattern(addTrackInternal(type),mode),true);
    transportScope="clip";
    if(type === "sampler") $("dawAudioFiles").click();
  }
  const defaultBeatPitches=t=>t?.type === "drums" ? drumRows.map(r=>r[0]) : [60,62,64,65,67,69,71,72];
  function beatPitches(c,t) {return [...new Set([...(c.beatRows || defaultBeatPitches(t)),...c.notes.map(n=>n.pitch)])].sort((a,b)=>a-b);}
  for(let pitch=0;pitch<128;pitch++) {const o=document.createElement("option");o.value=pitch;o.textContent=pitchName(pitch)+" · MIDI "+pitch;$("dawBeatPitch").append(o);}
  $("dawBeatPitch").value="61";
  on("dawBeatAddRow",()=>{
    const c=clip();if(c?.type!=="midi")throw Error("Select a note pattern first.");
    const pitch=+$("dawBeatPitch").value;
    if(beatPitches(c,track()).includes(pitch)){status("That note row is already visible.");return;}
    edit(()=>{c.beatRows=[...beatPitches(c,track()),pitch].sort((a,b)=>a-b)});
  });
  $('dawClipRepeat').onchange=safe(()=>{const c=clip();if(c?.type!=='midi')return;edit(()=>{c.repeat=$('dawClipRepeat').checked;if(c.repeat){c.loopBar=+$('dawBeatBar').value||0;c.repeatPeriod=project.meter;}},true);});
  $('dawBeatColumns').onchange=safe(()=>{const c=clip(),count=+$('dawBeatColumns').value;if(c?.type!=='midi')return;if(!Number.isInteger(count)||count<1||count>128)throw Error('Steps must be a whole number from 1 to 128. Existing notes keep their timing.');edit(()=>{c.beatColumns=count});});
  function pitchOptions(){return {root:+$('dawPitchRoot').value,scale:$('dawPitchScale').value,strength:+$('dawPitchStrength').value/100,retune:+$('dawPitchRetune').value,confidence:+$('dawPitchConfidence').value}}
  function renderPresets() {
    const host = $("dawPresets"), q = $("dawPresetSearch").value.toLowerCase(), family = $("dawPresetFamily").value;
    host.replaceChildren();
    if (family === "all" || family === "drums") for (const [id, name] of kits) {
      if (!("drum " + name).toLowerCase().includes(q)) continue;
      const b = document.createElement("button");
      b.textContent = "\u25A6 " + name;
      presetDrag(b,{type:"drums",kit:id,name});
      b.onclick = safe(() => addPresetTrack({ type: "drums", kit: id, name }));
      host.append(b);
    }
    if (family !== "drums") window.DAWPresets.instruments.forEach((preset, program) => {
      if ((family !== "all" && (family === "deep" ? preset.family !== "deep" : family === "4" ? !(program >= 32 && program <= 39 || preset.family === "deep") : Math.floor(program / 8) !== +family)) || !preset.name.toLowerCase().includes(q)) return;
      const b = document.createElement("button");
      presetDrag(b,{type:"instrument",program,name:preset.name});
      b.textContent = String(program + 1).padStart(3, "0") + " " + preset.name;
      b.className = track()?.type === "instrument" && track()?.program === program ? "selected" : "";
      b.onclick = safe(async () => { const made = await addPresetTrack({ type: "instrument", program, name: preset.name }); if (made) previewKey(program >= 128 ? 36 : 60); });
      host.append(b);
    });
  }
  function renderInspector() {
    const t = track(), c = clip();
    for (const [id, value] of [["dawTrackName", t?.name || ""], ["dawGain", Math.round((t?.gain || 0) * 100)], ["dawPan", Math.round((t?.pan || 0) * 100)], ["dawTranspose", t?.transpose || 0], ["dawAttack", t?.attack || 0], ["dawRelease", t?.release || 1], ["dawSamplerRoot", t?.root || 60], ["dawClipName", c?.name || ""], ["dawClipStart", c?.start || 0], ["dawClipGain", Math.round((c?.gain ?? 1) * 100)], ["dawClipOffset", c?.offset || 0], ["dawFadeIn", c?.fadeIn || 0], ["dawFadeOut", c?.fadeOut || 0]]) $(id).value = value;
    $("dawPanValue").textContent = t?.pan ? Math.round(Math.abs(t.pan) * 100) + "% " + (t.pan < 0 ? "L" : "R") : "Center";
    $("dawInstrumentName").textContent = t?.type === "instrument" ? window.DAWPresets.instruments[t.program].name : t?.type === "sampler" ? assets.get(t.sampleId)?.name || "Import a sample to play" : t?.type === "drums" ? kits.find((k) => k[0] === t.kit)?.[1] || "Standard drums" : "Audio / recording";
    $("dawSamplerRootLabel").hidden = t?.type !== "sampler";
    $("dawAudioClipFields").hidden = c?.type !== "audio";
    $("dawMute").setAttribute("aria-pressed", String(!!t?.muted));
    $("dawSolo").setAttribute("aria-pressed", String(!!t?.solo));
    for (const [k] of effectSpecs) if ($("dawFX_" + k)) $("dawFX_" + k).value = t?.fx[k] ?? 0;
    const n = c?.notes?.find((n2) => noteSelection.has(n2.id));
    if (n) {
      $("dawNoteVelocity").value = n.velocity;
      $("dawNoteLength").value = n.duration;
    }
    for(const key of ["gate","threshold","attack","hold","release","suppression","noiseFloor"]){const input=$("dawCleanup_"+key);if(input){const v=AudioCleanup.settings(t?.cleanup)[key];if(input.type==="checkbox")input.checked=v;else input.value=v}}
    $("dawArmTrack").disabled=t?.type!=="audio";$("dawArmTrack").checked=!!t?.recordArmed;
    syncInstrumentSelect(t);syncPitchReadout(t);syncWaveButton(t);syncKeyboardKind();syncAdvanced(t);
    renderAutomation();
  }
  function renderAutomation() {
    const host = $("dawAutomationPoints"), key = $("dawAutomationParam").value, t = track();
    host.replaceChildren();
    for (const p of t?.automation[key] || []) {
      const row = document.createElement("div");
      row.className = "automation-point";
      for (const [field, label] of [["beat", "Beat"], ["value", "Value"]]) {
        const input = document.createElement("input");
        input.type = "number";
        input.step = "0.01";
        input.value = p[field];
        input.setAttribute("aria-label", "Automation " + label);
        input.onchange = safe(() => edit(() => {
          p[field] = +input.value;
        }, true));
        row.append(input);
      }
      const remove = document.createElement("button");
      remove.textContent = "\xD7";
      remove.setAttribute("aria-label", "Remove automation point");
      remove.onclick = safe(() => edit(() => {
        t.automation[key] = t.automation[key].filter((x) => x !== p);
      }, true));
      row.append(remove);
      host.append(row);
    }
  }
  function render() { return keepView(renderNow); }
  function renderNow() {
    const selected = clip();
    if (selected) trackId = selected.trackId;
    else if (!track()) trackId = project.tracks[0]?.id;
    document.title = project.name + " \xB7 Music Editor";
    $("dawName").value = project.name;
    $("dawTempo").value = project.tempo;
    $("dawMeter").value = project.meter;
    $("dawLoop").checked = project.loop;
    $("dawBars").value = project.bars;
    $("dawSwing").value = Math.round(project.swing * 100);
    $("dawMaster").value = Math.round(project.master * 100);$("dawMasterSlider").value=sliderFromVol(project.master * 100);$("dawMasterOutput").value=$("dawMaster").value;
    $("dawLoopStart").value = project.loopStart;
    $("dawLoopEnd").value = project.loopEnd;
    $("dawUndo").disabled = !undo.length;
    $("dawRedo").disabled = !redo.length;
    renderTracksNow();
    renderPattern();
    renderInspector();window.DAWMixer?.sync();
    renderPresets();
  }
  function addTrackInternal(type) {
    if (project.tracks.length >= 32) throw Error("Up to 32 tracks per song.");
    const t = C.track(type);
    project.tracks.push(t);
    trackId = t.id;
    clipId = null;
    selection.clear();
    noteSelection.clear();
    if (type !== "audio") {
      const c = C.clip(t, Math.max(0, C.snap(beat, project.meter)));
      c.editorLength=c.length;c.editorView=t.editorView || (type==="drums"?"beat":"piano");c.length=4;
      c.start=P.freeStart(project.clips,c.trackId,c.start,c.length,[],"length",4096);
      project.clips.push(c);
      clipId = c.id;
      selection.clear();
      selection.add(c.id);
    }
    return t;
  }
  function addPattern(t = track(), start = beat) {
    if (!t) throw Error("Add a track first.");
    if (t.type === "audio") throw Error("Import or record audio onto this track.");
    edit(() => {
      const c = C.clip(t, Math.max(0, C.snap(start, gridStep())));
      c.editorLength=c.length;c.editorView=t.editorView || (type==="drums"?"beat":"piano");c.length=4;
      c.start=P.freeStart(project.clips,c.trackId,c.start,c.length,[],"length",4096);
      project.clips.push(c);
      clipId = c.id;
      trackId = t.id;
      selection.clear();
      selection.add(c.id);
    });
  }
  async function buildLive() {
    if (playing) return graph;
    if (!liveGraph) {
      const audio = await ctx();
      await audio.resume();
      liveGraph = await E.graph(audio, project, assets, 0, 0, audio.destination, audio.currentTime, { economy: $("dawQuality").value === "economy" });
    }
    return liveGraph;
  }
  async function previewKey(pitch, velocity = 100, length = 0.3) {
    const t = track();
    if (!t || t.type === "audio") return [];
    const g = await buildLive();
    return g.note(t.id, pitch, velocity, length);
  }
  function stopKey(key) {
    const held = keysHeld.get(key);
    if (!held) return;
    keysHeld.delete(key);
    (playing ? graph : liveGraph)?.noteOff?.(held.trackId, held.pitch);
    for (const n2 of held.nodes || []) try {
      if (n2.gain) {
        n2.gain.cancelScheduledValues(context.currentTime);
        n2.gain.setTargetAtTime(0, context.currentTime, 0.02);
      } else n2.stop?.(context.currentTime + 0.12);
    } catch {
    }
    for (const b of $("dawKeyboard").querySelectorAll("[data-key-pitch]")) if (+b.dataset.keyPitch === held.pitch) b.setAttribute("aria-pressed", "false");
    const n = captured.get(key);
    if (n) {
      captured.delete(key);
      const c = project.clips.find((c2) => c2.id === n.clipId);
      if (c) {
        const note = { id: C.id(), pitch: n.pitch, start: Math.max(0, n.start - c.start), duration: Math.max(0.0625, currentBeat() - n.start), velocity: n.velocity };
        if (note.start+note.duration+c.start <= 4096) {
          const before=clone(project);
          try{c.notes.push(note);fitPatterns(project);clearLaneOverlaps(project);C.validate(project);P.assertClear(project.clips,'length');}
          catch(e){project=before;status(e.message,true);return;}
          touch();renderTracks();
          renderPattern();
          graph?.refresh?.();
        }
      }
    }
  }
  async function startKey(key, pitch, velocity = +$("dawKeyVelocity").value) {
    if (keysHeld.has(key)) return;
    const held = { pitch, trackId, nodes: [] };
    keysHeld.set(key, held);
    for (const b of $("dawKeyboard").querySelectorAll("[data-key-pitch]")) if (+b.dataset.keyPitch === pitch) b.setAttribute("aria-pressed", "true");
    if ($("dawMidiRecord").checked && playing && !previewClipId && clip()?.type === "midi") {
      if (!captured.size) {
        undo.push(clone(project));
        redo.length = 0;
      }
      captured.set(key, { clipId, start: currentBeat(), pitch, velocity });
    }
    held.nodes = await previewKey(pitch, velocity, 5);
    if (keysHeld.get(key) !== held) {
      (playing ? graph : liveGraph)?.noteOff?.(held.trackId, held.pitch);
      for (const n of held.nodes) try {
        n.stop?.();
      } catch {
      }
    }
  }
  function renderKeyboard() {
    const host = $("dawKeyboard");
    host.replaceChildren();
    $("dawOctaveLabel").textContent = "C" + octave;
    for (let i = 0; i < 13; i++) {
      const p = (octave + 1) * 12 + i, b = document.createElement("button");
      b.dataset.keyPitch = p;
      b.className = [1, 3, 6, 8, 10].includes(p % 12) ? "black" : "";
      b.textContent = ["C", "C\u266F", "D", "D\u266F", "E", "F", "F\u266F", "G", "G\u266F", "A", "A\u266F", "B"][p % 12];
      b.setAttribute("aria-label", "Play " + b.textContent + octave);
      b.setAttribute("aria-pressed", "false");
      if (track()?.type === "drums" && p >= 35 && p <= 81) b.title = window.DAWPresets.drums[p - 35].name;
      b.onclick = (e) => { if (e.detail === 0) safe(() => previewKey(p))(); };
      host.append(b);
    }
  }
  function clickSound(at, strong = false) {
    if (!context) return;
    const o = context.createOscillator(), g = context.createGain();
    o.frequency.value = strong ? 1400 : 1e3;
    g.gain.setValueAtTime(0.08, at);
    g.gain.exponentialRampToValueAtTime(1e-4, at + 0.06);
    o.connect(g);
    g.connect(context.destination);
    o.start(at);
    o.stop(at + 0.07);
    o.onended = () => {
      o.disconnect();
      g.disconnect();
    };
  }
  function pause() {
    playToken++;
    if (playing && previewClipId) { const c = project.clips.find(c=>c.id===previewClipId); if(c) clipCursors.set(c.id,C.clamp(currentBeat()-c.start,0,previewLength(c))); }
    if (playing) beat = previewClipId ? songBeat : currentBeat();
    previewClipId = null;
    preparingClipId = null;
    playing = false;
    document.body.style.setProperty("--vibe","0");
    lastStep = -1;
    clearInterval(pumpTimer);
    clearTimeout(restartTimer);
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    for (const key of [...keysHeld.keys()]) stopKey(key);
    graph?.dispose();
    graph = null;
    loopNext?.dispose();
    loopNext = null;
    for (const g of retiring) g.dispose();
    retiring.clear();
    disposeLive();
    $("dawPlay").textContent = "Play";
    $("dawPatternPlay").textContent = "Play clip";
    $("dawPatternPlay").setAttribute("aria-pressed", "false");
    durationLabel();
  }
  async function play(onlyClip = null, resumeAt = null) {
    if (playing) {
      const same = previewClipId === onlyClip;
      pause();
      if (same) return;
    }
    const selected = onlyClip ? project.clips.find(c => c.id === onlyClip) : null;
    if (onlyClip && !selected) { status("Select a clip to preview."); return; }
    if (onlyClip && (recorder || recordPending)) throw Error("Stop recording before previewing a clip.");
    const token = ++playToken;
    preparingClipId = onlyClip;
    const audio = await ctx();
    await audio.resume();
    if (token !== playToken) return;
    disposeLive();
    const loopBarPreview = selected?.type === "midi" && !!selected.repeat, loopSpan = selected ? Math.min(project.meter, previewLength(selected)) : 0;
    let from = selected ? selected.start + (loopBarPreview ? (clipCursors.get(selected.id)||0) % loopSpan : Math.min(clipCursors.get(selected.id)||0,previewLength(selected))) : beat;
    let to = selected ? selected.start + (loopBarPreview ? loopSpan : previewLength(selected)) : recorder ? (punchRecordingEnd??4096) : project.loop ? project.loopEnd : C.end(project);
    const loopRange = loopBarPreview ? [selected.start, to] : !selected && !recorder && project.loop ? [project.loopStart, project.loopEnd] : null;
    if (selected && resumeAt !== null && resumeAt >= from && resumeAt < to) from = resumeAt;
    if (!selected && !recorder && project.loop && (from < project.loopStart || from >= to)) from = project.loopStart;
    if (from >= to) from = selected ? selected.start : 0;
    // Use an isolated graph: no other clips, solo states or metronome can leak into preview.
    const source = selected ? { ...project, loop: false, tracks: project.tracks.filter(t => t.id === selected.trackId).map(t => ({...t, muted:false, solo:false})), clips:[{...selected,length:previewLength(selected)}] } : recorder && !$("dawRecordAlong").checked ? {...project,clips:[],tracks:[]} : project;
    status(selected ? "Preparing clip preview…" : "Preparing audio graph…");
    const built = await E.graph(audio, source, assets, from, to, audio.destination, audio.currentTime + 0.06, { economy: $("dawQuality").value === "economy" });
    if (token !== playToken) { built.dispose(); return; }
    if (selected) songBeat = beat;
    previewClipId = selected?.id || null;
    preparingClipId = null;
    graph = built;
    playing = true;
    startBeat = from;
    startTime = audio.currentTime + 0.06;
    stopBeat = to;
    lastMetronome = Math.floor(from) - 1;
    $("dawPlay").textContent = selected ? (mobile()?"Play":"Pause clip") : "Pause";
    $("dawPatternPlay").textContent = selected ? "Pause clip" : "Play clip";
    $("dawPatternPlay").setAttribute("aria-pressed", String(!!selected));
    const sec = 60 / project.tempo, buildOptions = { economy: $("dawQuality").value === "economy" };
    let next = null, nextBuilding = false, nextMetronome = -1;
    /* Build the next loop pass ahead of time, scheduled to start exactly where this pass ends. */
    const prepareNext = () => {
      if (!loopRange || next || nextBuilding || loopRange[1] - loopRange[0] <= 1e-6) return;
      nextBuilding = true;
      const at = startTime + (stopBeat - startBeat) * sec;
      E.graph(audio, source, assets, loopRange[0], loopRange[1], audio.destination, at, buildOptions).then((g) => {
        if (token !== playToken || !playing) { g.dispose(); return; }
        next = loopNext = g;
        nextMetronome = Math.ceil(loopRange[0] - 1e-9) - 1;
      }).catch(() => {}).finally(() => { nextBuilding = false; });
    };
    const pump = () => {
      if (!playing || token !== playToken) return;
      const now = currentBeat(), ahead = 0.18 * project.tempo / 60, until = Math.min(stopBeat, now + ahead);
      graph?.pump(until);
      if (!selected && $("dawMetro").checked) for (let b = Math.max(Math.ceil(now), lastMetronome + 1); b <= until && !(loopRange && b >= stopBeat - 1e-9); b++) {
        clickSound(startTime + (b - startBeat) * sec, b % project.meter === 0);
        lastMetronome = b;
      }
      if (loopRange) {
        if ((stopBeat - now) * sec < 1.5) prepareNext();
        if (next && now + ahead >= stopBeat) {
          const boundary = startTime + (stopBeat - startBeat) * sec, nextUntil = Math.min(loopRange[1], loopRange[0] + (now + ahead - stopBeat));
          next.pump(nextUntil);
          if (!selected && $("dawMetro").checked) for (let b = Math.max(Math.ceil(loopRange[0] - 1e-9), nextMetronome + 1); b <= nextUntil && b < loopRange[1] - 1e-9; b++) {
            clickSound(boundary + (b - loopRange[0]) * sec, b % project.meter === 0);
            nextMetronome = b;
          }
        }
      }
      if (now >= stopBeat) {
        if (recorder) {
          stopRecording();
          return;
        }
        if (next) {
          /* Seamless loop: the next pass is already playing from the boundary, so just hand over. */
          const old = graph;
          startTime += (stopBeat - startBeat) * sec;
          startBeat = loopRange[0];
          stopBeat = loopRange[1];
          graph = next;
          next = loopNext = null;
          lastMetronome = nextMetronome;
          lastStep = -1;
          retiring.add(old);
          setTimeout(() => { if (retiring.delete(old)) old.dispose(); }, 4000);
          pump();
          return;
        }
        pause();
        if (selected) clipCursors.set(selected.id,0);
        if (!selected) beat = project.loop ? project.loopStart : 0;
        if (!selected && project.loop) play();
        else if (loopRange && selected) play(selected.id).catch((e) => status(e.message, true));
        else durationLabel();
      }
    };
    pump();
    pumpTimer = setInterval(pump, 25);
    let ticks = 0;
    const meterData = new Float32Array(256);
    const draw = () => {
      if (!playing) return;
      durationLabel();
      if($('dawVibe').checked){const pulse=Math.pow(1-(currentBeat()%1),4);document.body.style.setProperty('--vibe',pulse.toFixed(3));}
      if (++ticks % 6 === 0 && graph?.meter) {
        graph.meter.getFloatTimeDomainData(meterData);
        let peak = 0;
        for (const v of meterData) peak = Math.max(peak, Math.abs(v));
        $("dawPeak").textContent = "Master " + (peak ? Math.max(-99, 20 * Math.log10(peak)).toFixed(1) : "\u2212\u221E") + " dB";
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    status(selected ? "Previewing “" + selected.name + "”" + (loopBarPreview ? " · looping bar " + ((selected.loopBar || 0) + 1) : "") + " · song silent" : loopRange ? "Playing song · looping" : "Playing song");
  }
  function playSelectedClip() {
    const selected = clip();
    if (!selected) { status("Select a clip in the beat maker or piano roll to preview."); return; }
    transportScope = "clip";
    return play(selected.id);
  }
  function transportPlay() { return transportScope === "clip" ? playSelectedClip() : play(); }
  for (const type of ["pointerdown", "focusin"]) {
    document.querySelector(".pattern-editor").addEventListener(type, () => { transportScope = "clip"; });
    $("dawArrangement").addEventListener(type, () => { transportScope = "song"; });
  }
  on("dawPatternPlay", playSelectedClip);
  on("dawPatternStop", () => { if (previewClipId) pause(); if(clip()) clipCursors.set(clip().id,0); durationLabel(); });
  let resumeClipAfterSeek = false;
  $("dawPatternSeek").oninput = safe(() => {
    const selected = clip(); if(!selected) return;
    const at = C.clamp(+$("dawPatternSeek").value,0,previewLength(selected));
    if(previewClipId || preparingClipId) { resumeClipAfterSeek = true; pause(); }
    clipCursors.set(selected.id,at);
    if(view === "beat") { $("dawBeatBar").value=selected.repeat?selected.loopBar||0:Math.floor(at/project.meter); renderPattern(); }
    durationLabel();
  });
  $("dawPatternSeek").onchange = safe(() => {
    if(!resumeClipAfterSeek) return;
    resumeClipAfterSeek = false;
    return playSelectedClip();
  });
  $("dawPianoZoom").oninput = () => {
    const roll=$("dawPianoRoll"), center=(roll.scrollLeft+roll.clientWidth/2-56)/pianoPx;
    pianoPx=C.clamp(+$("dawPianoZoom").value,20,200);
    $("dawPianoZoomValue").textContent=Math.round(pianoPx/60*100)+"%";
    renderPattern(); roll.scrollLeft=Math.max(0,56+center*pianoPx-roll.clientWidth/2); durationLabel();
  };
  function stopInputMeter(){
    cancelAnimationFrame(inputMeterFrame);inputMeterSource?.disconnect();inputMeterAnalyser?.disconnect();inputMeterSource=inputMeterAnalyser=null;
    if($("dawInputLevel")){$("dawInputLevel").value=0;$("dawInputPeak").textContent="−∞ dBFS"}
  }
  function startInputMeter(audio,stream){
    stopInputMeter();if(!audio.createMediaStreamSource)return;inputMeterSource=audio.createMediaStreamSource(stream);inputMeterAnalyser=audio.createAnalyser();inputMeterAnalyser.fftSize=1024;inputMeterSource.connect(inputMeterAnalyser);
    const data=new Float32Array(1024),draw=()=>{if(!inputMeterAnalyser)return;inputMeterAnalyser.getFloatTimeDomainData(data);let peak=0;for(const v of data)peak=Math.max(peak,Math.abs(v));const dB=peak?20*Math.log10(peak):-Infinity;$("dawInputLevel").value=Math.max(0,Math.min(60,dB+60));$("dawInputPeak").textContent=peak?dB.toFixed(1)+" dBFS":"−∞ dBFS";inputMeterFrame=requestAnimationFrame(draw)};draw();
  }
  async function stopRecording() {
    if (!recorder) return;
    const r = recorder;
    finishingRecording = true;
    recorder = null;
    r.stop();
    stopInputMeter();punchRecordingEnd=null;
    pause();
    $("dawRecord").setAttribute("aria-pressed", "false");
    $("dawRecord").textContent = "\u25CF Record audio";
    monitor?.disconnect();
    monitor = null;
    mic?.getTracks().forEach((t) => t.stop());
    mic = null;
    status("Preparing recorded audio\u2026");
  }
  function cancelCountIn() {
    recordTicket++;
    recordPending = false;
    stopInputMeter();punchRecordingEnd=recordingDurationLimit=null;
    mic?.getTracks().forEach((t) => t.stop());
    mic = null;
    $("dawRecord").textContent = "\u25CF Record audio";
    status("Count-in cancelled.");
  }
  async function record() {
    if (recordPending) {
      cancelCountIn();
      return;
    }
    if (recorder) {
      await stopRecording();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Error("Audio recording is unavailable in this browser. Import an audio file instead.");
    pause();
    const ticket = ++recordTicket;
    recordPending = true;
    $("dawRecord").textContent = "\u25A0 Cancel count-in";
    try {
      const audio = await ctx();
      await audio.resume();
      const device = $("dawMicDevice").value, stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: device ? { exact: device } : void 0, echoCancellation: false, noiseSuppression: $("dawCaptureSuppression").checked, autoGainControl: false }, video: false });
      if (ticket !== recordTicket) {
        stream.getTracks().forEach((t2) => t2.stop());
        return;
      }
      mic = stream;startInputMeter(audio,stream);
      if ($("dawCountIn").checked) {
        status("Count-in\u2026");
        for (let b = 0; b < project.meter; b++) clickSound(audio.currentTime + b * 60 / project.tempo, b === 0);
        await new Promise((r) => setTimeout(r, project.meter * 60 / project.tempo * 1e3));
      }
      if (ticket !== recordTicket) return;
      recordPending = false;
      let t = project.tracks.find(t=>t.type==="audio"&&t.recordArmed)||track();
      if ($("dawNewTake").checked || t?.type !== "audio" || ($("dawPunch").checked && project.clips.some(c=>c.trackId===t.id&&c.start<project.loopEnd&&c.start+c.length>project.loopStart))) edit(() => {
        const source=t;t=addTrackInternal("audio");if($("dawNewTake").checked)t.name=((source?.name||"Recording")+" · take "+project.tracks.filter(x=>x.type==="audio").length).slice(0,150);
      });
      const punch=$("dawPunch").checked;
      if(punch){beat=project.loopStart;punchRecordingEnd=project.loopEnd;recordingDurationLimit=(project.loopEnd-project.loopStart)*60/project.tempo;}
      else punchRecordingEnd=recordingDurationLimit=null;
      recordTrack = t.id;
      recordAt = beat - (+$("dawRecordOffset").value || 0) * project.tempo / 6e4;
      recordChunks = [];
      recorder = new MediaRecorder(mic);
      recorder.ondataavailable = (e) => {
        if (e.data.size) recordChunks.push(e.data);
      };
      recorder.onstop = async () => {
        finishingRecording = true;
        try {
          const blob = new Blob(recordChunks, { type: recordChunks[0]?.type || "audio/webm" });
          recordChunks = [];
          await addAudioFiles([new File([blob], "Recording " + (/* @__PURE__ */ new Date()).toLocaleTimeString(), { type: blob.type })], recordTrack, Math.max(0, recordAt), true);
          status("Recording added to audio track.");
        } catch (e) {
          status(e.message, true);
        } finally {
          finishingRecording = false;recordingDurationLimit=null;
        }
      };
      if ($("dawMonitor").checked) {
        monitor = audio.createMediaStreamSource(mic);
        monitor.connect(audio.destination);
      }
      recorder.start(250);
      $("dawRecord").setAttribute("aria-pressed", "true");
      $("dawRecord").textContent = "\u25A0 Finish recording";
      await play();
      status("Recording \xB7 stop to add take");
    } catch (e) {
      if (recorder) recorder.onstop = null;
      try {
        recorder?.stop();
      } catch {
      }
      recorder = null;
      monitor?.disconnect();
      monitor = null;stopInputMeter();punchRecordingEnd=recordingDurationLimit=null;
      mic?.getTracks().forEach((t) => t.stop());
      mic = null;
      pause();
      throw e;
    } finally {
      if (ticket === recordTicket) {
        recordPending = false;
        if (!recorder) $("dawRecord").textContent = "\u25CF Record audio";
      }
    }
  }
  async function addAudioFiles(files, target = null, at = beat, recording = false, fresh = false) {
    if (!files.length) return;
    if (recorder || recordPending) throw Error("Finish recording before importing audio.");
    busy = true;
    try {
      pause();
      const audio = await ctx(), prepared = [];
      let size = 0;
      for (const file of files) {
        size += file.size;
        if (size > 15e7) throw Error("Import up to 150 MB per batch.");
        status("Decoding " + file.name + " locally\u2026");
        let wav = await file.arrayBuffer(), buffer = await audio.decodeAudioData(wav.slice(0)),original=null;
        if(recording&&$("dawPitchEnabled").checked){status("Correcting monophonic pitch locally…");original={id:C.id(),name:(file.name+" · original").slice(0,150),wav,buffer};try{buffer=await PitchCorrection.apply(buffer,audio,pitchOptions());wav=C.wav(buffer)}catch(e){status(e.message+" Original take retained.");original=null}}
        if (buffer.duration > 1800) throw Error("Use audio files shorter than 30 minutes.");
        if ([...assets.values(), ...prepared].reduce((n, a) => n + a.buffer.length * a.buffer.numberOfChannels * 4, 0) + prepared.reduce((n,a)=>n+(a.original?a.original.buffer.length*a.original.buffer.numberOfChannels*4:0),0) + buffer.length * buffer.numberOfChannels * 4 + (original?original.buffer.length*original.buffer.numberOfChannels*4:0) > 268435456) throw Error("Decoded audio exceeds the 256 MB working budget. Use shorter source files.");
        prepared.push({ id: C.id(), name: file.name.slice(0, 150), buffer, wav,original });
      }
      edit(() => {
        for (const a of prepared) {
          assets.set(a.id, a);if(a.original)assets.set(a.original.id,a.original);
          let t = project.tracks.find((t2) => t2.id === target) || track();
          if (t?.type === "sampler") {
            t.sampleId = a.id;
            t.name = a.name;
            continue;
          }
          if (fresh || !t || t.type !== "audio" || prepared.length > 1) { t = addTrackInternal("audio"); if (fresh) t.name = (a.name.replace(/\.[^.]+$/, "") || t.name).slice(0, 150); }
          trackId = t.id;
          const c = { id: C.id(), type: "audio", assetId: a.id, trackId: t.id, name: a.name, start: Math.max(0, at), length: a.buffer.duration * project.tempo / 60, offset: 0, gain: 1, fadeIn: 0, fadeOut: 0 };
          if(a.original)c.originalAssetId=a.original.id;
          if(recording&&recordingDurationLimit!==null)c.length=Math.min(c.length,recordingDurationLimit*project.tempo/60);
          c.start=P.freeStart(project.clips,t.id,c.start,c.length,[],"length",4096);
          project.clips.push(c);
          clipId = c.id;
          selection.clear();
          selection.add(c.id);
        }
      });
      status("Imported " + prepared.length + " audio file(s).");
    } finally {
      busy = false;
    }
  }
  function b64(buffer) {
    let s = "";
    const a = new Uint8Array(buffer);
    for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
    return btoa(s);
  }
  function unb64(s) {
    if (typeof s !== "string" || s.length > 21e7 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw Error("Invalid embedded audio.");
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
  }
  async function capture() {
    if(recorder||recordPending||finishingRecording)throw Error('Finish recording before saving a complete project backup.');
    const atRevision=revision,owner=project,snapshot=clone(project),seen=new Set();
    for(const source of [playing?graph:liveGraph,graph,liveGraph])for(const p of source?.plugins||[]){
      const key=p.trackId+':'+p.slotId;if(seen.has(key))continue;seen.add(key);
      const slot=snapshot.tracks.find(t=>t.id===p.trackId)?.plugins.find(s=>s.id===p.slotId);
      if(slot&&p.instance.audioNode.getState){try{slot.state=clone(await p.instance.audioNode.getState())}catch{throw Error('Could not capture '+slot.name+' plugin state. Retry saving before closing this project.');}}
    }
    if(owner!==project||atRevision!==revision)throw Error('The song changed while saving. Retry to include the latest edits.');
    const used=new Set([...snapshot.clips.filter(c=>c.type==='audio').flatMap(c=>[c.assetId,c.originalAssetId].filter(Boolean)),...snapshot.tracks.map(t=>t.sampleId).filter(Boolean)]);
    return {format:'dinnerplate-music-project',version:1,project:snapshot,assets:[...used].map(id=>{
      const a=assets.get(id);if(!a)throw Error('A source recording is missing.');
      return {id:a.id,name:a.name,wav:a.wav.slice(0)};
    })};
  }
  async function restore(data) {
    busy = true;
    try {
      if (data?.format !== "dinnerplate-music-project" || data.version !== 1 || !Array.isArray(data.assets) || data.assets.length > 256) throw Error("Choose a Music Editor project.");
      const next = C.validate(clone(data.project)), ready = /* @__PURE__ */ new Map(), audio = data.assets.length ? await ctx() : null;
      let size = 0;
      for (const a of data.assets) {
        if (ready.has(a.id)) throw Error("Duplicate source audio identifier.");
        const wav = typeof a.data === "string" ? unb64(a.data) : a.wav;
        if (!(wav instanceof ArrayBuffer) || typeof a.id !== "string" || typeof a.name !== "string" || a.name.length > 150) throw Error("Invalid audio backup.");
        size += wav.byteLength;
        if (size > 15e7) throw Error("Embedded audio exceeds 150 MB.");
        const buffer = await audio.decodeAudioData(wav.slice(0));
        if ([...ready.values()].reduce((n, a2) => n + a2.buffer.length * a2.buffer.numberOfChannels * 4, 0) + buffer.length * buffer.numberOfChannels * 4 > 268435456) throw Error("Decoded audio exceeds the 256 MB working budget.");
        ready.set(a.id, { id: a.id, name: a.name, wav, buffer });
      }
      for (const c of next.clips) if (c.type === "audio" && !ready.has(c.assetId)) throw Error("Project is missing recorded audio.");
      for (const t of next.tracks) if (t.sampleId && !ready.has(t.sampleId)) throw Error("Project is missing a sample instrument.");
      pause();
      fitPatterns(next);
      C.validate(next);
      clipCursors.clear();
      const repaired=P.repair(next,t=>({...clone(t),id:C.id(),name:(t.name+" · separated").slice(0,150)}),"length",32,4096);
      project = next;syncRecordingOptions();
      assets.clear();
      for (const [id, a] of ready) assets.set(id, a);
      trackId = project.tracks[0]?.id;
      clipId = project.clips[0]?.id;
      view=clip()?.editorView || track()?.editorView || (track()?.type==="drums"?"beat":"piano");
      beat = 0;
      selection.clear();
      noteSelection.clear();
      clipboard = null;
      noteClipboard = null;
      undo.length = redo.length = 0;
      render();
      status((repaired?repaired+" overlapping clip(s) separated safely. ":"")+"Project opened. Imported plugins require session approval in Plugins.");
    } finally {
      busy = false;
    }
  }
  function download(data, name, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || "application/octet-stream" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3e3);
  }
  const filename = () => project.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Song";
  async function backup() {
    const data = await capture();
    data.assets = data.assets.map((a) => ({ id: a.id, name: a.name, data: b64(a.wav) }));
    download(JSON.stringify(data), filename() + ".dinnerdaw", "application/json");
    status("Project and all source media downloaded.");
  }
  // Include a sidechain key in isolated wet renders, but send its audio
  // only to the detector port. This retains the original ducking without
  // contaminating individual stems with the key track's audible mix.
  function isolateTrack(p,id,dry=false){
    const selected=p.tracks.find(t=>t.id===id);if(!selected)throw Error("The source track is missing.");
    const soloed=p.tracks.some(t=>t.solo),key=!dry&&p.tracks.find(t=>t.id===selected.sidechain?.sourceId&&!t.muted&&(!soloed||t.solo));
    selected.muted=false;selected.solo=false;if(key){key.solo=false;key.muted=false}
    p.tracks=key?[selected,key]:[selected];p.clips=p.clips.filter(c=>p.tracks.some(t=>t.id===c.trackId));
    return {selected,detectorOnly:key?[key.id]:[]};
  }
  async function renderAudio(trackOnly = null, shared = false, analysisOnly = false) {
    if (recorder) throw Error("Finish recording before export.");
    pause();
    const p = clone(project);
    const songEnd=C.end(p),detectorOnly=trackOnly?isolateTrack(p,trackOnly).detectorOnly:[];
    const from = $("dawExportRange").value === "loop" ? p.loopStart : 0, to = $("dawExportRange").value === "loop" ? p.loopEnd : songEnd, tail = C.clamp(+$("dawTail").value || 0, 0, 10), rate = +$("dawSampleRate").value, seconds = (to - from) * 60 / p.tempo + tail, frames = Math.ceil(seconds * rate);
    if (frames * 8 > 268435456) throw Error("This render exceeds the 256 MB buffer budget. Choose a shorter range or lower sample rate.");
    E.assertPlugins(p);
    if(p.tracks.some(t=>t.plugins.some(s=>!s.bypass)) && !("audioWorklet" in OfflineAudioContext.prototype))throw Error("This browser cannot render active WAM plug-ins offline. Bypass effects in Plugins, or record the effected signal externally first.");
    busy = true;
    $("dawExportStatus").textContent = "Rendering locally\u2026";
    try {
      const offline = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, frames, rate), g = await E.graph(offline, p, assets, from, to, offline.destination, 0,{detectorOnly});
      try {
        g.pump(to);
        await new Promise((r) => setTimeout(r, 0));
        const buffer = await offline.startRendering(), name = filename() + (trackOnly ? " - " + project.tracks.find((t) => t.id === trackOnly).name.replace(/[^\p{L}\p{N} _-]/gu, "") : "");
        let loudnessText="";
        if(!trackOnly&&!shared&&(analysisOnly||$("dawNormalize").checked)){
          const report=await C.loudness(buffer,f=>$("dawExportStatus").textContent="Analyzing final PCM · "+Math.round(f*100)+"%");
          const fmt=n=>Number.isFinite(n)?n.toFixed(1):"n/a";
          loudnessText="Integrated "+fmt(report.lufs)+" LUFS (K-weighted, gated) · Sample peak "+fmt(report.samplePeak)+" dBFS · 4× estimated true peak "+fmt(report.truePeakEstimate)+" dBTP · RMS "+fmt(report.rms)+" dBFS.";
          $("dawLoudnessReport").textContent=loudnessText;
          if(analysisOnly){$("dawExportStatus").textContent="Analysis complete · no file downloaded.";return report}
          const normal=C.normalizationGain(report,+$("dawLoudnessTarget").value,+$("dawPeakCeiling").value);
          if(normal.available){
            for(let ch=0;ch<buffer.numberOfChannels;ch++){const data=buffer.getChannelData(ch);for(let i=0;i<data.length;i++)data[i]*=normal.gain}
            loudnessText+=" Applied "+(normal.db>=0?"+":"")+normal.db.toFixed(1)+" dB · estimated integrated "+fmt(normal.integrated)+" LUFS"+(normal.limited?" (peak ceiling limited; target not fully reached).":".");
          }else loudnessText+=" No gated loudness available; exported without gain adjustment.";
          $("dawLoudnessReport").textContent=loudnessText;
        }
        const format = $("dawExportFormat").value, wave = C.wav(buffer, +$("dawBitDepth").value);
        if(shared)return new File([wave],name+".wav",{type:"audio/wav"});
        download(format === "mp3" ? await window.LocalAudioEncode.mp3(wave, +$("dawMp3Bitrate").value, (m) => $("dawExportStatus").textContent = m) : wave, name + "." + format, format === "mp3" ? "audio/mpeg" : "audio/wav");
        $("dawExportStatus").textContent = $("dawExportFormat").value.toUpperCase() + " downloaded \xB7 " + rate / 1e3 + " kHz \xB7 " + (format === "mp3" ? $("dawMp3Bitrate").value + " kbps" : $("dawBitDepth").value + " bit");
        status("Export complete");
      } finally {
        g.dispose();
      }
    } catch(e){$("dawExportStatus").textContent="Export failed: "+e.message;throw e;} finally {
      busy = false;
    }
  }
  async function bounceTrack(trackIdToBounce){
    if(busy||recorder||recordPending)throw Error("Stop recording or rendering first.");
    const original=project.tracks.find(t=>t.id===trackIdToBounce),clips=project.clips.filter(c=>c.trackId===trackIdToBounce);
    if(!original||!clips.length)throw Error("Track has no material to bounce.");
    if(project.tracks.length>=32)throw Error("Remove an unused track before bouncing.");
    const from=0,to=Math.max(...clips.map(c=>c.start+c.length)),rate=48000,tail=3,seconds=(to-from)*60/project.tempo+tail,frames=Math.ceil(seconds*rate);
    if(frames*8+[...assets.values()].reduce((n,a)=>n+a.buffer.length*a.buffer.numberOfChannels*4,0)>268435456)throw Error("Bounce exceeds your 256 MB decoded audio budget.");
    if(seconds*project.tempo/60>4096)throw Error("Track and effect tail exceed the arrangement limit.");
    pause();busy=true;
    try{
      const p=clone(project),{detectorOnly}=isolateTrack(p,original.id);p.master=1;
      E.assertPlugins(p);
      status("Bouncing "+original.name+" locally…");
      const offline=new OfflineAudioContext(2,frames,rate),g=await E.graph(offline,p,assets,from,to,offline.destination,0,{bypassMaster:true,detectorOnly});
      let buffer;try{g.pump(to);buffer=await offline.startRendering()}finally{g.dispose()}
      const id=C.id(),name=(original.name+" · bounced").slice(0,130),wav=C.wav(buffer,32);
      assets.set(id,{id,name,buffer,wav});
      try{edit(()=>{const next=addTrackInternal("audio");next.name=name;next.gain=1;next.pan=0;next.solo=original.solo;original.solo=false;original.muted=true;const c={id:C.id(),type:"audio",assetId:id,trackId:next.id,name,start:0,length:frames/rate*project.tempo/60,offset:0,gain:1,fadeIn:0,fadeOut:0};project.clips.push(c);trackId=next.id;clipId=c.id;selection.clear();selection.add(c.id)},true)}catch(e){assets.delete(id);throw e}
      status("Bounced to a new audio track. Original kept muted; Undo restores it.");
    }finally{busy=false}
  }
  function copy(cut = false) {
    const c = clip();
    if (noteMode() && noteSelection.size) {
      clipboard = null;
      noteClipboard = c.notes.filter((n) => noteSelection.has(n.id)).map(clone);
      if (cut) edit(() => {
        c.notes = c.notes.filter((n) => !noteSelection.has(n.id));
        noteSelection.clear();
      });
      status((cut ? "Cut " : "Copied ") + noteClipboard.length + (noteClipboard.length === 1 ? " note." : " notes."));
      return;
    }
    const chosen = project.clips.filter((c2) => selection.has(c2.id));
    if (!chosen.length) throw Error("Select clips first.");
    noteClipboard = null;
    clipboard = chosen.map(clone);
    if (cut) edit(() => {
      project.clips = project.clips.filter((c2) => !selection.has(c2.id));
      selection.clear();
      clipId = null;
    });
    status((cut ? "Cut " : "Copied ") + chosen.length + " clip(s).");
  }
  function paste() {
    if (noteMode() && noteClipboard?.length) {
      edit(() => {
        const min = Math.min(...noteClipboard.map((n) => n.start)), span = Math.max(...noteClipboard.map((n) => n.start + n.duration)) - min, at = Math.max(0, pasteAnchor ?? snapUp(min + span));
        pasteAnchor = snapUp(at + span);
        noteSelection.clear();
        for (const n of noteClipboard) {
          const next = { ...clone(n), id: C.id(), start: n.start - min + at };
          if (clip().notes.some((o) => o.pitch === next.pitch && Math.abs(o.start - next.start) < 1e-6)) continue;
          clip().notes.push(next);
          noteSelection.add(next.id);
        }
        clip().length = Math.max(clip().length, ...clip().notes.map((n) => n.start + n.duration));
      });
      return;
    }
    if (!clipboard?.length) throw Error("Copy clips first.");
    edit(() => {
      const min = Math.min(...clipboard.map((c) => c.start)), target = track();
      selection.clear();
      const copies=[];
      for (const c of clipboard) {
        const next = { ...clone(c), id: C.id(), start: c.start - min + beat };
        if (clipboard.length === 1 && target && (c.type === "audio" ? target.type === "audio" : target.type !== "audio")) next.trackId = target.id;
        if (!project.tracks.some((t) => t.id === next.trackId)) throw Error("The source track was removed. Select a compatible track.");
        copies.push(next);
      }
      const placed=P.groupMove(project.clips,copies,0,null,"length",4096);
      for(const next of placed){project.clips.push(next);selection.add(next.id);clipId=next.id}
    });
  }
  function removeSelection() {
    if (noteSelection.size && clip()?.type === "midi" && (transportScope === "clip" || view === "piano")) {
      edit(() => {
        clip().notes = clip().notes.filter((n) => !noteSelection.has(n.id));
        noteSelection.clear();
      });
      return;
    }
    if (!selection.size) return;
    edit(() => {
      project.clips = project.clips.filter((c) => !selection.has(c.id));
      selection.clear();
      clipId = null;
    });
  }
  const recordSettingIds=['dawPunch','dawNewTake','dawRecordAlong','dawCaptureSuppression','dawPitchEnabled','dawPitchRoot','dawPitchScale','dawPitchStrength','dawPitchRetune','dawPitchConfidence'];
  function syncRecordingOptions(){for(const id of recordSettingIds){const input=$(id),v=project.recordingOptions?.[id];if(input.type==='checkbox')input.checked=v===undefined?id==='dawRecordAlong':!!v;else if(input.tagName==='SELECT'){const value=v??input.querySelector('option').value;if([...input.options].some(o=>o.value===String(value)))input.value=value}else input.value=Number.isFinite(+v)&&v!==undefined?C.clamp(+v,+input.min,+input.max):input.getAttribute('value')}}
  for(const id of recordSettingIds)$(id).onchange=()=>{project.recordingOptions=Object.fromEntries(recordSettingIds.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));touch()};
  $('dawPitchCancel').onclick=()=>PitchCorrection.cancel();
  on('dawPitchOriginal',()=>{const c=clip();if(c?.type!=='audio'||!assets.has(c.originalAssetId))throw Error('This clip has no saved original to restore.');edit(()=>{c.assetId=c.originalAssetId;c.name=assets.get(c.assetId).name.slice(0,150)});status('Original audio restored. Undo returns to the corrected version.');});
  const cleanupSpecs=[['gate','Noise gate','checkbox'],['threshold','Gate threshold (dB)','number',-80,0,1],['attack','Gate attack (ms)','number',.1,100,.1],['hold','Gate hold (ms)','number',0,1000,1],['release','Gate release (ms)','number',5,2000,1],['suppression','Adaptive noise suppression','range',0,1,.01],['noiseFloor','Suppression noise floor (dB)','number',-80,-15,1]];
  for(const [key,label,type,min,max,step]of cleanupSpecs){const l=document.createElement('label');l.textContent=label;const input=document.createElement('input');input.id='dawCleanup_'+key;input.type=type;if(type!=='checkbox')Object.assign(input,{min,max,step});input.onchange=safe(()=>edit(()=>{const t=track();if(t){t.cleanup=AudioCleanup.settings(t.cleanup);t.cleanup[key]=type==='checkbox'?input.checked:C.clamp(+input.value,min,max)}},true));l.append(input);$('dawEffects').append(l)}
  on('dawPitchApply',async()=>{const c=clip();if(c?.type!=='audio')throw Error('Select a monophonic audio clip first.');pause();busy=true;try{status('Correcting pitch locally…');const a=assets.get(c.assetId),audio=await ctx(),buffer=await PitchCorrection.apply(a.buffer,audio,pitchOptions()),wav=C.wav(buffer),id=C.id();assets.set(id,{id,name:a.name+' · pitch corrected',buffer,wav});edit(()=>{c.originalAssetId||=a.id;c.assetId=id;c.name=(c.name+' · corrected').slice(0,150)});status('Pitch correction applied. Undo restores the original recording.')}finally{busy=false}});
  for (const [key, label, min, max, step] of effectSpecs) {
    const l = document.createElement("label");
    l.textContent = label;
    const input = document.createElement("input");
    input.id = "dawFX_" + key;
    input.type = "number";
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = track().fx[key];
    input.onchange = safe(() => edit(() => {
      if (!track()) return;
      track().fx[key] = C.clamp(+input.value, min, max);
    }, true));
    l.append(input);
    $("dawEffects").append(l);
  }
  // Advanced sound-shaping is opt-in so legacy projects keep their exact timbre.
  const envelopeDefaults={enabled:false,attack:.01,decay:.15,sustain:.65,release:.2};
  const sidechainDefaults={sourceId:"",threshold:-24,ratio:4,attack:.01,release:.18,mix:1};
  const advancedFX=[["lowHz","Low shelf frequency (Hz)",20,20000,1,180],["midHz","Mid frequency (Hz)",20,20000,1,1000],["midQ","Mid bandwidth (Q)",.1,20,.1,.7],["highHz","High shelf frequency (Hz)",20,20000,1,4500],["compThreshold","Compressor threshold (dB)",-100,0,.1,-24],["compRatio","Compressor ratio",1,20,.1,4],["compAttack","Compressor attack (s)",.001,1,.001,.003],["compRelease","Compressor release (s)",.01,1,.01,.25]];
  const envelopeBox=document.createElement("details");envelopeBox.innerHTML="<summary>ADSR envelope</summary><p class='hint'>Override the built-in envelope for instruments and samplers. Drum presets keep their original envelopes.</p>";
  const enableEnvelope=document.createElement("input");enableEnvelope.type="checkbox";enableEnvelope.id="dawEnvelopeEnabled";const envLabel=document.createElement("label");envLabel.textContent="Custom envelope";envLabel.append(enableEnvelope);envelopeBox.append(envLabel);
  enableEnvelope.onchange=safe(()=>edit(()=>{if(track()){track().envelope={...envelopeDefaults,...track().envelope,enabled:enableEnvelope.checked}}},true));
  for(const [k,lo,hi,step] of [["attack",0,5,.01],["decay",0,5,.01],["sustain",0,1,.01],["release",.001,4,.01]]){
    const l=document.createElement("label");l.textContent=k[0].toUpperCase()+k.slice(1)+(k==="sustain"?" (0–1)":" (s)");const input=document.createElement("input");input.id="dawEnv_"+k;Object.assign(input,{type:"number",min:lo,max:hi,step});input.onchange=safe(()=>edit(()=>{if(track())track().envelope={...envelopeDefaults,...track().envelope,[k]:C.clamp(+input.value,lo,hi)}},true));l.append(input);envelopeBox.append(l);
  }
  $("dawRelease").closest("label").after(envelopeBox);
  const fxBox=document.createElement("details");fxBox.innerHTML="<summary>Advanced EQ & compressor</summary><p class='hint'>Set the band frequencies and mid Q. Set Compression above zero to activate the compressor. Untouched settings keep the original preset behavior.</p>";
  for(const [key,label,min,max,step,def] of advancedFX){const l=document.createElement("label");l.textContent=label;const input=document.createElement("input");Object.assign(input,{type:"number",id:"dawAdvFX_"+key,min,max,step,placeholder:String(def)});input.onchange=safe(()=>edit(()=>{if(track()){if(input.value==="")delete track().fx[key];else track().fx[key]=C.clamp(+input.value,min,max)}},true));l.append(input);fxBox.append(l)}
  const duckBox=document.createElement("details");duckBox.innerHTML='<summary>Sidechain compressor</summary><p class="hint">Reduce this track when another track plays. Choose a detector track (pre-effects, pre-fader; muted/solo exclusions apply). Requires AudioWorklet. Full mix and wet stem export preserve the detector. Selected-clip preview and dry export omit external detectors.</p><label>Detector track<select id="dawSidechainSource" aria-label="Sidechain detector track"></select></label>';
  const duckSource=duckBox.querySelector("select");duckSource.onchange=safe(()=>edit(()=>{if(track())track().sidechain={...sidechainDefaults,...track().sidechain,sourceId:duckSource.value}},true));
  for(const [key,label,min,max,step] of [["threshold","Threshold (dB)",-60,0,1],["ratio","Ratio",1,20,.1],["attack","Attack (s)",.001,1,.001],["release","Release (s)",.01,2,.01],["mix","Compression mix",0,1,.01]]){const l=document.createElement("label");l.textContent=label;const n=document.createElement("input");Object.assign(n,{id:"dawSidechain_"+key,type:"number",min,max,step});n.onchange=safe(()=>edit(()=>{if(track())track().sidechain={...sidechainDefaults,...track().sidechain,[key]:C.clamp(+n.value,min,max)}},true));l.append(n);duckBox.append(l)}
  $("dawEffects").append(duckBox);
  const eqPlot=document.createElementNS("http://www.w3.org/2000/svg","svg");eqPlot.setAttribute("viewBox","0 0 240 112");eqPlot.setAttribute("role","img");eqPlot.setAttribute("aria-label","Three-band parametric equalizer response from 20 Hz to 20 kHz in decibels");eqPlot.classList.add("daw-eq-plot");fxBox.insertBefore(eqPlot,fxBox.children[2]||null);
  let eqPlotContext=null;
  function drawEQ(t){eqPlot.replaceChildren();if(!t)return;try{eqPlotContext??=new OfflineAudioContext(1,1,48000);const f=t.fx,frequencies=new Float32Array(128),magnitude=new Float32Array(128),phase=new Float32Array(128),dbs=new Float32Array(128);for(let i=0;i<128;i++)frequencies[i]=20*Math.pow(1000,i/127);
    for(const [kind,hz,gain,Q] of [["lowshelf",f.lowHz??180,f.low,.7],["peaking",f.midHz??1000,f.mid,f.midQ??.7],["highshelf",f.highHz??4500,f.high,.7]]){const filter=eqPlotContext.createBiquadFilter();filter.type=kind;filter.frequency.value=hz;filter.gain.value=gain;filter.Q.value=Q;filter.getFrequencyResponse(frequencies,magnitude,phase);for(let i=0;i<128;i++)dbs[i]+=20*Math.log10(Math.max(1e-8,magnitude[i]));filter.disconnect()}
    const make=(tag,attrs,text)=>{const el=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(text)el.textContent=text;eqPlot.append(el);return el};
    for(const v of [-24,0,24]){const y=45-v*1.5;make("line",{x1:22,x2:234,y1:y,y2:y,stroke:"currentColor","stroke-opacity":.15});make("text",{x:1,y:y+3,fill:"currentColor","font-size":9},String(v))}
    for(const [hz,label] of [[20,"20"],[200,"200"],[2000,"2k"],[20000,"20k"]]){const x=22+212*Math.log10(hz/20)/3;make("text",{x,y:98,fill:"currentColor","font-size":9,"text-anchor":hz===20?"start":hz===20000?"end":"middle"},label)}
    make("path",{fill:"none",stroke:"var(--green)","stroke-width":2,d:Array.from(dbs,(v,i)=>(i?"L":"M")+(22+212*i/127).toFixed(2)+" "+(45-C.clamp(v,-28,28)*1.5).toFixed(2)).join(" ")});
  }catch{eqPlot.setAttribute("aria-label","EQ response display not available in this browser")}}
  $("dawEffects").append(fxBox);
  function syncAdvanced(t){
    duckSource.replaceChildren();for(const [id,name] of [["","Off"],...project.tracks.filter(k=>k.id!==t?.id).map(k=>[k.id,k.name])]){const opt=document.createElement("option");opt.value=id;opt.textContent=name;duckSource.append(opt)}duckSource.value=t?.sidechain?.sourceId||"";duckSource.disabled=!t;
    for(const key of ["threshold","ratio","attack","release","mix"]){const n=$("dawSidechain_"+key);n.value=t?.sidechain?.[key]??sidechainDefaults[key];n.disabled=!t?.sidechain?.sourceId}
    enableEnvelope.checked=!!t?.envelope?.enabled;enableEnvelope.disabled=!t||["drums","audio"].includes(t.type);for(const k of ["attack","decay","sustain","release"]){$("dawEnv_"+k).value=t?.envelope?.[k]??envelopeDefaults[k];$("dawEnv_"+k).disabled=enableEnvelope.disabled||!enableEnvelope.checked}for(const [key] of advancedFX)$("dawAdvFX_"+key).value=t?.fx?.[key]??"";drawEQ(t)}
  const workspaceFocus=$("dawWorkspaceFocus");
  workspaceFocus.onchange=()=>{document.body.dataset.dawWorkspace=workspaceFocus.value;if(workspaceFocus.value==="compose"&&!clip()){status("Select a pattern before opening Compose.");workspaceFocus.value="both";document.body.dataset.dawWorkspace="both";return}requestAnimationFrame(()=>{renderPattern();durationLabel()})};
  $("dawArmTrack").onchange=safe(()=>edit(()=>{if(track()?.type!=="audio")return;for(const t of project.tracks)t.recordArmed=t===track()&&$("dawArmTrack").checked},true));
  on("dawPlay",()=>mobile()?play():transportPlay());
  on("dawStop", async () => {
    if (recordPending) cancelCountIn();
    if (recorder) await stopRecording();
    else pause();
    beat = 0;
    durationLabel();
  });
  on("dawRecord", record);
  on("dawUndo", () => history());
  on("dawRedo", () => history(true));
  on("dawPattern", () => {addPattern();showMobileScreen("pattern")});
  on("dawCopy", () => copy());
  on("dawCut", () => copy(true));
  on("dawPaste", paste);
  on("dawDelete", removeSelection);
  on("dawDuplicate", () => {
    if (noteMode() && noteSelection.size) { duplicateNotes(); return; }
    const chosen = project.clips.filter((c) => selection.has(c.id));
    if (!chosen.length) throw Error("Select a clip first.");
    edit(() => {
      selection.clear();
      const min=Math.min(...chosen.map(c=>c.start)),max=Math.max(...chosen.map(c=>c.start+c.length)),copies=chosen.map(c=>({...clone(c),id:C.id()}));
      for(const next of P.groupMove(project.clips,copies,max-min,null,'length',4096)){project.clips.push(next);selection.add(next.id);clipId=next.id}
    });
  });
  on("dawInspectorButton", () => panel("inspector"));
  on("dawCloseInspector", () => panel("inspector"));
  $("dawShade").onclick=()=>setPanel("",true);
  on("dawCloseLibrary",()=>setPanel("",true));
  on("dawMobileSounds",()=>panel("instruments"));
  on("dawMobileTrack",()=>{$("dawAddDialog").showModal()});
  on("dawMobileMixer",()=>{$("dawMixer")?.click()});

  on("dawMobileArrangeView",()=>showMobileScreen("arrange"));
  on("dawMobilePatternView",()=>showMobileScreen("pattern"));
  for(const [id,modal] of [["dawMobileMenu","dawMobileMenuDialog"],["dawMobileSession","dawMobileSessionDialog"],["dawMobileArrange","dawMobileArrangeDialog"],["dawMobilePattern","dawMobilePatternDialog"]]){
    on(id,()=>{$(modal).showModal()});
  }
  const mobileMenuActions={
    dawMobileSettings:()=>window.KitSettings?.open(),
    dawMobileWorkspace:()=>window.DinnerWorkshop?.open("projects"),
    dawMobileNotepad:()=>$("notepadLauncher")?.click()
  };
  for(const button of document.querySelectorAll("[data-daw-mobile-action]")){
    button.onclick=()=>{
      const action=button.dataset.dawMobileAction;
      button.closest("dialog")?.close();
      if(mobileMenuActions[action])mobileMenuActions[action]();
      else $(action)?.click();
    };
  }
  on("dawMobileMove",()=>{
    mobileMove=!mobileMove;
    syncMobileMove();
    $("dawMobileArrangeDialog").close();
    status(mobileMove?"Move clips on. Drag clips or their right edges.":"Move clips off. Swipe to scroll, tap to select.");
  });
  on("dawMobilePianoScroll",()=>{
    mobilePianoScroll=!mobilePianoScroll;
    document.body.dataset.dawPianoScroll=String(mobilePianoScroll);
    $("dawMobilePianoScroll").setAttribute("aria-pressed",String(mobilePianoScroll));
  });
  on("dawMobileKeys",()=>{
    mobileKeys=!mobileKeys;
    document.body.dataset.dawKeys=String(mobileKeys);
    $("dawMobileKeys").setAttribute("aria-pressed",String(mobileKeys));
  });
  const phoneControls=[
    ["dawMobileSessionFields",["dawRecordAlong","dawMidiRecord","dawMasterSlider","dawTempo","dawMeter","dawVibe","dawLoop","dawMetro","dawSessionSettings"]],
    ["dawMobileArrangeFields",["dawBoxSelect","dawSplit","dawCopy","dawCut","dawPaste","dawDuplicate","dawDelete","dawSnap","dawGrid","dawTrackZoom","dawZoom","dawZoomOut","dawZoomIn","dawZoomFit"]],
    ["dawMobilePatternFields",["dawBeatRows","dawLoopBarHint","dawBeatColumns","dawBeatZoom","dawBeatWidth","dawNoteBox","dawNoteDuplicate","dawNoteDelete","dawBarDuplicate","dawBarFill","dawPianoHeight","dawPatternSeek","dawPianoZoom","dawPatternLength","dawQuantize","dawQuantizeStrength","dawScaleRoot","dawScaleHighlight","dawVelocityVisible","dawGhostNotes","dawChordType","dawBuildChord","dawHumanize","dawTransposeDown","dawTransposeUp","dawSelectNotes","dawClearNotes","dawKeyVelocity","dawInspectorButton"]]
  ].map(([target,ids])=>[$(target),ids.map(id=>{
    const control=$(id),node=control.closest("label")||control,home=document.createComment(id);
    node.before(home);
    return {node,home};
  })]);
  let controlsInSheets=false;
  function syncPhoneControls(){
    const phone=mobile();
    if(phone===controlsInSheets)return;
    controlsInSheets=phone;
    for(const [sheet,entries] of phoneControls){
      for(const {node,home} of entries){if(phone)sheet.append(node);else home.after(node)}
      if(!phone)sheet.closest("dialog")?.close();
    }
    $("dawPlay").title=phone?"Play or pause song":"Play / pause · Space";
    if(playing&&previewClipId)$("dawPlay").textContent=phone?"Play":"Pause clip";
    if(phone)showMobileScreen(mobileScreen,false);
    else setPanel();
  }
  for(const id of ["dawSplit","dawCopy","dawCut","dawPaste","dawDuplicate","dawDelete","dawBoxSelect","dawSessionSettings","dawInspectorButton"]){
    $(id).addEventListener("click",()=>{if(mobile())$(id).closest(".daw-mobile-sheet")?.close()},{capture:true});
  }
  syncPhoneControls();
  syncMobileMove();
  window.addEventListener("resize",syncPhoneControls);

  for (const b of document.querySelectorAll("[data-daw-add]")) b.onclick = safe(async () => {
    $("dawAddDialog").close();
    await addTrackWithEditor(b.dataset.dawAdd);
  });
  on("dawImportAudio", () => $("dawAudioFiles").click());
  $("dawAudioFiles").onchange = safe(async (e) => {
    try {
      await addAudioFiles([...e.target.files]);
    } finally {
      e.target.value = "";
    }
  });
  on("dawImportMidi", () => $("dawMidiFile").click());
  $("dawMidiFile").onchange = safe(async (e) => {
    try {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 5e6) throw Error("Choose a MIDI file smaller than 5 MB.");
      const imported = C.parseMidi(await f.arrayBuffer());
      const chosen=await chooseInstrumentEditor(f.name);if(!chosen)return;
      for(const c of imported.clips)if(c.type === "midi")c.editorView=chosen;
      imported.name = f.name.replace(/\.midi?$/i, "").slice(0, 150);
      const data = { format: "dinnerplate-music-project", version: 1, project: imported, assets: [] };
      if (library) await library.import(data);
      else await restore(data);
    } finally {
      e.target.value = "";
    }
  });
  on("dawOpen", () => $("dawProjectFile").click());
  async function importOtherProject(f) {
    if (recorder || recordPending) throw Error("Finish recording before importing a project.");
    status("Reading " + f.name + "…");
    if (!window.ProjectBridge) throw Error("The project importer is still loading. Try again.");
    const audio = /\.dinneraudio$/i.test(f.name), board = audio ? null : await ProjectBridge.boardFiles(f);
    const files = audio ? [await ProjectBridge.audioFile(f)] : board.files;
    await addAudioFiles(files, null, beat, false, true);
    status(audio ? "Added the audio project as a rendered clip on a new track." : "Added " + files.length + " sound" + (files.length === 1 ? "" : "s") + " from the soundboard, one track each.");
  }
  $("dawProjectFile").onchange = safe(async (e) => {
    try {
      const f = e.target.files[0];
      if (!f) return;
      if (/\.(dinneraudio|dinnerboard)$/i.test(f.name)) { await importOtherProject(f); return; }
      if (f.size > 21e7) throw Error("Use projects smaller than 210 MB.");
      const data = JSON.parse(await f.text());
      C.validate(data.project);
      if (library) await library.import(data);
      else await restore(data);
    } finally {
      e.target.value = "";
    }
  });
  on("dawSave", backup);
  on("dawBackupExport", backup);
  const mastering=document.createElement("details");mastering.className="daw-mastering-controls";mastering.innerHTML='<summary>Mastering & delivery loudness</summary><p class="hint">Measure the selected export range locally. Normalization is optional, applied only to the stereo mix export (not stems or project media). The 4× interpolated peak is an estimate, not certified true-peak compliance. MP3 encoding may introduce additional peaks.</p><label><input id="dawNormalize" type="checkbox"> Normalize stereo mix on export</label><label>Target integrated LUFS <input id="dawLoudnessTarget" aria-label="Target integrated LUFS" type="number" min="-36" max="-5" step=".1" value="-14"></label><label>Estimated peak ceiling (dBTP) <input id="dawPeakCeiling" aria-label="Estimated peak ceiling" type="number" min="-12" max="0" step=".1" value="-1"></label><button id="dawAnalyzeLoudness" type="button">Analyze mix (no download)</button><p id="dawLoudnessReport" role="status" aria-live="polite"></p>';
  $("dawRender").before(mastering);
  on("dawAnalyzeLoudness",()=>renderAudio(null,false,true));
  on("dawExport", () => {
    $("dawExportStatus").textContent = "";
    $("dawExportDialog").showModal();
  });
  on("dawRender", () => renderAudio());
  on("dawMidiExport", () => download(C.midi(project), filename() + ".mid", "audio/midi"));
  on("dawStems", () => {
    const host = $("dawExportStatus");
    host.replaceChildren();
    const label=document.createElement("label");label.textContent="Stem processing ";
    const mode=document.createElement("select");mode.setAttribute("aria-label","Stem processing");
    for(const [v,label] of [["wet","Wet · as mixed"],["dry","Dry · no track or bus effects"]]){const o=document.createElement("option");o.value=v;o.textContent=label;mode.append(o)}
    label.append(mode);host.append(label);
    const hint=document.createElement("p");hint.textContent="Every stem uses the same selected song range, sample rate and tail. ZIP contains WAV files. Wet stems include track and bus processing; nonlinear shared effects may differ from the full mix. Sidechain detector tracks are included silently.";host.append(hint);
    const all=document.createElement("button");all.textContent="Download all stems (ZIP)";all.onclick=safe(()=>exportStems(mode.value));host.append(all);
    for (const t of project.tracks) {
      const b = document.createElement("button");
      b.textContent = "Export · " + t.name;
      b.style.display = "block"; b.style.marginTop = "8px";
      b.onclick = safe(() => renderAudio(t.id));
      host.append(b);
    }
  });
  async function exportStems(mode){
    if(recorder||recordPending)throw Error("Finish recording before export.");
    if(!window.JSZip)throw Error("The bundled ZIP module is unavailable.");
    pause();const source=clone(project);
    const from=$("dawExportRange").value==="loop"?source.loopStart:0,to=$("dawExportRange").value==="loop"?source.loopEnd:C.end(source),tail=C.clamp(+$("dawTail").value||0,0,10),rate=+$("dawSampleRate").value,depth=+$("dawBitDepth").value;
    const frames=Math.ceil(((to-from)*60/source.tempo+tail)*rate);
    if(frames*8>268435456||frames*2*(depth/8)*source.tracks.length>268435456)throw Error("Stem ZIP exceeds the 256 MB audio budget. Use a shorter loop range or lower sample rate.");
    if(!source.tracks.length)throw Error("Add a track first.");
    E.assertPlugins(source);busy=true;
    const zip=new window.JSZip(),host=$("dawExportStatus");
    try{
      for(let i=0;i<source.tracks.length;i++){
        const p=clone(source),id=p.tracks[i].id,{selected,detectorOnly}=isolateTrack(p,id,mode==="dry");
        if(mode==="dry"){selected.fx=C.track().fx;selected.cleanup=undefined;delete selected.sidechain;selected.plugins=selected.plugins.filter(s=>s.type==="instrument");selected.bus="";selected.sends={};selected.gain=1;selected.pan=0;selected.automation={gain:[],pan:[],lowpass:[]};p.master=1;p.buses=[]}
        host.textContent="Rendering stem "+(i+1)+" of "+source.tracks.length+" · "+selected.name;
        const offline=new OfflineAudioContext(2,frames,rate);
        const g=await E.graph(offline,p,assets,from,to,offline.destination,0,{bypassMaster:mode==="dry",detectorOnly});
        try{g.pump(to);const buffer=await offline.startRendering();const wave=C.wav(buffer,depth),name=selected.name.replace(/[^\p{L}\p{N} _-]/gu,"").trim()||"Track";zip.file(String(i+1).padStart(2,"0")+" - "+name+".wav",wave)}
        finally{g.dispose()}
      }
      host.textContent="Packing aligned stems…";const result=await zip.generateAsync({type:"blob",compression:"STORE"});download(result,filename()+" - "+mode+" stems.zip","application/zip");host.textContent="ZIP downloaded · "+source.tracks.length+" aligned WAV stems · "+(frames/rate).toFixed(3)+" s each";status("Stems exported.");
    }catch(e){host.textContent="Stem export failed: "+e.message;throw e}
    finally{busy=false}
  }
  on("dawHelp", () => $("dawHelpDialog").showModal());
  on("dawDownloadLocal", () => window.KitLocalDownload.download());
  on("dawSessionSettings", () => $("dawSetupDialog").showModal());
  for (const d of document.querySelectorAll("dialog")) {
    d.querySelector("[data-close]").onclick = () => d.close();
    d.addEventListener("click", (e) => {
      if (e.target === d) d.close();
    });
  }
  $("dawPresetSearch").oninput = renderPresets;
  $("dawPresetFamily").onchange = renderPresets;
  function verticalStyles(){
    document.body.style.setProperty('--daw-track-height',trackHeight()+'px');document.body.style.setProperty('--daw-beat-height',Math.max(24,(mobile()?38:32)*beatHeightZoom/100)+'px');
    $('dawPianoGrid').style.setProperty('--note-row',pianoRowHeight()+'px');
    $('dawPlayhead').style.height=Math.max(($('dawArrangement').clientHeight||0)-RULER_H,project.tracks.length*trackHeight())+'px';if($('dawLoopShade'))$('dawLoopShade').style.height=$('dawPlayhead').style.height;
    $('dawTrackZoomValue').textContent=trackHeightZoom+'%';$('dawBeatZoomValue').textContent=beatHeightZoom+'%';$('dawPianoHeightValue').textContent=pianoHeightZoom+'%';
  }
  let viewSaveTimer;function saveView(){clearTimeout(viewSaveTimer);viewSaveTimer=setTimeout(()=>{try{localStorage.setItem('dinnerplate:daw:view',JSON.stringify({trackHeightZoom,beatHeightZoom,pianoHeightZoom,px,pianoPx,beatStepZoom}));}catch{}},150);}
  try{const v=JSON.parse(localStorage.getItem('dinnerplate:daw:view')||'{}');trackHeightZoom=C.clamp(+v.trackHeightZoom||100,60,200);beatHeightZoom=C.clamp(+v.beatHeightZoom||100,50,200);pianoHeightZoom=C.clamp(+v.pianoHeightZoom||100,50,200);px=C.clamp(+v.px||36,16,120);pianoPx=C.clamp(+v.pianoPx||60,20,200);beatStepZoom=C.clamp(+v.beatStepZoom||100,50,300);}catch{}
  for(const [id,value]of [['dawTrackZoom',trackHeightZoom],['dawBeatZoom',beatHeightZoom],['dawPianoHeight',pianoHeightZoom],['dawZoom',px],['dawPianoZoom',pianoPx]])$(id).value=value;$('dawPianoZoomValue').textContent=Math.round(pianoPx/60*100)+'%';
  $('dawTrackZoom').oninput=()=>{trackHeightZoom=C.clamp(+$('dawTrackZoom').value,60,200);verticalStyles();saveView();};
  $('dawBeatZoom').oninput=()=>{beatHeightZoom=C.clamp(+$('dawBeatZoom').value,50,200);verticalStyles();saveView();};
  $('dawPianoHeight').oninput=()=>{const roll=$('dawPianoRoll'),center=(roll.scrollTop+roll.clientHeight/2)/pianoRowHeight();pianoHeightZoom=C.clamp(+$('dawPianoHeight').value,50,200);verticalStyles();saveView();cancelAnimationFrame(verticalFrame);verticalFrame=requestAnimationFrame(()=>{renderPattern();roll.scrollTop=Math.max(0,center*pianoRowHeight()-roll.clientHeight/2);});};
  window.addEventListener('resize',verticalStyles);
  $("dawZoom").oninput = () => {
    px = +$("dawZoom").value;
    renderTracks();
  };
  $("dawQuality").onchange = safe(async () => {
    disposeLive();
    if (playing) await restart();
  });
  $('dawVibe').onchange=()=>{document.body.classList.toggle('vibe-mode',$('dawVibe').checked);document.body.style.setProperty('--vibe','0');};
  $("dawGrid").onchange = renderPattern;
  $("dawBeatBar").onchange = renderPattern;
  for (const b of document.querySelectorAll("[data-daw-view]")) b.onclick = () => setEditorMode(b.dataset.dawView);
  on("dawQuantize", () => {
    if (clip()?.type !== "midi") return;
    edit(() => {
      for (const n of clip().notes.filter((n2) => !noteSelection.size || noteSelection.has(n2.id))) {
        const strength=C.clamp(+$("dawQuantizeStrength").value||0,0,100)/100;
        n.start += (C.snap(n.start, +$("dawGrid").value)-n.start)*strength;
        n.duration = Math.max(0.0625,n.duration+(C.snap(n.duration,+$("dawGrid").value)-n.duration)*strength);
      }
    });
  });
  on("dawHumanize", () => {
    if (clip()?.type !== "midi") return;
    edit(() => {
      for (const n of clip().notes.filter((n2) => !noteSelection.size || noteSelection.has(n2.id))) n.velocity = C.clamp(Math.round(n.velocity + (Math.random() - 0.5) * 18), 1, 127);
    });
  });
  on("dawSelectNotes", () => {
    noteSelection.clear();
    for (const n of clip()?.notes || []) noteSelection.add(n.id);
    renderPattern();
    renderInspector();window.DAWMixer?.sync();
  });
  on("dawClearNotes", () => {
    if (clip()?.type !== "midi" || !confirm(view==="beat"?"Clear notes in the selected bar? Other bars are kept. Undo restores them.":"Clear all notes in this pattern? Undo restores them.")) return;
    edit(() => {
      const offset=(+$("dawBeatBar").value||0)*project.meter;
      clip().notes = view==="beat"?clip().notes.filter(n=>n.start<offset||n.start>=offset+project.meter):[];
      noteSelection.clear();
    });
  });
  for (const [id, delta] of [["dawTransposeDown", -12], ["dawTransposeUp", 12]]) on(id, () => {
    const c = clip(), t = track();
    if (c?.type !== "midi") return;
    if (t?.type === "drums") {
      if (shiftTrackPitch(delta)) status("Drum notes choose drum sounds, so the octave buttons tune the whole kit · " + $("dawPitchReadout").textContent + ".");
      return;
    }
    const chosen = c.notes.filter((n) => !noteSelection.size || noteSelection.has(n.id));
    if (!chosen.length) { status("Add or select notes first."); return; }
    if (chosen.some((n) => n.pitch + delta < 0 || n.pitch + delta > 127)) throw Error("Some notes would pass the " + (delta < 0 ? "lowest note (C-1)" : "highest note (G9)") + ", so nothing moved. Select fewer notes or move them the other way.");
    const moving = new Set(chosen.map((n) => n.id));
    let replaced = 0;
    edit(() => {
      for (const n of chosen) n.pitch += delta;
      const before = c.notes.length;
      c.notes = c.notes.filter((o) => moving.has(o.id) || !chosen.some((n) => n.pitch === o.pitch && Math.abs(n.start - o.start) < 1e-6));
      replaced = before - c.notes.length;
    });
    status("Moved " + chosen.length + " note" + (chosen.length === 1 ? "" : "s") + " " + (delta < 0 ? "down" : "up") + " an octave" + (replaced ? " · replaced " + replaced + " identical note" + (replaced === 1 ? "" : "s") + " already there" : "") + ".");
  });
  for (const [id, key, convert] of [["dawTrackName", "name", (v) => v.trim().slice(0, 150) || "Track"], ["dawGain", "gain", (v) => C.clamp((+v || 0) / 100, 0, MAXG)], ["dawPan", "pan", (v) => C.clamp(+v / 100, -1, 1)], ["dawTranspose", "transpose", (v) => Math.round(C.clamp(+v, -48, 48))], ["dawAttack", "attack", (v) => C.clamp(+v, 0, 5)], ["dawRelease", "release", (v) => C.clamp(+v, 0.1, 4)], ["dawSamplerRoot", "root", (v) => Math.round(C.clamp(+v, 0, 127))]]) $(id).onchange = safe(() => {
    if (!track()) return;
    edit(() => {
      track()[key] = convert($(id).value);
      if(key==="name")track().customName=true;
    }, ["gain", "pan"].includes(key));
  });
  for (const [id, key] of [["dawMute", "muted"], ["dawSolo", "solo"]]) on(id, () => {
    if (track()) edit(() => {
      track()[key] = !track()[key];
    }, true);
  });
  for (const [id, delta] of [["dawTrackUp", -1], ["dawTrackDown", 1]]) on(id, () => {
    const index = project.tracks.findIndex((t) => t.id === trackId), to = index + delta;
    if (index < 0 || to < 0 || to >= project.tracks.length) return;
    edit(() => {
      const [t] = project.tracks.splice(index, 1);
      project.tracks.splice(to, 0, t);
    });
  });
  on("dawCloneTrack",()=>cloneTrack(trackId));
  on("dawDeleteTrack", () => {
    const t = track();
    if (!t || !confirm("Delete track \u201C" + t.name + "\u201D and its clips? Undo restores it.")) return;
    edit(() => {
      project.tracks = project.tracks.filter((x) => x.id !== t.id);
      project.clips = project.clips.filter((c) => c.trackId !== t.id);
      trackId = project.tracks[0]?.id;
      clipId = project.clips[0]?.id;
      selection.clear();
    }, true);
  });
  for (const [id, key, convert] of [["dawClipName", "name", (v) => v.trim().slice(0, 150) || "Clip"], ["dawClipStart", "start", (v) => Math.max(0, +v)], ["dawClipGain", "gain", (v) => C.clamp((+v || 0) / 100, 0, MAXG)], ["dawClipOffset", "offset", (v) => Math.max(0, +v)], ["dawFadeIn", "fadeIn", (v) => Math.max(0, +v)], ["dawFadeOut", "fadeOut", (v) => Math.max(0, +v)], ["dawPatternLength", "editorLength", (v) => C.clamp(+v, 0.25, 4096)]]) $(id).onchange = safe(() => {
    if (!clip()) return;
    edit(() => {
      const c = clip();
      c[key] = convert($(id).value);
      if (c.type === "audio") {
        const a = assets.get(c.assetId);
        if (c.offset >= a.buffer.duration) throw Error("Offset must be inside the source audio.");
        c.length = Math.min(c.length, (a.buffer.duration - c.offset) * project.tempo / 60);
      }
    }, true);
  });
  for (const [id, key] of [["dawNoteVelocity", "velocity"], ["dawNoteLength", "duration"]]) $(id).onchange = safe(() => {
    if (!noteSelection.size || clip()?.type !== "midi") return;
    edit(() => {
      for (const n of clip().notes) if (noteSelection.has(n.id)) n[key] = key === "velocity" ? C.clamp(+$("dawNoteVelocity").value, 1, 127) : noteDuration(n,C.clamp(+$("dawNoteLength").value,.0625,128));
    });
  });
  $("dawName").onchange = safe(() => edit(() => {
    project.name = $("dawName").value.trim().slice(0, 150) || "Untitled song";
  }));
  $("dawTempo").onchange = safe(() => edit(() => {
    const next = C.clamp(+$("dawTempo").value, 30, 300), ratio = next / project.tempo;
    for (const c of project.clips) if (c.type === "audio") c.length *= ratio;
    project.tempo = next;
  }, true));
  $("dawMeter").onchange = safe(() => edit(() => {
    project.meter = +$("dawMeter").value;
  }, true));
  $("dawLoop").onchange = safe(() => edit(() => {
    project.loop = $("dawLoop").checked;
  }, true));
  let masterBefore=null;$('dawMasterSlider').oninput=()=>{if(busy||recorder)return;masterBefore??=project.master;project.master=C.clamp(volFromSlider($('dawMasterSlider').value)/100,0,MAXG);$('dawMaster').value=Math.round(project.master*100);$('dawMasterOutput').value=$('dawMaster').value;const audio=playing?graph:liveGraph;if(audio)audio.master.gain.value=project.master};$('dawMasterSlider').onchange=safe(()=>{if(masterBefore===null)return;const next=project.master;project.master=masterBefore;masterBefore=null;edit(()=>{project.master=next},true)});
  for (const [id, key, convert] of [["dawBars", "bars", (v) => Math.round(C.clamp(+v, 1, 128))], ["dawSwing", "swing", (v) => C.clamp(+v / 100, 0, 0.7)], ["dawMaster", "master", (v) => C.clamp((+v || 0) / 100, 0, MAXG)], ["dawLoopStart", "loopStart", (v) => Math.max(0, +v)], ["dawLoopEnd", "loopEnd", (v) => Math.max(0.25, +v)]]) $(id).onchange = safe(() => edit(() => {
    project[key] = convert($(id).value);
  }, true));
  $("dawAutomationParam").onchange = renderAutomation;
  on("dawAutomationAdd", () => {
    if (!track()) return;
    edit(() => {
      const t = track(), key = $("dawAutomationParam").value, value = key === "gain" ? t.gain : key === "pan" ? t.pan : t.fx[key], at = C.snap(currentBeat(), +$("dawGrid").value), a = (t.automation[key]??=[]), point = a.find((p) => Math.abs(p.beat - at) < 1e-3);
      if (point) point.value = value;
      else a.push({ beat: at, value });
      a.sort((a2, b) => a2.beat - b.beat);
    }, true);
  });
  on("dawAutomationClear", () => {
    if (track()) edit(() => {
      track().automation[$("dawAutomationParam").value] = [];
    }, true);
  });
  on("dawOctaveDown", () => setOctave(octave - 1));
  on("dawOctaveUp", () => setOctave(octave + 1));
  on("dawDemo", () => $("dawProjectFile").click());
  void (() => {
    edit(() => {
      const drums = addTrackInternal("drums");
      drums.name = "Demo drums";
      const dc = project.clips.find((c) => c.trackId === drums.id);
      dc.length = 16;
      for (let bar = 0; bar < 4; bar++) {
        for (let i = 0; i < 16; i += 2) dc.notes.push({ id: C.id(), pitch: 42, start: bar * 4 + i * 0.25, duration: 0.15, velocity: i % 4 ? 65 : 90 });
        for (const [pitch, steps] of [[36, [0, 6, 8, 14]], [38, [4, 12]]]) for (const step of steps) dc.notes.push({ id: C.id(), pitch, start: bar * 4 + step * 0.25, duration: 0.2, velocity: 100 });
      }
      const bass = addTrackInternal("instrument");
      bass.program = 38;
      bass.name = "Demo synth bass";
      const bc = project.clips.find((c) => c.trackId === bass.id);
      for (let bar = 0; bar < 4; bar++) for (const step of [0, 1.5, 2.5]) bc.notes.push({ id: C.id(), pitch: [36, 41, 43, 38][bar], start: bar * 4 + step, duration: 0.75, velocity: 88 });
      clipId = dc.id;
      trackId = drums.id;
      selection.clear();
      selection.add(dc.id);
      view = "beat";
    }, true);
    status("Original drum and bass pattern added. All notes remain editable.");
  });
  let resizeDrag = null;
  $("dawEditorResize").onpointerdown = (e) => {
    resizeDrag = { id: e.pointerId, y: e.clientY, height: document.querySelector(".pattern-editor").getBoundingClientRect().height };
    $("dawEditorResize").setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  $("dawEditorResize").onpointermove = (e) => {
    if (!resizeDrag || e.pointerId !== resizeDrag.id) return;
    document.querySelector(".pattern-editor").style.height = C.clamp(resizeDrag.height + resizeDrag.y - e.clientY, 170, window.innerHeight * 0.65) + "px";
  };
  for (const type of ["pointerup", "pointercancel"]) $("dawEditorResize").addEventListener(type, () => resizeDrag = null);
  $("dawEditorResize").onkeydown = (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const el = document.querySelector(".pattern-editor");
      el.style.height = C.clamp(el.getBoundingClientRect().height + (e.key === "ArrowUp" ? 20 : -20), 170, window.innerHeight * 0.65) + "px";
    }
  };
  on("dawRefreshInputs", async () => {
    if (!navigator.mediaDevices?.enumerateDevices) throw Error("Input enumeration is not available.");
    const list = await navigator.mediaDevices.enumerateDevices(), select = $("dawMicDevice"), old = select.value;
    select.replaceChildren();
    const initial = document.createElement("option");
    initial.value = "";
    initial.textContent = "System default";
    select.append(initial);
    for (const d of list.filter((d2) => d2.kind === "audioinput")) {
      const o = document.createElement("option");
      o.value = d.deviceId;
      o.textContent = d.label || "Microphone " + select.options.length;
      select.append(o);
    }
    select.value = old;
    $("dawDeviceStatus").textContent = "Input names appear after microphone permission is granted.";
  });
  on("dawMidiConnect", async () => {
    if (!navigator.requestMIDIAccess) throw Error("Web MIDI is unavailable here; use the on-screen keyboard.");
    midiAccess = await navigator.requestMIDIAccess({ sysex: false });
    const select = $("dawMidiInput");
    select.replaceChildren();
    const all = document.createElement("option");
    all.value = "all";
    all.textContent = "All connected inputs";
    select.append(all);
    const refresh = () => {
      for (const input of midiAccess.inputs.values()) {
        if (![...select.options].some((o) => o.value === input.id)) {
          const o = document.createElement("option");
          o.value = input.id;
          o.textContent = input.name || "MIDI input";
          select.append(o);
        }
        input.onmidimessage = safe((e) => {
          if (select.value !== "all" && select.value !== input.id) return;
          const [s, n, v] = e.data, key = "midi:" + input.id + ":" + n;
          if ((s & 240) === 144 && v) startKey(key, n, v);
          else if ((s & 240) === 128 || (s & 240) === 144 && !v) stopKey(key);
        });
      }
    };
    refresh();
    midiAccess.onstatechange = refresh;
    $("dawDeviceStatus").textContent = midiAccess.inputs.size + " MIDI input(s) connected";
    status("MIDI input enabled.");
  });
  async function pluginList() {
    const host = $("dawPluginList");
    host.replaceChildren();
    const t = track();
    if (!t) {
      host.textContent = "Select a track first.";
      return;
    }
    for (const slot of t.plugins) {
      const section = document.createElement("section");
      section.className = "plugin-slot";
      const title = document.createElement("h3");
      title.textContent = slot.name + " \xB7 " + slot.type;
      section.append(title);
      const actions = document.createElement("div");
      actions.className = "button-pair";
      for (const [name, fn] of [[slot.bypass ? "Enable" : "Bypass", () => edit(() => {
        slot.bypass = !slot.bypass;
      }, true)], ["Remove", () => edit(() => {
        t.plugins = t.plugins.filter((s) => s.id !== slot.id);
      }, true)]]) {
        const b2 = document.createElement("button");
        b2.textContent = name;
        b2.onclick = safe(() => {
          fn();
          pluginList();
        });
        actions.append(b2);
      }
      section.append(actions);
      const b = document.createElement("button");
      b.textContent = "Load parameter controls";
      b.onclick = safe(async () => {
        if (!$("dawTrustPlugin").checked) throw Error("Confirm you trust this plugin before enabling its code.");
        E.trust(slot.source);
        const audio = await ctx();
        await audio.resume();
        const instance = await E.plugin(audio, slot);
        try {
          const infos = await instance.audioNode.getParameterInfo(), values = await instance.audioNode.getParameterValues(false);
          for (const [id, info] of Object.entries(infos)) {
            const label = document.createElement("label");
            label.textContent = info.label || id;
            const input = document.createElement("input");
            input.type = "number";
            input.min = info.minValue ?? 0;
            input.max = info.maxValue ?? 1;
            input.step = info.discreteStep || "any";
            input.value = slot.parameters?.[id] ?? values[id]?.value ?? info.defaultValue ?? 0;
            input.onchange = safe(() => {
              edit(() => {
                slot.parameters ||= {};
                slot.parameters[id] = C.clamp(+input.value, +(info.minValue ?? 0), +(info.maxValue ?? 1));
              }, true);
            });
            label.append(input);
            section.append(label);
          }
          b.disabled = true;
        } finally {
          instance.audioNode.destroy?.();
          instance.destroy?.();
        }
      });
      section.append(b);
      host.append(section);
    }
  }
  function syncPluginTrust(){const trusted=$("dawTrustPlugin").checked;$("dawPluginOptions").hidden=!trusted;$("dawTrustPlugin").setAttribute('aria-expanded',String(trusted));if(trusted)pluginList();else $("dawPluginList").replaceChildren()}
  $("dawTrustPlugin").onchange=syncPluginTrust;
  on("dawPlugins", () => {
    syncPluginTrust();
    $("dawPluginDialog").showModal();
  });
  on("dawChoosePlugin", () => {
    if (!$("dawTrustPlugin").checked) throw Error("Confirm you trust the code, then choose a local plugin.");
    if (!track()) throw Error("Select a track first.");
    $("dawPluginFile").click();
  });
  $("dawPluginFile").onchange = safe(async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (!$("dawTrustPlugin").checked) throw Error("Confirm you trust the plugin code first.");
      if (file.size > 2e6) throw Error("Use self-contained WAM modules smaller than 2 MB.");
      const source = await file.text(), t = track();
      if (t.plugins.length >= 4) throw Error("Four plugin slots per track.");
      if ($("dawPluginType").value === "instrument" && t.plugins.some((p) => p.type === "instrument")) throw Error("Use one instrument plugin per track.");
      const editorMode=$("dawPluginType").value === "instrument" ? await chooseInstrumentEditor(file.name) : null;
      if($("dawPluginType").value === "instrument" && !editorMode)return;
      E.trust(source);
      const audio = await ctx(), slot = { id: C.id(), name: file.name.slice(0, 150), source, type: $("dawPluginType").value, parameters: {}, bypass: false };
      const instance = await E.plugin(audio, slot);
      slot.name = String(instance.descriptor?.name || file.name).slice(0, 150);
      instance.audioNode.destroy?.();
      instance.destroy?.();
      edit(() => {const target=editorMode && t.type === "audio" ? addTrackInternal("instrument") : t;target.plugins.push(slot);if(editorMode)selectTrackPattern(target,editorMode)}, true);
      await pluginList();
      status("Local WAM plugin added.");
    } finally {
      e.target.value = "";
    }
  });
  on("dawEnablePlugins", () => {
    if (!$("dawTrustPlugin").checked) throw Error("Confirm you trust the plugin code in this project.");
    for (const t of project.tracks) for (const s of t.plugins) E.trust(s.source);
    status("Project plugins enabled for this session.");
  });
  on("dawExamplePlugin", () => download(`/* dinnerplate example WAM 2 effect. CC0-1.0; you may use and modify it commercially. Single-file, no network dependencies. */
export default class LocalGain{static get isWebAudioModuleConstructor(){return true}static async createInstance(groupId,ctx,state){const node=ctx.createGain();node.gain.value=state?.gain??1;node.getParameterInfo=async()=>({gain:{id:'gain',label:'Gain',minValue:0,maxValue:2,defaultValue:1}});node.getParameterValues=async()=>({gain:{id:'gain',value:node.gain.value}});node.setParameterValues=async p=>{if(p.gain)node.gain.value=p.gain.value};node.getState=async()=>({gain:node.gain.value});node.destroy=()=>node.disconnect();return{audioNode:node,descriptor:{name:'Local Gain',vendor:'dinnerplate'},destroy(){node.disconnect()}}}}`, "dinnerplate-local-gain-wam.js", "text/javascript"));
  commands = [["Minimize or expand instruments", () => setPanelMin("library", !panelState.library)], ["Minimize or expand track properties", () => setPanelMin("inspector", !panelState.inspector)], ["Edit track waveform", () => $("dawEditWaveform").click()], ["Add track…", () => $("dawAddDialog").showModal()], ["Loop selected clip", () => { const c = clip(); if (!c) throw Error("Select a clip first."); edit(() => { project.loopStart = c.start; project.loopEnd = c.start + c.length; project.loop = true; }, true); }], ["Zoom timeline in", () => $("dawZoomIn").click()], ["Zoom timeline out", () => $("dawZoomOut").click()], ["Fit song to window", () => $("dawZoomFit").click()], ["Box select notes", () => $("dawNoteBox").click()], ["Select all notes", selectAllNotes], ["Duplicate selected notes", duplicateSelection], ["Play / pause", transportPlay], ["Play selected clip only", playSelectedClip], ["Play song", () => play()], ["Stop", () => $("dawStop").click()], ["Record audio", record], ["Add instrument track", () => addTrackWithEditor("instrument")], ["Add drum track", () => addTrackWithEditor("drums")], ["Add audio track", () => edit(() => addTrackInternal("audio"), true)], ["Add sampler", () => addTrackWithEditor("sampler")], ["New project", () => library?.create()], ["Save project with media", backup], ["Open project", () => $("dawOpen").click()], ["Import audio", () => $("dawImportAudio").click()], ["Import MIDI", () => $("dawImportMidi").click()], ["Export", () => $("dawExport").click()], ["Export MIDI", () => $("dawMidiExport").click()], ["Beat maker", () => {
    setEditorMode("beat");
  }], ["Piano roll", () => {
    setEditorMode("piano");
  }], ["Import project", () => $("dawProjectFile").click()], ["Add pattern", () => addPattern()], ["Quantize notes", () => $("dawQuantize").click()], ["Split clip at playhead", () => splitClips()], ["Copy", () => copy()], ["Cut", () => copy(true)], ["Paste", paste], ["Delete selection", removeSelection], ["Undo", () => history()], ["Redo", () => history(true)], ["Show projects", () => panel("projects")], ["Track properties", () => panel("inspector")], ["Local plugins", () => $("dawPlugins").click()], ["Audio setup", () => $("dawSessionSettings").click()], ["MIDI input", () => $("dawMidiConnect").click()], ["Settings", () => window.KitSettings.open()], ["Download Local Version (HTML)", () => window.KitLocalDownload.download()], ["Guide", () => $("dawHelp").click()]];
  function drawCommands() {
    const q = $("dawCommandSearch").value.toLowerCase(), list = (window.KitCommandCatalog?.pairs(commands)||commands).filter(([name]) => name.toLowerCase().includes(q));
    commandIndex = C.clamp(commandIndex, 0, Math.max(0, list.length - 1));
    $("dawCommandList").replaceChildren();
    list.forEach(([name, fn], i) => {
      const b = document.createElement("button");
      b.className = "command-item" + (i === commandIndex ? " active" : "");
      b.textContent = name;
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === commandIndex));
      b.onclick = safe(() => {
        $("dawCommandDialog").close();
        return fn();
      });
      $("dawCommandList").append(b);
    });
    if (!list.length) $("dawCommandList").textContent = "No matching commands.";
  }
  on("dawCommands", () => {
    commandIndex = 0;
    $("dawCommandSearch").value = "";
    drawCommands();
    $("dawCommandDialog").showModal();
    $("dawCommandSearch").focus();
  });
  $("dawCommandSearch").oninput = () => {
    commandIndex = 0;
    drawCommands();
  };
  $("dawCommandSearch").onkeydown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      commandIndex += e.key === "ArrowDown" ? 1 : -1;
      drawCommands();
      $("dawCommandList").querySelector(".active")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      $("dawCommandList").querySelector(".active")?.click();
      e.preventDefault();
    }
  };
  const computerKeys = { "a": 0, "w": 1, "s": 2, "e": 3, "d": 4, "f": 5, "t": 6, "g": 7, "y": 8, "h": 9, "u": 10, "j": 11, "k": 12 };
  document.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && key === "k") {
      e.preventDefault();
      if ($("dawCommandDialog").open) $("dawCommandDialog").close();
      else if (!document.querySelector("dialog[open]")) $("dawCommands").click();
      return;
    }
    if(key==="escape"&&mobile()&&document.body.dataset.panel&&!document.querySelector("dialog[open]")){setPanel("",true);return}
    if (key === " " && !mod && !e.altKey && !document.querySelector("dialog[open]") && !busy && spaceSafeControl(e.target)) {
      e.preventDefault();
      if (!e.repeat) safe(() => e.shiftKey ? playSelectedClip() : transportPlay())();
      return;
    }
    if (e.target.closest?.("input,textarea,select,[contenteditable=true]") || document.querySelector("dialog[open]") || busy) return;
    if (e.repeat) return;
    if (!mod && !e.altKey && !e.shiftKey && key === "s" && splitTargets(true).length) {
      e.preventDefault();
      safe(() => splitClips(true))();
      return;
    }
    const actions = mod ? { s: backup, z: () => history(e.shiftKey), c: () => copy(), x: () => copy(true), v: paste, d: duplicateSelection, a: () => {
      if (noteMode()) selectAllNotes();
      else {
        project.clips.forEach((c) => selection.add(c.id));
        renderTracks();
      }
    } } : { " ": () => e.shiftKey ? playSelectedClip() : transportPlay(), delete: removeSelection, backspace: removeSelection, escape: () => { if (noteSelection.size) { noteSelection.clear(); refreshNoteUI(); } }, arrowleft: () => nudgeNotes(-1, 0), arrowright: () => nudgeNotes(1, 0), arrowup: () => nudgeNotes(0, 1), arrowdown: () => nudgeNotes(0, -1), z: () => setOctave(octave - 1), x: () => setOctave(octave + 1) };
    if (actions[key] && !(noteArrowKeys.has(key) && !(noteMode() && noteSelection.size)) && !(key === "escape" && !noteSelection.size)) {
      e.preventDefault();
      safe(actions[key])();
      return;
    }
    if (!mod && Object.hasOwn(computerKeys, key)) {
      e.preventDefault();
      safe(() => startKey("key:" + key, (octave + 1) * 12 + computerKeys[key]))();
    }
  });
  document.addEventListener("keyup", (e) => {
    if (e.key === " " && !document.querySelector("dialog[open]") && spaceSafeControl(e.target)) e.preventDefault();
    stopKey("key:" + e.key.toLowerCase());
  });
  window.addEventListener("blur", () => {
    for (const key of [...keysHeld.keys()]) stopKey(key);
  });
  window.addEventListener("resize", () => {
    renderTracks();
    if (view === "piano") renderPattern();
  });
  window.addEventListener("beforeunload", (e) => {
    if (recorder || recordPending || finishingRecording || busy || revision>0&&(!library||library.unsaved)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  /* ======================================================================
     Studio additions: scroll safety, panel rails, loop markers, instrument
     placement, pitch controls, zoom, note selection and clipboard.
     ====================================================================== */
  const noRestore = { until: 0 };
  const holdScroll = (ms = 700) => { noRestore.until = performance.now() + ms; };
  const prefersReducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const scrollHosts = ["dawArrangement", "dawPresets", "dawLibrary", "dawInspector", "mainContent"];

  /* Re-rendering rebuilds DOM that owns scroll positions and keyboard focus.
     Capture both first, then put them back, so edits never jump the view. */
  function keepView(fn) {
    const hosts = [...scrollHosts.map($), document.scrollingElement].filter(Boolean);
    const saved = hosts.map((el) => [el, el.scrollTop, el.scrollLeft]);
    const active = document.activeElement;
    const focusKey = active?.dataset?.focusKey || "";
    const focusId = active?.id || "";
    const put = () => {
      // Only the arrangement is ever scrolled on purpose (smooth reveal, zoom anchoring); every other panel always keeps its place.
      const hold = performance.now() < noRestore.until;
      for (const [el, top, left] of saved) {
        if (hold && el.id === "dawArrangement") continue;
        if (el.scrollTop !== top) el.scrollTop = top;
        if (el.scrollLeft !== left) el.scrollLeft = left;
      }
    };
    try {
      return fn();
    } finally {
      put();
      const lost = document.activeElement === document.body || !document.activeElement;
      if (lost && active && active !== document.body) {
        const next = focusKey ? document.querySelector('[data-focus-key="' + CSS.escape(focusKey) + '"]') : focusId ? $(focusId) : null;
        next?.focus?.({ preventScroll: true });
      }
      requestAnimationFrame(put);
      setTimeout(put, 80);
    }
  }

  /* Smoothly bring a freshly added track into view and flash it. */
  function revealTrack(id) {
    holdScroll(1200);
    requestAnimationFrame(() => {
      const lane = document.querySelector('[data-track-id="' + id + '"]');
      const row = lane?.parentElement;
      const host = $("dawArrangement");
      if (!row || !host) return;
      const rulerH = $("dawRuler").offsetHeight || RULER_H;
      const rowTop = row.offsetTop + $("dawTracks").offsetTop;
      const top = Math.max(0, rowTop - rulerH - Math.max(0, (host.clientHeight - rulerH - row.offsetHeight) / 2));
      const c = project.clips.find((x) => x.trackId === id);
      const left = c ? Math.max(0, c.start * px - 48) : host.scrollLeft;
      host.scrollTo({ top, left, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      row.classList.remove("track-arrive");
      void row.offsetWidth;
      row.classList.add("track-arrive");
      setTimeout(() => row.classList.remove("track-arrive"), 1700);
    });
  }

  /* ---------- Collapsible side panels ---------- */
  const panelPrefKey = "dinnerplate:daw-collapsed";
  const panelState = { library: false, inspector: false };
  try { Object.assign(panelState, JSON.parse((window.KitPreferences || localStorage).getItem(panelPrefKey) || "{}")); } catch {}
  function applyPanels() {
    const shell = document.querySelector(".daw-shell");
    shell.classList.toggle("lib-min", !!panelState.library);
    shell.classList.toggle("insp-min", !!panelState.inspector);
    $("dawLibraryRail").hidden = !panelState.library;
    $("dawInspectorRail").hidden = !panelState.inspector;
    $("dawLibraryRail").setAttribute("aria-expanded", String(!panelState.library));
    $("dawInspectorRail").setAttribute("aria-expanded", String(!panelState.inspector));
    window.dispatchEvent(new Event("editor-pane-resize"));
    requestAnimationFrame(verticalStyles);
  }
  function setPanelMin(which, value) {
    panelState[which] = value;
    try { (window.KitPreferences || localStorage).setItem(panelPrefKey, JSON.stringify(panelState)); } catch {}
    applyPanels();
    if (!value) $(which === "library" ? "dawLibraryMin" : "dawInspectorMin")?.focus({ preventScroll: true });
    else $(which === "library" ? "dawLibraryRail" : "dawInspectorRail")?.focus({ preventScroll: true });
  }
  $("dawLibraryMin").onclick = () => setPanelMin("library", true);
  $("dawLibraryRail").onclick = () => setPanelMin("library", false);
  $("dawInspectorMin").onclick = () => setPanelMin("inspector", true);
  $("dawInspectorRail").onclick = () => setPanelMin("inspector", false);
  applyPanels();

  /* ---------- Song loop markers on the ruler ---------- */
  function placeLoopShade() {
    const shade = $("dawLoopShade");
    if (!shade) return;
    shade.style.left = headWidth() + project.loopStart * px + "px";
    shade.style.width = Math.max(1, (project.loopEnd - project.loopStart) * px) + "px";
    shade.classList.toggle("loop-on", !!project.loop);
  }
  const barBeatLabel = (b) => "bar " + (Math.floor(b / project.meter) + 1) + " · beat " + (Math.floor(b % project.meter) + 1) + (b % 1 ? "." + Math.round((b % 1) * 100) : "");
  function buildLoopUI(ruler, fixed, width) {

    const bar = document.createElement("div");
    bar.className = "loop-bar";
    bar.title = "Drag to set the loop · drag the flags to adjust · double-click the band to turn the loop on or off";
    const region = document.createElement("div");
    region.className = "loop-region" + (project.loop ? " loop-on" : "");
    region.dataset.part = "move";
    const label = document.createElement("span");
    label.className = "loop-label";
    region.append(label);
    const startFlag = document.createElement("button");
    const endFlag = document.createElement("button");
    for (const [flag, kind, text] of [[startFlag, "start", "Loop start"], [endFlag, "end", "Loop end"]]) {
      flag.type = "button";
      flag.className = "loop-flag loop-flag-" + kind;
      flag.dataset.part = kind;
      flag.dataset.focusKey = "loop-" + kind;
      flag.setAttribute("aria-label", text + " marker");
      flag.innerHTML = '<span class="loop-flag-cap" aria-hidden="true"></span>';
      region.append(flag);
    }
    bar.append(region);
    ruler.append(bar);
    let live = { start: project.loopStart, end: project.loopEnd };
    const paint = () => {
      region.style.left = live.start * px + "px";
      region.style.width = Math.max(2, (live.end - live.start) * px) + "px";
      const wide = (live.end - live.start) * px > 96;
      label.textContent = wide ? (project.loop ? "LOOP" : "LOOP OFF") + " · " + (live.end - live.start).toFixed(live.end % 1 || live.start % 1 ? 2 : 0).replace(/\.?0+$/, "") + " beats" : "";
      startFlag.title = "Loop start · " + barBeatLabel(live.start);
      endFlag.title = "Loop end · " + barBeatLabel(live.end);
      const shade = $("dawLoopShade");
      if (shade) {
        shade.style.left = headWidth() + live.start * px + "px";
        shade.style.width = Math.max(1, (live.end - live.start) * px) + "px";
      }
    };
    paint();
    placeLoopShade();
    const beatAt = (e) => (e.clientX - bar.getBoundingClientRect().left) / px;
    const snapTo = (e, v) => C.clamp(C.snap(v, Math.max(0, gridStep(e))), 0, 4096);
    const MIN = 0.25;
    let drag = null;
    bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || recorder || busy) return;
      const part = e.target.closest("[data-part]")?.dataset.part || "new";
      const at = snapTo(e, beatAt(e));
      drag = { id: e.pointerId, part, at0: at, raw0: beatAt(e), start0: live.start, end0: live.end, moved: false };
      if (part === "new") { live = { start: at, end: at }; }
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
      e.preventDefault();
      e.stopPropagation();
    });
    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const raw = beatAt(e);
      if (Math.abs(raw - drag.raw0) * px > 3) drag.moved = true;
      const at = snapTo(e, raw);
      if (drag.part === "start") live = { start: Math.min(at, drag.end0 - MIN), end: drag.end0 };
      else if (drag.part === "end") live = { start: drag.start0, end: Math.max(at, drag.start0 + MIN) };
      else if (drag.part === "move") {
        const len = drag.end0 - drag.start0, shift = C.clamp(snapTo(e, drag.start0 + (raw - drag.raw0)) , 0, 4096 - len);
        live = { start: shift, end: shift + len };
      } else {
        const a = Math.min(drag.at0, at), b = Math.max(drag.at0, at);
        live = { start: a, end: Math.max(b, a + MIN) };
      }
      live.start = Math.max(0, live.start);
      live.end = Math.min(4096, live.end);
      paint();
    }
    function finish(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      if (e.type !== "pointerup") { live = { start: project.loopStart, end: project.loopEnd }; paint(); return; }
      const changed = Math.abs(live.start - project.loopStart) > 1e-6 || Math.abs(live.end - project.loopEnd) > 1e-6;
      if (d.part === "new" && !d.moved) { live = { start: project.loopStart, end: project.loopEnd }; paint(); return; }
      if (!changed) return;
      const next = { ...live };
      safe(() => edit(() => {
        project.loopStart = next.start;
        project.loopEnd = next.end;
        if (d.part === "new" || d.part === "move") project.loop = true;
      }, true))();
      status("Loop set · " + barBeatLabel(next.start) + " to " + barBeatLabel(next.end) + (project.loop ? "" : " · turn Song loop on to play it"));
    }
    bar.addEventListener("click", (e) => e.stopPropagation());
    region.addEventListener("dblclick", (e) => { e.preventDefault(); safe(() => edit(() => { project.loop = !project.loop; }, true))(); });
    for (const flag of [startFlag, endFlag]) {
      flag.addEventListener("keydown", (e) => {
        const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (!dir) return;
        e.preventDefault();
        const step = (e.shiftKey ? project.meter : Math.max(0.25, +$("dawGrid").value || 0.25)) * dir;
        const isStart = flag === startFlag;
        safe(() => edit(() => {
          if (isStart) project.loopStart = C.clamp(project.loopStart + step, 0, project.loopEnd - MIN);
          else project.loopEnd = C.clamp(project.loopEnd + step, project.loopStart + MIN, 4096);
        }, true))();
      });
    }
  }

  /* ---------- Placing instruments: click adds a track, drag previews the landing spot ---------- */
  let draggingPreset = null, dropState = null;
  const presetColor = (p) => (p.type === "drums" ? "#fd971f" : "#ae81ff");
  function clearDropPreview() {
    dropState = null;
    const host = $("dawTracks");
    host.classList.remove("drop-active");
    for (const r of host.querySelectorAll(".daw-track")) { r.classList.remove("preset-drop", "drop-shift"); r.style.removeProperty("--drop-shift"); }
    $("dawDropGhost")?.remove();
    $("dawArrangement").classList.remove("preset-dragging");
  }
  function updateDropPreview(clientY) {
    const host = $("dawTracks");
    const rows = [...host.querySelectorAll(".daw-track")];
    const hostTop = host.getBoundingClientRect().top;
    const rel = clientY - hostTop;
    const rowH = rows[0]?.offsetHeight || trackHeight();
    let state;
    if (!rows.length) state = { mode: "insert", index: 0 };
    else if (rel >= rows.at(-1).offsetTop + rows.at(-1).offsetHeight) state = { mode: "insert", index: rows.length };
    else {
      let i = rows.findIndex((r) => rel < r.offsetTop + r.offsetHeight);
      if (i < 0) i = rows.length - 1;
      const inside = (rel - rows[i].offsetTop) / Math.max(1, rows[i].offsetHeight);
      const lane = rows[i].querySelector(".track-lane")?.dataset.trackId;
      const target = project.tracks.find((t) => t.id === lane);
      const canReplace = target && target.type !== "audio" && target.type !== "sampler";
      if (inside < 0.3 || !canReplace) state = { mode: "insert", index: inside < 0.5 ? i : i + 1 };
      else if (inside > 0.7) state = { mode: "insert", index: i + 1 };
      else state = { mode: "replace", index: i, trackId: lane };
    }
    if (dropState && dropState.mode === state.mode && dropState.index === state.index) return;
    dropState = state;
    const p = draggingPreset;
    host.classList.add("drop-active");
    $("dawArrangement").classList.add("preset-dragging");
    $("dawDropGhost")?.remove();
    rows.forEach((r, i) => {
      r.classList.toggle("preset-drop", state.mode === "replace" && i === state.index);
      const shifted = state.mode === "insert" && i >= state.index;
      r.classList.toggle("drop-shift", shifted);
      if (shifted) r.style.setProperty("--drop-shift", rowH + "px");
      else r.style.removeProperty("--drop-shift");
    });
    const ghost = document.createElement("div");
    ghost.id = "dawDropGhost";
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.setProperty("--ghost-color", presetColor(p));
    ghost.style.height = rowH + "px";
    ghost.style.width = headWidth() + Math.max(16, C.end(project)) * px + "px";
    if (state.mode === "insert") {
      ghost.style.top = (rows[state.index]?.offsetTop ?? (rows.at(-1) ? rows.at(-1).offsetTop + rows.at(-1).offsetHeight : 0)) + "px";
      ghost.innerHTML = '<div class="ghost-head"><b>＋ New track</b><span></span></div><div class="ghost-lane"><div class="ghost-clip"><small></small></div></div>';
      ghost.querySelector(".ghost-head span").textContent = p.name;
      ghost.querySelector(".ghost-clip small").textContent = p.type === "drums" ? "Beat pattern" : "Piano pattern";
      ghost.querySelector(".ghost-clip").style.left = Math.max(0, C.snap(beat, project.meter)) * px + "px";
      ghost.querySelector(".ghost-clip").style.width = 4 * px + "px";
    } else {
      const row = rows[state.index];
      ghost.className = "ghost-replace";
      ghost.style.top = row.offsetTop + "px";
      ghost.style.width = "auto";
      ghost.style.left = headWidth() + 8 + "px";
      ghost.innerHTML = "<b></b>";
      ghost.firstChild.textContent = "Replace instrument · " + p.name;
    }
    host.append(ghost);
  }
  function presetDrag(button, preset) {
    button.draggable = true;
    button.ondragstart = (e) => {
      draggingPreset = preset;
      dropState = null;
      e.dataTransfer.setData("application/x-dinnerplate-preset", JSON.stringify(preset));
      e.dataTransfer.effectAllowed = "copy";
      const chip = document.createElement("div");
      chip.className = "preset-drag-chip";
      chip.textContent = (preset.type === "drums" ? "▦ " : "♫ ") + preset.name;
      document.body.append(chip);
      e.dataTransfer.setDragImage(chip, 12, 12);
      setTimeout(() => chip.remove(), 0);
    };
    button.ondragend = () => { draggingPreset = null; clearDropPreview(); };
  }
  function setupPresetDrop() {
    const arr = $("dawArrangement");
    arr.addEventListener("dragover", (e) => {
      if (!draggingPreset) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      updateDropPreview(e.clientY);
    });
    arr.addEventListener("dragleave", (e) => { if (draggingPreset && !arr.contains(e.relatedTarget)) clearDropPreview(); });
    arr.addEventListener("drop", (e) => {
      if (!draggingPreset) return;
      e.preventDefault();
      const preset = draggingPreset, state = dropState;
      draggingPreset = null;
      clearDropPreview();
      if (!state) return;
      safe(async () => {
        if (state.mode === "replace") {
          const t = project.tracks.find((x) => x.id === state.trackId);
          if (t) await setTrackInstrument(t, preset);
        } else await addPresetTrack(preset, state.index);
      })();
    });
  }

  /* Audition a track with some settings swapped in, using a throwaway copy of the song so the live project is never touched. */
  let probe = null, probeTimer = 0;
  async function previewTrackPatch(patch, pitch = 60, velocity = 100, length = 0.8) {
    const t = track();
    if (!t || t.type === "audio") return [];
    const audio = await ctx();
    await audio.resume();
    const copy = clone(project), ct = copy.tracks.find((x) => x.id === t.id);
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete ct[k]; else ct[k] = clone(v);
    clearTimeout(probeTimer);
    probe?.dispose();
    const g = await E.graph(audio, copy, assets, 0, 0, audio.destination, audio.currentTime, { economy: $("dawQuality").value === "economy" });
    probe = g;
    const nodes = g.note(ct.id, pitch, velocity, length);
    probeTimer = setTimeout(() => { if (probe === g) { g.dispose(); probe = null; } }, (length + 2.5) * 1000);
    return nodes;
  }
  function resetTrackRows(t) { for (const c of project.clips) if (c.trackId === t.id && c.type === "midi") delete c.beatRows; }
  async function setTrackInstrument(t, p) {
    const mode = await chooseInstrumentEditor(p.type);
    if (!mode) return;
    if (!project.tracks.includes(t)) throw Error("That track is no longer available.");
    edit(() => {
      const changedKind = t.type !== p.type;
      t.type = p.type;
      if (p.type === "drums") t.kit = p.kit; else t.program = p.program;
      if (!t.customName) t.name = String(p.name).slice(0, 150);
      if (changedKind) resetTrackRows(t);
      selectTrackPattern(t, mode);
    }, true);
    transportScope = "clip";
    status("Instrument set to " + p.name + " · existing notes preserved.");
  }
  async function addPresetTrack(p, index = null) {
    const mode = await chooseInstrumentEditor(p.type);
    if (!mode) return null;
    let created = null;
    edit(() => {
      const t = addTrackInternal(p.type === "drums" ? "drums" : "instrument");
      if (p.type === "drums") t.kit = p.kit; else t.program = p.program;
      t.name = String(p.name).slice(0, 150);
      if (index !== null) {
        const at = C.clamp(index, 0, project.tracks.length - 1);
        project.tracks.splice(project.tracks.indexOf(t), 1);
        project.tracks.splice(at, 0, t);
      }
      selectTrackPattern(t, mode);
      created = t;
    }, true);
    transportScope = "clip";
    if (created) { revealTrack(created.id); status("Added " + p.name + " as a new track."); }
    return created;
  }

  /* ---------- Instrument dropdown in Track properties ---------- */
  const familyNames = ["Piano", "Chromatic percussion", "Organ", "Guitar", "Bass", "Strings", "Ensemble", "Brass", "Reed", "Pipe", "Synth lead", "Synth pad", "Synth effects", "Ethnic", "Percussive", "Sound effects"];
  function buildInstrumentSelect() {
    const sel = $("dawInstrumentSelect"), words = (instSearch?.value || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
    const hit = (...text) => words.every((w) => text.join(" ").toLowerCase().includes(w));
    sel.replaceChildren();
    let count = 0;
    const groups = new Map(), add = (label, option) => {
      if (!groups.has(label)) { const g = document.createElement("optgroup"); g.label = label; sel.append(g); groups.set(label, g); }
      groups.get(label).append(option);
      count++;
    };
    for (const [id, name] of kits) if (hit(name, "drum kit drums percussion beat")) add("Drum kits", new Option(name, "kit:" + id));
    window.DAWPresets.instruments.forEach((preset, program) => {
      const key = preset.family === "deep" || program > 127 ? "Deep bass · CC0" : familyNames[Math.floor(program / 8)];
      const label = String(program + 1).padStart(3, "0") + " " + preset.name;
      if (hit(label, key)) add(key, new Option(label, "inst:" + program));
    });
    if (words.length) {
      const o = new Option(count ? count + (count === 1 ? " match" : " matches") + " · pick one" : "No instruments match", "");
      o.disabled = true;
      sel.prepend(o);
    }
    const extra = document.createElement("optgroup");
    extra.label = "Other";
    for (const [value, text] of [["sampler", "Sample instrument"], ["audio", "Audio / recording"]]) { const o = new Option(text, value); o.disabled = true; extra.append(o); }
    sel.append(extra);
    instSearch?.classList.toggle("no-match", !!words.length && !count);
  }
  function syncInstrumentSelect(t) {
    const sel = $("dawInstrumentSelect");
    sel.disabled = !t || t.type === "audio" || t.type === "sampler";
    sel.value = !t ? "" : t.type === "drums" ? "kit:" + t.kit : t.type === "instrument" ? "inst:" + t.program : t.type;
    if (sel.selectedIndex < 0 && sel.querySelector('option[value=""]')) sel.value = "";
    if (instSearch) instSearch.disabled = sel.disabled;
    $("dawInstrumentSelect").title = sel.disabled && t ? (t.type === "audio" ? "Audio tracks play recordings. Add an instrument from the library for notes." : "Sample tracks play your imported sound.") : "Choose the sound for this track";
  }
  $("dawInstrumentSelect").onchange = safe(async () => {
    const t = track();
    const v = $("dawInstrumentSelect").value;
    if (!t || !v || !/^(kit|inst):/.test(v)) return;
    const [kind, value] = v.split(":");
    const p = kind === "kit" ? { type: "drums", kit: value, name: kits.find((k) => k[0] === value)[1] } : { type: "instrument", program: +value, name: window.DAWPresets.instruments[+value].name };
    await setTrackInstrument(t, p);
    previewKey(p.type === "drums" ? 36 : 60);
  });

  /* ---------- Whole-track pitch ---------- */
  function syncPitchReadout(t) {
    const n = t?.transpose || 0;
    const oct = Math.trunc(n / 12), rest = n % 12;
    $("dawPitchReadout").textContent = n === 0 ? "Original pitch" : (n > 0 ? "+" : "−") + Math.abs(n) + " semitone" + (Math.abs(n) === 1 ? "" : "s") + (Math.abs(n) >= 12 ? " · " + Math.abs(oct) + " octave" + (Math.abs(oct) === 1 ? "" : "s") + (rest ? " " + (n > 0 ? "+" : "−") + Math.abs(rest) : "") : "");
    $("dawPitchReset").disabled = !n || !t;
    $("dawPitchBake").disabled = !n || !t || t.type === "drums";
    for (const id of ["dawPitchDown", "dawPitchUp", "dawPitchDownOct", "dawPitchUpOct"]) $(id).disabled = !t;
  }
  function shiftTrackPitch(delta) {
    const t = track();
    if (!t) return false;
    const next = Math.round(C.clamp((t.transpose || 0) + delta, -48, 48));
    if (next === (t.transpose || 0)) { status("Pitch is already at the limit of ±48 semitones.", true); return false; }
    if (t.type !== "drums") {
      const pitches = project.clips.filter((c) => c.trackId === t.id && c.type === "midi").flatMap((c) => c.notes.map((n) => n.pitch)), outside = (v) => pitches.filter((p) => p + v < 0 || p + v > 127).length;
      if (outside(next) > outside(t.transpose || 0)) { status("Some notes on " + t.name + " would pass the " + (delta < 0 ? "lowest" : "highest") + " playable note and merge together, so the pitch stays at " + (t.transpose || 0) + ".", true); return false; }
    }
    edit(() => { t.transpose = next; }, true);
    previewKey(t.type === "drums" ? 36 : 60, 90, 0.35);
    return true;
  }
  on("dawPitchDown", () => shiftTrackPitch(-1));
  on("dawPitchUp", () => shiftTrackPitch(1));
  on("dawPitchDownOct", () => shiftTrackPitch(-12));
  on("dawPitchUpOct", () => shiftTrackPitch(12));
  on("dawPitchReset", () => { const t = track(); if (t?.transpose) edit(() => { t.transpose = 0; }, true); });
  on("dawPitchBake", () => {
    const t = track();
    if (!t?.transpose) return;
    const n = t.transpose;
    edit(() => {
      for (const c of project.clips) if (c.trackId === t.id && c.type === "midi") for (const note of c.notes) note.pitch = C.clamp(note.pitch + n, 0, 127);
      t.transpose = 0;
    }, true);
    status("Moved every note on " + t.name + " by " + n + " semitones and reset the pitch control.");
  });

  /* ---------- Beat maker: row picker with real drum names ---------- */
  function refreshRowPicker(c, t) {
    const sel = $("dawBeatPitch");
    const drums = t?.type === "drums";
    const visible = new Set(c?.type === "midi" ? beatPitches(c, t) : []);
    const sig = (drums ? "d" : "n") + [...visible].join(",");
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const previous = +sel.value;
    const name = (p) => (drums && p >= 35 && p <= 81 ? window.DAWPresets.drums[p - 35].name : pitchName(p)) + " · MIDI " + p;
    sel.replaceChildren();
    const pick = (list, label) => {
      if (!list.length) return;
      const g = document.createElement("optgroup");
      g.label = label;
      for (const p of list) g.append(new Option(name(p), String(p)));
      sel.append(g);
    };
    const all = Array.from({ length: 128 }, (_, i) => i);
    const hiddenDefaults = drums ? drumRows.map((r) => r[0]).filter((p) => !visible.has(p)) : [];
    pick(hiddenDefaults, "Removed rows · click ＋ to bring back");
    const rest = all.filter((p) => !visible.has(p) && !hiddenDefaults.includes(p) && (!drums || (p >= 35 && p <= 81)));
    pick(rest, drums ? "Other drum sounds" : "Add a row");
    const shown = [...visible].sort((a, b) => b - a);
    if (shown.length) { const g = document.createElement("optgroup"); g.label = "Already showing"; for (const p of shown) { const o = new Option(name(p), String(p)); o.disabled = true; g.append(o); } sel.append(g); }
    const first = hiddenDefaults[0] ?? (rest.includes(previous) ? previous : rest.includes(61) ? 61 : rest[0]);
    if (first !== undefined) sel.value = String(first);
    $("dawBeatRestoreRows").disabled = !c || c.type !== "midi" || (drums ? hiddenDefaults.length === 0 : defaultBeatPitches(t).every((p) => visible.has(p)));
  }
  on("dawBeatRestoreRows", () => {
    const c = clip(), t = track();
    if (c?.type !== "midi") return;
    edit(() => { c.beatRows = [...new Set([...defaultBeatPitches(t), ...(c.beatRows || [])])].sort((a, b) => a - b); });
    status("Default rows restored.");
  });

  /* ---------- Zoom: track list, piano roll and beat maker ---------- */
  function syncBeatWidth() {
    const host = $("dawBeatMaker");
    host.classList.remove("beat-zoomed");
    host.style.removeProperty("--beat-step-w");
    if (beatStepZoom !== 100) {
      // 100% is the stretched default; measure it, then scale from there.
      const cell = host.querySelector(".beat-step"), base = cell?.getBoundingClientRect().width || 50;
      host.style.setProperty("--beat-step-w", Math.max(14, Math.round(base * beatStepZoom / 100)) + "px");
      host.classList.add("beat-zoomed");
    }
    $("dawBeatWidthValue").textContent = beatStepZoom + "%";
    $("dawBeatWidth").value = beatStepZoom;
  }
  function setArrangeZoom(next, clientX = null) {
    const host = $("dawArrangement"), r = host.getBoundingClientRect();
    const x = clientX === null ? (r.width + headWidth()) / 2 : clientX - r.left;
    const beatAtCursor = (host.scrollLeft + x - headWidth()) / px;
    px = C.clamp(Math.round(next), 16, 120);
    $("dawZoom").value = px;
    holdScroll(250);
    renderTracks();
    host.scrollLeft = Math.max(0, beatAtCursor * px + headWidth() - x);
    saveView();
  }
  function setPianoZoom(next, clientX = null) {
    const roll = $("dawPianoRoll"), r = roll.getBoundingClientRect();
    const x = clientX === null ? roll.clientWidth / 2 : clientX - r.left;
    const beatAtCursor = (roll.scrollLeft + x - 56) / pianoPx;
    pianoPx = C.clamp(Math.round(next), 20, 200);
    $("dawPianoZoom").value = pianoPx;
    $("dawPianoZoomValue").textContent = Math.round(pianoPx / 60 * 100) + "%";
    renderPattern();
    roll.scrollLeft = Math.max(0, 56 + beatAtCursor * pianoPx - x);
    durationLabel();
    saveView();
  }
  function setBeatWidth(next) {
    const host = $("dawBeatMaker"), ratio = host.scrollWidth ? (host.scrollLeft + host.clientWidth / 2) / host.scrollWidth : 0;
    beatStepZoom = C.clamp(Math.round(next), 50, 300);
    syncBeatWidth();
    host.scrollLeft = Math.max(0, ratio * host.scrollWidth - host.clientWidth / 2);
    saveView();
  }
  const wheelFactor = (e) => Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022));
  $("dawArrangement").addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const f = wheelFactor(e);
    if (e.altKey) { trackHeightZoom = C.clamp(Math.round(trackHeightZoom * f), 60, 200); $("dawTrackZoom").value = trackHeightZoom; verticalStyles(); saveView(); }
    else setArrangeZoom(px * f, e.clientX);
  }, { passive: false });
  $("dawPianoRoll").addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const f = wheelFactor(e);
    if (e.altKey) { $("dawPianoHeight").value = C.clamp(Math.round(pianoHeightZoom * f), 50, 200); $("dawPianoHeight").oninput(); }
    else setPianoZoom(pianoPx * f, e.clientX);
  }, { passive: false });
  $("dawBeatMaker").addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const f = wheelFactor(e);
    if (e.altKey) { $("dawBeatZoom").value = C.clamp(Math.round(beatHeightZoom * f), 50, 200); $("dawBeatZoom").oninput(); }
    else setBeatWidth(beatStepZoom * f);
  }, { passive: false });
  $("dawBeatWidth").oninput = () => setBeatWidth(+$("dawBeatWidth").value);
  $("dawZoom").oninput = () => setArrangeZoom(+$("dawZoom").value);
  $("dawPianoZoom").oninput = () => setPianoZoom(+$("dawPianoZoom").value);
  on("dawZoomOut", () => setArrangeZoom(px / 1.25));
  on("dawZoomIn", () => setArrangeZoom(px * 1.25));
  on("dawZoomFit", () => {
    const host = $("dawArrangement");
    const fit = (host.clientWidth - headWidth() - 24) / Math.max(16, C.end(project));
    setArrangeZoom(fit);
    host.scrollLeft = 0;
  });

  /* ---------- Notes: selection, box select, drag together, clipboard ---------- */
  let pasteAnchor = null, noteBoxMode = false, clickSuppressUntil = 0;
  const suppressClick = () => { clickSuppressUntil = performance.now() + 300; };
  const clickSuppressed = () => performance.now() < clickSuppressUntil;
  const hasTwin = (c, n, skip = null) => c.notes.some((o) => o.id !== n.id && !(skip && skip.has(o.id)) && o.pitch === n.pitch && Math.abs(o.start - n.start) < 1e-6);
  const noteMode = () => transportScope === "clip" && clip()?.type === "midi" && (view === "beat" || view === "piano");
  const selectedNotes = () => (clip()?.type === "midi" ? clip().notes.filter((n) => noteSelection.has(n.id)) : []);
  const stepSizeOf = (c) => project.meter / (c.beatColumns || 16);
  /* Pasted groups start on the next grid line after the group so copies never land between steps. */
  const snapUp = (v) => {
    const unit = view === "beat" && clip() ? stepSizeOf(clip()) : Math.max(0.0625, +$("dawGrid").value || 0.25);
    return Math.ceil(v / unit - 1e-6) * unit;
  };
  const refreshNoteUI = () => {
    renderPattern();
    renderInspector();
    window.DAWMixer?.sync();
  };
  function syncNoteControls(c) {
    const midi = c?.type === "midi", n = midi ? noteSelection.size : 0;
    $("dawNoteBox").disabled = !midi;
    $("dawNoteDuplicate").disabled = !n;
    $("dawNoteDelete").disabled = !n;
    for (const id of ["dawBarDuplicate", "dawBarFill"]) $(id).disabled = !midi || !!c.repeat;
    $("dawNoteCount").textContent = n ? n + " selected" : "";
    const drumKit = track()?.type === "drums";
    $("dawTransposeDown").title = drumKit ? "Tune the whole drum kit down an octave (drum notes choose sounds)" : "Move the selected notes, or all notes, down an octave";
    $("dawTransposeUp").title = drumKit ? "Tune the whole drum kit up an octave (drum notes choose sounds)" : "Move the selected notes, or all notes, up an octave";
  }
  function syncWaveButton(t) {
    const b = $("dawEditWaveform");
    const usable = !!t && t.type === "instrument" && !t.plugins.some((p) => p.type === "instrument" && !p.bypass);
    b.disabled = !usable;
    b.classList.toggle("has-custom", usable && !!t.wave);
    b.querySelector(".wave-state").textContent = usable && t.wave ? "Custom" : "";
    b.title = usable ? "Draw your own waveform for this track" : !t ? "Select an instrument track first." : t.type === "drums" ? "Drum kits use fixed sounds, so there is no waveform to edit." : t.type === "audio" ? "Audio tracks play recordings." : t.type === "sampler" ? "Sample tracks play your imported sound." : "Plugin instruments make their own sound.";
  }
  function setNoteBox(on) {
    noteBoxMode = on;
    $("dawNoteBox").setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("note-box-mode", on);
    status(on ? "Box select on · drag across notes to select them. Shift adds, Ctrl/⌘ toggles." : "Box select off.");
  }
  $("dawNoteBox").onclick = () => setNoteBox(!noteBoxMode);

  function duplicateNotes() {
    const c = clip(), chosen = selectedNotes();
    if (!chosen.length) throw Error("Select notes first. Use Box select, Shift-click or Ctrl/⌘+A.");
    const min = Math.min(...chosen.map((n) => n.start)), max = Math.max(...chosen.map((n) => n.start + n.duration));
    const unit = view === "beat" ? stepSizeOf(c) : Math.max(0.0625, +$("dawGrid").value || 0.25);
    const shift = Math.max(unit, Math.ceil((max - min) / unit - 1e-6) * unit);
    let first = 0;
    let made = 0;
    edit(() => {
      noteSelection.clear();
      for (const n of chosen) {
        const copy = { ...clone(n), id: C.id(), start: n.start + shift };
        if (hasTwin(c, copy)) continue;
        c.notes.push(copy);
        noteSelection.add(copy.id);
        made++;
        first = first || copy.start;
      }
    });
    pasteAnchor = max + shift;
    status("Duplicated " + made + " note" + (made === 1 ? "" : "s") + ".");
  }
  function deleteSelectedNotes() {
    const c = clip(), chosen = selectedNotes();
    if (!chosen.length) return;
    edit(() => { c.notes = c.notes.filter((n) => !noteSelection.has(n.id)); noteSelection.clear(); });
    status("Deleted " + chosen.length + " note" + (chosen.length === 1 ? "" : "s") + ". Undo brings them back.");
  }
  function selectAllNotes() {
    noteSelection.clear();
    for (const n of clip()?.notes || []) noteSelection.add(n.id);
    refreshNoteUI();
    status(noteSelection.size + " notes selected.");
  }
  function nudgeNotes(dx, dy) {
    const c = clip(), chosen = selectedNotes();
    if (!chosen.length) return;
    const unit = view === "beat" ? stepSizeOf(c) : Math.max(0.0625, +$("dawGrid").value || 0.25);
    const min = Math.min(...chosen.map((n) => n.start));
    edit(() => {
      const delta = Math.max(-min, dx * unit);
      for (const n of chosen) { n.start += delta; n.pitch = C.clamp(n.pitch + dy, 0, 127); }
    });
  }
  on("dawNoteDuplicate", duplicateNotes);
  on("dawNoteDelete", deleteSelectedNotes);
  const noteArrowKeys = new Set(["arrowleft", "arrowright", "arrowup", "arrowdown"]);

  /* Rectangle selection shared by the beat maker and piano roll. */
  function attachMarquee(host, kind) {
    let d = null;
    const candidates = () => (kind === "beat" ? [...host.querySelectorAll(".beat-step.on")] : [...host.querySelectorAll(".piano-note")]);
    const idsOf = (el) => (kind === "beat" ? (el.dataset.noteIds || "").split(",").filter(Boolean) : [el.dataset.noteId]);
    const toContent = (e) => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left + host.scrollLeft, y: e.clientY - r.top + host.scrollTop }; };
    host.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || busy || recorder || clip()?.type !== "midi") return;
      if (e.target.closest(".beat-label,.beat-row-remove,.piano-label,.note-edge,[data-ruler-hit]")) return;
      if (e.pointerType === "touch" && !noteBoxMode) return;
      const onNote = !!e.target.closest(kind === "beat" ? ".beat-step.on.selected" : ".piano-note");
      const onCell = kind === "beat" && !!e.target.closest(".beat-step");
      const fromBackground = kind === "beat" ? !onCell : e.target === $("dawPianoGrid") || e.target === host;
      const wantsStart = noteBoxMode ? !onNote : fromBackground;
      if (!wantsStart) return;
      transportScope = "clip";
      const p = toContent(e);
      d = { id: e.pointerId, ax: p.x, ay: p.y, cx: p.x, cy: p.y, moved: false, el: null, last: e, shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey, timer: 0 };
      if (noteBoxMode) e.preventDefault();
    });
    const frame = () => {
      if (!d?.moved) return;
      const hr = host.getBoundingClientRect(), le = d.last;
      const edge = 28, speed = 14;
      if (le.clientX > hr.right - edge) host.scrollLeft += speed; else if (le.clientX < hr.left + edge) host.scrollLeft -= speed;
      if (le.clientY > hr.bottom - edge) host.scrollTop += speed; else if (le.clientY < hr.top + edge) host.scrollTop -= speed;
      const p = toContent(le);
      d.cx = p.x; d.cy = p.y;
      draw();
    };
    const hits = () => {
      const r = host.getBoundingClientRect(), x0 = Math.min(d.ax, d.cx), x1 = Math.max(d.ax, d.cx), y0 = Math.min(d.ay, d.cy), y1 = Math.max(d.ay, d.cy);
      return candidates().filter((el) => {
        const b = el.getBoundingClientRect(), l = b.left - r.left + host.scrollLeft, t = b.top - r.top + host.scrollTop;
        return l < x1 && l + b.width > x0 && t < y1 && t + b.height > y0;
      });
    };
    const draw = () => {
      if (!d.el) { d.el = document.createElement("div"); d.el.className = "note-marquee"; (kind === "beat" ? host : $("dawPianoGrid")).append(d.el); }
      const gridOffset = kind === "beat" ? { x: 0, y: 0 } : { x: 0, y: 0 };
      d.el.style.left = Math.min(d.ax, d.cx) + gridOffset.x + "px";
      d.el.style.top = Math.min(d.ay, d.cy) + gridOffset.y + "px";
      d.el.style.width = Math.abs(d.cx - d.ax) + "px";
      d.el.style.height = Math.abs(d.cy - d.ay) + "px";
      const set = new Set(hits());
      for (const el of candidates()) el.classList.toggle("marquee-hit", set.has(el));
    };
    window.addEventListener("pointermove", (e) => {
      if (!d || e.pointerId !== d.id) return;
      d.last = e;
      const p = toContent(e);
      d.cx = p.x; d.cy = p.y;
      if (!d.moved && Math.hypot(d.cx - d.ax, d.cy - d.ay) > 5) {
        d.moved = true;
        d.timer = setInterval(frame, 30);
      }
      if (d.moved) { e.preventDefault(); draw(); }
    });
    const end = (e) => {
      if (!d || e.pointerId !== d.id) return;
      const s = d;
      clearInterval(s.timer);
      const picked = s.moved && e.type === "pointerup" ? hits() : null;
      d = null;
      s.el?.remove();
      for (const el of candidates()) el.classList.remove("marquee-hit");
      if (e.type !== "pointerup") return;
      if (s.moved || noteBoxMode) suppressClick();
      if (picked) {
        const ids = picked.flatMap(idsOf);
        if (s.toggle) for (const id of ids) noteSelection.has(id) ? noteSelection.delete(id) : noteSelection.add(id);
        else { if (!s.shift) noteSelection.clear(); for (const id of ids) noteSelection.add(id); }
        pasteAnchor = null;
        refreshNoteUI();
        status(noteSelection.size ? noteSelection.size + " note" + (noteSelection.size === 1 ? "" : "s") + " selected · drag to move, Ctrl/⌘+drag to duplicate, Delete to remove." : "No notes in that box.");
      } else if (noteBoxMode && !s.moved && !s.shift && !s.toggle && noteSelection.size) {
        noteSelection.clear();
        refreshNoteUI();
      }
    };
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, end);
    host.addEventListener("click", (e) => { if (clickSuppressed()) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  attachMarquee($("dawBeatMaker"), "beat");
  attachMarquee($("dawPianoRoll"), "piano");

  /* Drag selected beat-maker steps together; Ctrl/⌘ drags copies. */
  (function beatDrag() {
    const host = $("dawBeatMaker");
    let drag = null;
    host.addEventListener("pointerdown", (e) => {
      const stepEl = e.target.closest?.(".beat-step.on.selected");
      if (!stepEl || e.button !== 0 || busy || recorder || clip()?.type !== "midi") return;
      const rows = [...host.querySelectorAll(".beat-row")];
      if (!rows.length) return;
      const rowSteps = [...rows[0].querySelectorAll(".beat-step")];
      const cellW = rowSteps.length > 1 ? rowSteps[1].getBoundingClientRect().left - rowSteps[0].getBoundingClientRect().left : 29;
      const rowH = rows.length > 1 ? rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top : 37;
      const els = [...host.querySelectorAll(".beat-step.on.selected")];
      const cols = rowSteps.length;
      const info = els.map((el) => ({ el, col: +el.dataset.step, row: rows.indexOf(el.closest(".beat-row")) }));
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cellW, rowH, info, cols, rows: rows.length, dc: 0, dr: 0, moved: false, dup: e.ctrlKey || e.metaKey, ghosts: [] };
      transportScope = "clip";
    });
    document.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        host.classList.add("beat-dragging");
        if (drag.dup) drag.ghosts = drag.info.map(({ el }) => { const g = el.cloneNode(true); g.classList.add("beat-dup-ghost"); g.removeAttribute("data-note-ids"); el.parentNode.append(g); return g; });
      }
      e.preventDefault();
      const minC = Math.min(...drag.info.map((i) => i.col)), maxC = Math.max(...drag.info.map((i) => i.col));
      const minR = Math.min(...drag.info.map((i) => i.row)), maxR = Math.max(...drag.info.map((i) => i.row));
      drag.dc = C.clamp(Math.round(dx / drag.cellW), -minC, drag.cols - 1 - maxC);
      drag.dr = C.clamp(Math.round(dy / drag.rowH), -minR, drag.rows - 1 - maxR);
      drag.info.forEach(({ el }, i) => {
        const target = drag.dup ? drag.ghosts[i] : el;
        target.style.transform = "translate(" + drag.dc * drag.cellW + "px," + drag.dr * drag.rowH + "px)";
        target.classList.add("beat-moving");
      });
    }, true);
    const finish = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      host.classList.remove("beat-dragging");
      for (const g of d.ghosts) g.remove();
      for (const { el } of d.info) { el.style.transform = ""; el.classList.remove("beat-moving"); }
      if (!d.moved) return;
      suppressClick();
      if (e.type !== "pointerup" || (!d.dc && !d.dr && !d.dup)) return;
      const c = clip(), t = track(), stepSize = stepSizeOf(c);
      const order = beatPitches(c, t).slice().reverse();
      const moves = [];
      for (const { el, row } of d.info) {
        const pitch = order[row + d.dr];
        for (const id of (el.dataset.noteIds || "").split(",").filter(Boolean)) moves.push({ id, pitch });
      }
      safe(() => edit(() => {
        const moving = new Set(moves.map((m) => m.id));
        const byId = new Map(c.notes.map((n) => [n.id, n]));
        const targets = [];
        for (const m of moves) {
          const n = byId.get(m.id);
          if (!n) continue;
          const next = d.dup ? { ...clone(n), id: C.id() } : n;
          next.start = Math.max(0, n.start + d.dc * stepSize);
          if (m.pitch !== undefined) next.pitch = m.pitch;
          targets.push(next);
        }
        const keep = new Set(targets.map((n) => n.id));
        c.notes = c.notes.filter((n) => keep.has(n.id) || moving.has(n.id) || !targets.some((x) => x.pitch === n.pitch && Math.abs(x.start - n.start) < 1e-6));
        if (d.dup) c.notes.push(...targets);
        noteSelection.clear();
        for (const n of targets) noteSelection.add(n.id);
        pasteAnchor = Math.min(...targets.map((n) => n.start));
      }))();
      status((d.dup ? "Duplicated " : "Moved ") + moves.length + " note" + (moves.length === 1 ? "" : "s") + ".");
    };
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, finish, true);
  })();

  /* Remember where the next paste should land. */
  $("dawPianoGrid").addEventListener("pointerdown", (e) => {
    if (e.target !== $("dawPianoGrid")) return;
    const r = $("dawPianoGrid").getBoundingClientRect(), scale = r.width / parseFloat($("dawPianoGrid").style.width || r.width);
    const x = (e.clientX - r.left) / scale - 56;
    if (x >= 0) pasteAnchor = Math.max(0, C.snap(x / pianoPx, gridStep(e)));
  }, true);

  function duplicateSelection() {
    if (noteMode() && noteSelection.size) duplicateNotes();
    else $("dawDuplicate").click();
  }


  /* Whole-bar tools: copy the bar being edited into the next bar, or repeat it across the whole pattern. */
  const barSpan = (c) => project.meter;
  const notesInBar = (c, bar) => c.notes.filter((n) => n.start >= bar * barSpan(c) - 1e-6 && n.start < (bar + 1) * barSpan(c) - 1e-6);
  const shownBar = () => Math.max(0, +$("dawBeatBar").value || 0);
  function barToolsReady(c) {
    if (c?.type !== "midi") throw Error("Choose a beat or piano pattern first.");
    if (c.repeat) throw Error("Turn Loop off first. A looping pattern already repeats its bar.");
    return c;
  }
  function writeBars(c, source, targets, label) {
    const m = barSpan(c), src = notesInBar(c, source);
    if (!src.length) throw Error("Bar " + (source + 1) + " is empty. Add notes to it first.");
    const last = Math.max(...targets);
    if ((last + 1) * m > 4096 - c.start) throw Error("The pattern cannot grow past the end of the song.");
    let made = 0;
    edit(() => {
      noteSelection.clear();
      const gone = new Set(c.notes.filter((n) => targets.some((t) => n.start >= t * m - 1e-6 && n.start < (t + 1) * m - 1e-6)).map((n) => n.id));
      c.notes = c.notes.filter((n) => !gone.has(n.id));
      for (const t of targets) for (const n of src) {
        const copy = { ...clone(n), id: C.id(), start: n.start + (t - source) * m };
        c.notes.push(copy);
        noteSelection.add(copy.id);
        made++;
      }
      const end = (last + 1) * m;
      c.editorLength = Math.max(c.editorLength || 16, end);
      c.length = Math.max(c.length, end);
    });
    status(label + " · " + made + " note" + (made === 1 ? "" : "s") + " written to " + targets.length + " bar" + (targets.length === 1 ? "" : "s") + ". Undo restores the old bars.");
    return made;
  }
  function duplicateBar() {
    const c = barToolsReady(clip()), source = shownBar();
    writeBars(c, source, [source + 1], "Bar " + (source + 1) + " copied to bar " + (source + 2));
    $("dawBeatBar").value = Math.min(source + 1, $("dawBeatBar").options.length - 1);
    renderPattern();
  }
  function fillPattern() {
    const c = barToolsReady(clip()), source = shownBar(), total = Math.max(1, Math.ceil(editorSpan(c) / barSpan(c)));
    const targets = [];
    for (let i = 0; i < total; i++) if (i !== source) targets.push(i);
    if (!targets.length) throw Error("The pattern has only one bar. Use Duplicate bar to make it longer.");
    writeBars(c, source, targets, "Bar " + (source + 1) + " repeated across the pattern");
    $("dawBeatBar").value = source;
    renderPattern();
  }
  on("dawBarDuplicate", duplicateBar);
  on("dawBarFill", fillPattern);

  setupPresetDrop();
  buildInstrumentSelect();
  syncBeatWidth();

  /* Music Editor interface scale: a slider in the Settings dialog, remembered between visits. */
  const UI_SCALE_KEY = "dinnerplate:daw-ui-scale";
  let uiScale = (() => { try { const v = Number(window.KitPreferences?.getItem(UI_SCALE_KEY) ?? localStorage.getItem(UI_SCALE_KEY)); return v >= 50 && v <= 150 ? v : 100; } catch { return 100; } })();
  function applyUiScale() {
    document.documentElement.style.setProperty("--daw-zoom", String(uiScale / 100));
    document.querySelectorAll("[data-daw-scale-out]").forEach((o) => { o.textContent = uiScale + "%"; });
    document.querySelectorAll("[data-daw-scale]").forEach((r) => { if (+r.value !== uiScale) r.value = uiScale; });
  }
  function injectScaleSetting() {
    for (const anchor of document.querySelectorAll('dialog [data-setting="transparency"]')) {
      const host = anchor.closest("label");
      if (!host || host.parentElement.querySelector("[data-daw-scale]")) continue;
      const label = document.createElement("label");
      label.innerHTML = 'Music Editor interface scale (default: 100%) <output data-daw-scale-out></output><input aria-label="Music Editor interface scale" data-daw-scale type="range" min="50" max="150" step="5">';
      label.querySelector("input").oninput = (e) => {
        uiScale = Math.min(150, Math.max(50, +e.target.value || 100));
        try { window.KitPreferences?.setItem(UI_SCALE_KEY, uiScale); } catch {}
        applyUiScale();
      };
      host.before(label);
      applyUiScale();
    }
  }
  applyUiScale();
  new MutationObserver(injectScaleSetting).observe(document.body, { childList: true, subtree: true });
  injectScaleSetting();

  /* The master percentage is a real number field: typing in it sets the master volume exactly. */
  $("dawMasterOutput").addEventListener("change", (e) => {
    const v = Math.max(0, Math.round(+e.target.value));
    if (!Number.isFinite(v)) return;
    $("dawMaster").value = v;
    $("dawMaster").dispatchEvent(new Event("change", { bubbles: true }));
  });
  $("dawMasterOutput").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); e.stopPropagation(); });


  /* ======================================================================
     December additions: split, audio drop import, instrument search,
     note-range rows, glide-to-play keys, clip rulers, row menu, confirm.
     ====================================================================== */

  /* Space plays the song or clip even while a checkbox, button, slider or select has focus. Text fields keep their space. */
  function spaceSafeControl(el) {
    if (!el || el === document.body || !el.closest) return false;
    if (el.closest("dialog,textarea,[contenteditable=true],#dawRowMenu")) return false;
    const input = el.closest("input");
    if (input) return /^(checkbox|radio|range|button|submit|reset|color|file|number)$/i.test(input.type);
    return !!el.closest("button,select,summary,[role=button],a[href]");
  }

  /* ---------- Split at the playhead ---------- */
  function playheadBeat() {
    const c = clip();
    if (playing) return currentBeat();
    if (transportScope === "clip" && c && (clipCursors.get(c.id) || 0) > 0) return c.start + clipCursors.get(c.id);
    return beat;
  }
  function splitTargets(audioOnly = false) {
    const at = playheadBeat(), inside = (c) => at > c.start + 1e-6 && at < c.start + c.length - 1e-6 && (!audioOnly || c.type === "audio");
    let list = project.clips.filter((c) => selection.has(c.id) && inside(c));
    if (!list.length) list = project.clips.filter((c) => c.trackId === trackId && inside(c));
    return list;
  }
  function splitClips(audioOnly = false) {
    const at = playheadBeat(), list = splitTargets(audioOnly);
    if (!list.length) throw Error("Put the playhead inside " + (audioOnly ? "an audio clip" : "a clip") + " to split it. Select the clip, or use a clip on the current track.");
    if (list.some((c) => c.type === "midi" && c.repeat)) throw Error("Turn Loop off before splitting a looping pattern.");
    const ids = new Set(list.map((c) => c.id)), made = [];
    edit(() => {
      selection.clear();
      for (const c of project.clips.filter((x) => ids.has(x.id))) {
        const cut = at - c.start, right = { ...clone(c), id: C.id(), start: at, length: c.length - cut };
        if (c.type === "audio") {
          right.offset = c.offset + cut * 60 / project.tempo;
          right.fadeIn = 0;
          c.fadeOut = 0;
        } else {
          right.notes = c.notes.filter((n) => n.start >= cut - 1e-6).map((n) => ({ ...n, id: C.id(), start: Math.max(0, n.start - cut) }));
          c.notes = c.notes.filter((n) => n.start < cut - 1e-6).map((n) => ({ ...n, duration: Math.min(n.duration, cut - n.start) }));
          right.editorLength = Math.max(project.meter, Math.ceil(right.length / project.meter) * project.meter);
          right.manualLength = true;
          c.manualLength = true;
          delete right.loopBar;
        }
        c.length = cut;
        project.clips.push(right);
        selection.add(c.id);
        selection.add(right.id);
        made.push(right);
      }
      const last = made.at(-1);
      clipId = last.id;
      trackId = last.trackId;
      noteSelection.clear();
      clipCursors.delete(last.id);
    }, true);
    status("Split " + made.length + " clip" + (made.length === 1 ? "" : "s") + " at " + barBeatLabel(at) + ". Undo joins them again.");
  }
  on("dawSplit", () => splitClips(false));

  /* ---------- Drop audio files anywhere on the page ---------- */
  (function audioDrop() {
    const audioExt = /\.(wav|wave|mp3|ogg|oga|opus|flac|m4a|aac|aif|aiff|weba|webm|caf)$/i;
    const isAudio = (f) => /^audio\//.test(f.type) || audioExt.test(f.name);
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");
    const overlay = document.createElement("div");
    overlay.id = "dawDropOverlay";
    overlay.hidden = true;
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = '<div class="daw-drop-card"><svg class="dp-icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/></svg><strong>Drop audio to import</strong><span>Over an audio track to place it there · anywhere else adds a new track</span></div>';
    document.body.append(overlay);
    let hideTimer = 0;
    const lanes = () => document.querySelectorAll(".track-lane.audio-drop");
    const hide = () => { overlay.hidden = true; lanes().forEach((l) => l.classList.remove("audio-drop")); };
    const laneAt = (e) => {
      const lane = e.target?.closest?.(".track-lane");
      return { lane, t: project.tracks.find((x) => x.id === lane?.dataset.trackId) };
    };
    window.addEventListener("dragover", (e) => {
      if (!hasFiles(e) || draggingPreset) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      overlay.hidden = false;
      const { lane, t } = laneAt(e);
      lanes().forEach((l) => { if (l !== lane) l.classList.remove("audio-drop"); });
      if (lane && t?.type === "audio") lane.classList.add("audio-drop");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, 300);
    });
    window.addEventListener("dragleave", (e) => { if (!e.relatedTarget) { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 60); } });
    window.addEventListener("drop", (e) => {
      clearTimeout(hideTimer);
      const { lane, t } = laneAt(e);
      hide();
      if (!hasFiles(e)) return;
      const all = Array.from(e.dataTransfer.files || []), files = all.filter(isAudio);
      e.preventDefault();
      if (!files.length) {
        if (all.length) status("Drop audio files here (WAV, MP3, OGG, FLAC, M4A, AIFF). Use Open for projects and Import MIDI for .mid files.", true);
        return;
      }
      let at = beat, target = null, fresh = true;
      if (lane) {
        const r = lane.getBoundingClientRect();
        at = Math.max(0, C.snap((e.clientX - r.left) / (r.width / parseFloat(lane.style.width)) / px, gridStep(e)));
        if (t?.type === "audio" && files.length === 1) { target = t.id; fresh = false; }
      }
      safe(async () => {
        await addAudioFiles(files, target, at, false, fresh);
        if (files.length < all.length) status("Imported " + files.length + " audio file(s). Other file types were skipped.");
      })();
    });
  })();

  /* ---------- Search inside the Track properties instrument dropdown ---------- */
  instSearch = document.createElement("input");
  Object.assign(instSearch, { type: "search", id: "dawInstrumentSearch", placeholder: "Search instruments…", autocomplete: "off", spellcheck: false });
  instSearch.setAttribute("aria-label", "Search the instrument list");
  instSearch.setAttribute("aria-controls", "dawInstrumentSelect");
  instSearch.title = "Type to filter the instrument list · Enter picks the first match · Esc clears";
  $("dawInstrumentSelect").before(instSearch);
  const instrumentChoices = () => [...$("dawInstrumentSelect").options].filter((o) => !o.disabled && /^(kit|inst):/.test(o.value));
  function applyInstrumentSearch() {
    buildInstrumentSelect();
    syncInstrumentSelect(track());
  }
  instSearch.addEventListener("input", applyInstrumentSearch);
  instSearch.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!instSearch.value) return;
      e.preventDefault();
      e.stopPropagation();
      instSearch.value = "";
      applyInstrumentSearch();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const first = instrumentChoices()[0], sel = $("dawInstrumentSelect");
      if (!first || sel.disabled) { status(sel.disabled ? "This track type has no instrument to choose." : "No instrument matches that search.", true); return; }
      sel.value = first.value;
      sel.dispatchEvent(new Event("change"));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      $("dawInstrumentSelect").focus();
    }
  });

  /* ---------- Add a range of note rows to the beat maker ---------- */
  const NOTE_INDEX = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  function parsePitch(s) {
    s = s.trim().toLowerCase().replace(/♯/g, "#").replace(/♭/g, "b");
    if (/^\d{1,3}$/.test(s)) return +s <= 127 ? +s : NaN;
    const m = /^([a-g])(#|b)?(-?\d{1,2})$/.exec(s);
    if (!m) return NaN;
    const p = (+m[3] + 1) * 12 + NOTE_INDEX[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
    return p >= 0 && p <= 127 ? p : NaN;
  }
  /* "C1" adds the whole C1 octave, "C1-G2" or "36-48" adds every note between, commas separate several. */
  function parsePitchRanges(text) {
    const out = new Set(), cleaned = text.replace(/[–—]/g, "-").replace(/\s+to\s+|\.\./gi, "~").replace(/(\d)\s*-\s*(?=[a-g\d])/gi, "$1~");
    const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) throw Error("Type a note or range, for example C1, C1-G2 or 36-48.");
    for (const token of tokens) {
      if (token.includes("~")) {
        const [a, b] = token.split("~").map(parsePitch);
        if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error("“" + token.replace("~", "-") + "” is not a note range. Try C1-G2 or 36-48.");
        for (let p = Math.min(a, b); p <= Math.max(a, b); p++) out.add(p);
      } else {
        const p = parsePitch(token);
        if (!Number.isFinite(p)) throw Error("“" + token + "” is not a note. Use names like C1, F#2 or MIDI numbers 0-127.");
        if (/^c-?\d+$/i.test(token)) for (let q = p; q < Math.min(128, p + 12); q++) out.add(q);
        else out.add(p);
      }
    }
    return [...out].sort((a, b) => a - b);
  }
  function addBeatRange() {
    const c = clip(), t = track();
    if (c?.type !== "midi") throw Error("Select a note pattern first.");
    const list = parsePitchRanges($("dawBeatRange").value), visible = new Set(beatPitches(c, t)), fresh = list.filter((p) => !visible.has(p));
    if (!fresh.length) { status("Those rows are already showing."); return; }
    edit(() => { c.beatRows = [...new Set([...beatPitches(c, t), ...fresh])].sort((a, b) => a - b); });
    status("Added " + fresh.length + " row" + (fresh.length === 1 ? "" : "s") + " · " + pitchName(fresh[0]) + (fresh.length > 1 ? " to " + pitchName(fresh.at(-1)) : "") + ".");
    $("dawBeatRange").value = "";
  }
  on("dawBeatAddRange", addBeatRange);
  $("dawBeatRange").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); safe(addBeatRange)(); } });

  /* ---------- Press and swipe across keys to play them ---------- */
  let glideSeq = 0;
  function glideKeys(host, selector, pitchOf, minHold = 0) {
    let g = null;
    host.addEventListener("pointerdown", (e) => {
      const el = e.target.closest?.(selector);
      if (!el || !host.contains(el) || e.button !== 0 || busy || el.disabled) return;
      const touchScroll = e.pointerType === "touch" && minHold > 0;
      if (!touchScroll) e.preventDefault();
      if (g) { const old = g; g = null; old.el.classList.remove("key-gliding"); stopKey(old.key); }
      g = { id: e.pointerId, el, key: "glide:" + (++glideSeq), started: performance.now(), follow: !touchScroll };
      el.classList.add("key-gliding");
      startKey(g.key, pitchOf(el)).catch((err) => status(err.message, true));
    });
    window.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id || !g.follow) return;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(selector);
      if (!el || el === g.el || !host.contains(el) || pitchOf(el) === pitchOf(g.el)) return;
      g.el.classList.remove("key-gliding");
      stopKey(g.key);
      g.el = el;
      g.key = "glide:" + (++glideSeq);
      g.started = performance.now();
      el.classList.add("key-gliding");
      startKey(g.key, pitchOf(el)).catch((err) => status(err.message, true));
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const { el, key, started } = g;
      g = null;
      el.classList.remove("key-gliding");
      setTimeout(() => stopKey(key), Math.max(0, minHold - (performance.now() - started)));
    };
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, end);
  }
  glideKeys($("dawKeyboard"), "[data-key-pitch]", (el) => +el.dataset.keyPitch);
  glideKeys($("dawPianoGrid"), ".piano-label", (el) => +el.dataset.pitch, 180);
  glideKeys($("dawBeatMaker"), ".beat-row>.beat-label", (el) => +el.dataset.pitch, 180);

  /* ---------- Clip rulers: click or drag above the grid to move the clip playhead ---------- */
  function setClipCursor(c, local) {
    if (!c) return;
    if (previewClipId === c.id || preparingClipId === c.id) { resumeAfterRuler = true; pause(); }
    clipCursors.set(c.id, C.clamp(local, 0, Math.max(0, previewLength(c) - 1e-6)));
    transportScope = "clip";
    if (view === "beat" && !c.repeat) {
      const barIndex = Math.floor(clipCursors.get(c.id) / project.meter);
      if (+$("dawBeatBar").value !== barIndex && barIndex < $("dawBeatBar").options.length) { $("dawBeatBar").value = barIndex; renderPattern(); }
    }
    lastRulerStep = null;
    durationLabel();
  }
  function rulerScrub(host, localAt) {
    let id = null;
    const move = (e) => {
      if (e.pointerId !== id) return;
      const c = clip(), at = localAt(e, c);
      if (c && Number.isFinite(at)) setClipCursor(c, at);
    };
    const done = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      host.classList.remove("scrubbing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
      if (resumeAfterRuler) { resumeAfterRuler = false; safe(playSelectedClip)(); }
    };
    host.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || busy || recorder || clip()?.type !== "midi" || !e.target.closest("[data-ruler-hit]")) return;
      e.preventDefault();
      e.stopPropagation();
      id = e.pointerId;
      host.classList.add("scrubbing");
      move(e);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", done);
      window.addEventListener("pointercancel", done);
    });
  }
  /* Beat maker: the ruler is the first row of the grid, so its cells line up with the steps at every zoom. */
  rulerScrub($("dawBeatMaker"), (e, c) => {
    const ruler = $("dawBeatMaker").querySelector(".beat-ruler");
    if (!ruler || !c) return NaN;
    const cells = [...ruler.querySelectorAll("[data-ruler-step]")];
    if (!cells.length) return NaN;
    let step = cells.findIndex((cell) => e.clientX < cell.getBoundingClientRect().right);
    if (step < 0) step = cells.length - 1;
    const stepSize = project.meter / (c.beatColumns || 16), bar = c.repeat ? 0 : +$("dawBeatBar").value || 0;
    return bar * project.meter + step * stepSize;
  });
  /* Piano roll: a ruler strip above the scrolling grid, kept in step with its horizontal scroll. */
  pianoRuler = document.createElement("div");
  pianoRuler.id = "dawPianoRuler";
  pianoRuler.hidden = true;
  pianoRuler.setAttribute("data-ruler-hit", "");
  pianoRuler.title = "Click or drag to move the clip playhead";
  pianoRuler.innerHTML = '<div class="piano-ruler-track"><i class="ruler-head" aria-hidden="true"></i></div><span class="piano-ruler-corner">Bar</span>';
  $("dawPianoRoll").before(pianoRuler);
  pianoRulerTrack = pianoRuler.querySelector(".piano-ruler-track");
  $("dawPianoRoll").addEventListener("scroll", () => { pianoRulerTrack.style.transform = "translateX(" + -$("dawPianoRoll").scrollLeft + "px)"; }, { passive: true });
  rulerScrub(pianoRuler, (e, c) => {
    if (!c) return NaN;
    const r = pianoRuler.getBoundingClientRect(), scale = r.width / (pianoRuler.offsetWidth || r.width);
    const x = (e.clientX - r.left) / scale + $("dawPianoRoll").scrollLeft - 56;
    let at = Math.max(0, C.snap(x / pianoPx, gridStep(e)));
    if (c.repeat) at = C.clamp(at - (c.loopBar || 0) * project.meter, 0, project.meter - 1e-6);
    return at;
  });
  function renderPianoRuler(c) {
    if (!pianoRuler) return;
    const show = view === "piano" && c?.type === "midi" && !(mobile() && mobileScreen !== "pattern");
    pianoRuler.hidden = !show;
    if (!show) return;
    const span = editorSpan(c);
    pianoRulerTrack.style.width = 56 + span * pianoPx + "px";
    pianoRulerTrack.style.transform = "translateX(" + -$("dawPianoRoll").scrollLeft + "px)";
    const head = pianoRulerTrack.querySelector(".ruler-head");
    pianoRulerTrack.replaceChildren(head);
    const every = pianoPx < 28 ? project.meter : 1;
    for (let b = 0; b < span; b += every) {
      const tick = document.createElement("span");
      const barStart = b % project.meter === 0;
      tick.className = "ruler-tick" + (barStart ? " bar" : "") + (c.repeat && Math.floor(b / project.meter) === (c.loopBar || 0) ? " looped" : "");
      tick.style.left = 56 + b * pianoPx + "px";
      tick.textContent = barStart ? String(b / project.meter + 1) : pianoPx >= 44 ? (b / project.meter + 1 | 0) + "." + (b % project.meter + 1) : "";
      pianoRulerTrack.append(tick);
    }
    if (c.repeat) {
      const band = document.createElement("span");
      band.className = "ruler-loop";
      band.style.left = 56 + (c.loopBar || 0) * project.meter * pianoPx + "px";
      band.style.width = project.meter * pianoPx + "px";
      pianoRulerTrack.append(band);
    }
  }
  function beatRulerRow(c, t, offset, stepSize, columns) {
    const ruler = document.createElement("div");
    ruler.className = "beat-ruler";
    ruler.setAttribute("data-ruler-hit", "");
    ruler.title = "Click or drag to move the clip playhead";
    const label = document.createElement("span");
    label.className = "beat-label beat-ruler-label";
    label.textContent = c.repeat ? "Loop · bar " + ((c.loopBar || 0) + 1) : "Bar " + (offset / project.meter + 1);
    /* A real (inert) button so every global button size rule matches the row delete buttons below. */
    const gap = document.createElement("button");
    gap.type = "button";
    gap.tabIndex = -1;
    gap.setAttribute("aria-hidden", "true");
    gap.className = "beat-row-remove beat-ruler-gap dp-button-icon dp-button-icon-only";
    gap.innerHTML = '<svg class="dp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"></svg>';
    ruler.append(label, gap);
    const perBeat = Math.max(1, Math.round(1 / stepSize));
    for (let step = 0; step < columns; step++) {
      const cell = document.createElement("span");
      cell.className = "beat-ruler-cell" + (step % perBeat === 0 ? " beat-accent" : "");
      cell.dataset.rulerStep = step;
      if (step % perBeat === 0) cell.textContent = String(Math.floor(step * stepSize) + 1);
      ruler.append(cell);
    }
    return ruler;
  }
  function syncRulerCursor(selected, local) {
    if (!pianoRulerTrack) return;
    const head = pianoRulerTrack.querySelector(".ruler-head");
    if (head) { head.style.left = 56 + Math.max(0, local) * pianoPx + "px"; head.style.display = local < 0 ? "none" : ""; }
    const beatRuler = $("dawBeatMaker").querySelector(".beat-ruler");
    let step = -1;
    if (beatRuler && selected?.type === "midi" && local >= 0) {
      const shown = selected.repeat ? selected.loopBar || 0 : +$("dawBeatBar").value || 0, size = project.meter / (selected.beatColumns || 16);
      if (Math.floor(local / project.meter + 1e-9) === shown) step = Math.floor((local - shown * project.meter) / size + 1e-9);
    }
    const key = (beatRuler ? "b" : "") + step;
    if (key === lastRulerStep) return;
    lastRulerStep = key;
    beatRuler?.querySelectorAll("[data-ruler-step]").forEach((cell) => cell.classList.toggle("cursor", +cell.dataset.rulerStep === step));
  }

  /* ---------- Confirmation dialog for destructive pattern edits ---------- */
  function confirmAction({ title, message, confirm = "Delete" }) {
    return new Promise((resolve) => {
      let d = $("dawConfirmDialog");
      if (!d) {
        d = document.createElement("dialog");
        d.id = "dawConfirmDialog";
        d.className = "daw-confirm";
        d.setAttribute("aria-labelledby", "dawConfirmTitle");
        d.setAttribute("aria-describedby", "dawConfirmMessage");
        d.innerHTML = '<button type="button" data-close aria-label="Close">×</button><h2 id="dawConfirmTitle"></h2><p id="dawConfirmMessage"></p><div class="daw-confirm-actions"><button type="button" data-confirm-cancel>Cancel</button><button type="button" data-confirm-ok class="daw-danger"></button></div>';
        document.body.append(d);
        d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
      }
      d.querySelector("#dawConfirmTitle").textContent = title;
      d.querySelector("#dawConfirmMessage").textContent = message;
      d.querySelector("[data-confirm-ok]").textContent = confirm;
      let settled = false;
      const finish = (value) => { if (settled) return; settled = true; d.onclose = null; if (d.open) d.close(); resolve(value); };
      d.querySelector("[data-confirm-ok]").onclick = () => finish(true);
      d.querySelector("[data-confirm-cancel]").onclick = () => finish(false);
      d.querySelector("[data-close]").onclick = () => finish(false);
      d.onclose = () => finish(false);
      d.showModal();
      d.querySelector("[data-confirm-cancel]").focus();
    });
  }

  /* ---------- Row actions: delete row, clear row, clear entire pattern ---------- */
  const rowLabel = (pitch, t) => t?.type === "drums" && pitch >= 35 && pitch <= 81 ? window.DAWPresets.drums[pitch - 35].name + " (" + pitchName(pitch) + ")" : pitchName(pitch);
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  async function deleteRow(pitch) {
    const c = clip(), t = track();
    if (c?.type !== "midi") return;
    const count = c.notes.filter((n) => n.pitch === pitch).length, name = rowLabel(pitch, t);
    const ok = await confirmAction({ title: "Delete the " + name + " row?", message: (count ? "This removes the row and its " + plural(count, "note") + " from every bar of “" + c.name + "”." : "This removes the empty row from the beat maker.") + " Undo brings it back.", confirm: "Delete row" });
    if (!ok || clip()?.id !== c.id) return;
    edit(() => {
      const cc = clip();
      for (const n of cc.notes) if (n.pitch === pitch) noteSelection.delete(n.id);
      cc.notes = cc.notes.filter((n) => n.pitch !== pitch);
      cc.beatRows = beatPitches(cc, t).filter((p) => p !== pitch);
    });
    status("Deleted the " + name + " row" + (count ? " and " + plural(count, "note") : "") + ". Undo brings it back.");
  }
  async function clearRow(pitch) {
    const c = clip(), t = track();
    if (c?.type !== "midi") return;
    const count = c.notes.filter((n) => n.pitch === pitch).length, name = rowLabel(pitch, t);
    if (!count) { status("The " + name + " row is already empty."); return; }
    const ok = await confirmAction({ title: "Clear the " + name + " row?", message: "This removes " + plural(count, "note") + " from every bar of “" + c.name + "”. The row stays. Undo brings the notes back.", confirm: "Clear row" });
    if (!ok || clip()?.id !== c.id) return;
    edit(() => {
      const cc = clip();
      cc.beatRows = [...new Set([...beatPitches(cc, t), pitch])].sort((a, b) => a - b);
      for (const n of cc.notes) if (n.pitch === pitch) noteSelection.delete(n.id);
      cc.notes = cc.notes.filter((n) => n.pitch !== pitch);
    });
    status("Cleared " + plural(count, "note") + " from the " + name + " row.");
  }
  async function clearPattern() {
    const c = clip();
    if (c?.type !== "midi") return;
    if (!c.notes.length) { status("This pattern is already empty."); return; }
    const ok = await confirmAction({ title: "Clear the entire pattern?", message: "This removes all " + plural(c.notes.length, "note") + " from every bar of “" + c.name + "”. Rows stay in place. Undo brings the notes back.", confirm: "Clear pattern" });
    if (!ok || clip()?.id !== c.id) return;
    const count = c.notes.length;
    edit(() => { clip().notes = []; noteSelection.clear(); });
    status("Cleared " + plural(count, "note") + " from “" + c.name + "”. Undo brings them back.");
  }
  function closeRowMenu() {
    const menu = $("dawRowMenu");
    if (!menu) return;
    menu.remove();
    document.removeEventListener("pointerdown", rowMenuOutside, true);
    window.removeEventListener("blur", closeRowMenu);
    window.removeEventListener("resize", closeRowMenu);
  }
  function rowMenuOutside(e) { if (!e.target.closest?.("#dawRowMenu")) closeRowMenu(); }
  function openRowMenu(x, y, pitch) {
    const c = clip(), t = track();
    if (c?.type !== "midi" || busy || recorder) return;
    closeRowMenu();
    const count = c.notes.filter((n) => n.pitch === pitch).length;
    const menu = document.createElement("div");
    menu.id = "dawRowMenu";
    menu.className = "daw-row-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", rowLabel(pitch, t) + " row");
    const head = document.createElement("div");
    head.className = "daw-row-menu-title";
    head.textContent = rowLabel(pitch, t) + " · " + plural(count, "note");
    menu.append(head);
    for (const [label, hint, fn, danger] of [["Delete row", "Remove the row and its notes", () => deleteRow(pitch), true], ["Clear row", count ? "Remove its notes, keep the row" : "Row is empty", () => clearRow(pitch), false], ["Clear entire pattern", "Remove every note in every bar", clearPattern, true]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.className = danger ? "danger" : "";
      b.innerHTML = "<span></span><small></small>";
      b.firstChild.textContent = label;
      b.lastChild.textContent = hint;
      b.onclick = () => { closeRowMenu(); safe(fn)(); };
      menu.append(b);
    }
    menu.addEventListener("keydown", (e) => {
      const items = [...menu.querySelectorAll("[role=menuitem]")], i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); closeRowMenu(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus(); }
      else if (e.key === "Tab") return;
      e.stopPropagation();
    });
    menu.style.visibility = "hidden";
    document.body.append(menu);
    const zoom = uiScale / 100, w = menu.offsetWidth, h = menu.offsetHeight;
    const vw = window.innerWidth / zoom, vh = window.innerHeight / zoom;
    menu.style.left = Math.max(6, Math.min(x / zoom, vw - w - 6)) + "px";
    menu.style.top = Math.max(6, Math.min(y / zoom, vh - h - 6)) + "px";
    menu.style.visibility = "";
    menu.querySelector("[role=menuitem]").focus({ preventScroll: true });
    document.addEventListener("pointerdown", rowMenuOutside, true);
    window.addEventListener("blur", closeRowMenu);
    window.addEventListener("resize", closeRowMenu);
  }
  for (const host of [$("dawBeatMaker"), $("dawPianoRoll")]) host.addEventListener("scroll", closeRowMenu, { passive: true });
  /* Empty piano-roll space: right-click opens the menu for the row under the pointer. */
  $("dawPianoGrid").addEventListener("contextmenu", (e) => {
    const grid = $("dawPianoGrid");
    if (e.target !== grid) return;
    e.preventDefault();
    const r = grid.getBoundingClientRect(), scale = r.width / parseFloat(grid.style.width || r.width), y = (e.clientY - r.top) / scale;
    openRowMenu(e.clientX, e.clientY, C.clamp(127 - Math.floor(y / pianoRowHeight()), 0, 127));
  });

  /* ---------- Drum-safe octave tools ---------- */
  function setOctave(next) {
    const drums = track()?.type === "drums";
    octave = C.clamp(next, drums ? 2 : 0, drums ? 5 : 8);
    renderKeyboard();
  }
  function syncKeyboardKind() {
    const kind = track()?.type === "drums" ? "drums" : "notes";
    if (kind === keyboardKind) return;
    keyboardKind = kind;
    setOctave(octave);
  }

  /* Left-edge resize keeps the note's end fixed and never crosses the previous note on the same row. */
  function leftEdgeStart(n, delta) {
    const c = clip(), end = n.start + n.duration;
    const prev = (c?.notes || []).filter((o) => o.id !== n.id && o.pitch === n.pitch && o.start < n.start - 1e-6).reduce((m, o) => Math.max(m, o.start + o.duration), 0);
    const lo = Math.min(prev, n.start), hi = Math.max(n.start, end - 0.0625);
    return C.clamp(n.start + delta, lo, hi);
  }



  const musicBox=window.KitBoxSelect?.dom({host:$('dawArrangement'),button:$('dawBoxSelect'),selector:'.daw-clip:not(.clip-ghost)',id:n=>n.dataset.clipId,exclude:'button,input,select,.track-head,#dawRuler',mobile:()=>mobile(),blocked:()=>busy||!!recorder||recordPending,canStart:e=>(!!e.target.closest('.track-lane,#dawTracks')||e.target===$('dawArrangement')),getSelection:()=>selection,setSelection:ids=>{selection.clear();for(const id of ids)selection.add(id);clipId=[...selection].at(-1)||null;const c=clip();if(c){trackId=c.trackId;view=c.editorView||track()?.editorView||(track()?.type==="drums"?"beat":"piano");}noteSelection.clear();render();status(selection.size+' clips selected.');},click:e=>{const lane=document.elementFromPoint?.(e.x,e.y)?.closest('.track-lane');if(lane){const r=lane.getBoundingClientRect();beat=Math.max(0,(e.x-r.left)/(r.width/parseFloat(lane.style.width))/px);durationLabel();}}});
  window.DAWWorkspace = {status,get track(){return track()},get clip(){return clip()},get boxSelector(){return musicBox;}, get meterGraph(){return graph||liveGraph||probe}, get playing(){return playing},get currentBeat(){return currentBeat()}, get project() {
    return project;
  }, get assets() {
    return assets;
  }, get selection() {
    return selection;
  }, get noteSelection() {
    return noteSelection;
  }, chooseClip, setEditorMode, edit, play, previewKey, previewTrackPatch, addPresetTrack, revealTrack, playSelectedClip, pause, capture, restore, addAudioFiles, cloneTrack, deleteTrack, renderAudio, bounceTrack, render, previewKey };
  window.DAWMixer?.install(window.DAWWorkspace);
  fitPatterns(project);
  selection.add(clipId);
  render();
  renderKeyboard();
  const workshopReady=(async () => {
    library = await window.LocalProjects.mount({ host: $("dawProjects"), app: "daw", capture, restore, blank: () => ({ format: "dinnerplate-music-project", version: 1, project: C.blank(), assets: [] }), name: (d) => d.project.name, rename: (d, n) => d.project.name = n, blocked: () => busy || finishingRecording || !!recorder || recordPending || !!drag, preferCurrent: () => revision > 0, autosave: () => window.KitSettings?.get().autosave !== false, status });
  })().catch((e) => status("Project storage unavailable \xB7 save a backup. " + e.message, true));
  window.DinnerLearning?.install({app:"daw",ready:workshopReady,start:()=>library.import(DinnerLearning.music()),status});
  window.DinnerWorkshop?.register({app:"daw",ready:workshopReady,canImport:()=>!busy&&!recorder&&!recordPending,importFiles:addAudioFiles,status,publish:()=>renderAudio(null,true)});
})();

(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), cad = document.body.classList.contains("cad-app"), audio = document.body.classList.contains("audio-app");
  if (!cad && !audio) return;
  const prefix = cad ? "cad" : "audio", body = document.body, header = document.querySelector("body>header"), menuButton = document.createElement("button");
  menuButton.className = "app-mobile-only";
  menuButton.id = prefix + "MobileMenu";
  menuButton.textContent = "\u2630";
  menuButton.setAttribute("aria-label", "Editor menu");
  header.prepend(menuButton);
  const menu = document.createElement("dialog");
  menu.className = "app-file-menu";
  menu.innerHTML = '<button class="app-menu-close" aria-label="Close editor menu">\xD7</button><h2>' + (cad ? "3D Editor" : "Audio Editor") + '</h2><div class="app-file-actions"></div>';
  const actions = cad ? [["Commands", "cadCommands"], ["New model", "cadNew"], ["Open project", "cadOpen"], ["Save project backup", "cadSave"], ["Import model", "cadImport"], ["Export model", "cadExport"], ["Animation", "cadAnimationToggle"], ["Guide", "cadHelp"], ["Undo", "cadUndo"], ["Redo", "cadRedo"]] : [["Commands", "audioCommands"], ["New mix", "audioNew"], ["Import audio", "audioImport"], ["Open project", "audioOpen"], ["Save project backup", "audioSave"], ["Export", "audioExport"], ["Guide", "audioHelp"], ["Undo", "audioUndo"], ["Redo", "audioRedo"]];
  for (const [label, id] of actions) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = () => {
      menu.close();
      if(id==="audioNew")window.AudioWorkspace?.newProject();else $(id)?.click();
    };
    menu.querySelector(".app-file-actions").append(b);
  }
  body.append(menu);
  menu.querySelector(".app-menu-close").onclick = () => menu.close();
  menu.addEventListener("click", (e) => {
    if (e.target === menu) menu.close();
  });
  menuButton.onclick = () => menu.showModal();
  const dock = document.createElement("nav");
  dock.className = "app-mobile-dock app-mobile-only";
  dock.setAttribute("aria-label", cad ? "Modeling panels" : "Audio panels");
  body.append(dock);
  function button(label, fn) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = fn;
    dock.append(b);
    return b;
  }
  let active = "canvas";
  const shade = document.createElement("button");
  shade.className = "app-mobile-shade";
  shade.hidden = true;
  shade.setAttribute("aria-label", "Close panel");
  body.append(shade);
  let cameraPanel, releaseCamera = () => {};
  const portals = [];
  function moveInto(element, target) {
    const anchor = document.createComment("mobile panel slot");
    element.before(anchor);
    portals.push({ element, anchor, target });
    target.append(element);
  }
  function setPanel(name) {
    if (cad) {
      window.CADWorkspace?.panel(name);
      active = body.dataset.cadPanel || "canvas";
      if (active !== "camera") window.CADWorkspace?.stop();
    } else {
      active = active === name ? "canvas" : name;
      body.dataset.audioPanel = active;
    }
    shade.hidden = !window.KitMobile?.enabled || active === "canvas" || active === "camera";
    for (const b of dock.querySelectorAll("[data-panel]")) b.setAttribute("aria-pressed", String(b.dataset.panel === active));
    if (cameraPanel) cameraPanel.hidden = active !== "camera";
    if (cad && active !== "camera") releaseCamera();
  }
  shade.onclick = () => setPanel("canvas");
  for (const [label, panel] of cad ? [["Projects", "projects"], ["Shapes", "shapes"], ["Objects", "objects"], ["Inspect", "inspector"], ["Tools", "tools"], ["Camera", "camera"]] : [["Projects", "projects"], ["Media", "media"], ["Inspect", "inspector"], ["Mix", "mix"]]) {
    if (panel === "projects" && $(prefix + "ProjectDrawer")) continue;
    const b = button(label, () => setPanel(panel));
    b.dataset.panel = panel;
  }
  if (audio) {
    const move = button("Scroll", () => {
      window.KitAudioMove = !window.KitAudioMove;
      body.classList.toggle("audio-move-mode", window.KitAudioMove);
      move.textContent = window.KitAudioMove ? "Move" : "Scroll";
      move.setAttribute("aria-pressed", String(!!window.KitAudioMove));
    });
    button("\u2318", () => $("audioCommands").click());
    const mix = document.createElement("aside");
    mix.className = "audio-mobile-mix";
    mix.innerHTML = "<h2>Mix & timeline</h2>";
    for (const id of ["audioMaster", "audioBalance", "audioZoom"]) moveInto($(id).closest("label"), mix);
    const library = document.querySelector(".audio-library");
    for (const child of [...library.children]) if (child.id !== "audioProjects" && child.tagName !== "NAV") child.dataset.audioLibraryItem = "true";
    for (const id of ["audioLoop", "audioRangeStart", "audioRangeEnd", "audioTrimRange", "audioSnap"]) {
      const el = $(id);
      moveInto(el.closest("label") || el, mix);
    }
    document.querySelector(".audio-workspace").append(mix);
    const touches = /* @__PURE__ */ new Map();
    let pinch = null;
    const scroll = $("audioScroll");
    scroll.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        window.AudioWorkspace.cancelDrag?.();
        const [a, b] = [...touches.values()], r = scroll.getBoundingClientRect(), center = (a.x + b.x) / 2 - r.left;
        pinch = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), px: window.AudioWorkspace.px, anchor: (scroll.scrollLeft + center - 145) / window.AudioWorkspace.px };
        e.preventDefault();
        e.stopImmediatePropagation();
        for (const id of touches.keys()) scroll.setPointerCapture?.(id);
      }
    }, true);
    scroll.addEventListener("pointermove", (e) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || touches.size < 2) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const [a, b] = [...touches.values()], r = scroll.getBoundingClientRect(), center = (a.x + b.x) / 2 - r.left;
      window.AudioWorkspace.zoom(pinch.px * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance);
      scroll.scrollLeft = Math.max(0, 145 + pinch.anchor * window.AudioWorkspace.px - center);
    }, true);
    for (const type of ["pointerup", "pointercancel"]) scroll.addEventListener(type, (e) => {
      touches.delete(e.pointerId);
      if (pinch) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pinch = null;
      }
    }, true);
    window.addEventListener("blur", () => {
      touches.clear();
      pinch = null;
    });
  } else {
    const multi = button("Multi", () => {
      window.KitModelerMulti = !window.KitModelerMulti;
      multi.setAttribute("aria-pressed", String(!!window.KitModelerMulti));
    });
    cameraPanel = document.createElement("div");
    cameraPanel.className = "cad-touch-camera app-mobile-only";
    cameraPanel.hidden = true;
    cameraPanel.setAttribute('role', 'group');
    cameraPanel.setAttribute('aria-label', 'Camera gamepad');
    const title = document.createElement('p');
    title.textContent = 'Hold to move · drag view to look';
    const pads = document.createElement('div');
    pads.className = 'cad-gamepad-pads';
    const dpad = document.createElement('div');
    dpad.className = 'cad-camera-dpad';
    dpad.setAttribute('role', 'group');
    dpad.setAttribute('aria-label', 'Forward, back, left and right');
    const height = document.createElement('div');
    height.className = 'cad-camera-altitude';
    height.setAttribute('role', 'group');
    height.setAttribute('aria-label', 'Camera height');
    const releases = [];
    releaseCamera = () => { for (const release of releases) release(); };
    for (const [icon, label, key, host] of [['↑','Forward','w',dpad],['←','Left','a',dpad],['→','Right','d',dpad],['↓','Back','s',dpad],['＋','Up','e',height],['−','Down','q',height]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.flyKey = key;
      b.innerHTML = '<span aria-hidden="true">'+icon+'</span><small>'+label+'</small>';
      b.setAttribute('aria-label', 'Move camera '+label.toLowerCase());
      b.setAttribute('aria-pressed', 'false');
      b.title = 'Hold to move '+label.toLowerCase();
      const pointers = new Set();
      const down = id => {
        if (!window.KitMobile?.enabled || cameraPanel.hidden || document.querySelector('dialog[open]')) return;
        const first = !pointers.size;
        pointers.add(id);
        if (first) window.CADWorkspace?.fly(key, true);
        b.setAttribute('aria-pressed', 'true');
      };
      const up = id => {
        if (!pointers.delete(id) || pointers.size) return;
        window.CADWorkspace?.fly(key, false);
        b.setAttribute('aria-pressed', 'false');
      };
      const release = () => {
        if (pointers.size) window.CADWorkspace?.fly(key, false);
        pointers.clear();
        b.setAttribute('aria-pressed', 'false');
      };
      releases.push(release);
      b.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        down(e.pointerId);
        b.setPointerCapture?.(e.pointerId);
      });
      for (const type of ['pointerup','pointercancel','lostpointercapture']) b.addEventListener(type, e => up(e.pointerId));
      b.addEventListener('keydown', e => {if ([' ','Enter'].includes(e.key)) {e.preventDefault();down('keyboard');}});
      b.addEventListener('keyup', e => {if ([' ','Enter'].includes(e.key)) {e.preventDefault();up('keyboard');}});
      b.addEventListener('blur', () => up('keyboard'));
      b.addEventListener('contextmenu', e => e.preventDefault());
      host.append(b);
    }
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'cad-camera-stop';
    stop.innerHTML = '<span aria-hidden="true">■</span><small>Stop</small>';
    stop.setAttribute('aria-label', 'Stop camera movement');
    stop.onclick = () => {releaseCamera();window.CADWorkspace?.stop();};
    dpad.append(stop);
    pads.append(dpad, height);
    cameraPanel.append(title, pads);
    window.addEventListener('blur', releaseCamera);
    document.addEventListener('visibilitychange', () => {if (document.hidden) releaseCamera();});
    body.append(cameraPanel);
    window.addEventListener("cad-panel-change", () => {
      active = body.dataset.cadPanel || "canvas";
      shade.hidden = active === "canvas" || active === "camera";
      cameraPanel.hidden = active !== "camera";
      if (cameraPanel.hidden) releaseCamera();
    });
  }
  const closeButtons = [];
  for (const aside of document.querySelectorAll(cad ? "#cadLibrary,#cadInspector" : ".audio-library,.audio-inspector,.audio-mobile-mix")) {
    const b = document.createElement("button");
    b.className = "app-mobile-only app-panel-close";
    b.textContent = "\xD7";
    b.setAttribute("aria-label", "Close panel");
    b.onclick = () => setPanel("canvas");
    aside.prepend(b);
    closeButtons.push(b);
  }
  function sync() {
    for (const p of portals) {
      if (window.KitMobile?.enabled) p.target.append(p.element);
      else p.anchor.after(p.element);
    }
    body.classList.toggle("mobile-ui", !!window.KitMobile?.enabled);
    if (!window.KitMobile?.enabled) {
      shade.hidden = true;
      if (cameraPanel) cameraPanel.hidden = true;
      releaseCamera();
    } else if (cad) {
      if (cameraPanel) cameraPanel.hidden = active !== "camera";
      if (active !== "camera") {releaseCamera();window.CADWorkspace?.stop();}
    }
    const h = header.getBoundingClientRect().height;
    body.style.setProperty("--workspace-header-height", h + "px");
  }
  window.addEventListener("kit-mobile", sync);
  window.addEventListener("resize", sync);
  window.addEventListener("orientationchange", () => {
    setPanel("canvas");
    sync();
  });
  sync();
})();

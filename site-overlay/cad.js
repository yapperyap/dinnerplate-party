(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), C = CADCore, clone = (x) => structuredClone(x), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), colors = ["#66d9ef", "#a6e22e", "#fd971f", "#ae81ff", "#f92672", "#e6db74"];
  let project = { format: "dinnerplate-cad", version: 1, name: "Untitled model", bed: [220, 220], objects: [] }, selection = /* @__PURE__ */ new Set(), undo = [], redo = [], clipboard = null, revision = 0, savedRevision = 0, db = null, saveTimer, busy = false, worker = null, workerId = 0, pending = null, frame = 0, lastPlane = [0, 0], mode = "translate", componentTool = "translate", dragBefore = null, pivot = null, orthographic = false, interaction = null, projectLibrary = null, panes = null, contextMenu = null, vertexEditor = null, faceEditor = null, flightControls = null, imageTools = null, sculptEditor = null, edgeEditor = null, paintEditor = null, localTransform = true, simpleFaces = false;
  let animation=null,boxSelector=null, foldersUI=null;
  let scene, camera, renderer, orbit, gizmo, bed, grid, axis;
  const meshes = /* @__PURE__ */ new Map(), selectionBoxes = [], affinePreviews=new Map();
  const stage = $("cadStage"), ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  function toolBasis(){const o=selected()[0];return localTransform && o ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...o.rot.map(v=>v*Math.PI/180),"ZYX")) : new THREE.Quaternion();}
  function editingGesture(){return !!(interaction?.dragging || vertexEditor?.dragging || edgeEditor?.dragging || faceEditor?.dragging || sculptEditor?.dragging || paintEditor?.dragging || gizmo?.dragging);}
  function status(s, error = false) {
    $("cadStatus").textContent = s;
    $("cadStatus").classList.toggle("error", error);
  }
  function selected() {
    return project.objects.filter((o) => selection.has(o.id));
  }
  function unlocked() {
    const items = selected();
    if (!items.length) throw Error("Select at least one shape.");
    if (items.some((o) => o.locked)) throw Error("Unlock selected shapes first.");
    return items;
  }
  function safe(fn) {
    return async (...args) => {
      if (busy || sculptEditor?.dragging || paintEditor?.dragging) return;
      try {
        await fn(...args);
      } catch (e) {
        status(e.message, true);
      }
    };
  }
  function on(id, fn) {
    $(id).onclick = safe(fn);
  }
  function copyShape(o) {
    return { ...o, size: o.size.slice(), pos: o.pos.slice(), rot: o.rot.slice() };
  }
  function snapshotProject() {
    return { ...project, animation:project.animation?clone(project.animation):undefined,folders:project.folders?.map(f=>({...f})), bed: project.bed.slice(), objects: project.objects.map(copyShape) };
  }
  function checkpoint() {
    undo.push(snapshotProject());
    if (undo.length > 40) undo.shift();
    redo = [];
  }
  function changed() {
    revision++;
    projectLibrary?.changed();
    render();
    clearTimeout(saveTimer);
    if (window.KitSettings?.get().autosave !== false) saveTimer = setTimeout(saveLocal, 900);
    status("Unsaved changes \xB7 save a project backup to keep an independent copy");
  }
  function requestDraw() {
    if (!renderer || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      interaction?.update();
      updateTransformReadout();
      renderer.render(scene, camera);
    });
  }
  function theme() {
    if (!scene) return;
    const css = getComputedStyle(document.documentElement);
    scene.background = new THREE.Color(css.getPropertyValue("--bg").trim() || "#21221d");
    if (bed) bed.material.color.set(css.getPropertyValue("--panel-solid").trim() || "#2b2c26");
    requestDraw();
  }
  function disconnectPivot() {
    gizmo?.detach();
    if (gizmo && !gizmo.dragging) gizmo.axis = null;
    if (pivot) {
      for (const m of [...pivot.children]) scene.attach(m);
      scene.remove(pivot);
      pivot = null;
    }
  }
  function updateSelectionVisual() {
    if (!renderer) return;
    disconnectPivot();
    for (const box of selectionBoxes) {
      scene.remove(box);
      for(const c of box.children)c.material?.dispose();
      box.geometry.dispose();
      box.material.dispose();
    }
    selectionBoxes.length = 0;
    if(animation?.active){vertexEditor?.sync();faceEditor?.sync();edgeEditor?.sync();paintEditor?.sync();sculptEditor?.sync();interaction?.update();requestDraw();return;}
    const items = selected().filter((o) => !o.hidden);
    for (const o of items) {
      const mesh = meshes.get(o.id)?.mesh;
      if (mesh && !["vertex","edge","face"].includes(mode)) {
        const b = new THREE.BoxHelper(mesh, 0xffef6b);b.material.depthTest=false;b.material.depthWrite=false;b.material.transparent=true;b.material.opacity=1;b.renderOrder=800;const corners=new THREE.Points(b.geometry,new THREE.PointsMaterial({color:0xffef6b,size:6,sizeAttenuation:false,depthTest:false,depthWrite:false}));b.add(corners);
        scene.add(b);
        selectionBoxes.push(b);
      }
    }
    if (document.body.dataset.cadPanel !== "camera" && !["select", "vertex", "edge", "face", "sculpt", "paint"].includes(mode) && !(mode === "scale" && items.length === 1) && items.length && !items.some((o) => o.locked)) {
      if (items.length === 1) gizmo.attach(meshes.get(items[0].id).mesh);
      else {
        const bounds = new THREE.Box3();
        for (const o of items) bounds.expandByObject(meshes.get(o.id).mesh);
        pivot = new THREE.Group();
        pivot.position.copy(bounds.getCenter(new THREE.Vector3()));
        pivot.quaternion.copy(toolBasis());
        scene.add(pivot);
        for (const o of items) pivot.attach(meshes.get(o.id).mesh);
        gizmo.attach(pivot);
      }
    }
    vertexEditor?.sync();
    faceEditor?.sync();
    edgeEditor?.sync();
    paintEditor?.sync();
    sculptEditor?.sync();
    interaction?.update();
    requestDraw();
  }
  function bufferGeometry(geometry) {
    const tris = C.triangles(geometry), positions = new Float32Array(tris.length * 9);
    let i = 0;
    for (const tri of tris) for (const p of tri) for (const value of p) positions[i++] = value;
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    result.computeVertexNormals();
    result.computeBoundingBox();
    return result;
  }
  function sceneObjects() {
    if (!renderer) return;
    disconnectPivot();
    const ids = new Set(project.objects.map((o) => o.id));
    for (const [id, item] of meshes) if (!ids.has(id)) {
      scene.remove(item.mesh);
      item.mesh.geometry.dispose();
      item.mesh.material.dispose();
      item.textureMap?.dispose();
      item.edges?.geometry.dispose();
      item.edges?.material.dispose();
      item.groupWire?.geometry.dispose();item.groupWire?.material.dispose();
      meshes.delete(id);
    }
    for (const o of project.objects) {
      const signature = [o.kind, ...o.size, ...o.mirror || [], o.segments, o.sides, o.text, o.bold, o.italic, o.underline, o.strike, o.fontStamp].join("|");
      let item = meshes.get(o.id);
      if (!item) {
        const mesh2 = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.03, side: THREE.DoubleSide }));
        mesh2.userData.cadId = o.id;
        mesh2.rotation.order = "ZYX";
        scene.add(mesh2);
        item = { mesh: mesh2 };
        meshes.set(o.id, item);
      }
      if (item.signature !== signature || item.polygons !== o.polygons || item.textPolygons !== o.textPolygons) {
        const geometry = o.kind === "image" ? new THREE.PlaneGeometry(o.size[0], o.size[1]).toNonIndexed() : bufferGeometry(C.local(o));
        item.mesh.geometry.dispose();
        item.mesh.geometry = geometry;
        if (item.edges) {
          item.mesh.remove(item.edges);
          item.edges.geometry.dispose();
          item.edges.material.dispose();
          item.edges = null;
        }
        if(item.groupWire){item.mesh.remove(item.groupWire);item.groupWire.geometry.dispose();item.groupWire.material.dispose();item.groupWire=null;}
        item.signature = signature;
        item.polygons = o.polygons;
        item.textPolygons = o.textPolygons;
      }
      const mesh = item.mesh;
      mesh.position.fromArray(o.pos);
      mesh.rotation.set(...o.rot.map((v) => v * Math.PI / 180), "ZYX");
      mesh.scale.set(1, 1, 1);
      mesh.visible = !o.hidden;
      mesh.material.color.set(o.hole ? "#a5a699" : o.color);
      mesh.material.transparent = o.hole;
      mesh.material.opacity = o.hole ? 0.28 : 1;
      mesh.material.depthWrite = !o.hole;
      styleMesh(item, o);
      window.CADImages?.sync(item, o, requestDraw);
      mesh.updateMatrixWorld(true);
    }
    window.CADImages?.prune(project.objects);
    updateSelectionVisual();
  }
  function styleMesh(item, o) {
    const prefs = window.KitSettings?.get() || {}, shading = prefs.cadShading || "flat", mesh = item.mesh;
    mesh.material.wireframe = o.hole || shading === "wireframe";
    // A dissolved surface keeps triangulation for the GPU, but its internal seams are not editable edges.
    const groupedWire=shading === "wireframe" && o.faceGroups?.some(g=>g>=0);
    mesh.material.visible=!groupedWire;
    if(groupedWire && !item.groupWire){const a=mesh.geometry.attributes.position,edges=new Map(),positions=[];for(let i=0;i<a.count;i+=3){const f=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(a,i+j).toArray()),group=o.faceGroups[i/3]??-1;for(let j=0;j<3;j++){const p=f[j],q=f[(j+1)%3],k=window.CADTopology.edge(p,q);if(!edges.has(k))edges.set(k,{p,q,groups:[]});edges.get(k).groups.push(group)}}for(const e of edges.values())if(!(e.groups.length===2 && e.groups[0]>=0 && e.groups[0]===e.groups[1]))positions.push(...e.p,...e.q);const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(new Float32Array(positions),3));item.groupWire=new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:o.color,depthTest:false}));mesh.add(item.groupWire)}
    if(item.groupWire){item.groupWire.visible=!!groupedWire;item.groupWire.material.color.set(o.color);}
    mesh.material.flatShading = shading === "flat";
    if (shading === "unlit") {
      mesh.material.emissive.copy(mesh.material.color);
      mesh.material.color.set(0);
    } else mesh.material.emissive.set(0);
    if (item.lastShading !== shading) {
      mesh.material.needsUpdate = true;
      item.lastShading = shading;
    }
    if (prefs.cadEdges !== false && !o.hole && !item.edges && mesh.geometry.attributes.position.count <= 15e4) {
      item.edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25), new THREE.LineBasicMaterial({ color: 1119001, transparent: true, opacity: 0.7 }));
      mesh.add(item.edges);
    }
    if (item.edges) item.edges.visible = prefs.cadEdges !== false && !o.hole && shading !== "wireframe";
  }
  const gridFields = {cadGridWidth: [500, 1, 100000], cadGridDepth: [500, 1, 100000], cadGridSpacing: [10, .1, 10000], cadGridMajorEvery: [5, 1, 100]};
  let gridSignature = "";
  function gridPreferences(prefs = window.KitSettings?.get() || {}) {
    return Object.fromEntries(Object.entries(gridFields).map(([key, [fallback, min, max]]) => {
      const value = Number(prefs[key]);
      return [key, Number.isFinite(value) ? clamp(value, min, max) : fallback];
    }));
  }
  function updateGrid() {
    const prefs = window.KitSettings?.get() || {}, config = gridPreferences(prefs);
    for (const key of Object.keys(gridFields)) $(key).value = config[key];
    const width = config.cadGridWidth, depth = config.cadGridDepth, spacing = config.cadGridSpacing, majorEvery = Math.round(config.cadGridMajorEvery);
    // Limit generated lines for very large grids without changing stored dimensions.
    const stride = Math.max(1, Math.ceil(Math.max(width, depth) / spacing / 1000)), step = spacing * stride;
    $('cadGridHint').textContent = (stride > 1 ? 'Showing every ' + stride + ' grid lines at this density. ' : '') + 'Visual grid only. Movement snapping uses Snap in the toolbar.';
    if (!scene) return;
    const css = getComputedStyle(document.documentElement), minor = css.getPropertyValue('--line').trim() || '#42463a', major = css.getPropertyValue('--muted').trim() || '#697a5b', signature = JSON.stringify([config, minor, major]);
    if (gridSignature !== signature) {
      const positions = [], colors = [], minorColor = new THREE.Color(minor), majorColor = new THREE.Color(major);
      const line = (x1, y1, x2, y2, strong) => {
        positions.push(x1, y1, 0, x2, y2, 0);
        const color = strong ? majorColor : minorColor;
        for (let i = 0; i < 2; i++) colors.push(color.r, color.g, color.b);
      };
      for (let i = -Math.floor(width / 2 / step); i <= Math.floor(width / 2 / step); i++) line(i * step, -depth / 2, i * step, depth / 2, i === 0 || i * stride % majorEvery === 0);
      for (let i = -Math.floor(depth / 2 / step); i <= Math.floor(depth / 2 / step); i++) line(-width / 2, i * step, width / 2, i * step, i === 0 || i * stride % majorEvery === 0);
      // Borders show the exact extent even when it is not a multiple of spacing.
      if (Math.abs(width / 2 / step - Math.round(width / 2 / step)) > 1e-8) for (const sign of [-1, 1]) line(sign * width / 2, -depth / 2, sign * width / 2, depth / 2, true);
      if (Math.abs(depth / 2 / step - Math.round(depth / 2 / step)) > 1e-8) for (const sign of [-1, 1]) line(-width / 2, sign * depth / 2, width / 2, sign * depth / 2, true);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      if (grid) {scene.remove(grid); grid.geometry.dispose(); grid.material.dispose();}
      grid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: .75, depthWrite: false}));
      grid.name = 'VisualGrid';
      grid.userData.cadAnimationHide = true;
      grid.position.z = .02;
      scene.add(grid);
      gridSignature = signature;
    }
    grid.visible = prefs.cadGrid !== false;
  }
  function viewportPreferences() {
    const prefs = window.KitSettings?.get() || {};
    $("cadShading").value = prefs.cadShading || "flat";
    $("cadEdges").checked = prefs.cadEdges !== false;
    $("cadPrintPlane").checked = !!prefs.cadPrintPlane;
    $("cadGrid").checked = prefs.cadGrid !== false;
    if (bed) bed.visible = !!prefs.cadPrintPlane;
    updateGrid();
    document.querySelector(".cad-workplane-label").hidden = !prefs.cadPrintPlane;
    for (const o of project.objects) {
      const item = meshes.get(o.id);
      if (item) {
        item.mesh.material.color.set(o.hole ? "#a5a699" : o.color);
        styleMesh(item, o);
        window.CADImages?.sync(item, o, requestDraw);
      }
    }
    vertexEditor?.sync();edgeEditor?.sync();faceEditor?.sync();
    requestDraw();
  }
  function updateBed() {
    if (!scene) return;
    if (bed) {
      scene.remove(bed);
      bed.geometry.dispose();
      bed.material.dispose();
    }
    bed = new THREE.Mesh(new THREE.PlaneGeometry(project.bed[0], project.bed[1]), new THREE.MeshStandardMaterial({ color: 2829350, side: THREE.DoubleSide, roughness: 0.9 }));
    bed.position.z = -0.08;
    scene.add(bed);
    bed.visible = !!window.KitSettings?.get()?.cadPrintPlane;
    $("cadBedLabel").textContent = project.bed.join(" \xD7 ") + " mm";
    theme();
  }
  function cameraSensitivity() {
    return clamp(Number(window.KitSettings?.get()?.cadCameraSensitivity) || 100, 25, 300) / 100;
  }
  function syncCameraPreferences() {
    const prefs = window.KitSettings?.get() || {};
    if (Number.isFinite(prefs.cadMoveSpeed)) navigation.normal = prefs.cadMoveSpeed;
    if (Number.isFinite(prefs.cadShiftSpeed)) navigation.shift = prefs.cadShiftSpeed;
    $("cadMoveSpeed").value = navigation.normal;
    $("cadShiftSpeed").value = navigation.shift;
    if (Number.isFinite(prefs.cadSpaceSpeed)) navigation.slow = prefs.cadSpaceSpeed;
    $("cadSpaceSpeed").value = navigation.slow;
    $("cadCameraSensitivity").value = Math.round(cameraSensitivity() * 100);
    if (orbit) orbit.rotateSpeed = orbit.panSpeed = orbit.zoomSpeed = cameraSensitivity();
  }
  function snapStep(e) {
    const value = +$("cadSnap").value;
    return window.KitSnap?.enabled(value > 0, e) ?? value > 0 !== !!e?.altKey ? value || 1 : 0;
  }
  function syncSnap() {
    if (!gizmo) return;
    const snap = snapStep();
    gizmo.setTranslationSnap(snap || null);
    gizmo.setRotationSnap(snap ? Math.PI / 12 : null);
    gizmo.setScaleSnap(snap ? 0.05 : null);
  }
  function resize() {
    if (!renderer) return;
    const w = Math.max(1, stage.clientWidth || 700), h = Math.max(1, stage.clientHeight || 500);
    renderer.setSize(w, h);
    if (camera.isPerspectiveCamera) camera.aspect = w / h;
    else {
      const extent = 180;
      camera.left = -extent * w / h;
      camera.right = extent * w / h;
      camera.top = extent;
      camera.bottom = -extent;
    }
    camera.updateProjectionMatrix();
    requestDraw();
  }
  function setupControls(target) {
    orbit?.dispose();
    if (gizmo) {
      scene.remove(gizmo);
      gizmo.dispose();
    }
    orbit = new THREE.OrbitControls(camera, renderer.domElement);
    orbit.target.copy(target || new THREE.Vector3());
    orbit.enableDamping = false;
    orbit.rotateSpeed = orbit.panSpeed = orbit.zoomSpeed = cameraSensitivity();
    orbit.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    orbit.minDistance = 3;
    orbit.maxDistance = 1e4;
    orbit.addEventListener("change", requestDraw);
    gizmo = new THREE.TransformControls(camera, renderer.domElement);
    gizmo.setMode(["face", "vertex", "edge"].includes(mode) ? componentTool === "select" ? "translate" : componentTool : ["select","sculpt","paint"].includes(mode) ? "translate" : mode);
    gizmo.setSpace(localTransform ? "local" : "world");
    gizmo.setSize?.(window.KitMobile?.enabled ? 1.45 : 1);
    scene.add(gizmo);
    gizmo.addEventListener("dragging-changed", (e) => {
      orbit.enabled = !e.value;
    });
    gizmo.addEventListener("mouseDown", () => {
      if (busy || ["vertex", "edge", "face", "sculpt", "paint"].includes(mode)) return;
      dragBefore = snapshotProject();
    });
    gizmo.addEventListener("objectChange", () => {
      if (["vertex", "edge", "face", "sculpt", "paint"].includes(mode)) return;
      for (const b of selectionBoxes) b.update();
      requestDraw();
    });
    gizmo.addEventListener("mouseUp", () => {
      if (["vertex", "edge", "face", "sculpt", "paint"].includes(mode) || !dragBefore) return;
      const before = dragBefore;
      dragBefore = null;
      for (const o of selected()) {
        const mesh = meshes.get(o.id).mesh;
        mesh.updateWorldMatrix(true, false);
        if(mode === "scale"){const original=before.objects.find(v=>v.id===o.id),polys=C.triangles(C.local(original)).map(f=>f.map(p=>new THREE.Vector3(...p).applyMatrix4(mesh.matrixWorld).toArray())),out=meshFromWorld(original,polys,mesh.matrixWorld.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...original.pos),new THREE.Quaternion().setFromEuler(new THREE.Euler(...original.rot.map(v=>v*Math.PI/180),"ZYX")),new THREE.Vector3(1,1,1)).invert()));project.objects[project.objects.indexOf(o)]=out;continue;}
        const pos = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3();
        mesh.matrixWorld.decompose(pos, q, scale);
        const euler = new THREE.Euler().setFromQuaternion(q, "ZYX");
        o.pos = pos.toArray();
        o.rot = [euler.x, euler.y, euler.z].map((v) => v * 180 / Math.PI);
        o.size = o.size.map((v, i) => clamp(v * Math.abs(scale.getComponent(i)), 0.05, 1e4));
      }
      if (JSON.stringify(before.objects) !== JSON.stringify(project.objects)) {
        undo.push(before);
        redo = [];
        changed();
      } else render();
    });
    gizmo.addEventListener("change", requestDraw);
    syncSnap();
    updateSelectionVisual();
    orbit.update();
  }
  function setupBoxSelection(){if(!window.KitBoxSelect)return;let previous=[],orbitBefore=true;
    const component=()=>mode==='vertex'?vertexEditor:mode==='edge'?edgeEditor:mode==='face'?faceEditor:null;
    boxSelector=window.KitBoxSelect.create({host:stage,button:$('cadBoxSelect'),mobile:()=>!!window.KitMobile?.enabled,blocked:()=>busy||!!animation?.active||editingGesture()||!!document.querySelector('dialog[open]')||['sculpt','paint'].includes(mode)||document.body.dataset.cadPanel==='camera',
      canStart(e,armed){if(e.target!==stage&&e.target!==renderer.domElement)return false;if(interaction?.hitHandle(e))return false;scene.updateMatrixWorld(true);camera.updateMatrixWorld();const r=stage.getBoundingClientRect(),p={x:(e.clientX-r.left)/r.width*2-1,y:-(e.clientY-r.top)/r.height*2+1,button:0};if(gizmo?.object)gizmo.pointerHover(p);if(!gizmo?.object&&gizmo)gizmo.axis=null;if(gizmo?.axis)return false;if(armed)return true;const editor=component();if(editor)return !editor.hit(e);ray.setFromCamera(p,camera);return !ray.intersectObjects([...meshes.values()].map(v=>v.mesh).filter(m=>m.visible),false).length;},
      begin(){previous=[...selection];orbitBefore=orbit?.enabled??true;if(orbit)orbit.enabled=false;emptyDown=null;},
      end(){if(orbit)orbit.enabled=orbitBefore;},
      commit(rect,event){const editor=component();if(editor){editor.boxSelect(rect,event);return;}const hits=[],r=stage.getBoundingClientRect();scene.updateMatrixWorld(true);camera.updateMatrixWorld();for(const o of project.objects){const mesh=meshes.get(o.id)?.mesh;if(!mesh||!mesh.visible)continue;const b=new THREE.Box3().setFromObject(mesh),points=[];for(let i=0;i<8;i++){const p=new THREE.Vector3(...['x','y','z'].map((a,k)=>(i>>k)&1?b.max[a]:b.min[a])).project(camera);if(p.z>=-1&&p.z<=1)points.push({x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2});}if(points.length){const bounds={left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))};if(window.KitBoxSelect.intersects(rect,bounds))hits.push(o.id);}}selection=window.KitBoxSelect.combine(previous,hits,event);render();status(selection.size+' objects selected.');},
      click(e){if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!componentMode()){selection.clear();render();}}
    });
  }
  function init3D() {
    try {
      THREE.Object3D.DefaultUp?.set(0, 0, 1);
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1e5);
      camera.up.set(0, 0, 1);
      camera.position.set(180, -220, 180);
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.outputEncoding = THREE.sRGBEncoding;
      stage.append(renderer.domElement);
      setupBoxSelection();
      scene.add(new THREE.AmbientLight(16777215, 0.5));
      const fill = new THREE.DirectionalLight(9353215, 0.45);
      fill.position.set(-130, 80, 120);
      scene.add(fill);
      const key = new THREE.DirectionalLight(16777215, 1);
      key.position.set(100, -150, 200);
      scene.add(key);
      updateGrid();
      axis = new THREE.AxesHelper(35);
      axis.position.set(-project.bed[0] / 2, -project.bed[1] / 2, 0.05);
      scene.add(axis);
      setupControls();
      updateBed();
      resize();
      window.addEventListener("resize", resize);
      if (typeof ResizeObserver !== "undefined") new ResizeObserver(resize).observe(stage);
      window.addEventListener("kit-settings", theme);
    } catch (e) {
      $("cadWebGL").hidden = false;
      status("3D preview unavailable: " + e.message, true);
      renderer = null;
    }
  }
  function planePoint(e) {
    if (!camera) return [0, 0];
    const r = stage.getBoundingClientRect();
    pointer.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const point = new THREE.Vector3();
    return ray.ray.intersectPlane(plane, point) ? [point.x, point.y] : lastPlane;
  }
  let emptyDown = null;
  stage.addEventListener("pointerdown", (e) => {
    emptyDown = gizmo?.axis ? null : [e.clientX, e.clientY];
  });
  stage.addEventListener("pointermove", (e) => {
    if (!gizmo?.dragging && !interaction?.dragging) lastPlane = planePoint(e);
  });
  stage.addEventListener("pointerup", (e) => {
    if (["vertex", "face"].includes(mode) || !emptyDown || Math.hypot(e.clientX - emptyDown[0], e.clientY - emptyDown[1]) > 4 || e.button !== 0 || interaction?.dragging || busy || !renderer) return;
    if (e.target !== stage && e.target !== renderer.domElement) return;
    planePoint(e);
    if (!ray.intersectObjects([...meshes.values()].map((v) => v.mesh).filter((m) => m.visible), false).length && !gizmo?.dragging && !e.shiftKey) {
      selection.clear();
      render();
    }
  });
  stage.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData("application/x-dinnerplate-cad");
    if (C.kinds.includes(kind) && kind !== "mesh") {
      lastPlane = planePoint(e);
      safe(() => addShape(kind))();
    }
  });
  function select(id, extend = false, reveal = true) {
    if (project.objects.find((o) => o.id === id)?.kind === "image" && componentMode()) mode = "translate";
    extend = extend || !!window.KitModelerMulti;
    if (!extend) selection.clear();
    if (extend && selection.has(id)) selection.delete(id);
    else selection.add(id);
    render();
    if (reveal && (window.KitMobile?.enabled ?? window.innerWidth <= 900)) setPanel("inspector");
  }
  let inspectFrame = 0;
  function queueInspect() {
    if (!inspectFrame) inspectFrame = requestAnimationFrame(() => {
      inspectFrame = 0;
      inspect();
    });
  }
  function inspect() {
    const items = selected(), o = items.at(-1);
    $("cadToolHint").hidden=["vertex","edge","face","sculpt","paint"].includes(mode);
    $("cadFields").hidden = !o;
    $("cadSelectionHint").textContent = o ? items.length > 1 ? items.length + " selected \xB7 edits apply to each shape" : mode === "scale" ? "Drag \xB1X/Y/Z handles \xB7 Shift resizes both sides." : "Exact dimensions use the shape\u2019s local axes." : "Select a shape to edit exact dimensions.";
    if (o) {
      $("cadObjectName").value = o.name;
      $("cadHole").checked = o.hole;
      $("cadLocked").checked = o.locked;
      $("cadColor").value = o.color;
      for (const field of document.querySelectorAll("[data-cad-vector]")) {
        field.value = Math.round(o[field.dataset.cadVector][+field.dataset.axis] * 1e3) / 1e3;
        field.disabled = ["vertex", "edge", "face", "sculpt", "paint"].includes(mode) || items.some((o2) => o2.locked);
      }
      $("cadSegments").value = o.segments;
      $("cadSegmentValue").textContent = o.segments;
      $("cadTextRow").hidden = o.kind !== "text";
      $("cadText").value = o.text || "";
      window.CADText?.inspect(o);
      if ($("cadFontOptions")) $("cadFontOptions").hidden = !items.every((o2) => o2.kind === "text");
      $("cadTextRow").hidden = !items.every((o2) => o2.kind === "text");
      $("cadDetailRow").hidden = o.kind === "image";
      $("cadHole").closest("label").hidden = o.kind === "image";
      $("cadSidesRow").hidden = o.kind !== "polygon";
      $("cadSides").value = o.sides || 6;
    }
    window.CADImages?.inspect(items);
    $("cadMirrorPanel").hidden = !o || o.kind === "image";
    for (let i = 0; i < 3; i++) {
      $("cadMirror" + i).checked = !!o?.mirror?.[i];
      $("cadMirror" + i).disabled = items.some((o2) => o2.locked);
    }
    $("cadDecimate").disabled=!items.length||items.some(o=>o.locked||o.kind==="image");$("cadHoleToggle").disabled=!items.length||items.some(o=>o.locked||o.kind==="image");$("cadHoleToggle").setAttribute("aria-pressed",String(items.length>0&&items.every(o=>o.hole)));
    componentActions();
    $("cadSubdivideSelected").disabled = !items.length || items.some(o => o.locked || o.kind === "image") || ["vertex", "paint"].includes(mode);
    const anyLocked = items.some((o2) => o2.locked);
    for (const id of ["cadObjectName", "cadHole", "cadColor", "cadSegments", "cadText", "cadSides"]) $(id).disabled = anyLocked;
    $("cadUndo").disabled = !undo.length;
    $("cadRedo").disabled = !redo.length;
    $("cadUngroup").disabled = anyLocked || !items.some((o2) => o2.children?.length);
    $("cadGroup").disabled = items.length < 2;
    $("cadIntersect").disabled = items.filter((o2) => !o2.hole).length < 2;
  }
  function render() {
    animation?.resetForRender();
    if (mode === "vertex") {
      const o = selected()[0];
      if (!o || o.kind !== "mesh" || o.locked || o.hidden || !o.polygons.every((p) => p.length === 3)) {
        mode = "translate";
        gizmo?.setMode("translate");
        for (const b of document.querySelectorAll("[data-cad-mode]")) b.setAttribute("aria-pressed", String(b.dataset.cadMode === mode));
      }
    }
    sceneObjects();
    inspect();
    modeButtons();
    $("cadName").value = project.name;
    $("cadObjectCount").textContent = project.objects.length + " objects \xB7 " + selection.size + " selected";
    $("cadBedX").value = project.bed[0];
    $("cadBedY").value = project.bed[1];
    $("cadToolHint").hidden=["vertex","edge","face","sculpt","paint"].includes(mode);
    animation?.sync();
    $("cadObjectList").replaceChildren();
    for (const o of project.objects) {
      const row = document.createElement("div");
      row.dataset.cadObjectId=o.id;
      row.className = "cad-object" + (selection.has(o.id) ? " selected" : "") + (o.hole ? " hole" : "");
      const name = document.createElement("button");
      name.textContent = (o.hole ? "\u25CC " : "\u25C8 ") + o.name;
      name.style.color = o.hole ? "" : o.color;
      name.onclick = (e) => select(o.id, e.shiftKey || e.ctrlKey || e.metaKey);
      row.append(name);
      for (const [key, label] of [["hidden", o.hidden ? "\u25CB" : "\u25C9"], ["locked", o.locked ? "\u{1F512}" : "\u{1F513}"]]) {
        const b = document.createElement("button");
        b.textContent = label;
        b.setAttribute("aria-pressed", String(o[key]));
        b.title = (key === "hidden" ? o.hidden ? "Show " : "Hide " : o.locked ? "Unlock " : "Lock ") + o.name;
        b.setAttribute("aria-label", b.title);
        b.dataset.cadObjectAction = key;
        b.onclick = () => {
          if (busy) return;
          checkpoint();
          o[key] = !o[key];
          changed();
        };
        row.append(b);
      }
      for (const [action, label] of [["clone", "\u29C9"], ["delete", "\xD7"]]) {
        const b = document.createElement("button");
        b.textContent = label;
        b.dataset.cadObjectAction = action;
        b.setAttribute("aria-label", (action === "clone" ? "Clone " : "Delete ") + o.name);
        b.title = action === "delete" && o.locked ? "Unlock to delete" : (action === "clone" ? "Clone " : "Delete ") + o.name;
        b.disabled = action === "delete" && o.locked;
        b.onclick = safe(() => {
          if (action === "clone") {
            if (project.objects.length >= 200) throw Error("Up to 200 shapes per project.");
            checkpoint();
            const copy2 = { ...copyShape(o), id: (crypto.randomUUID?.()||'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16))), name: (o.name + " copy").slice(0, 150), pos: o.pos.map((v, i) => v + (i < 2 ? 5 : 0)), locked: false };
            project.objects.push(copy2);
            selection = /* @__PURE__ */ new Set([copy2.id]);
            changed();
          } else {
            if (o.locked) throw Error("Unlock this shape before deleting it.");
            checkpoint();
            project.objects = project.objects.filter((item) => item.id !== o.id);
            selection.delete(o.id);
            changed();
          }
        });
        row.append(b);
      }
      $("cadObjectList").append(row);
    }
    foldersUI?.render();
    animation?.preview();
    requestDraw();
  }
  function addShape(kind, at = lastPlane) {
    if (kind === "image") {
      imageTools?.add(at.slice());
      return;
    }
    if (project.objects.length >= 200) throw Error("This project already has 200 objects.");
    const options = { color: colors[project.objects.length % colors.length] };
    if (kind === "text") Object.assign(options, { size: [45, 12, 3] });
    if (kind === "torus") options.size = [30, 30, 8];
    const o = C.create(kind, options), snap = snapStep();
    o.pos = [...at.map((v) => snap ? Math.round(v / snap) * snap : v), o.size[2] / 2];
    C.local(o);
    checkpoint();
    project.objects.push(o);
    selection = /* @__PURE__ */ new Set([o.id]);
    changed();
    if (window.KitMobile?.enabled ?? window.innerWidth <= 900) setPanel("canvas");
    return o;
  }
  const icons = { box: "\u25A3", roundedBox: "\u25A2", cylinder: "\u25A5", sphere: "\u25C9", cone: "\u25B2", torus: "\u25CE", wedge: "\u25E9", pyramid: "\u25ED", polygon: "\u2B21", text: "Aa", image: "\u25A7" };
  for (const kind of C.kinds.filter((k) => k !== "mesh")) {
    const b = document.createElement("button");
    b.className = "shape-card";
    b.draggable = true;
    b.dataset.cadShape = kind;
    const icon = document.createElement("span"), label = document.createElement("small");
    icon.textContent = icons[kind];
    label.textContent = kind === "roundedBox" ? "Round box" : kind[0].toUpperCase() + kind.slice(1);
    b.append(icon, label);
    b.onclick = safe(() => addShape(kind));
    b.ondragstart = (e) => e.dataTransfer.setData("application/x-dinnerplate-cad", kind);
    $("cadShapes").append(b);
  }
  function apply(fn) {
    const items = unlocked(), before = snapshotProject();
    checkpoint();
    try {
      fn(items);
      C.validate(project);
      changed();
    } catch (error) {
      project = before;
      undo.pop();
      render();
      throw error;
    }
  }
  for (const input of document.querySelectorAll("[data-cad-vector]")) input.onchange = safe(() => {
    const n = +input.value, key = input.dataset.cadVector, axis2 = +input.dataset.axis;
    if (!Number.isFinite(n) || n < +input.min || n > +input.max) throw Error("Use a value within the shown range.");
    apply((items) => items.forEach((o) => o[key][axis2] = n));
  });
  for (const [id, key, convert] of [["cadObjectName", "name", (v) => v.trim() || "Shape"], ["cadColor", "color", (v) => v], ["cadHole", "hole", (v) => v], ["cadText", "text", (v) => v.slice(0, 80)], ["cadSides", "sides", (v) => clamp(Math.round(+v), 3, 32)], ["cadSegments", "segments", (v) => clamp(Math.round(+v), 8, 96)]]) $(id).onchange = safe(() => {
    const value = $(id).type === "checkbox" ? $(id).checked : $(id).value;
    apply((items) => items.forEach((o) => o[key] = convert(value)));
  });
  $("cadLocked").onchange = safe(() => {
    checkpoint();
    for (const o of selected()) o.locked = $("cadLocked").checked;
    changed();
  });
  $("cadName").onchange = () => {
    project.name = $("cadName").value.trim() || "Untitled model";
    changed();
  };
  $("cadSnap").onchange = syncSnap;
  try {
    $("cadSurfaceSnap").checked = (window.KitPreferences || localStorage).getItem("dinnerplate:cad:surfaces") !== "false";
  } catch {
  }
  $("cadSurfaceSnap").onchange = () => {
    try {
      (window.KitPreferences || localStorage).setItem("dinnerplate:cad:surfaces", String($("cadSurfaceSnap").checked));
    } catch {
    }
  };
  window.addEventListener("kit-snap-modifier", syncSnap);
  function componentMode() {
    return ["vertex","edge","face","sculpt","paint"].includes(mode);
  }
  function modeButtons() {
    boxSelector?.setArmed(false);
    for (const b of document.querySelectorAll("[data-cad-mode]")) {
      const value = b.dataset.cadMode;
      b.setAttribute("aria-pressed", String(["face", "vertex", "edge"].includes(value) ? value === mode && (value !== "face" || !!b.dataset.simpleFaces === simpleFaces) : value === (componentMode() ? componentTool : mode)));
    }
    $("cadObjectMode").setAttribute("aria-pressed", String(!componentMode()));
    $("cadPaintMode").setAttribute("aria-pressed", String(mode === "paint"));
    $("cadSculptMode").setAttribute("aria-pressed", String(mode === "sculpt"));
    document.body.dataset.cadDomain = componentMode() ? mode : "object";
  }
  for (const button of document.querySelectorAll("[data-cad-mode]")) button.onclick = safe(() => {
    if (editingGesture()) return;
    const next = button.dataset.cadMode;
    if (["face", "vertex", "edge"].includes(next)) {
      if (selected().some((o) => o.kind === "image")) throw Error("Image planes are references. Select a solid shape for component editing.");
      if (!componentMode()) componentTool = mode;
      if(next === "face" && simpleFaces !== !!button.dataset.simpleFaces) faceEditor?.clear();
      simpleFaces = next === "face" && !!button.dataset.simpleFaces;
      mode = next;
      if (next === "vertex" || next === "edge") {
        const editor=next === "edge" ? edgeEditor : vertexEditor;
        if (!editor) throw Error("Vertex editing requires the 3D viewport.");
        try {
          editor.enter();
        } catch (e) {
          mode = "translate";
          throw e;
        }
      }
    } else if (["sculpt","paint"].includes(mode)) mode = next;
    else if (componentMode()) componentTool = next;
    else mode = next;
    gizmo?.setMode((componentMode() ? componentTool : mode) === "select" ? "translate" : componentMode() ? componentTool : mode);
    if(window.KitMobile?.enabled && document.body.dataset.cadPanel === "camera") setPanel("canvas");
    updateSelectionVisual();
    modeButtons();
    inspect();
    requestDraw();
  });
  $("cadComponentPivot").onchange = () => {
    if (sculptEditor?.dragging || vertexEditor?.dragging || faceEditor?.dragging) return;
    updateSelectionVisual();
  };
  $("cadObjectMode").onclick = safe(() => {
    if (editingGesture()) return;
    if (componentMode()) mode = componentTool;
    gizmo?.setMode(["select","sculpt","paint"].includes(mode) ? "translate" : mode);
    render();
    modeButtons();
  });
  on("cadSelectAll", () => {
    if (mode === "vertex") {
      $("cadVertexAll").click();
      return;
    }
    if (mode === "face") {
      $("cadFaceAll").click();
      return;
    }
    selection = new Set(project.objects.filter((o) => !o.hidden && !o.locked).map((o) => o.id));
    render();
  });
  on("cadDelete", () => {
    if (mode === "vertex") {
      vertexEditor?.remove();
      return;
    }
    if (mode === "face") {
      faceEditor?.remove();
      return;
    }
    if (mode === "sculpt") throw Error("Finish sculpting before deleting an object.");
    apply((items) => {
      const ids = new Set(items.map((o) => o.id));
      project.objects = project.objects.filter((o) => !ids.has(o.id));
      selection.clear();
    });
  });
  function duplicate(offset = [5, 5, 0]) {
    const items = unlocked();
    if (project.objects.length + items.length > 200) throw Error("Up to 200 shapes per project.");
    checkpoint();
    const copies = items.map((o) => ({ ...copyShape(o), id: (crypto.randomUUID?.()||'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16))), pos: o.pos.map((v, i) => v + offset[i]), name: (o.name + " copy").slice(0, 150) }));
    project.objects.push(...copies);
    selection = new Set(copies.map((o) => o.id));
    changed();
  }
  on("cadDuplicate", () => duplicate());
  on("cadArray", () => {
    const count = +$("cadCopies").value, spacing = ["X", "Y", "Z"].map((k) => +$("cadSpacing" + k).value), items = unlocked();
    if (!Number.isInteger(count) || count < 1 || count > 20 || spacing.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e4) || project.objects.length + count * items.length > 200) throw Error("Choose 1\u201320 copies within the 200-object limit.");
    checkpoint();
    const added = [];
    for (let i = 1; i <= count; i++) for (const o of items) {
      const c = { ...copyShape(o), id: (crypto.randomUUID?.()||'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16))), pos: o.pos.map((v, k) => v + i * spacing[k]) };
      project.objects.push(c);
      added.push(c.id);
    }
    selection = new Set(added);
    changed();
  });
  on("cadGround", () => apply((items) => {
    for (const o of items) o.pos[2] -= C.bounds(C.world(o))[0][2];
  }));
  on("cadCenter", () => apply((items) => {
    const boxes = items.map((o) => C.bounds(C.world(o))), center = [0, 1].map((i) => (Math.min(...boxes.map((b) => b[0][i])) + Math.max(...boxes.map((b) => b[1][i]))) / 2);
    for (const o of items) {
      o.pos[0] -= center[0];
      o.pos[1] -= center[1];
    }
  }));
  on("cadAlign", () => {
    const items = unlocked();
    if (items.length < 2) throw Error("Select at least two shapes.");
    const axis2 = +$("cadAlignAxis").value, kind = $("cadAlignMode").value, boxes = items.map((o) => C.bounds(C.world(o))), value = (b) => kind === "min" ? b[0][axis2] : kind === "max" ? b[1][axis2] : (b[0][axis2] + b[1][axis2]) / 2, target = kind === "min" ? Math.min(...boxes.map(value)) : kind === "max" ? Math.max(...boxes.map(value)) : boxes.reduce((sum, b) => sum + value(b), 0) / boxes.length;
    checkpoint();
    items.forEach((o, i) => o.pos[axis2] += target - value(boxes[i]));
    changed();
  });
  function fit() {
    if (!renderer) return;
    const items = selected().length ? selected() : project.objects.filter((o) => !o.hidden), b = new THREE.Box3();
    for (const o of items) {
      const mesh = meshes.get(o.id)?.mesh;
      if (mesh) b.expandByObject(mesh);
    }
    if (b.isEmpty()) {
      orbit.target.set(0, 0, 0);
      camera.position.set(180, -220, 180);
    } else {
      const center = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()).length(), direction = camera.position.clone().sub(orbit.target).normalize();
      orbit.target.copy(center);
      camera.position.copy(center).add(direction.multiplyScalar(Math.max(30, size * 1.5)));
      if (camera.isOrthographicCamera) {
        camera.zoom = clamp(220 / Math.max(size, 10), 0.01, 20);
        camera.updateProjectionMatrix();
      }
    }
    orbit.update();
    requestDraw();
  }
  on("cadFit", fit);
  on("cadHome", () => {
    $("cadView").value = "iso";
    view("iso");
  });
  function view(name) {
    if (!renderer) return;
    const target = orbit.target.clone(), d = Math.max(80, camera.position.distanceTo(target)), vectors = { iso: [0.65, -0.8, 0.65], top: [0, -1e-3, 1], front: [0, -1, 1e-3], back: [0, 1, 1e-3], left: [-1, 0, 1e-3], right: [1, 0, 1e-3] };
    camera.position.copy(target).add(new THREE.Vector3(...vectors[name]).normalize().multiplyScalar(d));
    orbit.update();
    requestDraw();
  }
  $("cadView").onchange = () => view($("cadView").value);
  on("cadProjection", () => {
    if (!renderer) return;
    disconnectPivot();
    const pos = camera.position.clone(), target = orbit.target.clone();
    orthographic = !orthographic;
    camera = orthographic ? new THREE.OrthographicCamera(-180, 180, 180, -180, 0.1, 1e5) : new THREE.PerspectiveCamera(45, 1, 0.1, 1e5);
    camera.up.set(0, 0, 1);
    camera.position.copy(pos);
    camera.lookAt(target);
    $("cadProjection").textContent = orthographic ? "Perspective" : "Orthographic";
    setupControls(target);
    resize();
    fit();
  });
  function cancelJob() {
    if (worker) {
      worker.terminate();
      worker = null;
    }
    if (pending) {
      pending.reject(Error("Operation cancelled."));
      pending = null;
    }
    busy = false;
    $("cadLoading").hidden = true;
  }
  function job(action, objects, extra = {}) {
    if (busy) throw Error("Wait for the current geometry operation.");
    busy = true;
    $("cadLoading").hidden = false;
    status("Calculating " + action + " locally\u2026");
    return new Promise((resolve, reject) => {
      try {
        if (!worker) {
          worker = window.KitOfflineWorkers ? window.KitOfflineWorkers.create("cad") : new Worker("cad-worker.js?v=20261019-modeler");
          worker.onmessage = (e) => {
            if (!pending || e.data.id !== pending.id) return;
            const p = pending;
            pending = null;
            busy = false;
            $("cadLoading").hidden = true;
            if (e.data.error) p.reject(Error(e.data.error));
            else p.resolve(e.data.result);
          };
          worker.onerror = () => {
            const p = pending;
            pending = null;
            worker.terminate();
            worker = null;
            busy = false;
            $("cadLoading").hidden = true;
            p?.reject(Error("Geometry worker failed. Reduce model detail and try again."));
          };
        }
        const id = ++workerId;
        pending = { id, resolve, reject };
        worker.postMessage({ id, action, objects, ...extra });
      } catch (e) {
        pending = null;
        busy = false;
        $("cadLoading").hidden = true;
        reject(e);
      }
    });
  }
  $("cadCancel").onclick = cancelJob;
  $("cadExportCancel").onclick = cancelJob;
  async function group(operation) {
    const items = unlocked();
    if (items.length < 2) throw Error("Select two or more shapes.");
    if (items.some((o) => o.kind === "image")) throw Error("Image planes are references and cannot be combined with solids.");
    const result = await job("group", items, { operation });
    checkpoint();
    const ids = new Set(items.map((o) => o.id));
    project.objects = project.objects.filter((o) => !ids.has(o.id));
    if(items[0].folderId&&items.every(o=>o.folderId===items[0].folderId))result.folderId=items[0].folderId;
    project.objects.push(result);
    selection = /* @__PURE__ */ new Set([result.id]);
    changed();
  }
  on("cadGroup", () => group("union"));
  on("cadIntersect", () => group("intersect"));
  on("cadUngroup", () => {
    const items = unlocked(), out = [];
    if(!items.some(o=>o.children?.length))throw Error("Select a group to ungroup.");
    for (const o of items) out.push(...(o.children?.length ? C.ungroup(o) : [o]));
    if (project.objects.length - items.length + out.length > 200) throw Error("Ungroup would exceed 200 shapes.");
    checkpoint();
    project.objects = project.objects.filter((o) => !selection.has(o.id));
    project.objects.push(...out);
    selection = new Set(out.map((o) => o.id));
    changed();
  });
  function subdivideSelected() {
    if (mode === "sculpt") {
      $("cadSculptSubdivide").click();
      return;
    }
    if (mode === "vertex" || mode === "paint") return;
    if (mode === "face") {faceEditor?.subdivide();return;}
    if (mode === "edge") {edgeEditor?.subdivide();return;}
    if (interaction?.dragging || gizmo?.dragging) return;
    const items = unlocked();
    if (items.some((o) => o.kind === "image")) throw Error("Image planes are references. Select solid shapes to subdivide.");
    const prepared = items.map((o) => {
      const polys=window.CADTopology.split(C.triangles(C.world(o))),out=meshFromWorld(o,polys);
      return out;
    });
    const next = { ...project, objects: project.objects.map((o) => prepared.find((p) => p.id === o.id) || o) };
    C.validate(next);
    checkpoint();
    project = next;
    changed();
    status("Subdivided " + prepared.length + " shape(s). Surface shape is preserved; Undo reverses the operation.");
  }
  on("cadSubdivideObjects", subdivideSelected);
  on("cadSubdivideSelected", subdivideSelected);
  function componentEditor(){return mode === 'vertex' ? vertexEditor : mode === 'edge' ? edgeEditor : mode === 'face' ? faceEditor : null;}
  function componentActions(){$("cadSeparateSelected").disabled=busy || (componentEditor() ? !componentEditor().selection.size : !selected().length);const editor=componentEditor(),count=editor?.selectedPoints?.length||0;$("cadMergeSelected").disabled=count<2||busy;$("cadDissolveVertices").disabled=!editor?.selection.size||busy;}
  function mergeSelected(){if(editingGesture())return;const editor=componentEditor();if(editor?.selectedPoints.length>1)editor.merge();else status('Select vertices, edges or faces to merge at their center.',true);}
  function dissolveSelected(){if(editingGesture())return;const editor=componentEditor();if(editor?.selection.size)editor.dissolve();else status('Select vertices, edges or faces to dissolve.',true);}
  on("cadMergeSelected",mergeSelected);
  on("cadDissolveVertices",dissolveSelected);

  function replaceMeshes(replacements, additions, selectedIds, message) {
    const next={...project,objects:project.objects.flatMap(o=>replacements.has(o.id)?replacements.get(o.id):[o]).concat(additions)};
    C.validate(next); checkpoint(); project=next; selection=new Set(selectedIds);
    componentEditor()?.clear?.(); changed(); status(message);
  }
  function separateSelected(){
    if(editingGesture())return;
    const items=unlocked(),editor=componentEditor(),replacements=new Map(),added=[];
    for(const o of items){
      if(o.kind==='image')throw Error('Reference images cannot be separated.');
      if(o.paintUV)throw Error('Painted UV meshes cannot be separated yet; keep a backup and export an unpainted copy first.');
      const tris=C.triangles(C.world(o)); let parts;
      if(editor){
        const picked=editor.selection,points=new Set(editor.selectedPoints.map(window.CADMeshTools.key));
        const chosen=new Set(tris.map((f,i)=>mode==='face'?picked.has(i):f.every(p=>points.has(window.CADMeshTools.key(p)))?true:false).flatMap((v,i)=>v?[i]:[]));
        if(!chosen.size)throw Error('Select complete faces (all their vertices / edge endpoints). Loose points and edges are not stored by this mesh format.');
        parts=[tris.filter((_,i)=>!chosen.has(i)),tris.filter((_,i)=>chosen.has(i))];
      }else parts=window.CADMeshTools.islands(tris);
      if(parts.length<2)continue;
      const base={...o};delete base.faceGroups;
      const outputs=parts.map((p,i)=>p.length?meshFromWorld({...base,id:i?crypto.randomUUID():o.id,name:i?o.name.slice(0,125)+' separated '+i:o.name,mirror:[false,false,false]},p):null);
      replacements.set(o.id,outputs.slice(0,1).filter(Boolean));added.push(...outputs.slice(1).filter(Boolean));
    }
    if(!replacements.size)throw Error('Each selected object is already one connected mesh. Select faces, vertices or edges to extract a region.');
    const ids=added.length?added.map(o=>o.id):[...replacements.values()].flat().map(o=>o.id);
    replaceMeshes(replacements,added,ids,'Separated selected geometry. Cut boundaries are open; Undo restores the original.');
  }
  on('cadSeparateSelected',separateSelected);
  on('cadDecimate',()=>{unlocked();$('cadDecimateDialog').showModal()});
  on('cadDecimateApply',async()=>{
    const ratio=Number($('cadDecimateRatio').value)/100;
    if(!Number.isFinite(ratio)||ratio<.05||ratio>.95)throw Error('Keep 5–95% of triangles.');
    const items=unlocked();if(items.some(o=>o.kind==='image'||o.paintUV))throw Error('Decimation supports unpainted meshes, not reference images or painted UV meshes.');
    $('cadDecimateDialog').close();const result=await job('decimate',items,{ratio}),replacements=new Map();let before=0,after=0;
    items.forEach((o,i)=>{before+=result[i].before;after+=result[i].polygons.length;if(result[i].polygons.length<result[i].before){const base={...o,mirror:[false,false,false]};delete base.faceGroups;replacements.set(o.id,[meshFromWorld(base,result[i].polygons)])}});
    if(!replacements.size){status('No safe collapses found. Boundaries and sharp creases are protected.');return;}
    replaceMeshes(replacements,[],items.map(o=>o.id),'Decimated '+before+' → '+after+' triangles. Protected geometry may prevent reaching the target.');
  });
  function exportObjects() {
    const chosen = $("cadExportSelection").checked ? selected() : project.objects;
    return chosen.filter((o) => !o.hidden && o.kind !== "image");
  }
  function meshSummary(info) {
    const dims = info.dimensions.map((v) => v.toFixed(2)).join(" \xD7 "), outside = info.min[0] < -project.bed[0] / 2 || info.max[0] > project.bed[0] / 2 || info.min[1] < -project.bed[1] / 2 || info.max[1] > project.bed[1] / 2 || info.min[2] < -0.01;
    return dims + " mm \xB7 " + info.triangles.toLocaleString() + " triangles \xB7 " + (info.volume / 1e3).toFixed(2) + " cm\xB3 \xB7 " + (info.openEdges ? info.openEdges + " open/non-manifold edges" : "closed triangle edges") + (outside ? " \xB7 extends outside workplane" : "");
  }
  on("cadCheck", async () => {
    const info = await job("inspect", (selected().length ? selected() : project.objects).filter((o) => o.kind !== "image"));
    $("cadMeshInfo").textContent = meshSummary(info);
    status("Mesh inspection complete.");
  });
  on("cadExport", () => $("cadExportDialog").showModal());
  on("cadDownload", async () => {
    if($("cadExportFormat").value === "glb"){busy=true;try{const blob=await window.CADTexturedExport.glb(exportObjects());download(blob,filename()+".glb");$("cadExportStatus").textContent="GLB exported with embedded textures.";}finally{busy=false;}return;}
    const format = $("cadExportFormat").value, result = await job("export", exportObjects(), { format }), mime = format === "obj" ? "text/plain" : format === "stl" ? "model/stl" : format === "fbx" ? "application/octet-stream" : "model/3mf";
    download(new Blob([result.data], { type: mime }), filename() + "." + format);
    $("cadExportStatus").textContent = meshSummary(result.info);
    status(format.toUpperCase() + " downloaded. " + (format === "fbx" ? "Open it in your 3D application; units are millimeters." : "Open it in your 3D application or slicer using millimeters."));
  });
  function filename() {
    return project.name.replace(/[^a-z0-9 _-]/gi, "").trim() || "model";
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  }
  on("cadSave", () => {
    download(new Blob([JSON.stringify(project)], { type: "application/json" }), filename() + ".dinnercad");
    status("Editable CAD project downloaded.");
  });
  on("cadOpen", () => $("cadProjectFile").click());
  $("cadProjectFile").onchange = safe(async (e) => {
    try {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 5e7) throw Error("Choose a CAD project smaller than 50 MB.");
      const next = C.validate(JSON.parse(await f.text()));
      if (projectLibrary) {
        await projectLibrary.import(next);
        return;
      }
      if (!confirm("Replace the current model? Save a project backup first.")) return;
      checkpoint();
      project = next;
      project.bed = project.bed || [220, 220];
      selection.clear();
      changed();
      updateBed();
      fit();
    } finally {
      e.target.value = "";
    }
  });
  on("cadNew", () => {
    if (projectLibrary) {
      projectLibrary.create();
      return;
    }
    if (project.objects.length && !confirm("Start a new model? Save a project backup first.")) return;
    checkpoint();
    project = { format: "dinnerplate-cad", version: 1, name: "Untitled model", bed: [220, 220], objects: [] };
    selection.clear();
    changed();
    updateBed();
  });
  function decodeModel(importer, buffer, extension) {
    return new Promise((resolve, reject) => {
      let timeout;
      const finish = (error, points) => {
        clearTimeout(timeout);
        importer.onmessage = importer.onerror = importer.onmessageerror = null;
        if (error) reject(Error(error));
        else resolve(points);
      };
      importer.onmessage = ({data}) => finish(data.error, data.points);
      importer.onerror = (event) => { event.preventDefault(); finish("The model importer could not start."); };
      importer.onmessageerror = () => finish("Could not read the imported geometry.");
      timeout = setTimeout(() => finish("Import timed out. Try a simpler model."), 45000);
      try { importer.postMessage({buffer, extension}, [buffer]); }
      catch (error) { finish(error.message); }
    });
  }
  function importedMesh(points) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], polygons = [];
    for (let i = 0; i < points.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis], points[i]);
      max[axis] = Math.max(max[axis], points[i]);
    }
    const size = max.map((value, i) => Math.max(.001, value - min[i]));
    if (size.some(value => value > 10000)) throw Error("Model dimensions exceed 10,000 mm.");
    const pos = min.map((value, i) => (value + max[i]) / 2);
    const vertex = offset => pos.map((center, axis) => points[offset + axis] - center);
    for (let i = 0; i < points.length; i += 9) polygons.push([vertex(i), vertex(i + 3), vertex(i + 6)]);
    pos[2] -= min[2];
    return C.create("mesh", {size, pos, polygons});
  }
  on("cadImport", () => $("cadSTLFile").click());
  $("cadSTLFile").onchange = safe(async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    const target = project;
    if (target.objects.length + files.length > 200) throw Error("Up to 200 shapes per project.");
    const added = [];
    let importer;
    busy = true;
    try {
      for (const file of files) {
        try {
          const extension = file.name.split('.').pop().toLowerCase();
          if (!/\.(stl|fbx|obj|step|stp|3ds|dae)$/i.test(file.name)) throw Error("Unsupported model format.");
          if (file.size > 50000000) throw Error("Choose a model no larger than 50 MB.");
          status("Importing " + file.name + "…");
          const buffer = await file.arrayBuffer();
          let object;
          if (extension === "stl") {
            object = C.parseSTL(buffer);
            object.pos[2] -= C.bounds(C.world(object))[0][2];
          } else {
            if (location.protocol === 'file:') throw Error("Start Dinnerplate with the included local launcher to import this format.");
            importer ||= new Worker(new URL('cad-import-worker.js?v=1', document.baseURI));
            object = importedMesh(await decodeModel(importer, buffer, extension));
          }
          object.name = file.name.replace(/\.[^.]+$/, "").slice(0, 150) || "Imported model";
          added.push(object);
          C.validate({...target, objects: [...target.objects, ...added]});
        } catch (error) {
          throw Error(file.name + ": " + error.message);
        }
      }
      if (target !== project) throw Error("The active project changed during import. Select the files again.");
      checkpoint();
      project.objects.push(...added);
      selection = new Set(added.map((o) => o.id));
      changed();
      fit();
      status(added.length === 1 ? "Imported " + added[0].name + " as an editable mesh." : "Imported " + added.length + " editable meshes.");
    } finally {
      importer?.terminate();
      busy = false;
    }
  });
  on("cadExample", () => {
    if (project.objects.length + 3 > 200) throw Error("Make space for three starter shapes first.");
    checkpoint();
    const base = C.create("roundedBox", { name: "Tag body", size: [55, 25, 4], pos: [0, 0, 2], color: "#fd971f" }), hole = C.create("cylinder", { name: "Key ring hole", size: [7, 7, 8], pos: [-20, 0, 3], hole: true }), text = C.create("text", { name: "Your label", text: "HELLO", size: [28, 8, 2], pos: [5, 0, 4], color: "#66d9ef" });
    project.objects.push(base, hole, text);
    selection = /* @__PURE__ */ new Set([base.id, hole.id, text.id]);
    changed();
    fit();
    status("Starter added. Edit the text, then Group all three to cut the hole and attach the letters.");
  });
  function undoAction(forward = false) {
    const source = forward ? redo : undo, dest = forward ? undo : redo;
    if (!source.length) return;
    dest.push(snapshotProject());
    const retain = componentMode() ? [...selection] : [];
    project = source.pop();
    selection = new Set(retain.filter((id) => project.objects.some((o) => o.id === id)));
    revision++;
    projectLibrary?.changed();
    render();
    updateBed();
    saveLocal();
  }
  on("cadUndo", () => undoAction());
  on("cadRedo", () => undoAction(true));
  for (const id of ["cadBedX", "cadBedY"]) $(id).onchange = safe(() => {
    const x = +$("cadBedX").value, y = +$("cadBedY").value;
    if (![x, y].every((v) => Number.isFinite(v) && v >= 20 && v <= 2e3)) throw Error("Use a workplane from 20 to 2,000 mm.");
    checkpoint();
    project.bed = [x, y];
    changed();
    updateBed();
  });
  function setPanel(name) {
    boxSelector?.setArmed(false);
    if(window.KitMobile?.enabled && ["shapes","objects"].includes(name)){const p=$(name === "shapes" ? "cadShapePane" : "cadObjectsPane");p.classList.remove("pane-collapsed");const b=p.querySelector("[data-pane-collapse]");b.textContent="−";b.setAttribute("aria-expanded","true");}
    const next = document.body.dataset.cadPanel === name ? "canvas" : name;
    document.body.dataset.cadPanel = next;
    $("cadShade").hidden = next === "canvas";
    updateSelectionVisual();
    window.dispatchEvent(new Event("cad-panel-change"));
  }
  on("cadShowShapes", () => setPanel("shapes"));
  on("cadShowInspector", () => setPanel("inspector"));
  $("cadShade").onclick = () => setPanel("canvas");
  on("cadHelp", () => $("cadHelpDialog").showModal());
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.onclick = (e) => {
      if (e.target === dialog) dialog.close();
    };
  }
  ;
  function copy(cut = false) {
    const items = unlocked();
    clipboard = items.map(copyShape);
    if (cut) {
      checkpoint();
      project.objects = project.objects.filter((o) => !selection.has(o.id));
      selection.clear();
      changed();
    }
    status((cut ? "Cut " : "Copied ") + items.length + " shapes.");
  }
  function paste() {
    if (!clipboard?.length) throw Error("Copy shapes first.");
    if (project.objects.length + clipboard.length > 200) throw Error("Up to 200 shapes per project.");
    checkpoint();
    const added = clipboard.map((o) => ({ ...copyShape(o), id: (crypto.randomUUID?.()||'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16))), pos: o.pos.map((v, i) => v + (i < 2 ? 5 : 0)), locked: false }));
    project.objects.push(...added);
    selection = new Set(added.map((o) => o.id));
    changed();
  }
  const commands = [["Align / distribute selected objects",()=>$("cadAlignToolbar").click()],["Open animation workspace",()=>animation?.open()],["Close animation workspace",()=>animation?.close()],["Export animation MP4 / MKV",()=>{animation?.open();animation?.export()}],["Separate selected components / disconnected parts",separateSelected],["Decimate selected objects",()=>$("cadDecimate").click()],["Merge selected components at center",mergeSelected],["Dissolve selected components · Shift+X",dissolveSelected],["Select Simple Faces",()=>$("cadSimpleFaces").click()],["Sculpt selected object", () => $("cadSculptMode").click()], ["Edit faces \xB7 inset / extrusion / bevel", () => document.querySelector("[data-cad-mode=face]").click()], ["Edit vertices", () => document.querySelector("[data-cad-mode=vertex]").click()], ["Reset pane layout", () => panes?.reset()], ["Float Shapes pane", () => panes?.float("shapes")], ["Float Objects pane", () => panes?.float("objects")], ["Float Object properties", () => panes?.float("properties")], ["Float Viewport properties", () => panes?.float("viewport")], ["Float Tool settings",()=>panes?.float("tools")], ["Subdivide selected objects / faces / edges", subdivideSelected], ...C.kinds.filter((k) => k !== "mesh").map((k) => ["Add " + k, () => addShape(k)]), ...["Group", "Ungroup", "Intersect", "Ground", "Center", "Fit", "Check", "Import", "Export", "Save", "Open", "New", "Duplicate", "Delete", "Undo", "Redo", "Help"].map((k) => [k === "Ground" ? "Drop to workplane" : k, () => $("cad" + k).click()]), ["Copy shapes", () => copy()], ["Cut shapes", () => copy(true)], ["Paste shapes", paste], ["Settings", () => window.KitSettings.open()], ["Download Local Version (HTML)", () => window.KitLocalDownload.download()]];
  let commandIndex = 0;
  function drawCommands() {
    const q = $("cadCommandSearch").value.toLowerCase(), list = (window.KitCommandCatalog?.pairs(commands)||commands).filter(([n]) => n.toLowerCase().includes(q));
    commandIndex = clamp(commandIndex, 0, Math.max(0, list.length - 1));
    $("cadCommandList").replaceChildren();
    list.forEach(([name, run], i) => {
      const b = document.createElement("button");
      b.className = "command-item" + (i === commandIndex ? " active" : "");
      b.textContent = name;
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === commandIndex));
      b.onclick = safe(() => {
        $("cadCommandDialog").close();
        run();
      });
      $("cadCommandList").append(b);
    });
    if (!list.length) $("cadCommandList").textContent = "No matching commands.";
  }
  on("cadCommands", () => {
    commandIndex = 0;
    $("cadCommandSearch").value = "";
    drawCommands();
    $("cadCommandDialog").showModal();
    $("cadCommandSearch").focus();
  });
  $("cadCommandSearch").oninput = () => {
    commandIndex = 0;
    drawCommands();
  };
  $("cadCommandSearch").onkeydown = (e) => {
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      commandIndex += e.key === "ArrowDown" ? 1 : -1;
      drawCommands();
      $("cadCommandList").querySelector(".active")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      $("cadCommandList").querySelector(".active")?.click();
    }
  };
  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === "k") {
      contextMenu?.close();
      e.preventDefault();
      if ($("cadCommandDialog").open) $("cadCommandDialog").close();
      else if (!document.querySelector("dialog[open]")) $("cadCommands").click();
      return;
    }
    if (busy || sculptEditor?.dragging || contextMenu?.open || document.querySelector("dialog[open]") || ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if(!mod&&!e.altKey&&e.shiftKey&&key==='x'){e.preventDefault();if(!e.repeat)safe(dissolveSelected)();return;}
    if(animation?.active && !mod)return;
    const actions = mod ? { a: () => $("cadSelectAll").click(), c: () => copy(), x: () => copy(true), v: paste, d: () => duplicate(), g: () => $("cad" + (e.shiftKey ? "Ungroup" : "Group")).click(), z: () => undoAction(e.shiftKey), s: () => $("cadSave").click() } : { "1": () => document.querySelector("[data-cad-mode=select]").click(), "2": () => document.querySelector("[data-cad-mode=translate]").click(), "3": () => document.querySelector("[data-cad-mode=scale]").click(), "4": () => document.querySelector("[data-cad-mode=rotate]").click(), "5": () => $("cadSculptMode").click(), "6": () => $("cadPaintMode").click(), "7": () => $("cadObjectMode").click(), "8": () => document.querySelector("[data-cad-mode=face]").click(), "9": () => document.querySelector("[data-cad-mode=edge]").click(), "0": () => document.querySelector("[data-cad-mode=vertex]").click(), t:subdivideSelected, f: fit, g: () => $("cadGround").click(), delete: () => mode === "vertex" ? vertexEditor?.remove() : $("cadDelete").click(), backspace: () => mode === "vertex" ? vertexEditor?.remove() : $("cadDelete").click() };
    if (actions[key]) {
      e.preventDefault();
      safe(actions[key])();
    } else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      if (componentMode()) {
        const step = (+$("cadSnap").value || 1) * (e.shiftKey ? 10 : 1), axis2 = e.key === "ArrowLeft" || e.key === "ArrowRight" ? 0 : 1, sign = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1;
        (mode === "vertex" ? vertexEditor : mode === "edge" ? edgeEditor : faceEditor)?.nudge(axis2, sign * step);
        return;
      }
      safe(() => apply((items) => {
        const step = (+$("cadSnap").value || 1) * (e.shiftKey ? 10 : 1), axis2 = e.key === "ArrowLeft" || e.key === "ArrowRight" ? 0 : 1, sign = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1;
        const d=new THREE.Vector3().setComponent(axis2,sign*step).applyQuaternion(toolBasis());items.forEach(o=>o.pos=o.pos.map((v,i)=>v+d.getComponent(i)));
      }))();
    }
  });
  async function saveLocal() {
    clearTimeout(saveTimer);
    if (!db || window.KitSettings?.get().autosave === false) return;
    const rev = revision;
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction("projects", "readwrite");
        tx.objectStore("projects").put(clone(project), "current");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      savedRevision = rev;
      if (revision === rev) status("Saved on this device");
    } catch {
      window.KitStorage?.warn();
      status("Browser storage could not save. Download a CAD project backup.", true);
    }
  }
  window.addEventListener("beforeunload", (e) => {
    worker?.terminate();
    if (revision > savedRevision) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  let navigation = { normal: 80, shift: 320, slow: 20 };
  try {
    const saved = JSON.parse((window.KitPreferences || localStorage).getItem("dinnerplate:cad:navigation"));
    for (const key of ["normal", "shift", "slow"]) if (Number.isFinite(saved?.[key])) navigation[key] = clamp(saved[key], 1, 1e4);
  } catch {
  }
  for (const [id, key] of [["cadMoveSpeed", "normal"], ["cadShiftSpeed", "shift"], ["cadSpaceSpeed", "slow"]]) {
    $(id).value = navigation[key];
    $(id).onchange = () => {
      const n = +$(id).value;
      if (!Number.isFinite(n) || n < 1 || n > 1e4) {
        $(id).value = navigation[key];
        return;
      }
      navigation[key] = n;
      window.KitSettings?.update?.({ [key === "normal" ? "cadMoveSpeed" : key === "slow" ? "cadSpaceSpeed" : "cadShiftSpeed"]: n });
      try {
        (window.KitPreferences || localStorage).setItem("dinnerplate:cad:navigation", JSON.stringify(navigation));
      } catch {
      }
    };
  }
  $("cadCameraSensitivity").onchange = () => {
    const n = +$("cadCameraSensitivity").value;
    if (Number.isFinite(n) && n >= 25 && n <= 300) window.KitSettings?.update?.({ cadCameraSensitivity: n });
    syncCameraPreferences();
  };
  syncCameraPreferences();
  window.addEventListener("kit-settings", syncCameraPreferences);
  for (const [id, key] of [["cadShading", "cadShading"], ["cadEdges", "cadEdges"], ["cadPrintPlane", "cadPrintPlane"], ["cadGrid", "cadGrid"]]) $(id).onchange = () => {
    window.KitSettings?.update?.({ [key]: $(id).type === "checkbox" ? $(id).checked : $(id).value });
    viewportPreferences();
  };
  for (const [key, [, min, max]] of Object.entries(gridFields)) $(key).onchange = () => {
    const value = Number($(key).value);
    if (!Number.isFinite(value) || value < min || value > max || key === 'cadGridMajorEvery' && !Number.isInteger(value)) {
      status('Use ' + min + ' to ' + max + (key === 'cadGridMajorEvery' ? ' whole cells.' : ' mm.'), true);
      updateGrid();
      return;
    }
    window.KitSettings?.update?.({[key]: value});
    updateGrid();
    requestDraw();
  };
  window.addEventListener("kit-settings", viewportPreferences);
  function previewComponents(data) {
    const o = selected()[0], item = meshes.get(o.id), mesh = item.mesh, geometry = mesh.geometry;
    mesh.updateWorldMatrix(true, false);
    const inverse = mesh.matrixWorld.clone().invert(), point = new THREE.Vector3();
    if (geometry.attributes.position.count !== data.faces.reduce((n, f) => n + f.length, 0)) {
      geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(data.faces.reduce((n, f) => n + f.length * 3, 0)), 3));
      geometry.deleteAttribute("normal");
      geometry.deleteAttribute("uv");
    }
    const array = geometry.attributes.position.array;
    let index = 0;
    for (const face of data.faces) for (const id of face) {
      point.fromArray(data.points[id]).applyMatrix4(inverse);
      array[index++] = point.x;
      array[index++] = point.y;
      array[index++] = point.z;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    if (item.edges) item.edges.visible = false;
    if (item.mesh.material.map && !geometry.attributes.uv) window.CADImages?.uv(geometry);
    for (const box of selectionBoxes) box.update();
  }
  function cancelComponents() {
    const item = meshes.get(selected()[0]?.id);
    if (item) item.signature = null;
    render();
  }
  function commitComponents(polygons, before = snapshotProject(), metadata = {}) {
    const o=unlocked()[0],out=meshFromWorld(o,polygons),next={...project,objects:project.objects.map(item=>item.id===o.id?out:item)};
    if(metadata.faceGroups || polygons.faceGroups)out.faceGroups=metadata.faceGroups || polygons.faceGroups;
    else delete out.faceGroups;
    C.validate(next);
    undo.push(before);
    if (undo.length > 40) undo.shift();
    redo = [];
    project = next;
    changed();
  }
  for (let axis2 = 0; axis2 < 3; axis2++) $("cadMirror" + axis2).onchange = safe(() => apply((items) => {
    for (const o of items) {
      if (o.kind === "image") continue;
      const axes = (o.mirror || [false, false, false]).slice();
      axes[axis2] = $("cadMirror" + axis2).checked;
      o.mirror = axes;
      C.local(o);
    }
  }));
  $("cadSculptMode").onclick = safe(() => {
    if (!sculptEditor) throw Error("Sculpt requires the 3D viewport.");
    const items = unlocked();
    if (items.length !== 1 || items[0].kind === "image") throw Error("Select one solid object to sculpt.");
    window.CADVertices.topology(C.triangles(C.world(items[0])));
    mode = "sculpt";
    render();
    if (window.KitMobile?.enabled) setPanel("tools");
    status("Sculpt \xB7 drag the surface; brush controls are in Object properties.");
  });
  function meshFromWorld(o,polygons,affine=null){const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...o.rot.map(v=>v*Math.PI/180),"ZYX")),inverse=q.clone().invert(),origin=new THREE.Vector3(...o.pos),local=polygons.map(f=>f.map(p=>new THREE.Vector3(...p).sub(origin).applyQuaternion(inverse).toArray())),out=C.meshObject(CADModeling.geometries.geom3.create(local.map(p=>CADModeling.geometries.poly3.fromPoints(p))),{id:o.id,name:o.name,color:o.color,hole:o.hole,texture:o.texture,mirror:o.mirror,rot:o.rot.slice(),paintUV:o.paintUV,paintBase:o.paintBase,locked:o.locked,hidden:o.hidden,faceGroups:o.faceGroups?.length===polygons.length?o.faceGroups:undefined});out.pos=new THREE.Vector3(...out.pos).applyQuaternion(q).add(origin).toArray();if(o.paintUV && polygons.length*6!==o.paintUV.length){const mapped=window.CADPaint?.remap(o,polygons);if(mapped)out.paintUV=mapped;else{delete out.paintUV;delete out.paintBase;}}if(affine)window.CADGroupTransform.retain(o,out,affine);return out;}
  function commitSculpt(polygons, before) {
    const o=unlocked()[0],out=meshFromWorld(o,polygons);
    const next = { ...project, objects: project.objects.map((item) => item.id === o.id ? out : item) };
    C.validate(next);
    if (mode === "sculpt") window.CADVertices.topology(C.triangles(C.world(out)));
    undo.push(before);
    if (undo.length > 40) undo.shift();
    redo = [];
    project = next;
    changed();
  }
  stage.addEventListener("pointerdown",e=>{if(e.pointerType === "touch" && editingGesture()){e.preventDefault();e.stopImmediatePropagation();return;}if(e.pointerType!=="touch"||!gizmo?.object||document.body.dataset.cadPanel === "camera")return;const r=stage.getBoundingClientRect();gizmo.pointerHover?.({x:(e.clientX-r.left)/r.width*2-1,y:-(e.clientY-r.top)/r.height*2+1,button:e.button});},true);
  for(const type of ["touchstart","touchmove","touchend","touchcancel"])stage.addEventListener(type,e=>{if(window.KitMobile?.enabled && document.body.dataset.cadPanel !== "camera"){if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();}},{capture:true,passive:false});
  try{localTransform=(window.KitPreferences||localStorage).getItem("dinnerplate:cad:local")!=="false";}catch{}
  $("cadLocalTransform").checked=localTransform;
  $("cadLocalTransform").onchange=()=>{if(editingGesture()){$("cadLocalTransform").checked=localTransform;return;}localTransform=$("cadLocalTransform").checked;try{(window.KitPreferences||localStorage).setItem("dinnerplate:cad:local",String(localTransform));}catch{}gizmo?.setSpace(localTransform?"local":"world");updateSelectionVisual();};
  on("cadHoleToggle",()=>apply(items=>{const next=!items.every(o=>o.hole);for(const o of items)if(o.kind!=="image")o.hole=next;}));
  function updateTransformReadout(){
    const host=$('cadTransformReadout');if(!host)return;const items=selected();host.hidden=!items.length;if(!items.length)return;
    const editor=mode==='face'?faceEditor:mode==='edge'?edgeEditor:mode==='vertex'?vertexEditor:null,pts=editor?.selectedPoints||[],tool=componentMode()?componentTool:mode,box=new THREE.Box3(),basis=toolBasis(),inverse=basis.clone().invert();
    const add=p=>box.expandByPoint(tool==='scale'&&localTransform?p.clone().applyQuaternion(inverse):p);
    if(pts.length)for(const p of pts)add(new THREE.Vector3(...p));
    else for(const o of items){const mesh=meshes.get(o.id)?.mesh;if(!mesh)continue;mesh.updateMatrixWorld(true);if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();const bounds=mesh.geometry.boundingBox;for(let bits=0;bits<8;bits++)add(new THREE.Vector3(...['x','y','z'].map((axis,i)=>((bits>>i)&1)?bounds.max[axis]:bounds.min[axis])).applyMatrix4(mesh.matrixWorld));}
    if(box.isEmpty())return;
    const kind=tool==='scale'?'Size (mm)':tool==='rotate'?'Rotation (°)':'Position (mm)',v=tool==='scale'?box.getSize(new THREE.Vector3()).toArray():tool==='rotate'?(editor?new THREE.Euler().setFromQuaternion(editor.pivot.quaternion,'ZYX').toArray().slice(0,3).map(v=>v*180/Math.PI):new THREE.Euler().setFromQuaternion(meshes.get(items[0].id).mesh.getWorldQuaternion(new THREE.Quaternion()),'ZYX').toArray().slice(0,3).map(v=>v*180/Math.PI)):box.getCenter(new THREE.Vector3()).toArray();
    host.querySelector('strong').textContent=kind+' · '+(tool==='scale'&&localTransform?'Local axes':'World axes');for(let i=0;i<3;i++)$('cadAxisReadout'+i).textContent='XYZ'[i]+' '+v[i].toFixed(2);
  }
  foldersUI=window.CADFolders?.create({project:()=>project,selection:()=>new Set(selection),edit:fn=>{if(busy)return;const before=snapshotProject();try{checkpoint();fn();C.validate(project);changed();}catch(e){project=before;undo.pop();render();status(e.message,true);}},select:(ids,extend)=>{selection=extend?new Set([...selection,...ids]):new Set(ids);render();},status});
  panes = window.CADPanes?.create();
  init3D();
  viewportPreferences();
  if (renderer) {
    interaction = window.CADInteraction.create({ stage, scene, camera: () => camera, orbit: () => orbit, gizmo: () => gizmo, mode: () => animation?.active||document.body.dataset.cadPanel === "camera" ? "navigate" : mode, items: selected, meshes: () => [...meshes.values()].map((v) => v.mesh), surfaceMeshes: () => project.objects.filter((o) => !o.hidden && !o.hole).map((o) => meshes.get(o.id)?.mesh).filter(Boolean), surfaceSnap: (e) => window.KitSnap?.enabled($("cadSurfaceSnap").checked, e) ?? $("cadSurfaceSnap").checked !== !!e.altKey, local:()=>localTransform, blocked: () => busy || !!animation?.active || !!document.querySelector("dialog[open]") || !!gizmo?.dragging, select: (id, extend) => select(id, extend, false), detach: disconnectPivot, snapshot: snapshotProject, snap: (e) => snapStep(e), draw: () => {
      for (const b of selectionBoxes) b.update();
      requestDraw();
    }, previewAffine:(id,matrix)=>{
      const o=project.objects.find(o=>o.id===id),mesh=meshes.get(id).mesh;
      if(!affinePreviews.has(id))affinePreviews.set(id,{object:copyShape(o),polys:C.triangles(C.world(o))});
      const saved=affinePreviews.get(id);saved.matrix=matrix.clone();mesh.updateWorldMatrix(true,false);const inverse=mesh.matrixWorld.clone().invert(),point=new THREE.Vector3(),array=mesh.geometry.attributes.position.array;let i=0;
      for(const f of saved.polys)for(const p of f){point.fromArray(p).applyMatrix4(matrix).applyMatrix4(inverse);array[i++]=point.x;array[i++]=point.y;array[i++]=point.z;}
      mesh.geometry.attributes.position.needsUpdate=true;mesh.geometry.computeBoundingBox();mesh.geometry.computeBoundingSphere();requestDraw();
    }, preview: (id, result, original) => {
      const o = project.objects.find((o2) => o2.id === id), mesh = meshes.get(id).mesh;
      o.pos = result.pos;
      o.size = result.size;
      mesh.position.fromArray(o.pos);
      mesh.scale.fromArray(o.size.map((v, i) => v / original.size[i]));
      mesh.updateMatrixWorld(true);
      queueInspect();
    }, finish: (before, cancel) => {
      for(const[id,value]of affinePreviews){const item=meshes.get(id);if(cancel){item.signature=null;}else{const out=meshFromWorld(value.object,value.polys.map(f=>f.map(p=>new THREE.Vector3(...p).applyMatrix4(value.matrix).toArray())),value.matrix);project.objects[project.objects.findIndex(o=>o.id===id)]=out;}}
      affinePreviews.clear();
      if (cancel) {
        project = before;
        render();
      } else if (JSON.stringify(before.objects) !== JSON.stringify(project.objects)) {
        undo.push(before);
        redo = [];
        changed();
      } else render();
    } });
  }
  if (renderer && window.CADVertices) vertexEditor = window.CADVertices.create({ scene, stage, xray:()=>$("cadShading").value === "wireframe", setXray:on=>{window.KitSettings?.update?.({cadShading:on?"wireframe":"flat"});viewportPreferences()}, meshes:()=>[...meshes.values()].map(v=>v.mesh), selectionChanged:componentActions, basis:toolBasis, tool: () => componentTool, pivot: () => $("cadComponentPivot").value, camera: () => camera, orbit: () => orbit, gizmo: () => gizmo, mode: () => animation?.active||document.body.dataset.cadPanel === "camera" ? "navigate" : mode, items: selected, blocked: () => busy || !!animation?.active || !!document.querySelector("dialog[open]"), snap: (e) => snapStep(e), snapshot: snapshotProject, polygons: (o) => C.polygons(C.world(o)), draw: () => {
    for (const box of selectionBoxes) box.update();
    requestDraw();
  }, status, prepare: () => {
    const items = unlocked();
    if (items.length !== 1) throw Error("Select one object for vertex editing.");
    const o = items[0];
    if (o.kind === "mesh" && !o.children && o.polygons.every((p) => p.length === 3)) {
      window.CADVertices.topology(C.polygons(C.world(o)));
      return o;
    }
    const polygons = C.triangles(C.world(o));
    window.CADVertices.topology(polygons);
    const out = meshFromWorld(o,polygons);
    const next = { ...project, objects: project.objects.map((item) => item.id === o.id ? out : item) };
    C.validate(next);
    checkpoint();
    project = next;
    changed();
    return out;
  }, preview: previewComponents, cancel: cancelComponents, commit: commitComponents });
  if (renderer && window.CADVertices) edgeEditor = window.CADVertices.create({ scene, stage, domain:"edge", xray:()=>$("cadShading").value === "wireframe", setXray:on=>{window.KitSettings?.update?.({cadShading:on?"wireframe":"flat"});viewportPreferences()}, meshes:()=>[...meshes.values()].map(v=>v.mesh), selectionChanged:componentActions, basis:toolBasis, tool: () => componentTool, pivot: () => $("cadComponentPivot").value, camera: () => camera, orbit: () => orbit, gizmo: () => gizmo, mode: () => animation?.active||document.body.dataset.cadPanel === "camera" ? "navigate" : mode, items: selected, blocked: () => busy || !!animation?.active || !!document.querySelector("dialog[open]"), snap: (e) => snapStep(e), snapshot: snapshotProject, polygons: (o) => C.polygons(C.world(o)), draw: () => {
    for (const box of selectionBoxes) box.update();
    requestDraw();
  }, status, prepare: () => {
    const items = unlocked();
    if (items.length !== 1) throw Error("Select one object for edge editing.");
    const o = items[0];
    if (o.kind === "mesh" && !o.children && o.polygons.every((p) => p.length === 3)) {
      window.CADVertices.topology(C.polygons(C.world(o)));
      return o;
    }
    const polygons = C.triangles(C.world(o));
    window.CADVertices.topology(polygons);
    const out = meshFromWorld(o,polygons);
    const next = { ...project, objects: project.objects.map((item) => item.id === o.id ? out : item) };
    C.validate(next);
    checkpoint();
    project = next;
    changed();
    return out;
  }, preview: previewComponents, cancel: cancelComponents, commit: commitComponents });
  if (renderer && window.CADFaces) faceEditor = window.CADFaces.create({ scene, stage, selectionChanged:componentActions, simpleFaces:()=>simpleFaces, xray:()=>$("cadShading").value === "wireframe", basis:toolBasis, camera: () => camera, mode: () => animation?.active||document.body.dataset.cadPanel === "camera" ? "navigate" : mode, items: selected, meshes: () => project.objects.filter((o) => o.kind !== "image").map((o) => meshes.get(o.id)?.mesh).filter(Boolean), blocked: () => busy || !!animation?.active || !!document.querySelector("dialog[open]"), select: (id) => select(id, false, false), draw: requestDraw, status, commit: commitComponents, preview: previewComponents, cancel: cancelComponents, polygons: (o) => C.triangles(C.world(o)), snapshot: snapshotProject, orbit: () => orbit, gizmo: () => gizmo, tool: () => componentTool, pivot: () => $("cadComponentPivot").value, snap: (e) => snapStep(e) });
  if (renderer && window.CADSculpt) sculptEditor = window.CADSculpt.create({ scene, stage, items: selected, mode: () => animation?.active||document.body.dataset.cadPanel === "camera" ? "navigate" : mode, blocked: () => busy || !!animation?.active || !!document.querySelector("dialog[open]"), camera: () => camera, orbit: () => orbit, mesh: (id) => meshes.get(id)?.mesh, polygons: (o) => C.triangles(C.world(o)), snapshot: snapshotProject, preview: previewComponents, commit: commitSculpt, cancel: cancelComponents, draw: requestDraw, status, done: () => {
    mode = "translate";
    render();
  }, undo: () => undoAction() });
  if(renderer && window.CADPaint) paintEditor=window.CADPaint.create({scene,stage,mode:()=>document.body.dataset.cadPanel === "camera" ? "navigate" : mode,items:selected,camera:()=>camera,orbit:()=>orbit,mesh:id=>meshes.get(id)?.mesh,blocked:()=>busy||!!document.querySelector("dialog[open]"),draw:requestDraw,status,snapshot:snapshotProject,cancel:cancelComponents,commit:(object,before)=>{const next={...project,objects:project.objects.map(o=>o.id===object.id?object:o)};C.validate(next);undo.push(before);if(undo.length>40)undo.shift();redo=[];project=next;changed();}});
  on("cadPaintMode",async()=>{if(editingGesture())return;if(!paintEditor)throw Error("Paint requires the 3D viewport.");const items=unlocked();if(items.length!==1||items[0].kind === "image"||items[0].hole)throw Error("Select one solid object to paint.");mode="paint";setPanel("canvas");render();await paintEditor.enter();});
  if (window.CADImages) imageTools = window.CADImages.create({ items: selected, owner: () => project, apply, status, blocked: () => busy || !!animation?.active || !!sculptEditor?.dragging || !!gizmo?.dragging, add: (texture, at = lastPlane) => {
    if (busy || project.objects.length >= 200) throw Error("Wait for the current operation or free an object slot.");
    const width = texture.aspect >= 1 ? 80 : 80 * texture.aspect, height = width / texture.aspect, o = C.create("image", { name: texture.name, size: [width, Math.max(0.05, height), 0.05], pos: [at[0], at[1], 0.1], color: "#ffffff", texture });
    C.validate({ ...project, objects: [...project.objects, o] });
    checkpoint();
    project.objects.push(o);
    selection = /* @__PURE__ */ new Set([o.id]);
    changed();
    fit();
  } });
  if (window.CADText) window.CADText.create({ items: selected, apply, changed, status, blocked: () => busy || !!animation?.active || !!interaction?.dragging || !!vertexEditor?.dragging || !!faceEditor?.dragging || !!sculptEditor?.dragging || !!gizmo?.dragging });
  if (renderer && window.CADContext) contextMenu = window.CADContext.create({ stage, kinds: C.kinds, at: planePoint, add: (kind, at) => safe(() => addShape(kind, at))(), blocked: () => busy || !!animation?.active || mode === "paint" || contextMenu?.open || !!interaction?.dragging || !!vertexEditor?.dragging || !!faceEditor?.dragging || !!sculptEditor?.dragging || !!gizmo?.dragging || !!document.querySelector("dialog[open]"), resetPanes: () => panes?.reset(), subdivide: safe(subdivideSelected), separate:safe(separateSelected),separateState:()=>!$("cadSeparateSelected").disabled,merge:safe(mergeSelected),mergeState:()=>componentEditor()?.selectedPoints.length>1,dissolve:safe(dissolveSelected),dissolveState:()=>!!componentEditor()?.selection.size,subdivisionState: () => ({label:mode === "face" ? "Subdivide selected faces" : mode === "edge" ? "Subdivide selected edges" : "Subdivide selected objects",enabled:mode === "vertex" || mode === "paint" ? false : mode === "face" ? !!faceEditor?.selection.size : mode === "edge" ? !!edgeEditor?.selectedEdges.size : selected().length>0 && selected().every(o=>!o.locked&&o.kind!=="image")}) });
  if (renderer) flightControls = window.CADFlight.create({ element: stage, camera: () => camera, controls: () => orbit, render: () => {animation?.cameraChanged();requestDraw()}, blocked: () => busy || !!animation?.exporting || !!animation?.playing || !!animation?.rigTools?.painting || !!animation?.rigTools?.gizmo.dragging || !!animation?.boneTools?.gizmo.dragging || (mode === "paint"&&!animation?.active) || contextMenu?.open || !!interaction?.dragging || !!vertexEditor?.dragging || !!faceEditor?.dragging || !!sculptEditor?.dragging || !!gizmo?.dragging || !!document.querySelector("dialog[open]"), speed: () => navigation.normal, shiftSpeed: () => navigation.shift, slowSpeed: () => navigation.slow, sensitivity: cameraSensitivity });
  if(renderer&&window.CADAnimation)animation=window.CADAnimation.create({project:()=>project,selected,meshes:()=>project.objects.map(object=>({object,...meshes.get(object.id)})).filter(x=>x.mesh),scene,stage,camera:()=>camera,orbit:()=>orbit,gizmo:()=>gizmo,renderer:()=>renderer,bed:()=>bed,snap:snapStep,draw:requestDraw,resize,status,download,filename,busy:value=>{busy=value},modeling:enabled=>{document.body.classList.toggle('cad-animation-open',!enabled);if(!enabled){flightControls?.stop();disconnectPivot();for(const b of selectionBoxes)b.visible=false;}else updateSelectionVisual();},edit:fn=>{if(busy)return;const before=snapshotProject();try{checkpoint();fn();C.validate(project);changed();}catch(e){project=before;undo.pop();render();throw e;}}});
  document.querySelector('.cad-toolbar').addEventListener('click',e=>{if(animation?.active&&e.target.closest('button'))animation.close();},true);
  if(!renderer)$("cadAnimationToggle").onclick=()=>status('Animation needs WebGL. Enable 3D acceleration or try another browser.',true);
  window.CADMeasure?.create({items:selected,bounds:o=>C.bounds(C.world(o)),apply,status});
  const alignTool=window.CADAlign?.create({items:selected,active:()=>[...selection].at(-1),bounds:o=>C.bounds(C.world(o)),apply,status});if(alignTool)$("cadAlignToolbar").onclick=safe(()=>alignTool.open());
  window.CADWorkspace = {get animation(){return animation;},get vertexEditor(){return vertexEditor;}, get boxSelector(){return boxSelector;}, get selection(){return new Set(selection);}, get folders(){return foldersUI;}, get edgeEditor(){return edgeEditor;},get paintEditor(){return paintEditor;},get localTransform(){return localTransform;},get toolMode(){return mode;}, panel: setPanel, fly: (key, down) => flightControls?.key?.(key, down), stop: () => flightControls?.stop(), resize };
  render();
  const workshopReady=(async () => {
    try {
      db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("dinnerplate-cad", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("projects");
        r.onsuccess = () => resolve(r.result);
        r.onerror = r.onblocked = () => reject(Error("Storage unavailable"));
      });
      db.onversionchange = () => {
        db.close();
        db = null;
      };
      const saved = await new Promise((resolve, reject) => {
        const r = db.transaction("projects").objectStore("projects").get("current");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      if (saved && revision === 0) {
        project = C.validate(saved);
        project.bed = project.bed || [220, 220];
        render();
        updateBed();
        fit();
        status("Restored local CAD project.");
      } else if (revision) saveLocal();
    } catch {
      status("Storage unavailable \xB7 download project backups to keep your model.", true);
    } finally {
      if (window.LocalProjects) projectLibrary = await window.LocalProjects.mount({ host: $("cadProjects"), app: "cad", capture: snapshotProject, name: (p) => p.name, rename: (p, n) => p.name = n, blank: () => ({ format: "dinnerplate-cad", version: 1, name: "Untitled model", bed: [220, 220], objects: [] }), restore: async (p) => {
        project = C.validate(p);
        project.bed ||= [220, 220];
        selection.clear();
        undo = [];
        redo = [];
        revision++;
        render();
        updateBed();
        fit();
        await saveLocal();
      }, preferCurrent: () => revision > 0, autosave: () => window.KitSettings?.get().autosave !== false, blocked: () => busy || !!animation?.active || mode === "paint" || contextMenu?.open || !!interaction?.dragging || !!vertexEditor?.dragging || !!faceEditor?.dragging || !!sculptEditor?.dragging || !!gizmo?.dragging, status });
    }
  })();
  window.DinnerLearning?.install({app:"cad",ready:workshopReady,start:()=>projectLibrary.import(DinnerLearning.model()),status});
  window.DinnerWorkshop?.register({app:"cad",ready:workshopReady,canImport:()=>!busy&&!animation?.active,importFiles:async files=>{for(const f of files)await imageTools.importFile(f)},status,publish:async()=>{if(busy)throw Error("Finish the current operation first.");requestDraw();renderer.render(scene,camera);const blob=await new Promise(r=>renderer.domElement.toBlob(r,"image/png"));if(!blob)throw Error("Could not capture the viewport.");return new File([blob],filename()+"-view.png",{type:"image/png"})}});
})();

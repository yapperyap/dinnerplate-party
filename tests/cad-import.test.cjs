// Run with Playwright installed (or PLAYWRIGHT_MODULE set) and the site served over HTTP.
// CAD_FIXTURES points to the pinned assimpjs and occt-import-js package directories (assimp/ and occt/).
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test, before, after } = require('node:test');
const vm = require('node:vm');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.CAD_URL || 'http://127.0.0.1:18765/3D-editor.html';
const fixtures = process.env.CAD_FIXTURES;
const asset = path => readFileSync(`${fixtures}/${path}`);
const obj = 'o Triangle\nv 0 0 0\nv 10 0 0\nv 0 20 0\nf 1 2 3\n';
const stl = 'solid T\n facet normal 0 0 1\n outer loop\n vertex 0 0 0\n vertex 10 0 0\n vertex 0 20 0\n endloop\n endfacet\nendsolid T\n';
const dae = `<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit name="millimeter" meter="0.001"/><up_axis>Y_UP</up_axis></asset>
<library_geometries><geometry id="triangle"><mesh>
<source id="positions"><float_array id="coords" count="9">0 0 0 10 0 0 0 20 0</float_array><technique_common><accessor source="#coords" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="vertices"><input semantic="POSITION" source="#positions"/></vertices><triangles count="1"><input semantic="VERTEX" source="#vertices" offset="0"/><p>0 1 2</p></triangles>
</mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="scene"><node id="object"><translate>30 0 0</translate><instance_geometry url="#triangle"/></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#scene"/></scene></COLLADA>`;
let browser;
before(async () => { browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); });
after(async () => { await browser?.close(); });
async function withEditor(fn) {
  const page = await browser.newPage({serviceWorkers: 'block'});
  const errors = [];
  const origin = new URL(url).origin;
  await page.route('**/*', route => {
    return new URL(route.request().url()).origin === origin ? route.continue() : route.abort();
  });
  page.on('pageerror', err => errors.push(err.message));
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('#cadStage canvas').waitFor({ timeout: 15000 });
    await fn(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}
async function select(page, ...files) {
  const picker = page.waitForEvent('filechooser', {timeout: 5000});
  await page.locator('#cadImport').click();
  await (await picker).setFiles(files.map(([name, data]) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) })));
}
async function savedProject(page) {
  const download = page.waitForEvent('download', {timeout: 5000});
  await page.locator('#cadSave').click();
  return JSON.parse(readFileSync(await (await download).path(), 'utf8'));
}
async function count(page, expected) {
  await page.waitForFunction(n => parseInt(document.querySelector('#cadObjectCount').textContent) === n, expected, {timeout: 15000});
}
function closeTo(actual, expected) {
  expected.forEach((number, i) => assert.ok(Math.abs(actual[i] - number) < 0.01, `expected ${expected}, got ${actual}`));
}
async function fbx(page) {
  const script = await page.evaluate(async () => (await fetch('cad-fbx.js')).text());
  const ctx = { TextEncoder };
  vm.runInNewContext(script, ctx);
  return new Uint8Array(ctx.CADFBX.fbx([[[0, 0, 0], [10, 0, 0], [0, 20, 0]]]));
}
test('the import picker advertises STL and all six requested extensions', () => withEditor(async page => {
  const accept = await page.locator('input[type=file][multiple]').getAttribute('accept');
  for (const extension of ['.stl','.fbx','.obj','.step','.stp','.3ds','.dae']) assert.ok(accept.split(',').includes(extension), `${extension} missing from ${accept}`);
}));
for (const [name, data, verify] of [
  ['triangle.OBJ', () => obj, o => closeTo(o.size, [10, 20, 0])],
  ['triangle.fbx', fbx, o => closeTo(o.size, [10, 20, 0])],
  ['translated.dae', () => dae, o => { closeTo(o.size, [10, 0, 20]); closeTo(o.pos, [35, 0, 10]); }],
  ['cube.3ds', () => asset('assimp/examples/testfiles/cube_with_materials.3ds'), o => assert.ok(o.polygons.length >= 12)],
  ['cube.step', () => asset('occt/test/testfiles/cube-units/cube-in.step'), o => closeTo(o.size, [1000,1000,1000])],
  ['cube.stp', () => asset('occt/test/testfiles/cube-10x10mm/Cube 10x10.stp'), o => closeTo(o.size, [10,10,10])],
  ['triangle.stl', () => stl, o => closeTo(o.size, [10,20,0])],
]) test(`imports editable geometry from ${name}`, () => withEditor(async page => {
  await select(page, [name, await data(page)]);
  await count(page, 1);
  const { objects: [object] } = await savedProject(page);
  assert.equal(object.name, name.split('.')[0]);
  assert.equal(object.kind, 'mesh');
  assert.ok(object.polygons.length > 0);
  verify(object);
}));
test('a mixed batch adds both files and undoes in one step', () => withEditor(async page => {
  await select(page, ['mesh.obj', obj], ['mesh.stl', stl]);
  await count(page, 2);
  await page.locator('#cadUndo').click();
  await count(page, 0);
}));
test('a malformed model reports its filename without adding a partial batch', () => withEditor(async page => {
  await select(page, ['mesh.obj', obj], ['broken.dae', 'not a model']);
  await page.locator('#cadStatus.error').filter({hasText: 'broken.dae'}).waitFor({timeout: 15000});
  await count(page, 0);
  await select(page, ['mesh.obj', obj]);
  await count(page, 1);
}));

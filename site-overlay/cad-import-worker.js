/* global assimpjs, occtimportjs */
'use strict';

const maxTriangles = 100000;
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const decoder = new TextDecoder();
let assimp, occt;

function multiply(a, b) {
  return a.map((_, i) => {
    const row = i - i % 4, col = i % 4;
    return a[row] * b[col] + a[row + 1] * b[col + 4] + a[row + 2] * b[col + 8] + a[row + 3] * b[col + 12];
  });
}

function convertMesh(vertices, faces, matrix, units, yUp, triangles) {
  const [a, b, c, d, e, f, g, h, i, j, k, l] = matrix;
  const mirrored = a * (f * k - g * j) - b * (e * k - g * i) + c * (e * j - f * i) < 0;
  for (const face of faces) {
    if (face.length !== 3) continue; // Skip points and lines.
    const triangle = [];
    for (const index of face) {
      if (!Number.isSafeInteger(index) || index < 0 || index * 3 + 2 >= vertices.length) throw Error('Invalid mesh index.');
      const x = vertices[index * 3], y = vertices[index * 3 + 1], z = vertices[index * 3 + 2];
      const xx = units * (a * x + b * y + c * z + d);
      const yy = units * (e * x + f * y + g * z + h);
      const zz = units * (i * x + j * y + k * z + l);
      const point = yUp ? [xx, -zz, yy] : [xx, yy, zz];
      if (point.some(n => !Number.isFinite(n) || Math.abs(n) > 100000)) throw Error('Model coordinates exceed the editor’s limits.');
      triangle.push(point);
    }
    if (triangles.length >= maxTriangles) throw Error('Import up to 100,000 triangles per model.');
    if (mirrored) [triangle[1], triangle[2]] = [triangle[2], triangle[1]];
    const [p, q, r] = triangle;
    const [u, v, w] = q.map((n, axis) => n - p[axis]);
    const [x, y, z] = r.map((n, axis) => n - p[axis]);
    if (v * z - w * y || w * x - u * z || u * y - v * x) triangles.push(triangle);
  }
}

function* indexedFaces(indices) {
  for (let n = 0; n + 2 < indices.length; n += 3) yield [indices[n], indices[n + 1], indices[n + 2]];
}

async function readStep(bytes, triangles) {
  if (!occt) {
    importScripts('vendor/occt-import-js.js');
    occt = await occtimportjs({ locateFile: name => new URL('vendor/' + name, self.location.href).href });
  }
  const result = occt.ReadStepFile(bytes, { linearUnit: 'millimeter' });
  if (!result.success) throw Error('Could not read the STEP model.');
  for (const mesh of result.meshes) {
    convertMesh(mesh.attributes.position.array, indexedFaces(mesh.index.array), identity, 1, false, triangles);
  }
}

async function readMesh(bytes, extension, triangles) {
  if (!assimp) {
    importScripts('vendor/assimpjs.js');
    assimp = await assimpjs({ locateFile: name => new URL('vendor/' + name, self.location.href).href });
  }
  const files = new assimp.FileList();
  let result, file, scene;
  try {
    // Only supply this model. References to sidecar files are never fetched.
    files.AddFile('model.' + extension, bytes);
    result = assimp.ConvertFileList(files, 'assjson');
    if (!result.IsSuccess() || !result.FileCount()) throw Error('Could not read the ' + extension.toUpperCase() + ' model.');
    file = result.GetFile(0);
    scene = JSON.parse(decoder.decode(file.GetContent()));
  } finally {
    file?.delete();
    result?.delete();
    files.delete();
  }
  const pending = [[scene.rootnode, identity]];
  while (pending.length) {
    const [node, parent] = pending.pop();
    const transform = multiply(parent, node.transformation || identity);
    for (const index of node.meshes || []) {
      const mesh = scene.meshes[index];
      // Assimp normalizes DAE to meters and Y-up, and 3DS to Y-up.
      convertMesh(mesh.vertices, mesh.faces, transform, extension === 'dae' ? 1000 : 1,
        extension === 'dae' || extension === '3ds', triangles);
    }
    for (const child of node.children || []) pending.push([child, transform]);
  }
}

self.onmessage = async ({ data: { buffer, extension } }) => {
  try {
    const triangles = [], bytes = new Uint8Array(buffer);
    if (extension === 'step' || extension === 'stp') await readStep(bytes, triangles);
    else await readMesh(bytes, extension, triangles);
    if (!triangles.length) throw Error('No non-degenerate triangle geometry was found.');
    const packed = Float64Array.from(triangles.flat(2));
    self.postMessage({ points: packed }, [packed.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message || 'Could not decode the model.' });
  }
};

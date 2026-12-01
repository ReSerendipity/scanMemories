import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, SRGBColorSpace, Texture } from 'three';
import { importPointAsset, parseProject, PointAssetImportError, readPhoto, serializeProject } from '../src/project-io.ts';
import { createPreset } from '../src/presets.ts';
import { PARAMETER_LIMITS, type ParticleData } from '../src/types.ts';

const custom: ParticleData = {
  name: '小模型 <script>不会执行</script>', count: 2,
  positions: new Float32Array([-1.75, 0, -0, 1.75, 3.5, 0.123456789]),
  colors: new Float32Array([0.1, 0.2, 1, 0, 0.4, 0.5]),
  regions: new Float32Array([11, 11]), seeds: new Float32Array([0, 0.987654321]),
};
const builtinDocument = () => JSON.parse(serializeProject(createPreset('lamp')));
const customDocument = () => JSON.parse(serializeProject(createPreset('custom'), custom));
const rejectDocument = (mutate: (document: any) => void, make = builtinDocument) => {
  const document = make(); mutate(document);
  assert.throws(() => parseProject(JSON.stringify(document)), /[\u4e00-\u9fff]/);
};
function plyFile(rows = ['0 2 0 255 0 0', '2 4 0 0 128 0', '0 2 2 0 0 255']): File {
  return new File([`ply\nformat ascii 1.0\nelement vertex ${rows.length}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n${rows.join('\n')}\n`], 'points.ply');
}
function glbFile(document: Record<string, unknown>, binary?: Uint8Array): File {
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4, binLength = binary ? Math.ceil(binary.length / 4) * 4 : 0;
  const bytes = new Uint8Array(20 + jsonLength + (binary ? 8 + binLength : 0)), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, bytes.length, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, 20 + jsonLength); bytes.set(json, 20);
  if (binary) { view.setUint32(20 + jsonLength, binLength, true); view.setUint32(24 + jsonLength, 0x004e4942, true); bytes.set(binary, 28 + jsonLength); }
  return new File([bytes], 'model.glb');
}
function triangleGlb(): File {
  const values = new Float32Array([0, 2, 0, 2, 2, 0, 0, 4, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
  return glbFile({
    asset: { version: '2.0' }, buffers: [{ byteLength: values.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 2, 0], max: [2, 4, 0] }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.5, 1, 1, 1] } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 0 }] }],
    nodes: [{ mesh: 0, translation: [3, 0, 1] }], scenes: [{ nodes: [0] }], scene: 0,
  }, new Uint8Array(values.buffer));
}
function assertNormalized(asset: ParticleData): void {
  const axes = [0, 1, 2].map(axis => Array.from({ length: asset.count }, (_, i) => asset.positions[i * 3 + axis]));
  const minimum = axes.map(axis => Math.min(...axis)), maximum = axes.map(axis => Math.max(...axis));
  assert.equal(minimum[1], 0);
  assert.ok(Math.abs(minimum[0] + maximum[0]) < 1e-5);
  assert.ok(Math.abs(minimum[2] + maximum[2]) < 1e-5);
  assert.ok(Math.abs(Math.max(...maximum.map((max, i) => max - minimum[i])) - 3.5) < 1e-5);
  for (const array of [asset.positions, asset.colors, asset.regions, asset.seeds]) assert.ok(array.every(Number.isFinite));
  assert.ok(asset.regions.every(value => value === 11));
}

test('builtin presets round-trip without assets, preserving user text as inert strings', () => {
  for (const scene of ['lamp', 'botanical'] as const) {
    const project = createPreset(scene);
    project.title = '<img src=x onerror=alert(1)>';
    project.caption = '<script>alert(1)</script>\n中文 & "quoted"';
    const serialized = serializeProject(project, custom);
    assert.equal(Object.hasOwn(JSON.parse(serialized), 'asset'), false);
    assert.deepEqual(parseProject(serialized), { project });
  }
});

test('custom typed arrays round-trip exactly, including offset views and negative zero', () => {
  const backing = new Float32Array([99, ...custom.positions, 88]);
  const asset = { ...custom, positions: backing.subarray(1, 7) };
  const restored = parseProject(serializeProject(createPreset('custom'), asset)).asset!;
  assert.equal(restored.name, custom.name); assert.equal(restored.count, custom.count);
  for (const key of ['positions', 'colors', 'regions', 'seeds'] as const) {
    assert.ok(restored[key] instanceof Float32Array);
    assert.deepEqual(new Uint8Array(restored[key].buffer), new Uint8Array(asset[key].buffer, asset[key].byteOffset, asset[key].byteLength));
  }
});

test('rejects schema, versions, missing fields and unexpected fields', () => {
  rejectDocument(d => { d.schema = 'other'; });
  rejectDocument(d => { d.version = 2; });
  rejectDocument(d => { d.project.version = 2; });
  rejectDocument(d => { d.extra = 'ignored?'; });
  rejectDocument(d => { d.project.script = '<script>'; });
  rejectDocument(d => { d.project.settings.injected = true; });
  rejectDocument(d => { delete d.project.caption; });
  rejectDocument(d => { d.asset = null; });
  rejectDocument(d => { d.project = []; });
  rejectDocument(d => { d.asset.encoding = 'float64'; }, customDocument);
  rejectDocument(d => { d.asset.unexpected = true; }, customDocument);
  rejectDocument(d => { delete d.asset; }, customDocument);
  assert.throws(() => serializeProject(createPreset('custom')), /缺少/);
  assert.throws(() => parseProject('{"schema":'), /JSON/);
  assert.throws(() => parseProject('NaN'), /JSON/);
});

test('rejects prototype poisoning and object accessors without executing them', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const source = serializeProject(createPreset('lamp')).replace('"settings":{', `"settings":{"${key}":{},`);
    assert.throws(() => parseProject(source), /危险/);
  }
  assert.equal(({} as any).polluted, undefined);
  const project = createPreset('lamp');
  let invoked = false;
  Object.defineProperty(project, 'title', { get() { invoked = true; return 'unsafe'; } });
  assert.throws(() => serializeProject(project), /危险/); assert.equal(invoked, false);
  const poisoned = Object.assign(Object.create({ polluted: true }), createPreset('lamp'));
  assert.throws(() => serializeProject(poisoned), /无效/);
  const functionProject = createPreset('lamp');
  (functionProject as any).caption = () => '<script>';
  assert.throws(() => serializeProject(functionProject), /无效/);
});

test('validates all numeric settings, enums, colors, text limits and timeline', () => {
  for (const [key, [min, max]] of Object.entries(PARAMETER_LIMITS)) {
    for (const value of [null, `${min}`, min - 0.01, max + 0.01]) rejectDocument(d => { d.project.settings[key] = value; });
    for (const value of [NaN, Infinity, -Infinity]) {
      const project = createPreset('lamp'); (project.settings as any)[key] = value;
      assert.throws(() => serializeProject(project), /无效/);
    }
  }
  for (const [key, value] of [['quality', 'ultra'], ['motion', 'explode'], ['background', 'red'], ['background', '#123'], ['background', '#123456;url(x)']]) rejectDocument(d => { d.project.settings[key] = value; });
  rejectDocument(d => { d.project.scene = 'remote'; });
  rejectDocument(d => { d.project.duration = 1e99; });
  rejectDocument(d => { d.project.duration = 18; });
  rejectDocument(d => { d.project.settings.revealEnd = d.project.settings.disperseStart; });
  rejectDocument(d => { d.project.settings.disperseStart = d.project.settings.photoStart; });
  rejectDocument(d => { d.project.title = 'x'.repeat(121); });
  rejectDocument(d => { d.project.caption = 'x'.repeat(2001); });
  rejectDocument(d => { d.project.dateLabel = 'x'.repeat(81); });
  rejectDocument(d => { d.project.caption = { html: 'bad' }; });
  const overflow = serializeProject(createPreset('lamp')).replace('"exposure":1.05', '"exposure":1e999');
  assert.throws(() => parseProject(overflow), /无效/);
});

test('requires exact point counts, encoding and finite typed data', () => {
  for (const count of [0, -1, 1.5, 1_300_001, '2', 3]) rejectDocument(d => { d.asset.count = count; }, customDocument);
  for (const key of ['positions', 'colors', 'regions', 'seeds'] as const) {
    rejectDocument(d => { d.asset[key] = d.asset[key].slice(4); }, customDocument);
    rejectDocument(d => { d.asset[key] += 'AAAA'; }, customDocument);
    rejectDocument(d => { d.asset[key] = [1, 2, 3]; }, customDocument);
    for (const value of [NaN, Infinity, -Infinity]) {
      const array = new Float32Array(custom[key]); array[0] = value;
      rejectDocument(d => { d.asset[key] = Buffer.from(array.buffer).toString('base64'); }, customDocument);
      assert.throws(() => serializeProject(createPreset('custom'), { ...custom, [key]: array }), /非有限/);
    }
  }
  rejectDocument(d => { d.asset.colors = '!!!!'; }, customDocument);
  rejectDocument(d => { d.asset.positions = d.asset.positions.replace(/.$/, '!'); }, customDocument);
  for (const [key, value] of [['regions', 12], ['colors', -0.1], ['seeds', 2]] as const) {
    const array = new Float32Array(custom[key]); array[0] = value;
    assert.throws(() => serializeProject(createPreset('custom'), { ...custom, [key]: array }), /无效/);
  }
  assert.throws(() => serializeProject(createPreset('custom'), { ...custom, positions: new Float64Array(6) as any }), /类型/);
});

test('refuses oversized JSON before parsing', () => {
  assert.throws(() => parseProject(' '.repeat(128 * 1024 * 1024 + 1)), /128 MiB/);
});

test('photo project fields accept raster data only, rejecting active content and oversized dimensions', () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4n8AAAAASUVORK5CYII=';
  const project = createPreset('lamp'); project.photoDataUrl = `data:image/png;base64,${png}`;
  assert.equal(parseProject(serializeProject(project)).project.photoDataUrl, project.photoDataUrl);
  for (const value of ['https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', 'data:image/png;base64,PHN2Zz4=', `data:image/jpeg;base64,${png}`]) rejectDocument(d => { d.project.photoDataUrl = value; });
  const huge = Buffer.from(png, 'base64'); huge.writeUInt32BE(20000, 16);
  rejectDocument(d => { d.project.photoDataUrl = `data:image/png;base64,${huge.toString('base64')}`; });
});

test('ASCII PLY imports deterministically with exact linear colors and normalization', async () => {
  const data = await importPointAsset(plyFile(), 50);
  assert.equal(data.count, 3); assertNormalized(data);
  const expectedGreen = new Color().setRGB(0, 128 / 255, 0, SRGBColorSpace).g;
  assert.deepEqual(Array.from(data.colors.slice(0, 3)), [1, 0, 0]);
  assert.ok(Math.abs(data.colors[4] - expectedGreen) < 1e-7);
  assert.deepEqual(await importPointAsset(plyFile(), 50), data);
  const limited = await importPointAsset(plyFile(), 2);
  assert.equal(limited.count, 2); assertNormalized(limited);
  assert.equal((await importPointAsset(plyFile(), 5_000_000)).count, 3);
});

test('binary little/big-endian PLY imports with neutral fallback', async () => {
  for (const little of [true, false]) {
    const header = new TextEncoder().encode(`ply\nformat binary_${little ? 'little' : 'big'}_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n`);
    const bytes = new Uint8Array(header.length + 24); bytes.set(header);
    const view = new DataView(bytes.buffer);
    [0, 2, 0, 2, 4, 2].forEach((value, i) => view.setFloat32(header.length + i * 4, value, little));
    const data = await importPointAsset(new File([bytes], 'binary.ply'), 5);
    assert.equal(data.count, 2); assertNormalized(data);
    assert.ok(data.colors.every(value => value > 0.1 && value < 1));
    await assert.rejects(importPointAsset(new File([bytes.slice(0, -1)], 'truncated.ply'), 10), /截断/);
  }
});

test('rejects corrupt PLY headers, nonfinite data, truncated rows, indexes and unsupported file types', async () => {
  const source = await plyFile().text();
  for (const corrupt of [source.replace('ply\n', 'notply\n'), source.replace('1.0', '2.0'), source.replace('end_header', 'no_header'), source.replace('0 2 0 255', 'NaN 2 0 255'), source.replace('0 2 0 255', 'Infinity 2 0 255'), source.replace('0 2 0 255', '1e999 2 0 255'), source.slice(0, source.lastIndexOf('0 2 2')), `${source}999`, source.replace('property float x', 'property float __proto__')]) {
    await assert.rejects(importPointAsset(new File([corrupt], 'bad.ply'), 10), /[\u4e00-\u9fff]/);
  }
  const face = source.replace('end_header', 'element face 1\nproperty list uchar int vertex_indices\nend_header') + '3 0 1 99\n';
  await assert.rejects(importPointAsset(new File([face], 'bad.ply'), 10), /索引/);
  for (const name of ['model.gltf', 'model.obj', 'model.ply.exe', 'model.svg']) await assert.rejects(importPointAsset(new File([source], name), 10), /PLY 或 GLB/);
  for (const target of [NaN, Infinity, -1, 0]) await assert.rejects(importPointAsset(plyFile(), target), /点数/);
});

test('model import validates type, size and header with stable error codes', async () => {
  const cases: Array<[File, PointAssetImportError['code'], RegExp]> = [
    [new File(['ply\n'], 'model.obj'), 'UNSUPPORTED_TYPE', /PLY 或 GLB/],
    [new File([], 'empty.glb'), 'EMPTY_FILE', /为空/],
    [new File([new Uint8Array(128 * 1024 * 1024 + 1)], 'large.ply'), 'TOO_LARGE', /128 MiB/],
    [new File(['not a model'], 'bad.glb'), 'INVALID_HEADER', /GLB 文件头/],
    [new File(['not a model'], 'bad.ply'), 'INVALID_HEADER', /PLY 文件头/],
  ];
  for (const [file, code, message] of cases) {
    await assert.rejects(importPointAsset(file, 10), error => {
      assert.ok(error instanceof PointAssetImportError);
      assert.equal(error.code, code);
      assert.match(error.message, message);
      return true;
    });
  }
  const truncated = new Uint8Array(await triangleGlb().arrayBuffer()).slice(0, -1);
  await assert.rejects(importPointAsset(new File([truncated], 'truncated.glb'), 10), error => {
    assert.ok(error instanceof PointAssetImportError);
    assert.equal(error.code, 'CORRUPT_DATA');
    return true;
  });
});

test('GLB rejects accessor and sparse boundary violations before loader allocation', async () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const indices = new Uint8Array([0, 1, 2]);
  const binary = new Uint8Array(48);
  binary.set(new Uint8Array(positions.buffer), 0);
  binary.set(indices, 36);
  const base = {
    asset: { version: '2.0' }, buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 3 }, { buffer: 0, byteOffset: 40, byteLength: 8 }],
  };
  const accessor = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' };
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ ...base, accessors: [{ ...accessor, byteOffset: 1 }] }, /偏移未对齐/],
    [{ ...base, accessors: [{ ...accessor, count: 4 }] }, /超出缓冲视图/],
    [{ ...base, accessors: [{ ...accessor, normalized: true }] }, /不能归一化/],
    [{ ...base, bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36, byteStride: 8 }], accessors: [accessor] }, /步长无效/],
    [{ ...base, accessors: [{ ...accessor, sparse: { count: 0, indices: { bufferView: 1, componentType: 5121 }, values: { bufferView: 0 } } }] }, /sparse 数量/],
    [{ ...base, accessors: [{ ...accessor, sparse: { count: 3, indices: { bufferView: 1, componentType: 5126 }, values: { bufferView: 0 } } }] }, /sparse 索引类型/],
    [{ ...base, accessors: [{ ...accessor, sparse: { count: 3, indices: { bufferView: 1, componentType: 5121 }, values: { bufferView: 2 } } }] }, /sparse 值超出/],
  ];
  for (const [document, message] of cases) await assert.rejects(importPointAsset(glbFile(document, binary), 10), message);
  for (const order of [[0, 2, 1], [0, 1, 3]]) {
    const invalid = binary.slice(); invalid.set(order, 36);
    await assert.rejects(importPointAsset(glbFile({
      ...base, accessors: [{ ...accessor, sparse: { count: 3, indices: { bufferView: 1, componentType: 5121 }, values: { bufferView: 0 } } }],
    }, invalid), 10), /越界或未严格递增/);
  }
  const interleaved = new Uint8Array(48);
  const interleavedView = new DataView(interleaved.buffer);
  [0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0].forEach((value, i) => interleavedView.setFloat32(i * 4, value, true));
  const validInterleaved = glbFile({
    asset: { version: '2.0' }, buffers: [{ byteLength: 48 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 48, byteStride: 16 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    materials: [{}], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0,
  }, interleaved);
  assert.equal((await importPointAsset(validInterleaved, 16)).count, 16);
  const sparse = new Uint8Array(48);
  sparse.set(new Uint8Array(positions.buffer), 12);
  sparse.set(indices, 0);
  const valid = glbFile({
    asset: { version: '2.0' }, buffers: [{ byteLength: sparse.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 3 }, { buffer: 0, byteOffset: 12, byteLength: 36 }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0], sparse: { count: 3, indices: { bufferView: 0, componentType: 5121 }, values: { bufferView: 1 } } }],
    materials: [{}], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0,
  }, sparse);
  const asset = await importPointAsset(valid, 16);
  assert.equal(asset.count, 16); assertNormalized(asset);
});

test('GLB closes decoded images when parsing fails after texture loading', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4n8AAAAASUVORK5CYII=', 'base64');
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const binary = new Uint8Array(36 + png.length);
  binary.set(new Uint8Array(positions.buffer), 0); binary.set(png, 36);
  const file = glbFile({
    asset: { version: '2.0' }, buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: png.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    images: [{ bufferView: 1, mimeType: 'image/png' }], textures: [{ source: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0, mode: 999 }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0,
  }, binary);
  const originalFetch = globalThis.fetch, originalCreate = globalThis.createImageBitmap, originalSelf = globalThis.self;
  const originalDispose = Texture.prototype.dispose;
  let closed = 0, disposed = 0;
  const image = { width: 1, height: 1, close: () => { closed++; } };
  try {
    globalThis.self = globalThis;
    globalThis.fetch = async () => new Response(new Blob([png], { type: 'image/png' }));
    globalThis.createImageBitmap = async () => image as unknown as ImageBitmap;
    Texture.prototype.dispose = function () { disposed++; return originalDispose.call(this); };
    await assert.rejects(importPointAsset(file, 10), /[\u4e00-\u9fff]/);
    assert.equal(closed, 1);
    assert.ok(disposed >= 1);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.createImageBitmap = originalCreate;
    globalThis.self = originalSelf;
    Texture.prototype.dispose = originalDispose;
  }
});

test('GLB bounds overlapping buffer-view copies before loader allocation', async () => {
  const binary = new Uint8Array(1024 * 1024);
  const file = glbFile({
    asset: { version: '2.0' }, buffers: [{ byteLength: binary.byteLength }],
    bufferViews: Array.from({ length: 129 }, () => ({ buffer: 0, byteOffset: 0, byteLength: binary.byteLength })),
  }, binary);
  await assert.rejects(importPointAsset(file, 16), /缓冲视图总尺寸过大/);
});

test('GLB samples actual triangle surfaces and linear vertex/material color deterministically', async () => {
  const first = await importPointAsset(triangleGlb(), 64), second = await importPointAsset(triangleGlb(), 64);
  assert.equal(first.count, 64); assertNormalized(first); assert.deepEqual(first, second);
  for (let i = 0; i < first.count; i++) {
    assert.ok(first.colors[i * 3] > 0 && first.colors[i * 3] < 0.5);
    assert.ok(Math.abs(first.colors[i * 3] * 2 + first.colors[i * 3 + 1] + first.colors[i * 3 + 2] - 1) < 1e-6);
    assert.equal(first.positions[i * 3 + 2], 0);
  }
});

test('GLB rejects external URIs anywhere before any request, unsupported extensions and corrupt headers', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => { requests++; throw new Error('network called'); }) as typeof fetch;
  try {
    for (const uri of ['https://example.com/a.bin', 'http://127.0.0.1/private', '//host/asset', 'texture.png', '../file.bin', 'file:///c:/secret', 'javascript:alert(1)', ' data:abc', 'data:\ntext/plain,x']) {
      for (const extra of [{ buffers: [{ uri, byteLength: 12 }] }, { images: [{ uri }] }, { extras: { deeply: { uri } } }]) {
        await assert.rejects(importPointAsset(glbFile({ asset: { version: '2.0' }, ...extra }), 10), /禁止外部/);
      }
    }
    for (const extra of [{ extensionsUsed: ['UNTRUSTED_download'] }, { extensionsRequired: ['KHR_draco_mesh_compression'] }, { meshes: [{ extensions: { ATTACK: {} } }] }]) {
      await assert.rejects(importPointAsset(glbFile({ asset: { version: '2.0' }, ...extra }), 10), /扩展/);
    }
    assert.equal(requests, 0);
  } finally { globalThis.fetch = originalFetch; }
  const bytes = new Uint8Array(await triangleGlb().arrayBuffer());
  for (const offset of [0, 4, 8, 12, 16]) {
    const corrupted = bytes.slice(); corrupted[offset] ^= 1;
    await assert.rejects(importPointAsset(new File([corrupted], 'bad.glb'), 10), /[\u4e00-\u9fff]/);
  }
  await assert.rejects(importPointAsset(glbFile({ asset: { version: '1.0' } }), 10), /版本/);
});

test('GLB rejects cyclic graphs, oversized accessors, bad embedded resources and unsafe image headers', async () => {
  for (const extra of [
    { nodes: [{ children: [0] }] },
    { nodes: [{ children: [1] }, { children: [0] }] },
    { nodes: [{ children: [2] }] },
    { accessors: [{ componentType: 5126, type: 'MAT4', count: 10_000_000 }] },
    { buffers: [{ uri: 'data:application/octet-stream;base64,AAAA', byteLength: 4 }] },
    { buffers: [{ uri: 'data:text/html;base64,PHN2Zz4=', byteLength: 5 }] },
    { buffers: [{ byteLength: 8 }] },
    { images: [{ uri: 'data:image/png;base64,PHN2Zz4=' }] },
    { images: [{ uri: 'data:image/svg+xml;base64,PHN2Zz4=' }] },
    { images: [{ bufferView: 99, mimeType: 'image/png' }] },
  ]) await assert.rejects(importPointAsset(glbFile({ asset: { version: '2.0' }, ...extra }), 10), /[\u4e00-\u9fff]/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4n8AAAAASUVORK5CYII=', 'base64');
  png.writeUInt32BE(20000, 16);
  await assert.rejects(importPointAsset(glbFile({ asset: { version: '2.0' }, images: [{ uri: `data:image/png;base64,${png.toString('base64')}` }] }), 10), /尺寸过大/);
});

test('GLB sampling is capped at 1,300,000 points', async () => {
  const asset = await importPointAsset(triangleGlb(), 1_300_100);
  assert.equal(asset.count, 1_300_000);
  assert.equal(asset.positions.length, 3_900_000);
  assert.equal(asset.colors.length, 3_900_000);
  assert.ok(asset.positions.every(Number.isFinite));
  const restored = parseProject(serializeProject(createPreset('custom'), asset)).asset!;
  for (const key of ['positions', 'colors', 'regions', 'seeds'] as const) {
    assert.equal(Buffer.compare(Buffer.from(asset[key].buffer), Buffer.from(restored[key].buffer)), 0);
  }
});

test('readPhoto refuses SVG, MIME mismatches, corrupt headers and large images before DOM decoding', async () => {
  await assert.rejects(readPhoto(new File(['<svg/>'], 'image.svg', { type: 'image/svg+xml' })), /只支持/);
  await assert.rejects(readPhoto(new File(['<svg/>'], 'image.png', { type: 'image/png' })), /只支持/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4n8AAAAASUVORK5CYII=', 'base64');
  await assert.rejects(readPhoto(new File([png], 'image.jpg', { type: 'image/jpeg' })), /不匹配/);
  await assert.rejects(readPhoto(new File([png], 'image.png', { type: 'image/svg+xml' })), /不匹配/);
  const huge = Buffer.from(png); huge.writeUInt32BE(20000, 16);
  await assert.rejects(readPhoto(new File([huge], 'image.png')), /尺寸过大/);
  await assert.rejects(readPhoto(new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'image.png')), /20 MiB/);
});

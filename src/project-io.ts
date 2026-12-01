import {
  Color, LoadingManager, Mesh, Points, SRGBColorSpace, Vector2, Vector3,
  type BufferGeometry, type Material, type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { PARAMETER_LIMITS, type ParticleData, type ProjectRecord, type SceneSettings } from './types.ts';

const MAX_BYTES = 128 * 1024 * 1024;
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const MAX_POINTS = 1_300_000;
const SCHEMA = 'scan-memories';
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const neutral = new Color('#c8ced3');

export type PointAssetImportErrorCode =
  | 'UNSUPPORTED_TYPE' | 'EMPTY_FILE' | 'TOO_LARGE' | 'INVALID_TARGET'
  | 'INVALID_HEADER' | 'CORRUPT_DATA' | 'UNSUPPORTED_FEATURE';

export class PointAssetImportError extends Error {
  constructor(readonly code: PointAssetImportErrorCode, message: string) {
    super(message);
    this.name = 'PointAssetImportError';
  }
}

function fail(message: string): never { throw new Error(message); }
function check(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}
function record(value: unknown, keys?: readonly string[]): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), '项目对象无效');
  const proto = Object.getPrototypeOf(value);
  check(proto === Object.prototype || proto === null, '项目对象无效');
  const entries = Object.getOwnPropertyDescriptors(value);
  check(Object.getOwnPropertySymbols(value).length === 0, '项目字段无效');
  for (const key of Object.keys(entries)) {
    check(!forbidden.has(key) && (!keys || keys.includes(key)) && 'value' in entries[key], '项目含未知或危险字段');
  }
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number, label: string): string {
  check(typeof value === 'string' && value.length <= max, `${label}过长或无效`);
  return value;
}
function number(value: unknown, min: number, max: number, label: string): number {
  check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max, `${label}超出范围或无效`);
  return value;
}
function enumValue<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  check(typeof value === 'string' && allowed.includes(value as T), `${label}无效`);
  return value as T;
}
function safeJson(source: string): unknown {
  return JSON.parse(source, (key, value: unknown) => {
    check(!forbidden.has(key), '文件含危险字段');
    return value;
  });
}
function withinUtf8Budget(source: string): boolean {
  if (source.length > MAX_BYTES) return false;
  let size = 0;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (code < 128) size++;
    else if (code < 2048) size += 2;
    else if (code >= 0xd800 && code <= 0xdbff && source.charCodeAt(i + 1) >= 0xdc00 && source.charCodeAt(i + 1) <= 0xdfff) { size += 4; i++; }
    else size += 3;
    if (size > MAX_BYTES) return false;
  }
  return true;
}
function decode64(value: unknown, expected?: number, budget = MAX_BYTES): Uint8Array<ArrayBuffer> {
  check(typeof value === 'string' && value.length > 0 && value.length % 4 === 0, '点数据或图片编码无效');
  check(value.length <= Math.ceil(budget / 3) * 4 && /^[A-Za-z0-9+/]*={0,2}$/.test(value), '点数据或图片编码无效');
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const length = value.length / 4 * 3 - padding;
  check(length <= budget && (expected === undefined || length === expected), '点数据字节数不匹配');
  if (padding) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    check((alphabet.indexOf(value[value.length - padding - 1]) & (padding === 2 ? 15 : 3)) === 0, '数据编码无效');
  }
  const binary = atob(value);
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function encode64(bytes: Uint8Array): string {
  const pieces: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) pieces.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  return btoa(pieces.join(''));
}

function photoHeader(bytes: Uint8Array): { mime: string; width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  let mime = '', width = 0, height = 0;
  if (bytes.length >= 33 && ascii(1, 3) === 'PNG' && bytes[0] === 137 && view.getUint32(4) === 0x0d0a1a0a) {
    check(view.getUint32(8) === 13 && ascii(12, 4) === 'IHDR', 'PNG 文件头损坏');
    mime = 'image/png'; width = view.getUint32(16); height = view.getUint32(20);
  } else if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    mime = 'image/jpeg';
    for (let offset = 2; offset + 3 < bytes.length;) {
      check(bytes[offset++] === 0xff, 'JPEG 文件头损坏');
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      check(offset + 2 <= bytes.length, 'JPEG 文件头损坏');
      const length = view.getUint16(offset);
      check(length >= 2 && offset + length <= bytes.length, 'JPEG 文件头损坏');
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        check(length >= 8, 'JPEG 文件头损坏');
        height = view.getUint16(offset + 3); width = view.getUint16(offset + 5); break;
      }
      offset += length;
    }
  } else if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    check(view.getUint32(4, true) + 8 === bytes.length, 'WebP 文件头损坏');
    mime = 'image/webp';
    const kind = ascii(12, 4), chunkLength = view.getUint32(16, true);
    check(chunkLength + 20 <= bytes.length, 'WebP 文件头损坏');
    if (kind === 'VP8X' && chunkLength >= 10) {
      width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
      height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
    } else if (kind === 'VP8 ' && chunkLength >= 10 && ascii(23, 3) === '\x9d\x01\x2a') {
      width = view.getUint16(26, true) & 0x3fff; height = view.getUint16(28, true) & 0x3fff;
    } else if (kind === 'VP8L' && chunkLength >= 5 && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1;
    }
  }
  check(mime && width > 0 && height > 0, '只支持有效的 JPEG、PNG、WebP 图片');
  check(width <= 16384 && height <= 16384 && width * height <= 40_000_000, '图片尺寸过大');
  if (mime === 'image/png') {
    const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
    check(depths[bytes[25]]?.includes(bytes[24]) && bytes[26] === 0 && bytes[27] === 0 && bytes[28] <= 1, 'PNG 文件头损坏');
    let crc = 0xffffffff;
    for (let i = 12; i < 29; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    check(((crc ^ 0xffffffff) >>> 0) === view.getUint32(29), 'PNG 文件头校验失败');
    let offset = 8, hasData = false, hasEnd = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset), kind = ascii(offset + 4, 4);
      check(length <= bytes.length - offset - 12, 'PNG 数据截断');
      if (kind === 'IDAT') hasData = true;
      offset += length + 12;
      if (kind === 'IEND') { check(length === 0, 'PNG 文件尾损坏'); hasEnd = true; break; }
    }
    check(hasData && hasEnd && offset === bytes.length, 'PNG 数据不完整');
  }
  return { mime, width, height };
}
function photoUrl(value: unknown): string | null {
  if (value === null) return null;
  check(typeof value === 'string', '照片数据无效');
  const comma = value.indexOf(',');
  const mime = enumValue(value.slice(0, comma), ['data:image/jpeg;base64', 'data:image/png;base64', 'data:image/webp;base64'], '照片格式');
  const header = photoHeader(decode64(value.slice(comma + 1), undefined, MAX_PHOTO_BYTES));
  check(mime === `data:${header.mime};base64` && Math.max(header.width, header.height) <= 1600, '照片格式或尺寸无效');
  return value;
}
function validateProject(input: unknown): ProjectRecord {
  const p = record(input, ['version', 'title', 'scene', 'duration', 'settings', 'caption', 'dateLabel', 'photoDataUrl']);
  check(p.version === 1, '不支持的项目版本');
  const s = record(p.settings, [...Object.keys(PARAMETER_LIMITS), 'background', 'quality', 'motion']);
  const numeric = {} as Pick<SceneSettings, keyof typeof PARAMETER_LIMITS>;
  for (const key of Object.keys(PARAMETER_LIMITS) as (keyof typeof PARAMETER_LIMITS)[]) {
    numeric[key] = number(s[key], PARAMETER_LIMITS[key][0], PARAMETER_LIMITS[key][1], key);
  }
  const duration = number(p.duration, 10, 120, '时长');
  check(numeric.revealEnd < numeric.disperseStart && numeric.disperseStart < numeric.photoStart && numeric.photoStart < duration, '时间顺序应为显现、散开、照片、结束');
  check(typeof s.background === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.background), '背景颜色无效');
  return {
    version: 1,
    title: text(p.title, 120, '标题'),
    scene: enumValue(p.scene, ['lamp', 'botanical', 'custom'], '场景'),
    duration,
    settings: {
      pointSize: numeric.pointSize, intensity: numeric.intensity, turbulence: numeric.turbulence,
      flowStrength: numeric.flowStrength, speed: numeric.speed, revealEnd: numeric.revealEnd,
      disperseStart: numeric.disperseStart, photoStart: numeric.photoStart, cameraOrbit: numeric.cameraOrbit,
      exposure: numeric.exposure, background: s.background,
      quality: enumValue(s.quality, ['standard', 'high'], '画质'), motion: enumValue(s.motion, ['vortex', 'wind'], '运动方式'),
    },
    caption: text(p.caption, 2000, '文案'), dateLabel: text(p.dateLabel, 80, '日期'), photoDataUrl: photoUrl(p.photoDataUrl),
  };
}
function validateAsset(input: unknown): ParticleData {
  const a = record(input, ['name', 'count', 'positions', 'colors', 'regions', 'seeds']);
  const count = number(a.count, 1, MAX_POINTS, '点数');
  check(Number.isInteger(count), '点数必须为整数');
  for (const key of ['positions', 'colors', 'regions', 'seeds'] as const) {
    const array = a[key];
    check(array instanceof Float32Array && array.length === count * (key === 'positions' || key === 'colors' ? 3 : 1), '点数组长度或类型无效');
    for (const value of array) {
      check(Number.isFinite(value), '点数据含非有限数值');
      if (key === 'regions') check(value === 11, '自定义点区域无效');
      if (key === 'colors' || key === 'seeds') check(value >= 0 && value <= 1, '点颜色或随机种子无效');
    }
  }
  return { name: text(a.name, 255, '素材名称'), count, positions: a.positions as Float32Array, colors: a.colors as Float32Array, regions: a.regions as Float32Array, seeds: a.seeds as Float32Array };
}
function pack(array: Float32Array): string {
  const bytes = new Uint8Array(array.length * 4), view = new DataView(bytes.buffer);
  for (let i = 0; i < array.length; i++) view.setFloat32(i * 4, array[i], true);
  return encode64(bytes);
}
function unpack(value: unknown, length: number): Float32Array {
  const bytes = decode64(value, length * 4), view = new DataView(bytes.buffer);
  const array = new Float32Array(length);
  for (let i = 0; i < length; i++) array[i] = view.getFloat32(i * 4, true);
  return array;
}
export function serializeProject(project: ProjectRecord, asset?: ParticleData): string {
  const validated = validateProject(project);
  let embedded;
  if (validated.scene === 'custom') {
    check(asset !== undefined, '自定义场景缺少点数据');
    const a = validateAsset(asset);
    embedded = { encoding: 'float32-le', name: a.name, count: a.count, positions: pack(a.positions), colors: pack(a.colors), regions: pack(a.regions), seeds: pack(a.seeds) };
  }
  const result = JSON.stringify({ schema: SCHEMA, version: 1, project: validated, ...(embedded ? { asset: embedded } : {}) });
  check(withinUtf8Budget(result), '项目超过 128 MiB');
  return result;
}
export function parseProject(source: string): { project: ProjectRecord; asset?: ParticleData } {
  check(typeof source === 'string' && withinUtf8Budget(source), '项目超过 128 MiB 或格式无效');
  let input: unknown;
  try { input = safeJson(source); } catch { fail('项目 JSON 无效或含危险字段'); }
  const root = record(input, ['schema', 'version', 'project', 'asset']);
  check(root.schema === SCHEMA, '项目格式标识无效');
  check(root.version === 1, '不支持的项目版本');
  const project = validateProject(root.project);
  if (project.scene !== 'custom') {
    check(!Object.hasOwn(root, 'asset'), '内置场景不能包含点数据');
    return { project };
  }
  const a = record(root.asset, ['encoding', 'name', 'count', 'positions', 'colors', 'regions', 'seeds']);
  check(a.encoding === 'float32-le', '点数据编码版本无效');
  const count = number(a.count, 1, MAX_POINTS, '点数');
  check(Number.isInteger(count), '点数必须为整数');
  const asset = validateAsset({ name: a.name, count, positions: unpack(a.positions, count * 3), colors: unpack(a.colors, count * 3), regions: unpack(a.regions, count), seeds: unpack(a.seeds, count) });
  return { project, asset };
}

export async function readPhoto(file: File): Promise<string> {
  check(/\.(jpe?g|png|webp)$/i.test(file.name), '只支持 JPEG、PNG、WebP 图片');
  check(file.size > 0 && file.size <= MAX_PHOTO_BYTES, '图片须小于 20 MiB');
  const bytes = new Uint8Array(await file.arrayBuffer()), header = photoHeader(bytes);
  const extension = file.name.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg');
  check(header.mime === `image/${extension}` && (!file.type || file.type === header.mime), '图片扩展名或类型不匹配');
  let image: ImageBitmap | HTMLImageElement | undefined;
  let objectUrl: string | undefined;
  try {
    if (typeof createImageBitmap === 'function') image = await createImageBitmap(new Blob([bytes], { type: header.mime }));
    else {
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: header.mime }));
      const element = new Image();
      image = element;
      await new Promise<void>((resolve, reject) => { element.onload = () => resolve(); element.onerror = () => reject(new Error()); element.src = objectUrl!; });
    }
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    check(width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 40_000_000, '图片尺寸过大或无效');
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    check(context, '浏览器无法处理图片');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return photoUrl(canvas.toDataURL(header.mime, 0.9))!;
  } catch (error) {
    if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) throw error;
    return fail('图片损坏或浏览器无法解码');
  } finally {
    if (image && 'close' in image) image.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export async function importImageRelief(file: File, targetCount: number): Promise<ParticleData> {
  check(/\.(jpe?g|png|webp)$/i.test(file.name), '只支持 JPEG、PNG、WebP 图片');
  check(file.size > 0 && file.size <= MAX_PHOTO_BYTES, '图片须小于 20 MiB');
  check(Number.isFinite(targetCount) && targetCount >= 1, '目标点数无效');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const header = photoHeader(bytes);
  const extension = file.name.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg');
  check(header.mime === `image/${extension}`, '图片扩展名或类型不匹配');
  let image: ImageBitmap | HTMLImageElement | undefined;
  let objectUrl: string | undefined;
  try {
    if (typeof createImageBitmap === 'function') image = await createImageBitmap(new Blob([bytes], { type: header.mime }));
    else {
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: header.mime }));
      const element = new Image();
      image = element;
      await new Promise<void>((resolve, reject) => { element.onload = () => resolve(); element.onerror = () => reject(new Error()); element.src = objectUrl!; });
    }
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    check(width > 0 && height > 0 && width * height <= 40_000_000, '图片尺寸过大或无效');
    const scale = Math.min(1, 512 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    check(context, '浏览器无法处理图片');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const candidates: number[] = [];
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] >= 128) candidates.push(i);
    check(candidates.length > 0, '图片没有可用像素');
    const count = Math.min(MAX_POINTS, Math.floor(targetCount), candidates.length);
    const data = allocate(file.name.replace(/\.[^.]+$/, ''), count);
    const aspect = canvas.width / canvas.height;
    const srgb = (c: number) => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    for (let i = 0; i < count; i++) {
      const pixel = candidates[Math.floor(i * candidates.length / count)];
      const px = (pixel / 4) % canvas.width, py = Math.floor(pixel / 4 / canvas.width);
      const r = pixels[pixel] / 255, g = pixels[pixel + 1] / 255, b = pixels[pixel + 2] / 255;
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const nx = px / canvas.width * 2 - 1, ny = py / canvas.height * 2 - 1;
      const dome = Math.max(0, 1 - (nx * nx + ny * ny));
      const offset = i * 3;
      data.positions[offset] = (px / canvas.width - 0.5) * aspect;
      data.positions[offset + 1] = 0.5 - py / canvas.height;
      data.positions[offset + 2] = (luminance - 0.5) * 0.55 + dome * 0.18 + (data.seeds[i] - 0.5) * 0.015;
      data.colors[offset] = srgb(r);
      data.colors[offset + 1] = srgb(g);
      data.colors[offset + 2] = srgb(b);
    }
    return normalize(data);
  } catch (error) {
    if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) throw error;
    return fail('图片损坏或浏览器无法解码');
  } finally {
    if (image && 'close' in image) image.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function seeded(index: number): number {
  let value = (index + 0x6d2b79f5) | 0;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}
function allocate(name: string, count: number): ParticleData {
  const data = { name: name.slice(0, 255), count, positions: new Float32Array(count * 3), colors: new Float32Array(count * 3), regions: new Float32Array(count).fill(11), seeds: new Float32Array(count) };
  for (let i = 0; i < count; i++) data.seeds[i] = seeded(i);
  return data;
}
function normalize(data: ParticleData): ParticleData {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < data.positions.length; i++) {
    const value = data.positions[i], axis = i % 3;
    check(Number.isFinite(value), '模型坐标无效');
    min[axis] = Math.min(min[axis], value); max[axis] = Math.max(max[axis], value);
  }
  const dimension = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const scale = dimension > 0 ? 3.5 / dimension : 1;
  const center = [min[0] + (max[0] - min[0]) / 2, min[1], min[2] + (max[2] - min[2]) / 2];
  for (let i = 0; i < data.positions.length; i++) data.positions[i] = (data.positions[i] - center[i % 3]) * scale;
  return validateAsset(data);
}

type PlyProperty = { name: string; type: string; list?: string };
type PlyElement = { name: string; count: number; properties: PlyProperty[] };
const plyTypes: Record<string, [number, number, number]> = {
  char: [1, -128, 127], int8: [1, -128, 127], uchar: [1, 0, 255], uint8: [1, 0, 255],
  short: [2, -32768, 32767], int16: [2, -32768, 32767], ushort: [2, 0, 65535], uint16: [2, 0, 65535],
  int: [4, -2147483648, 2147483647], int32: [4, -2147483648, 2147483647], uint: [4, 0, 4294967295], uint32: [4, 0, 4294967295],
  float: [4, -3.4028234663852886e38, 3.4028234663852886e38], float32: [4, -3.4028234663852886e38, 3.4028234663852886e38],
  double: [8, -Number.MAX_VALUE, Number.MAX_VALUE], float64: [8, -Number.MAX_VALUE, Number.MAX_VALUE],
};
function preflightPly(bytes: Uint8Array): PlyElement {
  const prefix = new TextDecoder('ascii').decode(bytes.subarray(0, 65536));
  const match = /^ply\r?\n([\s\S]*?)^end_header\r?\n/m.exec(prefix);
  check(match && match.index === 0, 'PLY 文件头损坏');
  const elements: PlyElement[] = [];
  let format = '';
  for (const line of match[1].split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/), command = parts[0];
    if (!command || command === 'comment' || command === 'obj_info') continue;
    if (command === 'format') {
      check(!format && parts.length === 3 && parts[2] === '1.0', 'PLY 版本无效');
      format = enumValue(parts[1], ['ascii', 'binary_little_endian', 'binary_big_endian'], 'PLY 编码');
    } else if (command === 'element') {
      const count = Number(parts[2]);
      check(parts.length === 3 && /^\d+$/.test(parts[2]) && Number.isInteger(count) && count <= 10_000_000 && !elements.some(e => e.name === parts[1]) && !forbidden.has(parts[1]), 'PLY 元素无效');
      elements.push({ name: parts[1], count, properties: [] });
    } else if (command === 'property') {
      const element = elements.at(-1), list = parts[1] === 'list';
      const type = parts[list ? 3 : 1], name = parts[list ? 4 : 2];
      check(element && parts.length === (list ? 5 : 3) && Object.hasOwn(plyTypes, type) && !forbidden.has(name) && !element.properties.some(p => p.name === name), 'PLY 属性无效');
      if (list) check(Object.hasOwn(plyTypes, parts[2]) && !/float|double/.test(parts[2]), 'PLY 列表无效');
      element.properties.push({ name, type, ...(list ? { list: parts[2] } : {}) });
    } else fail('PLY 文件头含未知字段');
  }
  const vertex = elements.find(e => e.name === 'vertex');
  check(format && vertex && vertex.count > 0 && ['x', 'y', 'z'].every(n => vertex.properties.some(p => p.name === n && !p.list)), 'PLY 缺少有效顶点');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = match[0].length;
  const ascii = format === 'ascii' ? new TextDecoder().decode(bytes.subarray(offset)) : '';
  const token = /\S+/g;
  const little = format === 'binary_little_endian';
  let values = 0;
  function read(type: string): number {
    const [size, min, max] = plyTypes[type];
    let value: number;
    const floating = /float|double/.test(type);
    if (format === 'ascii') {
      const next = token.exec(ascii);
      check(next && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(next[0]), 'PLY 数据截断或数值无效');
      value = Number(next[0]);
    } else {
      check(offset + size <= bytes.length, 'PLY 二进制数据截断');
      value = floating ? (size === 8 ? view.getFloat64(offset, little) : view.getFloat32(offset, little))
        : min < 0 ? (size === 1 ? view.getInt8(offset) : size === 2 ? view.getInt16(offset, little) : view.getInt32(offset, little))
          : size === 1 ? view.getUint8(offset) : size === 2 ? view.getUint16(offset, little) : view.getUint32(offset, little);
      offset += size;
    }
    check(Number.isFinite(value) && value >= min && value <= max && (floating || Number.isInteger(value)), 'PLY 数值无效');
    check(++values <= 40_000_000, 'PLY 数据过大');
    return value;
  }
  for (const element of elements) {
    check(element.properties.length > 0 || element.count === 0, 'PLY 属性缺失');
    for (let i = 0; i < element.count; i++) for (const property of element.properties) {
      const count = property.list ? read(property.list) : 1;
      check(count >= 0 && count <= 1_000_000, 'PLY 列表长度无效');
      for (let j = 0; j < count; j++) {
        const value = read(property.type);
        if (element.name === 'face' && ['vertex_indices', 'vertex_index'].includes(property.name)) check(Number.isInteger(value) && value >= 0 && value < vertex.count, 'PLY 面索引无效');
      }
    }
  }
  check(format === 'ascii' ? token.exec(ascii) === null : offset === bytes.length, 'PLY 数据长度不匹配');
  return vertex;
}
function importPly(buffer: ArrayBuffer, name: string, target: number): ParticleData {
  const vertex = preflightPly(new Uint8Array(buffer));
  const channels = [['red', 'diffuse_red', 'r', 'diffuse_r'], ['green', 'diffuse_green', 'g', 'diffuse_g'], ['blue', 'diffuse_blue', 'b', 'diffuse_b']]
    .map(names => names.map(name => vertex.properties.find(p => p.name === name && !p.list)).find(Boolean));
  const loader = new PLYLoader();
  if (channels.every(Boolean)) loader.setCustomPropertyNameMapping({ sourceR: [channels[0]!.name], sourceG: [channels[1]!.name], sourceB: [channels[2]!.name] });
  const geometry = loader.parse(buffer);
  try {
    const position = geometry.getAttribute('position');
    check(position && position.count > 0, 'PLY 没有有效点');
    for (let i = 0; i < position.count; i++) check([position.getX(i), position.getY(i), position.getZ(i)].every(Number.isFinite), 'PLY 坐标无效');
    const data = allocate(name, Math.min(target, position.count)), color = new Color();
    const raw = ['sourceR', 'sourceG', 'sourceB'].map(key => geometry.getAttribute(key));
    const fallbackColor = geometry.getAttribute('color');
    for (let i = 0; i < data.count; i++) {
      const source = Math.floor(i * position.count / data.count);
      data.positions.set([position.getX(source), position.getY(source), position.getZ(source)], i * 3);
      if (raw.every(Boolean)) {
        const rgb = raw.map((attribute, channel) => {
          const type = channels[channel]!.type;
          return attribute.getX(source) / (/float|double/.test(type) ? 1 : plyTypes[type][2]);
        });
        check(rgb.every(v => Number.isFinite(v) && v >= 0 && v <= 1), 'PLY 颜色无效');
        // Preserve sRGB precision instead of reusing PLYLoader's quantized integer linear colors.
        color.setRGB(rgb[0], rgb[1], rgb[2], SRGBColorSpace);
      } else if (fallbackColor) color.setRGB(fallbackColor.getX(source), fallbackColor.getY(source), fallbackColor.getZ(source));
      else color.copy(neutral);
      data.colors.set([color.r, color.g, color.b], i * 3);
    }
    return normalize(data);
  } finally { geometry.dispose(); }
}

const gltfExtensions = new Set([
  'KHR_materials_unlit', 'KHR_texture_transform', 'KHR_mesh_quantization', 'KHR_lights_punctual',
  'KHR_materials_clearcoat', 'KHR_materials_ior', 'KHR_materials_sheen', 'KHR_materials_transmission',
  'KHR_materials_volume', 'KHR_materials_specular', 'KHR_materials_iridescence', 'KHR_materials_anisotropy',
  'KHR_materials_emissive_strength', 'KHR_materials_dispersion', 'EXT_texture_webp',
]);
function localUri(uri: unknown): string {
  check(typeof uri === 'string' && /^(data:|blob:)/.test(uri) && !/[\x00-\x20\x7f]/.test(uri), 'GLB 禁止外部纹理或缓冲区');
  return uri;
}
async function localBytes(uri: string, budget: number): Promise<Uint8Array<ArrayBuffer>> {
  localUri(uri);
  if (uri.startsWith('data:')) {
    const comma = uri.indexOf(',');
    check(comma > 0 && /^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg|webp))?;base64$/.test(uri.slice(0, comma)), 'GLB 内嵌资源格式无效');
    return decode64(uri.slice(comma + 1), undefined, budget);
  }
  const response = await fetch(uri);
  check(response.ok, 'GLB 本地资源不可用');
  const blob = await response.blob();
  check(blob.size <= budget, 'GLB 内嵌资源过大');
  return new Uint8Array(await blob.arrayBuffer());
}
async function preflightGlb(buffer: ArrayBuffer): Promise<void> {
  const view = new DataView(buffer);
  check(buffer.byteLength >= 20 && view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === buffer.byteLength, 'GLB 文件头或版本无效');
  let json: unknown, binary: Uint8Array | undefined;
  for (let offset = 12; offset < buffer.byteLength;) {
    check(offset + 8 <= buffer.byteLength, 'GLB 数据截断');
    const length = view.getUint32(offset, true), kind = view.getUint32(offset + 4, true);
    check(length % 4 === 0 && offset + 8 + length <= buffer.byteLength, 'GLB 数据块损坏');
    if (offset === 12) {
      check(kind === 0x4e4f534a && length > 0, 'GLB 缺少 JSON 数据块');
      json = safeJson(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, offset + 8, length)));
    } else {
      check(kind === 0x004e4942 && !binary, 'GLB 含未知或重复数据块');
      binary = new Uint8Array(buffer, offset + 8, length);
    }
    offset += length + 8;
  }
  const root = record(json), asset = record(root.asset);
  check(asset.version === '2.0' && (asset.minVersion === undefined || asset.minVersion === '2.0'), 'GLB 场景版本无效');
  function walk(value: unknown, depth: number): void {
    check(depth <= 64, 'GLB 嵌套过深');
    if (typeof value === 'number') check(Number.isFinite(value), 'GLB 数值无效');
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    for (const [key, item] of Object.entries(record(value))) {
      if (key === 'uri') localUri(item);
      if (key === 'extensions') for (const extension of Object.keys(record(item))) check(gltfExtensions.has(extension), 'GLB 使用不支持的扩展');
      if (key === 'extensionsUsed' || key === 'extensionsRequired') {
        check(Array.isArray(item) && item.every(extension => typeof extension === 'string' && gltfExtensions.has(extension)), 'GLB 使用不支持的扩展');
      }
      walk(item, depth + 1);
    }
  }
  walk(root, 0);
  const list = (value: unknown): unknown[] => {
    check(value === undefined || Array.isArray(value), 'GLB 列表无效');
    return value as unknown[] | undefined ?? [];
  };
  const integer = (value: unknown, max: number): number => {
    const result = number(value, 0, max, 'GLB 索引或长度');
    check(Number.isInteger(result), 'GLB 索引或长度无效');
    return result;
  };
  const nodes = list(root.nodes), state = new Uint8Array(nodes.length);
  function visit(index: number, depth: number): void {
    check(depth <= 128 && state[index] !== 1, 'GLB 节点循环或层级过深');
    if (state[index] === 2) return;
    state[index] = 1;
    for (const child of list(record(nodes[index]).children)) visit(integer(child, nodes.length - 1), depth + 1);
    state[index] = 2;
  }
  for (let i = 0; i < nodes.length; i++) visit(i, 0);
  const buffers: Uint8Array[] = [];
  let bufferBytes = 0;
  for (const [index, input] of list(root.buffers).entries()) {
    const b = record(input), size = integer(b.byteLength, MAX_BYTES);
    check((bufferBytes += size) <= MAX_BYTES, 'GLB 缓冲区过大');
    if (b.uri === undefined) {
      check(index === 0 && binary && size <= binary.byteLength && binary.byteLength - size <= 3, 'GLB 内嵌缓冲区损坏');
      buffers.push(binary.subarray(0, size));
    } else {
      const bytes = await localBytes(localUri(b.uri), MAX_BYTES);
      check(bytes.byteLength === size, 'GLB 缓冲区长度不匹配');
      buffers.push(bytes);
    }
  }
  let viewBytes = 0;
  const views = list(root.bufferViews).map(input => {
    const v = record(input), bytes = buffers[integer(v.buffer, buffers.length - 1)];
    const offset = v.byteOffset === undefined ? 0 : integer(v.byteOffset, bytes.byteLength), length = integer(v.byteLength, bytes.byteLength - offset);
    check(offset % 4 === 0, 'GLB 缓冲视图偏移未对齐');
    check((viewBytes += length) <= MAX_BYTES, 'GLB 缓冲视图总尺寸过大');
    if (v.byteStride !== undefined) check(integer(v.byteStride, 252) >= 4 && (v.byteStride as number) % 4 === 0, 'GLB 顶点步长无效');
    return { bytes: bytes.subarray(offset, offset + length), offset, length, stride: v.byteStride as number | undefined };
  });
  let allocation = 0;
  for (const input of list(root.accessors)) {
    const accessor = record(input), count = integer(accessor.count, 10_000_000);
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
    const sizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    check(count > 0 && typeof accessor.type === 'string' && Object.hasOwn(components, accessor.type) && typeof accessor.componentType === 'number' && Object.hasOwn(sizes, accessor.componentType), 'GLB 顶点格式无效');
    const componentBytes = sizes[accessor.componentType as keyof typeof sizes];
    const itemSize = components[accessor.type as keyof typeof components];
    const matrix = accessor.type === 'MAT2' || accessor.type === 'MAT3' || accessor.type === 'MAT4';
    check(!((accessor.type === 'MAT2' && componentBytes === 1) || (accessor.type === 'MAT3' && componentBytes < 4)), 'GLB 不支持低精度矩阵访问器');
    const elementBytes = itemSize * componentBytes;
    check(accessor.normalized === undefined || typeof accessor.normalized === 'boolean', 'GLB normalized 标记无效');
    check(accessor.normalized !== true || accessor.componentType !== 5126, 'GLB 浮点访问器不能归一化');
    const byteOffset = accessor.byteOffset === undefined ? 0 : integer(accessor.byteOffset, MAX_BYTES);
    check(accessor.bufferView !== undefined || accessor.byteOffset === undefined, 'GLB 访问器偏移缺少缓冲视图');
    if (accessor.bufferView !== undefined) {
      const view = views[integer(accessor.bufferView, views.length - 1)];
      const stride = view.stride ?? elementBytes;
      check(stride >= elementBytes && stride % componentBytes === 0, 'GLB 访问器步长无效');
      check(byteOffset % componentBytes === 0 && (view.offset + byteOffset) % componentBytes === 0, 'GLB 访问器偏移未对齐');
      const required = stride === elementBytes ? byteOffset + count * elementBytes : Math.floor(byteOffset / stride) * stride + count * stride;
      check(required <= view.length, 'GLB 访问器超出缓冲视图');
    }
    let sparseBytes = 0;
    if (accessor.sparse !== undefined) {
      const sparse = record(accessor.sparse, ['count', 'indices', 'values']);
      const sparseCount = integer(sparse.count, count);
      check(sparseCount > 0, 'GLB sparse 数量无效');
      const indices = record(sparse.indices, ['bufferView', 'componentType', 'byteOffset']);
      const indexBytes = typeof indices.componentType === 'number' ? { 5121: 1, 5123: 2, 5125: 4 }[indices.componentType as 5121 | 5123 | 5125] : undefined;
      check(indexBytes !== undefined, 'GLB sparse 索引类型无效');
      const indexView = views[integer(indices.bufferView, views.length - 1)];
      const indexOffset = indices.byteOffset === undefined ? 0 : integer(indices.byteOffset, indexView.length);
      check(indexView.stride === undefined, 'GLB sparse 索引不能交错');
      check(indexOffset % indexBytes === 0 && (indexView.offset + indexOffset) % indexBytes === 0, 'GLB sparse 索引偏移未对齐');
      check(indexOffset + sparseCount * indexBytes <= indexView.length, 'GLB sparse 索引超出缓冲视图');
      const values = record(sparse.values, ['bufferView', 'byteOffset']);
      const valueView = views[integer(values.bufferView, views.length - 1)];
      const valueOffset = values.byteOffset === undefined ? 0 : integer(values.byteOffset, valueView.length);
      check(valueView.stride === undefined, 'GLB sparse 值不能交错');
      check(valueOffset % componentBytes === 0 && (valueView.offset + valueOffset) % componentBytes === 0, 'GLB sparse 值偏移未对齐');
      check(valueOffset + sparseCount * elementBytes <= valueView.length, 'GLB sparse 值超出缓冲视图');
      const data = new DataView(indexView.bytes.buffer, indexView.bytes.byteOffset + indexOffset, sparseCount * indexBytes);
      let previous = -1;
      for (let i = 0; i < sparseCount; i++) {
        const index = indexBytes === 1 ? data.getUint8(i) : indexBytes === 2 ? data.getUint16(i * 2, true) : data.getUint32(i * 4, true);
        check(index < count && index > previous, 'GLB sparse 索引越界或未严格递增');
        previous = index;
      }
      sparseBytes = sparseCount * (indexBytes + elementBytes);
    }
    check((allocation += count * elementBytes + sparseBytes) <= MAX_BYTES, 'GLB 顶点数据过大');
  }
  let texturePixels = 0;
  for (const input of list(root.images)) {
    const image = record(input);
    check((image.uri !== undefined) !== (image.bufferView !== undefined), 'GLB 纹理来源无效');
    const bytes = image.uri === undefined ? views[integer(image.bufferView, views.length - 1)].bytes : await localBytes(localUri(image.uri), MAX_PHOTO_BYTES);
    check(bytes.byteLength <= MAX_PHOTO_BYTES, 'GLB 纹理超过 20 MiB');
    const header = photoHeader(bytes);
    check(image.mimeType === undefined || image.mimeType === header.mime, 'GLB 纹理格式不匹配');
    check((texturePixels += header.width * header.height) <= 64_000_000, 'GLB 纹理总尺寸过大');
  }
}

type Surface = { mesh: Mesh | Points; positions: Float64Array; cumulative: Float64Array; area: number };
type PixelMap = { bytes: Uint8ClampedArray; width: number; height: number };
function materialAt(mesh: Mesh | Points, offset: number): Material | undefined {
  if (!Array.isArray(mesh.material)) return mesh.material;
  const group = mesh.geometry.groups.find(g => offset >= g.start && offset < g.start + g.count);
  return group ? mesh.material[group.materialIndex ?? 0] : undefined;
}
function geometryFinite(geometry: BufferGeometry): void {
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (name !== 'position' && name !== 'color' && !/^uv\d*$/.test(name)) continue;
    for (let i = 0; i < attribute.count; i++) for (let j = 0; j < attribute.itemSize; j++) {
      const value = attribute.getComponent(i, j);
      check(Number.isFinite(value) && (name !== 'color' || (value >= 0 && value <= 1)), 'GLB 坐标、颜色或纹理坐标无效');
    }
  }
}
function surfaceFor(mesh: Mesh | Points): Surface {
  const geometry = mesh.geometry, position = geometry.getAttribute('position');
  check(position && position.itemSize === 3 && position.count <= 10_000_000, 'GLB 缺少有效顶点');
  geometryFinite(geometry);
  const positions = new Float64Array(position.count * 3), point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    if (mesh instanceof Mesh) mesh.getVertexPosition(i, point); else point.fromBufferAttribute(position, i);
    point.applyMatrix4(mesh.matrixWorld);
    check([point.x, point.y, point.z].every(Number.isFinite), 'GLB 变换坐标无效');
    positions.set([point.x, point.y, point.z], i * 3);
  }
  const index = geometry.index, length = index?.count ?? position.count;
  if (index) for (let i = 0; i < index.count; i++) check(Number.isInteger(index.getX(i)) && index.getX(i) >= 0 && index.getX(i) < position.count, 'GLB 面索引无效');
  const cumulative = new Float64Array(mesh instanceof Mesh ? Math.floor(length / 3) : 0);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let area = 0;
  for (let i = 0; i < cumulative.length; i++) {
    const offset = i * 3;
    if (offset >= geometry.drawRange.start && offset + 2 < geometry.drawRange.start + geometry.drawRange.count && materialAt(mesh, offset)) {
      a.fromArray(positions, (index ? index.getX(offset) : offset) * 3);
      b.fromArray(positions, (index ? index.getX(offset + 1) : offset + 1) * 3);
      c.fromArray(positions, (index ? index.getX(offset + 2) : offset + 2) * 3);
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    check(Number.isFinite(area), 'GLB 模型尺寸无效');
    cumulative[i] = area;
  }
  return { mesh, positions, cumulative, area };
}
function upperBound(values: Float64Array, value: number): number {
  let lo = 0, hi = values.length;
  while (lo < hi) { const middle = (lo + hi) >>> 1; if (values[middle] <= value) lo = middle + 1; else hi = middle; }
  return Math.min(lo, values.length - 1);
}
function texturePixels(texture: Texture, cache: Map<Texture, PixelMap | null>): PixelMap | null {
  if (cache.has(texture)) return cache.get(texture)!;
  const image = texture.image as (CanvasImageSource & { width: number; height: number; naturalWidth?: number; naturalHeight?: number }) | undefined;
  if (!image || typeof document === 'undefined') { cache.set(texture, null); return null; }
  const width = image.naturalWidth ?? image.width, height = image.naturalHeight ?? image.height;
  check(width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 40_000_000, 'GLB 纹理尺寸过大');
  const canvas = document.createElement('canvas'), scale = Math.min(1, 2048 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  check(context, '浏览器无法读取 GLB 纹理');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = { bytes: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  cache.set(texture, pixels);
  return pixels;
}
function sampleColor(surface: Surface, vertices: number[], weights: number[], material: Material | undefined, cache: Map<Texture, PixelMap | null>, color: Color, uv: Vector2): void {
  const geometry = surface.mesh.geometry, vertexColor = geometry.getAttribute('color');
  const colored = material as (Material & { color?: Color; map?: Texture }) | undefined;
  color.copy(colored?.color ?? (vertexColor ? new Color(1, 1, 1) : neutral));
  if (vertexColor) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < vertices.length; j++) { r += vertexColor.getX(vertices[j]) * weights[j]; g += vertexColor.getY(vertices[j]) * weights[j]; b += vertexColor.getZ(vertices[j]) * weights[j]; }
    color.r *= r; color.g *= g; color.b *= b;
  }
  const map = colored?.map;
  if (!map) return;
  const coordinates = geometry.getAttribute(map.channel === 0 ? 'uv' : `uv${map.channel}`), pixels = texturePixels(map, cache);
  if (!coordinates || !pixels) return;
  uv.set(0, 0);
  for (let j = 0; j < vertices.length; j++) { uv.x += coordinates.getX(vertices[j]) * weights[j]; uv.y += coordinates.getY(vertices[j]) * weights[j]; }
  if (map.matrixAutoUpdate) map.updateMatrix();
  map.transformUv(uv);
  check(Number.isFinite(uv.x) && Number.isFinite(uv.y), 'GLB 纹理变换无效');
  const x = Math.max(0, Math.min(pixels.width - 1, Math.floor(uv.x * pixels.width)));
  const y = Math.max(0, Math.min(pixels.height - 1, Math.floor(uv.y * pixels.height)));
  const offset = (y * pixels.width + x) * 4;
  const pixel = new Color().setRGB(pixels.bytes[offset] / 255, pixels.bytes[offset + 1] / 255, pixels.bytes[offset + 2] / 255, map.colorSpace === SRGBColorSpace ? SRGBColorSpace : undefined);
  color.multiply(pixel);
}
async function importGlb(buffer: ArrayBuffer, name: string, target: number): Promise<ParticleData> {
  await preflightGlb(buffer);
  const manager = new LoadingManager();
  manager.setURLModifier(localUri);
  let resourceFailed = false;
  manager.onError = () => { resourceFailed = true; };
  const geometries = new Set<BufferGeometry>(), materials = new Set<Material>(), textures = new Set<Texture>();
  const images = new Set<{ close?: () => void }>();
  const pending = new Set<Promise<unknown>>();
  const trackTexture = (texture: Texture): void => {
    textures.add(texture);
    const image = texture.image as { close?: () => void } | undefined;
    if (image) images.add(image);
  };
  const track = <T>(promise: Promise<T>, consume: (value: T) => void): Promise<T> => {
    const tracked = promise.then(value => { consume(value); return value; });
    pending.add(tracked);
    void tracked.then(() => pending.delete(tracked), () => pending.delete(tracked));
    return tracked;
  };
  const loader = new GLTFLoader(manager);
  loader.register(parser => {
    const loadImageSource = parser.loadImageSource.bind(parser);
    parser.loadImageSource = (sourceIndex, imageLoader) => track(loadImageSource(sourceIndex, imageLoader), trackTexture);
    const loadTexture = parser.loadTexture.bind(parser);
    parser.loadTexture = textureIndex => track(loadTexture(textureIndex), trackTexture);
    const loadMaterial = parser.loadMaterial.bind(parser);
    parser.loadMaterial = materialIndex => track(loadMaterial(materialIndex), material => materials.add(material));
    const loadGeometries = parser.loadGeometries.bind(parser);
    parser.loadGeometries = primitives => track(loadGeometries(primitives), values => values.forEach(geometry => geometries.add(geometry)));
    const assignFinalMaterial = parser.assignFinalMaterial.bind(parser);
    parser.assignFinalMaterial = object => {
      assignFinalMaterial(object);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    };
    return { name: 'scan-memories-resource-tracker' };
  });
  let gltf: Awaited<ReturnType<GLTFLoader['parseAsync']>> | undefined;
  try {
    gltf = await loader.parseAsync(buffer, '');
    check(!resourceFailed, 'GLB 内嵌资源损坏');
    gltf.scene.updateMatrixWorld(true);
    const surfaces: Surface[] = [];
    let sourcePoints = 0;
    gltf.scene.traverse(object => {
      if (!(object instanceof Mesh || object instanceof Points)) return;
      check(!('isInstancedMesh' in object && object.isInstancedMesh), '暂不支持 GLB 实例化网格');
      sourcePoints += object.geometry.getAttribute('position')?.count ?? 0;
      check(sourcePoints <= 10_000_000, 'GLB 顶点数量过大');
      surfaces.push(surfaceFor(object));
    });
    check(surfaces.length > 0, 'GLB 没有可用网格或点');
    let area = 0;
    const totals = Float64Array.from(surfaces, surface => (area += surface.area));
    const vertexCount = surfaces.reduce((sum, surface) => sum + surface.positions.length / 3, 0);
    check(vertexCount > 0 && vertexCount <= 10_000_000 && Number.isFinite(area), 'GLB 顶点数量无效');
    const data = allocate(name, area > 0 ? target : Math.min(target, vertexCount));
    const cache = new Map<Texture, PixelMap | null>(), color = new Color(), uv = new Vector2();
    let points = 0;
    const pointTotals = Float64Array.from(surfaces, surface => (points += surface.positions.length / 3));
    for (let i = 0; i < data.count; i++) {
      let surface: Surface, vertices: number[], weights: number[], material: Material | undefined;
      if (area > 0) {
        const pick = seeded(i * 4 + 7) * area, surfaceIndex = upperBound(totals, pick);
        surface = surfaces[surfaceIndex];
        const triangle = upperBound(surface.cumulative, pick - (surfaceIndex ? totals[surfaceIndex - 1] : 0)), index = surface.mesh.geometry.index;
        vertices = [0, 1, 2].map(j => index ? index.getX(triangle * 3 + j) : triangle * 3 + j);
        const r = Math.sqrt(seeded(i * 4 + 8)), s = seeded(i * 4 + 9);
        weights = [1 - r, r * (1 - s), r * s]; material = materialAt(surface.mesh, triangle * 3);
      } else {
        const pick = Math.floor(i * vertexCount / data.count), surfaceIndex = upperBound(pointTotals, pick);
        surface = surfaces[surfaceIndex]; vertices = [pick - (surfaceIndex ? pointTotals[surfaceIndex - 1] : 0)]; weights = [1]; material = materialAt(surface.mesh, 0);
      }
      for (let axis = 0; axis < 3; axis++) {
        let value = 0;
        for (let j = 0; j < vertices.length; j++) value += surface.positions[vertices[j] * 3 + axis] * weights[j];
        data.positions[i * 3 + axis] = value;
      }
      sampleColor(surface, vertices, weights, material, cache, color, uv);
      data.colors.set([color.r, color.g, color.b], i * 3);
    }
    return normalize(data);
  } finally {
    while (pending.size) await Promise.allSettled([...pending]);
    if (gltf) for (const scene of gltf.scenes) scene.traverse(object => {
      if (!(object instanceof Mesh || object instanceof Points)) return;
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value && typeof value === 'object' && 'isTexture' in value) trackTexture(value as Texture);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    for (const image of images) if (typeof image.close === 'function') image.close();
  }
}
export async function importPointAsset(file: File, targetCount: number): Promise<ParticleData> {
  const format = /\.ply$/i.test(file.name) ? 'ply' : /\.glb$/i.test(file.name) ? 'glb' : null;
  if (!format) throw new PointAssetImportError('UNSUPPORTED_TYPE', '只支持 PLY 或 GLB 文件');
  if (file.size === 0) throw new PointAssetImportError('EMPTY_FILE', '模型文件为空，未导入');
  if (file.size > MAX_BYTES) throw new PointAssetImportError('TOO_LARGE', '模型须小于 128 MiB');
  if (!Number.isFinite(targetCount) || targetCount < 1) throw new PointAssetImportError('INVALID_TARGET', '目标点数无效');
  const target = Math.min(MAX_POINTS, Math.floor(targetCount));
  try {
    const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (format === 'ply') {
      if (!(header.length >= 4 && header[0] === 0x70 && header[1] === 0x6c && header[2] === 0x79
        && (header[3] === 0x0a || (header[3] === 0x0d && header[4] === 0x0a)))) {
        throw new PointAssetImportError('INVALID_HEADER', 'PLY 文件头损坏：缺少 ply 标识');
      }
    } else {
      const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
      if (header.length < 12 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
        throw new PointAssetImportError('INVALID_HEADER', 'GLB 文件头或版本无效');
      }
    }
    const buffer = await file.arrayBuffer();
    return format === 'ply' ? importPly(buffer, file.name, target) : await importGlb(buffer, file.name, target);
  } catch (error) {
    if (error instanceof PointAssetImportError) throw error;
    if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) {
      throw new PointAssetImportError(/不支持|禁止外部|暂不支持/.test(error.message) ? 'UNSUPPORTED_FEATURE' : 'CORRUPT_DATA', error.message);
    }
    throw new PointAssetImportError('CORRUPT_DATA', '模型文件损坏或包含不支持的数据');
  }
}

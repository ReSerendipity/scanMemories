import type { ParticleData } from './types.ts';

/** CPU-only surface construction. No meshes, textures, DOM, or GPU resources survive a build. */
export type Point = readonly [number, number, number];
export type Knot = readonly [number, number, number, number];
export type MapSurface = (u: number, v: number, out: Float64Array) => void;
export interface Sample {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  u: number; v: number; noise: number; random: number;
  r: number; g: number; b: number; shade: number;
}
export type Paint = (sample: Sample) => void;
export interface SurfaceOptions {
  region: number;
  paint: Paint;
  density?: number;
  grain?: number;
  sheen?: number;
  twoSided?: boolean;
  flip?: boolean;
  wrapU?: boolean;
  wrapV?: boolean;
}
interface Surface extends SurfaceOptions {
  positions: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
  cumulative: Float64Array;
  area: number;
  nu: number;
  nv: number;
}

export const TAU = Math.PI * 2;
export const clamp = (x: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export function randomSource(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Continuous deterministic value noise, kept allocation-free for the color hot path. */
export function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy); fz *= fz * (3 - 2 * fz);
  return mix(
    mix(mix(hash(ix, iy, iz), hash(ix + 1, iy, iz), fx),
      mix(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), fx), fy),
    mix(mix(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), fx),
      mix(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), fx), fy), fz);
}

// Same IEC sRGB transfer as Three.Color; lookup avoids three pow() calls per particle.
const linear = new Float32Array(4097);
for (let i = 0; i < linear.length; i++) {
  const c = i / 4096;
  linear[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function toLinear(c: number): number {
  return linear[Math.round(clamp(c) * 4096)];
}

export class SurfaceModel {
  private surfaces: Surface[] = [];

  /** Tessellate only once; triangles are subsequently sampled by actual 3D area. */
  patch(nu: number, nv: number, map: MapSurface, options: SurfaceOptions): void {
    const width = nv + 1;
    const positions = new Float32Array((nu + 1) * width * 3);
    const normals = new Float32Array(positions.length);
    const out = new Float64Array(3);
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        map(i / nu, j / nv, out);
        positions.set(out, (i * width + j) * 3);
      }
    }
    const triangles = new Uint32Array(nu * nv * 6);
    const cumulative = new Float64Array(nu * nv * 2);
    let cursor = 0, area = 0;
    const triangle = (a: number, b: number, c: number): void => {
      if (options.flip) { const tmp = b; b = c; c = tmp; }
      triangles[cursor * 3] = a;
      triangles[cursor * 3 + 1] = b;
      triangles[cursor * 3 + 2] = c;
      const ia = a * 3, ib = b * 3, ic = c * 3;
      const ux = positions[ib] - positions[ia];
      const uy = positions[ib + 1] - positions[ia + 1];
      const uz = positions[ib + 2] - positions[ia + 2];
      const vx = positions[ic] - positions[ia];
      const vy = positions[ic + 1] - positions[ia + 1];
      const vz = positions[ic + 2] - positions[ia + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      area += Math.hypot(nx, ny, nz) * 0.5;
      cumulative[cursor++] = area;
      for (const offset of [ia, ib, ic]) {
        normals[offset] += nx; normals[offset + 1] += ny; normals[offset + 2] += nz;
      }
    };
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = i * width + j, b = a + width;
        triangle(a, b, a + 1);
        triangle(b, b + 1, a + 1);
      }
    }
    const join = (a: number, b: number): void => {
      for (let k = 0; k < 3; k++) {
        const sum = normals[a * 3 + k] + normals[b * 3 + k];
        normals[a * 3 + k] = normals[b * 3 + k] = sum;
      }
    };
    if (options.wrapU) for (let j = 0; j <= nv; j++) join(j, nu * width + j);
    if (options.wrapV) for (let i = 0; i <= nu; i++) join(i * width, i * width + nv);
    for (let i = 0; i < normals.length; i += 3) {
      const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
      normals[i] /= length; normals[i + 1] /= length; normals[i + 2] /= length;
    }
    if (area > 1e-12) this.surfaces.push({ ...options, positions, normals, triangles, cumulative, area, nu, nv });
  }

  /** A shaped lathe, including arbitrary stepped radii and open/closed ends in the profile. */
  lathe(cx: number, cz: number, profile: readonly (readonly [number, number])[], options: SurfaceOptions): void {
    this.patch(96, (profile.length - 1) * 3, (u, v, out) => {
      const t = v * (profile.length - 1), i = Math.min(profile.length - 2, Math.floor(t));
      const radius = mix(profile[i][0], profile[i + 1][0], t - i);
      out[0] = cx + radius * Math.sin(TAU * u);
      out[1] = mix(profile[i][1], profile[i + 1][1], t - i);
      out[2] = cz + radius * Math.cos(TAU * u);
    }, { ...options, wrapU: true });
  }

  /** Catmull-Rom tubes retain round cross sections around genuinely spatial curved paths. */
  tube(knots: readonly Knot[], options: SurfaceOptions, segments = 64, sides = 10): void {
    const center = new Float64Array(4), before = new Float64Array(4), after = new Float64Array(4);
    const dx = knots[knots.length - 1][0] - knots[0][0];
    const dy = knots[knots.length - 1][1] - knots[0][1];
    const dz = knots[knots.length - 1][2] - knots[0][2];
    // Pick one fixed reference per tube; do not introduce frame flips at segment boundaries.
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    const reference = ax <= ay && ax <= az ? 0 : ay <= az ? 1 : 2;
    this.patch(segments, sides, (u, v, out) => {
      curve(knots, u, center);
      curve(knots, Math.max(0, u - 0.0001), before);
      curve(knots, Math.min(1, u + 0.0001), after);
      let tx = after[0] - before[0], ty = after[1] - before[1], tz = after[2] - before[2];
      const length = Math.hypot(tx, ty, tz) || 1;
      tx /= length; ty /= length; tz /= length;
      let bx = reference === 1 ? -tz : reference === 2 ? ty : 0;
      let by = reference === 2 ? -tx : reference === 0 ? tz : 0;
      let bz = reference === 0 ? -ty : reference === 1 ? tx : 0;
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl; by /= bl; bz /= bl;
      const cx = ty * bz - tz * by, cy = tz * bx - tx * bz, cz = tx * by - ty * bx;
      const angle = TAU * v, c = Math.cos(angle), s = Math.sin(angle);
      const radius = Math.max(0.00005, center[3]);
      out[0] = center[0] + radius * (bx * c + cx * s);
      out[1] = center[1] + radius * (by * c + cy * s);
      out[2] = center[2] + radius * (bz * c + cz * s);
    }, { ...options, wrapV: true, flip: !options.flip });
  }

  ellipsoid(center: Point, radii: Point, options: SurfaceOptions, warp = 0): void {
    this.patch(24, 12, (u, v, out) => {
      const a = TAU * u, b = Math.PI * v;
      const d = 1 + warp * Math.sin(a * 5 + b * 7) * Math.sin(b);
      out[0] = center[0] + radii[0] * Math.sin(b) * Math.sin(a) * d;
      out[1] = center[1] + radii[1] * Math.cos(b) * d;
      out[2] = center[2] + radii[2] * Math.sin(b) * Math.cos(a) * d;
    }, { ...options, wrapU: true, flip: !options.flip });
  }

  /** Region quotas protect tiny readable details; area weighting operates within each region. */
  sample(name: string, count: number, seed: number, regionWeights: readonly number[], warm: boolean): ParticleData {
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError('Particle count must be a non-negative safe integer.');
    const result: ParticleData = {
      name, count, positions: new Float32Array(count * 3), colors: new Float32Array(count * 3),
      regions: new Float32Array(count), seeds: new Float32Array(count),
    };
    try {
      const areas = new Float64Array(12);
      for (const surface of this.surfaces) areas[surface.region] += surface.area * (surface.density ?? 1);
      let weightSum = 0;
      for (let i = 0; i < areas.length; i++) if (areas[i]) weightSum += regionWeights[i] ?? 0;
      if (!weightSum || !count) return result;
      const rng = randomSource(seed);
      const s: Sample = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0,
        noise: 0, random: 0, r: 0, g: 0, b: 0, shade: 1 };
      let written = 0, quota = 0;
      for (let surfaceIndex = 0; surfaceIndex < this.surfaces.length; surfaceIndex++) {
        const surface = this.surfaces[surfaceIndex];
        const { positions: p, normals: n, triangles: indices, cumulative: cdf, nv, nu } = surface;
        const weight = (regionWeights[surface.region] ?? 0) / weightSum
          * surface.area * (surface.density ?? 1) / areas[surface.region];
        quota += weight * count;
        const end = surfaceIndex === this.surfaces.length - 1 ? count : Math.min(count, Math.round(quota));
        const grain = surface.grain ?? 0.0015;
        const sheen = surface.sheen ?? 0;
        for (; written < end; written++) {
          const target = rng() * surface.area;
          let lo = 0, hi = cdf.length - 1;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (cdf[mid] <= target) lo = mid + 1; else hi = mid;
          }
          const ia = indices[lo * 3], ib = indices[lo * 3 + 1], ic = indices[lo * 3 + 2];
          const a = ia * 3, b = ib * 3, c = ic * 3;
          const r = Math.sqrt(rng()), w0 = 1 - r, w1 = r * (1 - rng()), w2 = 1 - w0 - w1;
          s.x = p[a] * w0 + p[b] * w1 + p[c] * w2;
          s.y = p[a + 1] * w0 + p[b + 1] * w1 + p[c + 1] * w2;
          s.z = p[a + 2] * w0 + p[b + 2] * w1 + p[c + 2] * w2;
          s.nx = n[a] * w0 + n[b] * w1 + n[c] * w2;
          s.ny = n[a + 1] * w0 + n[b + 1] * w1 + n[c + 1] * w2;
          s.nz = n[a + 2] * w0 + n[b + 2] * w1 + n[c + 2] * w2;
          const length = Math.hypot(s.nx, s.ny, s.nz) || 1;
          s.nx /= length; s.ny /= length; s.nz /= length;
          s.u = (Math.floor(ia / (nv + 1)) * w0 + Math.floor(ib / (nv + 1)) * w1 + Math.floor(ic / (nv + 1)) * w2) / nu;
          s.v = ((ia % (nv + 1)) * w0 + (ib % (nv + 1)) * w1 + (ic % (nv + 1)) * w2) / nv;
          s.random = rng();
          s.noise = noise(s.x * 22 + 31, s.y * 22, s.z * 22 - 11);
          s.shade = 1;
          surface.paint(s);
          // Position-correlated microrelief, not large floating or glowing particles.
          const displacement = (s.random - 0.5) * grain + (s.noise - 0.5) * grain * 0.65;
          const offset = written * 3;
          result.positions[offset] = s.x + s.nx * displacement;
          result.positions[offset + 1] = s.y + s.ny * displacement;
          result.positions[offset + 2] = s.z + s.nz * displacement;
          let key = -0.43 * s.nx + 0.76 * s.ny + 0.49 * s.nz;
          const fill = 0.65 * s.nx + 0.26 * s.ny - 0.71 * s.nz;
          if (surface.twoSided) key = Math.abs(key) * 0.85;
          let light = 0.38 + 0.57 * Math.max(0, key) + 0.16 * Math.max(0, fill);
          let local = 0;
          if (warm) {
            const lx = 0.46 - s.x, ly = 2.49 - s.y, lz = -0.04 - s.z;
            const distance2 = lx * lx + ly * ly + lz * lz;
            local = Math.max(0, (lx * s.nx + ly * s.ny + lz * s.nz) / Math.sqrt(distance2 + 0.01));
            local *= 0.42 / (1 + distance2 * 0.45);
            light += local;
          }
          light *= s.shade * (0.94 + 0.12 * s.random);
          const half = Math.max(0, -0.21 * s.nx + 0.67 * s.ny + 0.712 * s.nz);
          const specular = sheen * (Math.pow(half, 28) * 0.55 + Math.pow(half, 90) * 0.45)
            * (0.45 + s.noise * 0.55) * s.shade;
          result.colors[offset] = clamp(toLinear(s.r) * light + specular);
          result.colors[offset + 1] = clamp(toLinear(s.g) * (light - local * 0.1) + specular * (warm ? 0.87 : 0.97));
          result.colors[offset + 2] = clamp(toLinear(s.b) * (light - local * 0.23) + specular * (warm ? 0.58 : 1));
          result.regions[written] = surface.region;
          // Float32 rounding must not turn a seed just below one into exactly one.
          result.seeds[written] = Math.min(0.9999999403953552, rng());
        }
      }
      return result;
    } finally {
      // Intermediate CPU geometry becomes collectible immediately; no GPU geometry was allocated.
      this.surfaces.length = 0;
    }
  }
}

export function curve(knots: readonly Knot[], u: number, out: Float64Array): void {
  const t = clamp(u) * (knots.length - 1), i = Math.min(knots.length - 2, Math.floor(t)), f = t - i;
  const a = knots[Math.max(0, i - 1)], b = knots[i], c = knots[i + 1], d = knots[Math.min(knots.length - 1, i + 2)];
  for (let k = 0; k < 4; k++) {
    out[k] = 0.5 * (2 * b[k] + (-a[k] + c[k]) * f
      + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f
      + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * f * f * f);
  }
}

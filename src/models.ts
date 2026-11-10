import type { ParticleData } from './types.ts';
import {
  SurfaceModel, TAU, clamp, curve, mix, noise, randomSource, smooth,
  type Knot, type MapSurface, type Paint, type Point, type Sample,
} from './model-geometry.ts';

// Reference-guided modeled estimates, including unseen sides; these are not recovered scan assets.
// Region IDs are part of the renderer/animation contract, not material indices.
const REGION = { ground: 0, bottle: 1, base: 2, support: 3, shade: 4, chain: 5,
  roots: 6, stem: 7, leaves: 8, flowers: 9, vegetation: 10 } as const;

function rgb(s: Sample, r: number, g: number, b: number): void { s.r = r; s.g = g; s.b = b; }

const wood: Paint = s => {
  const x = s.x, z = s.z;
  const broad = noise(x * 2.4 + 8, 0, z * 5.5);
  const warp = Math.sin(x * 2.6 + z * 1.3) * 0.075 + Math.sin(x * 7.3) * 0.012;
  const grain = Math.sin((z + warp) * 151 + 3 * Math.sin(x * 1.8));
  const fine = Math.sin((z + warp * 0.7) * 490 + x * 6);
  const board = (z + 2.1 + Math.sin(x * 2.1) * 0.003) / 0.37;
  const seam = Math.min(board - Math.floor(board), 1 - board + Math.floor(board));
  const crack = 1 - smooth(0.003, 0.024, seam);
  const knotDistance = Math.hypot((x + 0.55) * 1.6, (z - 0.47) * 6.5);
  const knot = Math.exp(-knotDistance * 2.2) * (0.3 + 0.1 * Math.sin(knotDistance * 45));
  let tone = 0.70 + broad * 0.38 + grain * 0.065 + fine * 0.027 - knot - crack * 0.48;
  const scratches = Math.pow(Math.max(0, Math.sin(x * 15 + z * 317)), 38)
    * smooth(0.57, 0.83, noise(x * 1.8, z * 3, 13));
  tone += scratches * 0.20;
  rgb(s, 0.43 * tone + 0.06, 0.28 * tone + 0.034, 0.175 * tone + 0.018);
  if (s.y < -0.08) { s.r *= 0.70; s.g *= 0.70; s.b *= 0.65; }
  // Contact and cast shadows are fixed in object space, as on a colored scan.
  const bottleShadow = Math.exp(-((x + 1.06) ** 2 / 0.15 + (z - 0.43) ** 2 / 0.12));
  const footShadow = Math.exp(-((x - 0.48) ** 2 / 0.45 + (z - 0.17) ** 2 / 0.38));
  const cast = Math.exp(-((x + 1.21) ** 2 / 0.38 + (z - 0.84) ** 2 / 0.13));
  s.shade = 1 - 0.66 * bottleShadow - 0.49 * footShadow - 0.34 * cast;
};

const brass: Paint = s => {
  const patches = noise(s.x * 8 + 24, s.y * 8, s.z * 8);
  const tarnish = smooth(0.43, 0.76, patches) * (0.56 + s.noise * 0.44);
  const scratches = Math.sin(s.y * 1150 + s.x * 8) * 0.025;
  const polish = 0.86 + s.noise * 0.18 + scratches;
  rgb(s, mix(0.80, 0.27, tarnish) * polish, mix(0.62, 0.28, tarnish) * polish,
    mix(0.30, 0.16, tarnish) * polish);
  const pedestal = smooth(0.51, 0.59, s.y) * (1 - smooth(1.04, 1.10, s.y));
  const darkFace = 0.29 + 0.27 * smooth(-0.5, 0.7, -s.nz);
  const band = 1 - pedestal * darkFace;
  s.r *= band; s.g *= band; s.b *= band;
  s.shade = 0.88 + 0.12 * s.noise;
};
const brightBrass: Paint = s => {
  brass(s);
  s.r = Math.min(0.94, s.r * 1.10 + 0.035);
  s.g = Math.min(0.82, s.g * 1.10 + 0.035);
  s.b = Math.min(0.60, s.b * 1.12 + 0.04);
};
const cable: Paint = s => rgb(s, 0.085 + s.noise * 0.035, 0.068 + s.noise * 0.025, 0.048 + s.noise * 0.02);

const glass: Paint = s => {
  const mottling = noise(s.x * 5 + 12, s.y * 8, s.z * 9);
  const striation = Math.sin(s.x * 108 + s.z * 17) * 0.009;
  const lightBand = Math.exp(-((s.z - 0.12) ** 2 / 0.05 + (s.y - 2.89) ** 2 / 0.025));
  const weather = 0.82 + 0.25 * mottling + (s.noise - 0.5) * 0.10;
  rgb(s, (0.055 + lightBand * 0.07) * weather, (0.53 + lightBand * 0.14 + striation) * weather,
    (0.275 + lightBand * 0.025) * weather);
  // Subtle milk-glass rim and isolated pits, never emissive green particles.
  if (s.y < 2.515) { s.r += 0.075; s.g += 0.07; s.b += 0.028; }
  if (s.random < 0.013) { s.r *= 0.68; s.g *= 0.75; s.b *= 0.72; }
};
const innerGlass: Paint = s => {
  const m = 0.9 + s.noise * 0.10;
  rgb(s, 0.95 * m, 0.90 * m, 0.70 * m);
  s.shade = 0.88;
};

const bottlePaint: Paint = s => {
  const angle = s.u * TAU > Math.PI ? s.u * TAU - TAU : s.u * TAU;
  const y = s.y;
  const glassNoise = 0.88 + s.noise * 0.18;
  const liquid = Math.exp(-(((y - 0.93) / 0.065) ** 2)) * 0.34;
  const reflection = Math.pow(Math.max(0, Math.cos(angle + 0.83)), 34) * 0.16;
  rgb(s, (0.27 + liquid + reflection) * glassNoise,
    (0.11 + liquid * 0.28 + reflection * 0.75) * glassNoise,
    (0.045 + liquid * 0.06 + reflection * 0.45) * glassNoise);
  const edge = 0.004 * Math.sin(angle * 73) + 0.002 * Math.sin(angle * 137);
  const label = Math.abs(angle + 0.08) < 1.12 + 0.015 * Math.sin(y * 240)
    && y > 0.105 + edge && y < 0.835 + edge;
  if (label) {
    const u = (angle + 1.20) / 2.24, v = (y - 0.105) / 0.73;
    const paper = 0.91 + 0.07 * s.noise - 0.022 * Math.sin(y * 520);
    rgb(s, paper, paper * 0.963, paper * 0.855);
    const berryA = Math.hypot((u - 0.51) / 0.235, (v - 0.67) / 0.174);
    const berryB = Math.hypot((u - 0.51) / 0.23, (v - 0.35) / 0.18);
    const berry = Math.min(berryA, berryB);
    if (berry < 1 + 0.025 * Math.sin(u * 211 + v * 147)) {
      const drupes = Math.sin(u * 255) * Math.cos(v * 183) * 0.045;
      rgb(s, 0.62 + drupes + 0.16 * (1 - berry), 0.055 + drupes * 0.38, 0.075 + drupes * 0.45);
    }
    const leafA = Math.hypot((u - 0.34 + (v - 0.14) * 0.8) / 0.24, (v - 0.14) / 0.035);
    const leafB = Math.hypot((u - 0.64 - (v - 0.50) * 0.9) / 0.18, (v - 0.50) / 0.034);
    if (Math.min(leafA, leafB) < 1) rgb(s, 0.13, 0.27 + s.noise * 0.1, 0.12);
    // Abstract fine print/rules, deliberately not invented brand lettering.
    if ((v < 0.10 || v > 0.88) && Math.sin(v * 310) > 0.6 && u > 0.15 && u < 0.83) {
      const ink = Math.sin(u * 121 + v * 41) > -0.6;
      if (ink) rgb(s, 0.27, 0.28, 0.20);
    }
    const border = Math.min(u, 1 - u) < 0.035 || Math.min(v, 1 - v) < 0.009;
    if (border) rgb(s, 0.63, 0.50, 0.28);
  }
  const diamond = Math.abs(angle + 0.1) / 0.64 + Math.abs(y - 1.405) / 0.105;
  if (diamond < 1) {
    rgb(s, 0.82 + s.noise * 0.07, 0.81 + s.noise * 0.07, 0.63 + s.noise * 0.05);
    if (diamond > 0.78 || (Math.abs(angle) < 0.09 && Math.abs(y - 1.405) < 0.04)) rgb(s, 0.29, 0.42, 0.18);
  }
};

function islandBoundary(theta: number, botanical: boolean): number {
  return 1 + 0.055 * Math.sin(theta * 3 + 0.8) + 0.047 * Math.sin(theta * 7 - 0.4)
    + 0.021 * Math.sin(theta * 19 + 1.3) + 0.009 * Math.sin(theta * 43)
    - (botanical ? 0.05 : 0.1) * Math.exp(-(((theta - 3.7) / 0.18) ** 2));
}
function signedPower(x: number, p: number): number { return Math.sign(x) * Math.pow(Math.abs(x), p); }
function islandXY(u: number, v: number, botanical: boolean, out: Float64Array): void {
  const theta = v * TAU, edge = islandBoundary(theta, botanical);
  out[0] = (botanical ? 0.89 : 1.85) * u * edge * signedPower(Math.cos(theta), botanical ? 0.86 : 0.92);
  out[2] = (botanical ? 0.64 : 1.18) * u * edge * signedPower(Math.sin(theta), botanical ? 0.9 : 0.92);
}
function woodHeight(x: number, z: number): number {
  const board = (z + 2.1 + Math.sin(x * 2.1) * 0.003) / 0.37;
  const distance = Math.min(board - Math.floor(board), 1 - board + Math.floor(board));
  return -0.015 + 0.007 * Math.sin(x * 4 + z * 3) + 0.004 * Math.sin(x * 1.8 - z * 12)
    - 0.012 * (1 - smooth(0, 0.017, distance));
}
function addDesk(model: SurfaceModel): void {
  model.patch(64, 240, (u, v, out) => {
    islandXY(u, v, false, out);
    out[1] = woodHeight(out[0], out[2]) - smooth(0.86, 1, u) * 0.024 * (0.5 + 0.5 * Math.sin(v * 151));
  }, { region: REGION.ground, paint: wood, grain: 0.006, wrapV: true, flip: true });
  model.patch(10, 240, (u, v, out) => {
    islandXY(1 - u * 0.025, v, false, out);
    out[1] = woodHeight(out[0], out[2]) - u * (0.12 + 0.055 * Math.sin(v * 23) ** 2);
    out[0] += Math.sin(v * 511 + u * 30) * 0.009 * Math.sin(Math.PI * u);
  }, { region: REGION.ground, paint: wood, grain: 0.008, density: 0.65, wrapV: true, flip: true });
  model.patch(20, 160, (u, v, out) => {
    islandXY(u * 0.975, v, false, out);
    out[1] = -0.15 - 0.025 * noise(out[0] * 6, 3, out[2] * 5);
  }, { region: REGION.ground, paint: wood, grain: 0.006, density: 0.23, wrapV: true });
}

function addShade(model: SurfaceModel): void {
  // Elliptical barrel with short rounded end caps: an open-bottom glass shell, not a dome.
  for (let inside = 0; inside < 2; inside++) {
    const depth = inside ? 0.444 : 0.46, height = inside ? 0.584 : 0.6;
    const options = { region: REGION.shade, paint: inside ? innerGlass : glass,
      grain: inside ? 0.0007 : 0.0014, sheen: inside ? 0.12 : 0.27,
      density: inside ? 0.44 : 1, flip: !!inside };
    model.patch(96, 64, (u, v, out) => {
      const x = 2 * u - 1, theta = Math.PI * v;
      out[0] = 0.50 + x * 0.83;
      out[1] = 2.50 + (height - 0.10 * x * x) * Math.sin(theta);
      out[2] = -0.08 + depth * (1 - 0.035 * x * x) * Math.cos(theta);
    }, options);
    for (const sign of [-1, 1]) {
      model.patch(28, 64, (u, v, out) => {
        const phi = u * Math.PI / 2, theta = Math.PI * v;
        const radius = Math.cos(phi);
        out[0] = 0.5 + sign * (0.83 + (inside ? 0.155 : 0.17) * Math.sin(phi));
        out[1] = 2.50 + (height - 0.10) * radius * Math.sin(theta);
        out[2] = -0.08 + depth * 0.965 * radius * Math.cos(theta);
      }, { ...options, flip: sign > 0 ? !!inside : !inside });
    }
  }
  // Both long lip edges and curved cap lips explicitly bridge outer/inner glass thickness.
  for (const side of [-1, 1]) {
    model.patch(96, 2, (u, v, out) => {
      const x = u * 2 - 1;
      out[0] = 0.5 + x * 0.83;
      out[1] = 2.5;
      out[2] = -0.08 + side * mix(0.444, 0.46, v) * (1 - 0.035 * x * x);
    }, { region: REGION.shade, paint: innerGlass, grain: 0.0006, density: 3, twoSided: true });
    for (const sign of [-1, 1]) {
      model.patch(32, 3, (u, v, out) => {
        const phi = u * Math.PI / 2;
        out[0] = 0.5 + sign * (0.83 + mix(0.155, 0.17, v) * Math.sin(phi));
        out[1] = 2.5;
        out[2] = -0.08 + side * mix(0.444, 0.46, v) * 0.965 * Math.cos(phi);
      }, { region: REGION.shade, paint: innerGlass, grain: 0.0006, density: 3, twoSided: true });
    }
  }
  const metal = { region: REGION.support, paint: brass, sheen: 0.44, grain: 0.001 };
  model.tube([[-0.65, 2.637, -0.08, 0.026], [1.69, 2.637, -0.08, 0.026]], metal, 28, 16);
  for (const x of [-0.49, 1.49]) {
    model.tube([[x - 0.045, 2.637, -0.08, 0.065], [x + 0.045, 2.637, -0.08, 0.065]], metal, 8, 24);
    model.ellipsoid([x + (x < 0 ? -0.05 : 0.05), 2.637, -0.08], [0.019, 0.044, 0.044], metal);
  }
  model.tube([[-0.08, 2.58, -0.08, 0.055], [0.83, 2.58, -0.08, 0.055]],
    { region: REGION.shade, paint: s => rgb(s, 0.90, 0.84, 0.63), grain: 0.0006, density: 0.6 }, 16, 18);
}

/** Dense, material-colored 360-degree reconstruction of the desk, bottle, and banker lamp. */
export function buildLamp(count: number): ParticleData {
  validateCount(count);
  const model = new SurfaceModel();
  addDesk(model);
  model.lathe(-0.94, 0.24, [
    [0, 0.019], [0.17, 0.019], [0.196, 0.035], [0.205, 0.069], [0.204, 0.83],
    [0.199, 0.90], [0.187, 0.96], [0.153, 1.012], [0.110, 1.07], [0.082, 1.16],
    [0.078, 1.59], [0.086, 1.605], [0.088, 1.665], [0.079, 1.69],
    [0.061, 1.69], [0.059, 1.605], [0.057, 1.56],
  ], { region: REGION.bottle, paint: bottlePaint, grain: 0.0017, sheen: 0.16 });
  model.lathe(-0.94, 0.24, [[0, 1.552], [0.057, 1.552]],
    { region: REGION.bottle, paint: s => rgb(s, 0.055, 0.027, 0.012), density: 0.8, flip: true });
  model.lathe(0.72, 0.10, [
    [0, 0.025], [0.56, 0.025], [0.612, 0.042], [0.648, 0.083], [0.654, 0.126],
    [0.643, 0.177], [0.615, 0.21], [0.583, 0.219], [0.577, 0.245], [0.544, 0.258],
    [0.527, 0.291], [0.464, 0.327], [0.38, 0.363], [0.28, 0.407], [0.19, 0.452],
    [0.143, 0.49], [0.134, 0.53], [0.146, 0.543], [0.147, 0.565], [0.137, 0.579],
    [0.135, 1.011], [0.151, 1.024], [0.151, 1.049], [0.174, 1.057], [0.179, 1.08],
    [0.169, 1.104], [0.119, 1.124], [0.10, 1.143], [0.081, 1.165], [0, 1.165],
  ], { region: REGION.base, paint: brass, grain: 0.0018, sheen: 0.48 });
  model.tube([
    [0.72, 1.14, 0.10, 0.042], [0.81, 1.40, 0.11, 0.035], [1.02, 1.81, 0.10, 0.032],
    [1.23, 2.19, 0.04, 0.032], [1.32, 2.43, -0.045, 0.034], [1.31, 2.635, -0.08, 0.038],
  ], { region: REGION.support, paint: brightBrass, grain: 0.0011, sheen: 0.52 }, 128, 18);
  model.tube([
    [0.92, 0.13, -0.08, 0.020], [1.13, 0.10, -0.28, 0.020], [1.35, 0.10, -0.20, 0.019],
    [1.50, 0.036, -0.46, 0.018], [1.74, 0.016, -0.52, 0.018], [1.85, -0.018, -0.66, 0.016],
  ], { region: REGION.support, paint: cable, grain: 0.0008, density: 0.65 }, 64, 10);
  addShade(model);
  const chainX = 0.79, chainZ = 0.18;
  model.tube([[chainX, 1.10, chainZ, 0.0035], [chainX, 2.57, chainZ, 0.0035]],
    { region: REGION.chain, paint: brightBrass, grain: 0.0002, sheen: 0.42, density: 0.6 }, 12, 8);
  for (let i = 0; i < 56; i++) {
    const y = 1.16 + i * 0.0248;
    model.ellipsoid([chainX + Math.sin(i * 0.17) * 0.002, y, chainZ], [0.012, 0.0105, 0.012],
      { region: REGION.chain, paint: brightBrass, grain: 0.0003, sheen: 0.50 });
  }
  model.lathe(chainX, chainZ, [[0, 1.083], [0.022, 1.086], [0.025, 1.108], [0.020, 1.143], [0, 1.148]],
    { region: REGION.chain, paint: brass, grain: 0.0005, sheen: 0.4 });
  const data = model.sample('Banker lamp · reference reconstruction', count, 0x1947ba11,
    [0.31, 0.175, 0.145, 0.070, 0.275, 0.025, 0, 0, 0, 0, 0, 0], true);
  for (let i = 0; i < count; i++) {
    if (data.regions[i] !== REGION.bottle) continue;
    const o = i * 3;
    data.positions[o] = -0.94 + (data.positions[o] + 0.94) * 1.18;
    data.positions[o + 1] *= 0.92;
    data.positions[o + 2] = 0.24 + (data.positions[o + 2] - 0.24) * 1.18;
  }
  return data;
}

const soil: Paint = s => {
  const mineral = noise(s.x * 10 + 3, s.y * 15, s.z * 11 - 8);
  const coarse = noise(s.x * 4, s.y * 7 + 42, s.z * 5);
  const grit = 0.72 + 0.32 * s.noise + (s.random - 0.5) * 0.12;
  const pink = smooth(0.44, 0.74, mineral);
  const moss = smooth(0.54, 0.78, coarse) * smooth(-0.18, 0.04, s.y);
  const limestone = smooth(0.67, 0.81, s.noise);
  let r = mix(0.39, 0.73, pink), g = mix(0.34, 0.48, pink), b = mix(0.29, 0.49, pink);
  r = mix(r, 0.38, moss); g = mix(g, 0.47, moss); b = mix(b, 0.22, moss);
  rgb(s, mix(r, 0.76, limestone) * grit, mix(g, 0.73, limestone) * grit, mix(b, 0.66, limestone) * grit);
  s.shade = mix(0.56, 1, smooth(-0.38, 0.04, s.y));
};
const stemPaint: Paint = s => {
  const stripe = 0.90 + Math.sin(s.v * TAU * 7 + s.y * 6) * 0.09;
  const aging = noise(s.x * 12, s.y * 6, s.z * 12);
  rgb(s, (0.14 + aging * 0.07) * stripe, (0.24 + s.noise * 0.09) * stripe,
    (0.11 + s.noise * 0.05) * stripe);
  if (Math.sin(s.y * 31 + s.x * 7) > 0.978) { s.r *= 0.72; s.g *= 0.78; }
};
const rootPaint: Paint = s => {
  const grit = 0.82 + s.noise * 0.24;
  rgb(s, 0.62 * grit, 0.52 * grit, 0.37 * grit);
  s.shade = 0.88;
};
function leafPaint(back: boolean, variation: number): Paint {
  return s => {
    const u = s.u, across = s.v * 2 - 1;
    const vein = Math.exp(-Math.abs(across) * 95);
    const branches = Math.pow(Math.max(0, Math.cos((u * 11 - Math.abs(across) * 0.59) * TAU)), 40)
      * (1 - Math.abs(across)) * 0.06;
    const edge = smooth(0.86, 1, Math.abs(across));
    const wrinkle = Math.sin(u * 110 + across * 9) * 0.012;
    const mottling = (s.noise - 0.5) * 0.075;
    const old = variation * (0.3 + u * 0.7);
    rgb(s, 0.44 + old * 0.16 + vein * 0.12 + branches + edge * 0.04 + mottling,
      0.57 + old * 0.08 + vein * 0.12 + branches + wrinkle + mottling,
      0.40 + old * 0.01 + vein * 0.06 + branches * 0.35 + mottling);
    if (back) { s.r += 0.065; s.g += 0.035; s.b += 0.045; }
    s.shade = 0.87 + 0.13 * Math.sin(u * Math.PI);
  };
}
function soilHeight(x: number, z: number): number {
  return 0.017 + 0.095 * noise(x * 5 + 10, 7, z * 7) + 0.033 * noise(x * 23, 1, z * 23)
    - 0.024 * Math.cos(x * 8 - z * 6);
}
function addSoil(model: SurfaceModel, rng: () => number): void {
  model.patch(64, 180, (u, v, out) => {
    islandXY(u, v, true, out);
    out[1] = soilHeight(out[0], out[2]) - smooth(0.65, 1, u) * (0.08 + 0.04 * Math.sin(v * 49));
  }, { region: REGION.ground, paint: soil, grain: 0.012, flip: true, wrapV: true });
  model.patch(30, 180, (u, v, out) => {
    islandXY(1 - 0.26 * u + Math.sin(v * 93 + u * 8) * 0.025 * Math.sin(u * Math.PI), v, true, out);
    const top = soilHeight(out[0], out[2]) - 0.08 - 0.04 * Math.sin(v * 49);
    out[1] = mix(top, -0.28 - 0.08 * Math.sin(v * 29) ** 2, u);
    out[0] += Math.sin(v * 371 + u * 31) * 0.008;
  }, { region: REGION.ground, paint: soil, grain: 0.009, density: 0.8, wrapV: true, flip: true });
  model.patch(40, 150, (u, v, out) => {
    islandXY(u * 0.74, v, true, out);
    out[1] = -0.26 - 0.09 * noise(out[0] * 9, 12, out[2] * 12);
  }, { region: REGION.ground, paint: soil, grain: 0.010, density: 0.60, wrapV: true });
  for (let i = 0; i < 65; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * 0.91;
    const x = Math.cos(a) * r * 0.84, z = Math.sin(a) * r * 0.61;
    const size = 0.012 + rng() ** 2 * 0.061;
    model.ellipsoid([x, soilHeight(x, z) - size * 0.16, z], [size, size * 0.61, size * 0.83],
      { region: REGION.ground, paint: soil, grain: 0.005, density: 1.15 }, 0.15);
  }
}

/** Curved, twisted, pointed leaf blade with independent upper and lower surfaces. */
function addLeaf(model: SurfaceModel, origin: Point, angle: number, length: number, width: number,
  lift: number, droop: number, variation: number, region: number = REGION.leaves): void {
  const dx = Math.cos(angle), dz = Math.sin(angle), twist = Math.sin(angle * 3.4 + origin[1]) * 0.55;
  const map = (back: boolean): MapSurface => (u, v, out) => {
    const a = v * 2 - 1;
    const blade = Math.pow(Math.sin(Math.PI * u), 0.83) * (1 - u * 0.22);
    const w = width * blade * a;
    const bow = Math.sin(Math.PI * u) * length * 0.045;
    out[0] = origin[0] + dx * length * u - dz * (w * Math.cos(twist * u) + bow);
    out[2] = origin[2] + dz * length * u + dx * (w * Math.cos(twist * u) + bow);
    out[1] = origin[1] + length * (lift * u + 0.17 * Math.sin(Math.PI * u) - droop * u * u)
      + w * Math.sin(twist * u) + width * 0.18 * (1 - Math.abs(a)) * Math.sin(Math.PI * u)
      + 0.003 * a * a * Math.sin(u * 53 + a * 3) * blade + (back ? -0.0011 : 0.0011);
  };
  for (let side = 0; side < 2; side++) {
    model.patch(length > 0.15 ? 40 : 14, 12, map(!!side), { region, paint: leafPaint(!!side, variation),
      grain: 0.0008, sheen: 0.015, flip: !side, density: side ? 0.7 : 1, twoSided: true });
  }
  if (length > 0.15) {
    const line: Knot[] = [];
    const p = new Float64Array(3), evalLeaf = map(false);
    for (let i = 0; i <= 7; i++) {
      evalLeaf(i / 7, 0.5, p);
      line.push([p[0], p[1] + 0.001, p[2], mix(0.0024, 0.0005, i / 7)]);
    }
    model.tube(line, { region, paint: stemPaint, grain: 0.00035, density: 1.4 }, 32, 6);
  }
}

function addRoots(model: SurfaceModel, rng: () => number): void {
  const options = { region: REGION.roots, paint: rootPaint, grain: 0.00065 };
  for (let i = 0; i < 7; i++) {
    const theta = i * TAU / 7 + rng() * 0.3;
    const dx = Math.cos(theta), dz = Math.sin(theta);
    const reach = 0.35 + rng() * 0.39, depth = 0.63 + rng() * 0.28;
    const primary: Knot[] = [
      [-0.06 + dx * 0.03, -0.16, dz * 0.035, 0.022],
      [-0.06 + dx * 0.12, -0.36, dz * 0.10, 0.014],
      [-0.06 + dx * reach * 0.55, -depth * 0.78, dz * reach * 0.46, 0.008],
      [-0.06 + dx * reach, -depth, dz * reach * 0.75, 0.0012],
    ];
    model.tube(primary, options, 54, 9);
    const p = new Float64Array(4);
    for (let j = 0; j < 4; j++) {
      curve(primary, 0.30 + j * 0.155, p);
      const a = theta + (j % 2 ? 1 : -1) * (0.5 + rng() * 0.75);
      const l = 0.14 + rng() * 0.22;
      const sx = Math.cos(a), sz = Math.sin(a);
      const child: Knot[] = [[p[0], p[1], p[2], 0.0055],
        [p[0] + sx * l * 0.55, p[1] - 0.07, p[2] + sz * l * 0.50, 0.003],
        [p[0] + sx * l, p[1] - 0.14 - rng() * 0.09, p[2] + sz * l, 0.00055]];
      model.tube(child, options, 25, 6);
      for (let k = 0; k < 2; k++) {
        const q = new Float64Array(4);
        curve(child, 0.43 + k * 0.23, q);
        const turn = a + (k ? 0.85 : -0.85), h = 0.055 + rng() * 0.07;
        model.tube([[q[0], q[1], q[2], 0.0017],
          [q[0] + Math.cos(turn) * h * 0.6, q[1] - 0.03, q[2] + Math.sin(turn) * h * 0.6, 0.0010],
          [q[0] + Math.cos(turn) * h, q[1] - h * 0.8, q[2] + Math.sin(turn) * h, 0.00035]],
        { ...options, density: 1.7, grain: 0.0003 }, 14, 5);
      }
    }
  }
}

function flowerPaint(back: boolean, hue: number): Paint {
  return s => {
    const a = s.v * TAU, u = s.u;
    const flute = (Math.cos(a * 5) + 1) * 0.5;
    const veins = Math.pow(Math.max(0, Math.cos(a * 25 + u * 4)), 14) * 0.10 * u;
    const throat = smooth(0.15, 0.70, u);
    const tissue = (s.noise - 0.5) * 0.09 + Math.sin(u * 190 + a * 8) * 0.013;
    rgb(s, mix(0.32, 0.58 + hue * 0.05, throat) + flute * 0.05 - veins + tissue,
      mix(0.16, 0.40 + hue * 0.03, throat) + flute * 0.03 - veins * 0.5 + tissue,
      mix(0.40, 0.76, throat) + flute * 0.035 - veins * 0.4 + tissue);
    if (back) { s.r *= 0.89; s.g *= 0.92; s.b *= 0.92; }
    s.shade = 0.79 + 0.21 * throat;
  };
}

/** Five-lobed fused corolla with an actual throat, thin fluted wall, sepals and stamens. */
function addFlower(model: SurfaceModel, origin: Point, direction: Point, radius: number, length: number, hue: number): void {
  const dl = Math.hypot(...direction), dx = direction[0] / dl, dy = direction[1] / dl, dz = direction[2] / dl;
  const bl = Math.hypot(dx, dz) || 1, bx = dz / bl, by = 0, bz = -dx / bl;
  const cx = dy * bz - dz * by, cy = dz * bx - dx * bz, cz = dx * by - dy * bx;
  for (let back = 0; back < 2; back++) {
    model.patch(48, 100, (u, v, out) => {
      const a = v * TAU, lobes = Math.cos(5 * a + 0.25);
      const flare = u * u * (0.88 + 0.12 * u);
      const r = (0.019 + radius * flare) * (1 + 0.145 * lobes * smooth(0.48, 1, u));
      const fluting = 0.010 * Math.cos(10 * a + u * 2) * u * u;
      const axial = length * u - 0.035 * (0.5 + 0.5 * lobes) * u ** 6
        + 0.018 * Math.sin(a * 5 + 0.7) * u ** 4 + back * 0.0015;
      const rx = bx * Math.cos(a) + cx * Math.sin(a);
      const ry = by * Math.cos(a) + cy * Math.sin(a);
      const rz = bz * Math.cos(a) + cz * Math.sin(a);
      out[0] = origin[0] + dx * axial + rx * (r + fluting);
      out[1] = origin[1] + dy * axial + ry * (r + fluting);
      out[2] = origin[2] + dz * axial + rz * (r + fluting);
    }, { region: REGION.flowers, paint: flowerPaint(!!back, hue), grain: 0.0007,
      twoSided: true, flip: !!back, density: back ? 0.70 : 1, wrapV: true });
  }
  for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5;
    const sx = bx * Math.cos(a) + cx * Math.sin(a), sy = cy * Math.sin(a), sz = bz * Math.cos(a) + cz * Math.sin(a);
    model.tube([
      [origin[0] - dx * 0.038, origin[1] - dy * 0.038, origin[2] - dz * 0.038, 0.0065],
      [origin[0] + sx * 0.032, origin[1] + sy * 0.032, origin[2] + sz * 0.032, 0.0055],
      [origin[0] + dx * 0.078 + sx * 0.038, origin[1] + dy * 0.078 + sy * 0.038,
        origin[2] + dz * 0.078 + sz * 0.038, 0.0005],
    ], { region: REGION.stem, paint: stemPaint, grain: 0.0004 }, 20, 7);
  }
  const pollen: Paint = s => rgb(s, 0.87 + s.noise * 0.05, 0.73 + s.noise * 0.06, 0.36 + s.noise * 0.05);
  for (let i = 0; i < 4; i++) {
    const a = i * TAU / 4, r = 0.012;
    const tip: Point = [origin[0] + dx * length * 0.72 + bx * Math.cos(a) * r,
      origin[1] + dy * length * 0.72 + cy * Math.sin(a) * r,
      origin[2] + dz * length * 0.72 + (bz * Math.cos(a) + cz * Math.sin(a)) * r];
    model.tube([[origin[0], origin[1], origin[2], 0.0015], [tip[0], tip[1], tip[2], 0.0010]],
      { region: REGION.flowers, paint: pollen, grain: 0.0002, density: 2 }, 12, 5);
    model.ellipsoid(tip, [0.004, 0.006, 0.004], { region: REGION.flowers, paint: pollen, density: 3, grain: 0.0002 });
  }
}

function addUnderstory(model: SurfaceModel, rng: () => number): void {
  for (let i = 0; i < 52; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * 0.84;
    const x = Math.cos(a) * r * 0.89, z = Math.sin(a) * r * 0.58, y = soilHeight(x, z);
    const height = 0.025 + rng() ** 2 * 0.095;
    model.tube([[x, y, z, 0.002], [x + Math.sin(a) * 0.025, y + height, z, 0.0006]],
      { region: REGION.vegetation, paint: stemPaint, grain: 0.0006 }, 10, 5);
    for (let side = 0; side < 2; side++) {
      addLeaf(model, [x, y + height * 0.6, z], a + Math.PI * side,
        0.028 + rng() * 0.042, 0.008 + rng() * 0.006, 0.40, 0.28, rng(), REGION.vegetation);
    }
  }
}

/** Botanical reconstruction: spatial stalks, lanceolate leaves, fluted corollas and exposed roots. */
export function buildBotanical(count: number): ParticleData {
  validateCount(count);
  const model = new SurfaceModel(), rng = randomSource(0x60b07a);
  addSoil(model, rng);
  addRoots(model, rng);
  const main: Knot[] = [
    [-0.06, -0.10, 0.01, 0.032], [-0.055, 0.41, 0.01, 0.028], [-0.13, 0.96, 0.065, 0.023],
    [-0.17, 1.40, 0.02, 0.020], [-0.32, 1.91, -0.015, 0.016], [-0.43, 2.39, -0.005, 0.013],
    [-0.35, 2.74, 0.025, 0.010], [-0.39, 2.91, 0.005, 0.007],
  ];
  const secondary: Knot[] = [
    [0.22, 0.025, 0.03, 0.020], [0.36, 0.48, -0.065, 0.017], [0.30, 0.91, -0.11, 0.014],
    [0.38, 1.33, -0.12, 0.011], [0.28, 1.74, -0.13, 0.008], [0.29, 2.20, -0.12, 0.004],
  ];
  const stemOptions = { region: REGION.stem, paint: stemPaint, grain: 0.0008, sheen: 0.025 };
  model.tube(main, stemOptions, 160, 12);
  model.tube(secondary, stemOptions, 110, 10);
  const point = new Float64Array(4);
  // Alternating narrow blades, with occasional near-opposite partners; no spherical foliage clusters.
  for (let i = 0; i < 12; i++) {
    const u = 0.17 + i * 0.067;
    curve(main, u, point);
    const angle = i * 2.48 + 0.22;
    const length = (0.43 + rng() * 0.28) * (1 - Math.max(0, u - 0.60) * 0.83);
    const leafStart: Point = [point[0] + Math.cos(angle) * 0.040, point[1] + 0.012, point[2] + Math.sin(angle) * 0.040];
    model.tube([[point[0], point[1], point[2], 0.005], [leafStart[0], leafStart[1], leafStart[2], 0.003]], stemOptions, 8, 6);
    addLeaf(model, leafStart, angle, length, 0.045 + rng() * 0.024,
      u > 0.7 ? 0.4 : 0.12, u > 0.7 ? 0.31 : 0.57, 0.10 + rng() * 0.38);
    if (i === 3 || i === 6 || i === 9) {
      addLeaf(model, [point[0], point[1] + 0.028, point[2]], angle + 2.7,
        length * 0.73, 0.045, 0.34, 0.34, 0.14);
    }
    // Slight swollen leaf nodes remain botanical rather than a perfectly straight tube.
    model.ellipsoid([point[0], point[1], point[2]], [point[3] * 1.14, 0.018, point[3] * 1.14], stemOptions);
  }
  for (let i = 0; i < 7; i++) {
    const u = 0.20 + i * 0.116;
    curve(secondary, u, point);
    addLeaf(model, [point[0], point[1], point[2]], 0.5 + i * 2.55,
      0.25 + rng() * 0.18, 0.031 + rng() * 0.013, 0.35, 0.45, 0.25 + rng() * 0.35);
  }
  const bloomSpecs: { branch: Knot[]; axis: Point; radius: number; length: number; hue: number }[] = [
    { branch: [[-0.365, 2.81, 0.018, 0.007], [-0.51, 2.91, 0.05, 0.005], [-0.67, 2.94, 0.09, 0.004]],
      axis: [-0.30, 0.40, 0.87], radius: 0.185, length: 0.15, hue: 0.15 },
    { branch: [[-0.39, 2.26, -0.01, 0.008], [-0.60, 2.30, 0.055, 0.005], [-0.75, 2.36, 0.12, 0.004]],
      axis: [-0.40, 0.26, 0.88], radius: 0.176, length: 0.15, hue: 0.0 },
    { branch: [[0.31, 1.64, -0.13, 0.007], [0.49, 1.80, -0.07, 0.005], [0.62, 1.86, 0.015, 0.0035]],
      axis: [0.45, 0.35, 0.82], radius: 0.147, length: 0.13, hue: -0.15 },
    { branch: [[-0.37, 2.70, 0.02, 0.005], [-0.20, 2.78, -0.15, 0.0035], [-0.13, 2.85, -0.21, 0.003]],
      axis: [0.4, 0.46, -0.79], radius: 0.125, length: 0.12, hue: 0.2 },
  ];
  for (const bloom of bloomSpecs) {
    model.tube(bloom.branch, stemOptions, 40, 8);
    const end = bloom.branch[bloom.branch.length - 1];
    addFlower(model, [end[0], end[1], end[2]], bloom.axis, bloom.radius, bloom.length, bloom.hue);
  }
  // Unopened terminal bud is a pointed striated spindle, not another flower-colored sphere.
  model.lathe(0.29, -0.12, [[0.003, 2.16], [0.017, 2.19], [0.020, 2.23], [0.010, 2.27], [0, 2.31]],
    { region: REGION.stem, paint: stemPaint, grain: 0.0007 });
  addUnderstory(model, rng);
  return model.sample('Purple ruellia · reference reconstruction', count, 0x72f10a6,
    [0.38, 0, 0, 0, 0, 0, 0.085, 0.085, 0.265, 0.155, 0.030, 0], false);
}

function validateCount(count: number): void {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError('Particle count must be a non-negative safe integer.');
}

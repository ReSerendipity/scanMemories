export type SceneKind = 'lamp' | 'botanical' | 'custom';
export type MotionKind = 'vortex' | 'wind';

export interface ParticleData {
  name: string;
  count: number;
  positions: Float32Array;
  colors: Float32Array;
  regions: Float32Array;
  seeds: Float32Array;
}

export interface SceneSettings {
  pointSize: number;
  intensity: number;
  turbulence: number;
  flowStrength: number;
  speed: number;
  revealEnd: number;
  disperseStart: number;
  photoStart: number;
  cameraOrbit: number;
  exposure: number;
  background: string;
  quality: 'standard' | 'high';
  motion: MotionKind;
}

export interface ProjectRecord {
  version: 1;
  title: string;
  scene: SceneKind;
  duration: number;
  settings: SceneSettings;
  caption: string;
  dateLabel: string;
  photoDataUrl: string | null;
}

export const PARAMETER_LIMITS = {
  pointSize: [0.4, 3.2],
  intensity: [0.3, 2],
  turbulence: [0, 1.5],
  flowStrength: [0, 2],
  speed: [0.25, 2],
  revealEnd: [1, 12],
  disperseStart: [3, 20],
  photoStart: [10, 24],
  cameraOrbit: [0, 1.5],
  exposure: [0.3, 2],
} as const;

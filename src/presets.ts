import type { ProjectRecord, SceneKind, SceneSettings } from './types.ts';

const base: SceneSettings = {
  pointSize: 1.8,
  intensity: 1,
  turbulence: 0.42,
  flowStrength: 1,
  speed: 1,
  revealEnd: 3.3,
  disperseStart: 7.2,
  photoStart: 18,
  cameraOrbit: 0.62,
  exposure: 1.05,
  background: '#000000',
  quality: 'high',
  motion: 'vortex',
};

export function createPreset(scene: SceneKind): ProjectRecord {
  return {
    version: 1,
    title: scene === 'lamp' ? '一盏灯，一段记忆' : scene === 'botanical' ? '风经过的地方' : '未命名记忆',
    scene,
    duration: 26,
    settings: {
      ...base,
      ...(scene === 'botanical' ? { revealEnd: 10.8, disperseStart: 11.5, photoStart: 17.8, motion: 'wind' as const, cameraOrbit: 0.35, pointSize: 1.2 } : {}),
    },
    caption: scene === 'lamp' ? '灯亮起来的时候，时间慢了一些。\n让温暖的片刻，重新聚拢。' : scene === 'botanical' ? '风经过，花朵轻轻摇曳。\n把一个清晨，留在流动的光里。' : '让此刻，成为可以重返的记忆。',
    dateLabel: '2026.10.01',
    photoDataUrl: null,
  };
}

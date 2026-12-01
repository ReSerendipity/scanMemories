import './style.css';
import { buildBotanical, buildLamp } from './models.ts';
import { ParticleStage } from './renderer.ts';
import { createPreset } from './presets.ts';
import { importImageRelief, importPointAsset, parseProject, PointAssetImportError, readPhoto, serializeProject } from './project-io.ts';
import { PARAMETER_LIMITS, type ParticleData, type ProjectRecord, type SceneKind, type SceneSettings } from './types.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const projects = new Map<SceneKind, ProjectRecord>();
const builtins = new Map<string, ParticleData>();
const dirtyScenes = new Set<SceneKind>();
let project = createPreset('lamp');
let asset: ParticleData;
let customAsset: ParticleData | undefined;
let stage: ParticleStage;
let time = 5.3;
let playing = false;
let isLoading = false;
let loadToken = 0;
let importOperation = 0;
let photoOperation = 0;
let toastTimer = 0;
let frameHandle = 0;
let previousTime = 0;
let lastStatus = 0;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function toast(message: string, error = false) {
  window.clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').classList.toggle('error', error);
  $('toast').hidden = false;
  toastTimer = window.setTimeout(() => $('toast').hidden = true, error ? 6500 : 3500);
}

function fail(error: unknown) {
  toast(error instanceof Error ? error.message : '操作未完成，请检查素材文件。', true);
}

function dirty() {
  dirtyScenes.add(project.scene);
  $('dirty-indicator').textContent = '未保存';
}

function loading(value: boolean, detail = '') {
  isLoading = value;
  $('loading').hidden = !value;
  $('loading-detail').textContent = detail;
  ['play', 'replay', 'save-project', 'capture'].forEach(id => ($<HTMLButtonElement>(id).disabled = value));
}

function setPlaying(value: boolean) {
  playing = value && !isLoading;
  if (playing && time >= project.duration) time = 0;
  $<HTMLButtonElement>('play').setAttribute('aria-label', playing ? '暂停' : '播放');
  $('play-icon').textContent = playing ? 'Ⅱ' : '▶';
  $('presentation-play').textContent = playing ? '暂停' : '播放';
  if (playing && $('free-camera').getAttribute('aria-pressed') === 'true') setFree(false);
}

function setFree(value: boolean) {
  stage.setFreeCamera(value);
  $('free-camera').setAttribute('aria-pressed', String(value));
  $('free-camera').textContent = value ? '返回演出镜头' : '自由观察';
  if (value) setPlaying(false);
}

function seek(value: number) {
  time = Math.max(0, Math.min(project.duration, value));
  updateVisuals();
  stage.render(time);
}

function seconds(value: number) {
  return `${Math.floor(value / 60).toString().padStart(2, '0')}:${(value % 60).toFixed(1).padStart(4, '0')}`;
}

function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function phaseName() {
  const s = project.settings;
  return time < s.revealEnd ? project.scene === 'botanical' ? '生长显形' : '扫描显形' : time < s.disperseStart ? '静物停留' : time < s.photoStart ? s.motion === 'wind' ? '随风漂散' : '螺旋回归' : '记忆浮现';
}

function updateVisuals() {
  $('current-time').textContent = seconds(time);
  $<HTMLInputElement>('seek').value = String(time);
  $('playhead').style.left = `${time / project.duration * 100}%`;
  $('phase-name').textContent = phaseName();
  $('hud-time').textContent = `${seconds(time)} / ${seconds(project.duration)}`;
  const start = project.settings.photoStart;
  const layer = document.querySelector<HTMLElement>('.memory-layer')!;
  layer.style.opacity = String(smooth(start, start + .8, time) * (1 - smooth(project.duration - .8, project.duration, time)));
  layer.style.setProperty('--photo-opacity', String(smooth(start + .45, start + 2, time)));
  layer.style.setProperty('--copy-opacity', String(smooth(start + 1.8, start + 3.3, time)));
  layer.setAttribute('aria-hidden', String(time < start));
  const endCard = $('end-card');
  const showEndCard = document.body.classList.contains('presentation') && time >= project.duration && !playing;
  if (showEndCard !== !endCard.hidden) {
    endCard.hidden = !showEndCard;
    if (showEndCard) $('end-card-subtitle').textContent = `${project.title || '未命名记忆'} · ${seconds(project.duration)}`;
  }
}

function syncUI() {
  $<HTMLSelectElement>('scene-picker').value = project.scene;
  $('document-title').textContent = project.title;
  $('dirty-indicator').textContent = dirtyScenes.has(project.scene) ? '未保存' : '';
  $('scene-title').textContent = project.scene === 'lamp' ? '暖灯 · 夜晚' : project.scene === 'botanical' ? '花影 · 清晨' : '我的场景';
  $<HTMLInputElement>('project-title').value = project.title;
  $<HTMLInputElement>('date-label').value = project.dateLabel;
  $<HTMLTextAreaElement>('caption').value = project.caption;
  $('memory-caption').textContent = project.caption;
  $('memory-date').textContent = project.dateLabel;
  const photo = $<HTMLImageElement>('memory-photo');
  const photoSrc = project.photoDataUrl;
  if (photoSrc) { photo.src = photoSrc; photo.hidden = false; }
  else { photo.removeAttribute('src'); photo.hidden = true; }
  $('clear-photo').hidden = !project.photoDataUrl;
  document.querySelectorAll<HTMLButtonElement>('[data-scene]').forEach(button => button.classList.toggle('selected', button.dataset.scene === project.scene));
  document.querySelectorAll<HTMLButtonElement>('[data-motion]').forEach(button => button.classList.toggle('active', button.dataset.motion === project.settings.motion));
  document.querySelectorAll<HTMLInputElement>('[data-setting]').forEach(input => {
    const key = input.dataset.setting as keyof typeof PARAMETER_LIMITS;
    input.value = String(project.settings[key]);
    $(`${key}-value`).textContent = project.settings[key].toFixed(2);
  });
  document.querySelectorAll<HTMLInputElement>('[data-time]').forEach(input => input.value = String(project.settings[input.dataset.time as 'revealEnd' | 'disperseStart' | 'photoStart']));
  $<HTMLSelectElement>('quality').value = project.settings.quality;
  $<HTMLSelectElement>('quality').disabled = project.scene === 'custom';
  $<HTMLSelectElement>('speed').value = String(project.settings.speed);
  $<HTMLInputElement>('background').value = project.settings.background;
  $('background-value').textContent = project.settings.background;
  $<HTMLInputElement>('seek').max = String(project.duration);
  $('total-time').textContent = seconds(project.duration);
  const times = [project.settings.revealEnd, project.settings.disperseStart - project.settings.revealEnd, project.settings.photoStart - project.settings.disperseStart, project.duration - project.settings.photoStart];
  document.querySelectorAll<HTMLElement>('.phase-band').forEach((band, i) => band.style.flex = String(times[i]));
  if (customAsset) {
    document.querySelector<HTMLElement>('.custom-card')!.hidden = false;
    $('custom-name').textContent = customAsset.name;
    document.querySelector<HTMLOptionElement>('#scene-picker option[value="custom"]')!.hidden = false;
  }
  updateVisuals();
}

async function loadScene(next: ProjectRecord, initialTime = 0) {
  const token = ++loadToken;
  ++importOperation;
  ++photoOperation;
  setPlaying(false);
  loading(true, next.scene === 'custom' ? '准备导入的点云…' : '表面采样 · 材质颜色 · 空间分组');
  await new Promise(resolve => setTimeout(resolve, 50));
  try {
    const count = next.settings.quality === 'high' ? 1_300_000 : 550_000;
    const key = `${next.scene}:${count}`;
    let nextAsset: ParticleData;
    if (next.scene === 'custom') {
      if (!customAsset) throw new Error('请先导入 GLB 模型或 PLY 点云。');
      nextAsset = customAsset;
    } else {
      const oldKey = [...builtins.keys()].find(k => k.startsWith(next.scene) && k !== key);
      if (oldKey) builtins.delete(oldKey);
      nextAsset = builtins.get(key) ?? (next.scene === 'lamp' ? buildLamp(count) : buildBotanical(count));
      builtins.set(key, nextAsset);
    }
    if (token !== loadToken) return;
    project = next;
    asset = nextAsset;
    stage.setData(asset, project);
    setFree(false);
    time = Math.max(0, Math.min(next.duration, initialTime));
    syncUI();
    stage.render(time);
    $('point-count').textContent = `${asset.count.toLocaleString()} points`;
    $('hud-points').textContent = `${asset.count.toLocaleString()} POINTS`;
    loading(false);
  } catch (error) {
    if (token !== loadToken) return;
    loading(false);
    fail(error);
  }
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function presentation(value: boolean) {
  if (value) { clearTimeout(toastTimer); $('toast').hidden = true; $('stage').classList.remove('controls-visible'); }
  document.body.classList.toggle('presentation', value);
  $('leave-presentation').hidden = !value;
  $('presentation').setAttribute('aria-pressed', String(value));
  requestAnimationFrame(() => stage.resize());
}

function bindEvents() {
  let controlsTimer = 0;
  $('stage').addEventListener('pointermove', () => {
    $('stage').classList.add('controls-visible');
    clearTimeout(controlsTimer);
    controlsTimer = window.setTimeout(() => $('stage').classList.remove('controls-visible'), 1600);
  });
  $('scene-picker').addEventListener('change', () => {
    const choice = $<HTMLSelectElement>('scene-picker').value;
    if (choice === 'import') { $<HTMLInputElement>('model-file').click(); $<HTMLSelectElement>('scene-picker').value = project.scene; }
    else document.querySelector<HTMLButtonElement>(`[data-scene="${choice}"]`)?.click();
  });
  $('play').addEventListener('click', () => setPlaying(!playing));
  $('presentation-play').addEventListener('click', () => setPlaying(!playing));
  const replay = () => { seek(0); setPlaying(true); };
  $('replay').addEventListener('click', replay);
  $('presentation-replay').addEventListener('click', replay);
  $('end-replay').addEventListener('click', replay);
  $('end-leave').addEventListener('click', () => presentation(false));
  $('seek').addEventListener('input', () => seek(Number($<HTMLInputElement>('seek').value)));
  $('free-camera').addEventListener('click', () => setFree($('free-camera').getAttribute('aria-pressed') !== 'true'));
  $('toggle-hud').addEventListener('click', () => {
    const hud = document.querySelector<HTMLElement>('.stage-hud')!;
    hud.hidden = !hud.hidden;
    $('toggle-hud').setAttribute('aria-pressed', String(!hud.hidden));
  });
  $('presentation').addEventListener('click', () => presentation(true));
  $('leave-presentation').addEventListener('click', () => presentation(false));
  $('close-inspector').addEventListener('click', () => {
    document.body.classList.remove('inspect-open');
    $('toggle-inspector').setAttribute('aria-expanded', 'false');
  });
  $('toggle-inspector').addEventListener('click', () => {
    const open = document.body.classList.toggle('inspect-open');
    $('toggle-inspector').setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll<HTMLButtonElement>('[data-scene]').forEach(button => button.addEventListener('click', async () => {
    const scene = button.dataset.scene as SceneKind;
    if (scene === project.scene || isLoading) return;
    projects.set(project.scene, structuredClone(project));
    await loadScene(projects.get(scene) ?? createPreset(scene), scene === 'botanical' ? 14 : 5.3);
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-motion]').forEach(button => button.addEventListener('click', () => {
    project.settings.motion = button.dataset.motion as SceneSettings['motion'];
    stage.updateSettings(project); syncUI(); dirty();
  }));
  document.querySelectorAll<HTMLInputElement>('[data-setting]').forEach(input => input.addEventListener('input', () => {
    const key = input.dataset.setting as keyof typeof PARAMETER_LIMITS;
    project.settings[key] = Number(input.value);
    $(`${key}-value`).textContent = Number(input.value).toFixed(2);
    stage.updateSettings(project); dirty();
  }));
  document.querySelectorAll<HTMLInputElement>('[data-time]').forEach(input => input.addEventListener('change', () => {
    const key = input.dataset.time as 'revealEnd' | 'disperseStart' | 'photoStart';
    const settings = { ...project.settings, [key]: Number(input.value) };
    const [min, max] = PARAMETER_LIMITS[key];
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max || !(settings.revealEnd < settings.disperseStart && settings.disperseStart < settings.photoStart && settings.photoStart < project.duration)) {
      input.value = String(project.settings[key]);
      toast('请保持显形结束 < 释放开始 < 照片出现，并在输入范围内设置。', true);
      return;
    }
    project.settings = settings; stage.updateSettings(project); syncUI(); dirty();
  }));
  $('quality').addEventListener('change', async () => {
    if (isLoading) return;
    project.settings.quality = $<HTMLSelectElement>('quality').value as SceneSettings['quality'];
    dirty(); await loadScene(project, time);
  });
  $('background').addEventListener('input', () => {
    project.settings.background = $<HTMLInputElement>('background').value;
    $('background-value').textContent = project.settings.background;
    stage.updateSettings(project); dirty();
  });
  $('speed').addEventListener('change', () => { project.settings.speed = Number($<HTMLSelectElement>('speed').value); dirty(); });
  for (const [id, key] of [['project-title', 'title'], ['date-label', 'dateLabel'], ['caption', 'caption']] as const) {
    $(id).addEventListener('input', () => { project[key] = $<HTMLInputElement>(id).value; syncUI(); dirty(); });
  }
  $('reset-parameters').addEventListener('click', async () => {
    const defaults = createPreset(project.scene);
    project.settings = defaults.settings;
    project.duration = defaults.duration;
    dirty(); await loadScene(project, project.scene === 'botanical' ? 14 : 5.3);
    toast('粒子、运动与26秒时间轴已恢复默认；照片和文字保留。');
  });
  document.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach(button => button.addEventListener('click', () => {
    const target = { reveal: project.settings.revealEnd * .5, hold: project.settings.revealEnd + 1, flow: (project.settings.disperseStart + project.settings.photoStart) / 2, photo: project.settings.photoStart + 3.4 }[button.dataset.jump as 'reveal' | 'hold' | 'flow' | 'photo'];
    seek(target ?? 0);
  }));
  $('import-model').addEventListener('click', () => $<HTMLInputElement>('model-file').click());
  async function importModelFile(file: File) {
    const operation = ++importOperation;
    ++loadToken;
    ++photoOperation;
    setPlaying(false); loading(true, `读取 ${file.name}，只在本机处理…`);
    try {
      const imported = await importPointAsset(file, 550_000);
      if (operation !== importOperation) return;
      projects.set(project.scene, structuredClone(project));
      customAsset = imported;
      const next = createPreset('custom');
      next.settings.quality = 'standard';
      next.title = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
      dirtyScenes.add('custom');
      await loadScene(next, 5.3);
      toast(`已导入 ${imported.count.toLocaleString()} 个点；可以替换照片并编排动画。`);
    } catch (error) {
      if (operation === importOperation) {
        loading(false);
        const message = error instanceof Error ? error.message : '模型文件损坏或包含不支持的数据';
        const code = error instanceof PointAssetImportError ? `（${error.code}）` : '';
        toast(`导入失败${code}：${message}。当前场景未更改，可重新选择文件。`, true);
      }
    }
  }
  $('model-file').addEventListener('change', async () => {
    const input = $<HTMLInputElement>('model-file');
    const file = input.files?.[0];
    if (!file) return;
    try { await importModelFile(file); } finally { input.value = ''; }
  });
  const dropZone = $('stage');
  dropZone.addEventListener('dragover', event => {
    if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); dropZone.classList.add('drop-target'); }
  });
  dropZone.addEventListener('dragleave', event => {
    if (event.target === dropZone) dropZone.classList.remove('drop-target');
  });
  dropZone.addEventListener('drop', event => {
    event.preventDefault(); dropZone.classList.remove('drop-target');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (!/\.(ply|glb)$/i.test(file.name)) { toast('只支持 PLY 或 GLB 文件，拖入的 ' + file.name + ' 未导入。'); return; }
    void importModelFile(file);
  });
  window.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  window.addEventListener('drop', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  $('import-relief').addEventListener('click', () => $<HTMLInputElement>('relief-file').click());
  $('relief-file').addEventListener('change', async () => {
    const input = $<HTMLInputElement>('relief-file');
    const file = input.files?.[0];
    if (!file) return;
    const operation = ++importOperation;
    ++loadToken;
    ++photoOperation;
    setPlaying(false); loading(true, `单图浮雕 ${file.name}，只在本机处理…`);
    try {
      const imported = await importImageRelief(file, 300_000);
      const photo = await readPhoto(file);
      if (operation !== importOperation) return;
      projects.set(project.scene, structuredClone(project));
      customAsset = imported;
      const next = createPreset('custom');
      next.settings.quality = 'standard';
      next.settings.cameraOrbit = 0;
      next.settings.motion = 'wind';
      next.settings.flowStrength = 0.35;
      next.settings.turbulence = 0.2;
      next.settings.pointSize = 1.6;
      next.title = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
      next.photoDataUrl = photo;
      dirtyScenes.add('custom');
      await loadScene(next, 5.3);
      toast('已生成 2.5D 亮度浮雕：非真实深度，建议正面观看；可保存为项目。');
    } catch (error) { if (operation === importOperation) { loading(false); fail(error); } }
    finally { input.value = ''; }
  });
  $('import-photo').addEventListener('click', () => $<HTMLInputElement>('photo-file').click());
  $('photo-file').addEventListener('change', async () => {
    const input = $<HTMLInputElement>('photo-file');
    const file = input.files?.[0];
    if (!file) return;
    const operation = ++photoOperation;
    const targetProject = project;
    try {
      const dataUrl = await readPhoto(file);
      if (operation !== photoOperation || targetProject !== project) return;
      project.photoDataUrl = dataUrl;
      syncUI(); dirty(); seek(project.settings.photoStart + 3.5); setPlaying(false);
      toast('照片已替换，随项目文件一起保存。');
    } catch (error) { if (operation === photoOperation) fail(error); }
    finally { input.value = ''; }
  });
  $('clear-photo').addEventListener('click', () => { ++photoOperation; project.photoDataUrl = null; syncUI(); dirty(); });
  $('save-project').addEventListener('click', () => {
    try {
      const json = serializeProject(project, project.scene === 'custom' ? customAsset : undefined);
      download(new Blob([json], { type: 'application/json' }), `${(project.title || 'scan-memory').replace(/[<>:"/\\|?*]/g, '-').slice(0, 60)}.scanmem.json`);
      dirtyScenes.delete(project.scene); syncUI(); toast('项目已导出：参数、照片、文字及自定义点云均已包含。');
    } catch (error) { fail(error); }
  });
  $('open-project').addEventListener('click', () => $<HTMLInputElement>('project-file').click());
  $('project-file').addEventListener('change', async () => {
    const input = $<HTMLInputElement>('project-file');
    const file = input.files?.[0];
    if (!file) return;
    const operation = ++importOperation;
    ++loadToken;
    ++photoOperation;
    setPlaying(false);
    loading(true, '校验项目与内嵌素材…');
    try {
      if (file.size > 128 * 1024 * 1024) throw new Error('项目文件不能超过128 MiB。');
      const restored = parseProject(await file.text());
      if (restored.project.photoDataUrl) {
        const image = new Image();
        image.src = restored.project.photoDataUrl;
        try { await image.decode(); } catch { throw new Error('项目内嵌照片损坏，未替换当前项目。'); }
      }
      if (operation !== importOperation) return;
      projects.set(project.scene, structuredClone(project));
      if (restored.asset) customAsset = restored.asset;
      dirtyScenes.delete(restored.project.scene);
      await loadScene(restored.project, Math.min(restored.project.duration - .8, restored.project.settings.photoStart + 3.5));
      toast('项目已载入。');
    } catch (error) { if (operation === importOperation) { loading(false); fail(error); } }
    finally { input.value = ''; }
  });
  $('capture').addEventListener('click', async () => {
    try { stage.render(time); download(await stage.capture(), `scan-memory-${time.toFixed(2)}s.png`); toast('已导出三维画布PNG（不含照片与文字叠层）。'); }
    catch (error) { fail(error); }
  });
  $('about-button').addEventListener('click', () => $<HTMLDialogElement>('about-dialog').showModal());
  $('close-about').addEventListener('click', () => $<HTMLDialogElement>('about-dialog').close());
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { presentation(false); document.body.classList.remove('inspect-open'); }
    const editable = event.target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(event.target.tagName) || event.target.isContentEditable);
    if (event.code === 'Space' && !editable && !$<HTMLDialogElement>('about-dialog').open) { event.preventDefault(); setPlaying(!playing); }
  });
  window.addEventListener('beforeunload', event => { if (dirtyScenes.size) { event.preventDefault(); } });
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) { setPlaying(false); seek(project.settings.photoStart + 3.5); } });
}

function animate(now: number) {
  const delta = previousTime ? Math.min((now - previousTime) / 1000, .1) : 0;
  previousTime = now;
  if (playing && !isLoading) {
    time = Math.min(project.duration, time + delta * project.settings.speed);
    if (time >= project.duration) setPlaying(false);
  }
  if (!isLoading) { stage.render(time); updateVisuals(); }
  if (now - lastStatus > 600 && !isLoading) {
    const stats = stage.stats();
    $('fps').textContent = `${stats.fps} FPS`;
    lastStatus = now;
  }
  frameHandle = requestAnimationFrame(animate);
}

async function start() {
  try {
    stage = new ParticleStage($('stage'));
    bindEvents();
    await loadScene(project, reducedMotion.matches ? 22 : time);
    frameHandle = requestAnimationFrame(animate);
    Object.defineProperty(window, '__scanMemories', { value: {
      snapshot: () => ({ project: { ...project, photoDataUrl: project.photoDataUrl ? '[local image]' : null }, time, playing, loading: isLoading, stats: stage.stats(), width: stage.renderer.domElement.width, height: stage.renderer.domElement.height }),
    } });
  } catch (error) {
    loading(false);
    $('render-status').textContent = '无法启动三维渲染';
    toast('无法启动WebGL2，请在支持硬件加速的Chrome或Edge中打开。', true);
    console.error(error);
  }
}

window.addEventListener('pagehide', event => {
  if (event.persisted) { previousTime = 0; return; }
  cancelAnimationFrame(frameHandle);
  stage?.dispose();
});
void start();

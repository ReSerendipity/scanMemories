import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ParticleData, ProjectRecord } from './types.ts';

const vertexShader = `
attribute vec3 color;
attribute float region;
attribute float seed;
uniform float uTime;
uniform float uDuration;
uniform float uReveal;
uniform float uRelease;
uniform float uPhoto;
uniform float uSize;
uniform float uIntensity;
uniform float uTurbulence;
uniform float uFlow;
uniform float uBotanical;
uniform float uWind;
uniform float uHeight;
uniform float uPixelRatio;
uniform float uViewportHeight;
varying vec3 vColor;
varying float vAlpha;
float ease(float a, float b, float t) { return smoothstep(a,b,t); }
vec3 drift(vec3 p,float t) {
 return vec3(sin(p.y*2.3+t*1.4+seed*31.),cos(p.z*3.1-t+seed*17.),sin(p.x*2.6+t*.7+seed*19.));
}
void main() {
 float t=uTime;
 vec3 p=position;
 float growth=clamp(t/max(uReveal,.1),0.,1.);
 float level=mix(-.32,uHeight+.3,growth);
 float scan=1.-smoothstep(level-.025,level+.055,p.y);
 if(uBotanical>.5 && region>5.5 && region<6.5) scan=smoothstep(1.5,6.,t);
 float edge=exp(-abs(p.y-level)*32.);
 vAlpha=scan;
 vec3 c=color*uIntensity;
 float lit=smoothstep(uReveal,uReveal+.7,t);
 if(uBotanical<.5) c=mix(vec3(.15,.43,.52)*(0.55+seed*.6),c,lit);
 else c=mix(c*.24+vec3(.06,.13,.20),c,smoothstep(.5,2.2,t));
 c+=vec3(.6,1.1,1.3)*edge*(1.-lit)*1.6;
 if(uBotanical<.5) c+=vec3(.9,.62,.28)*exp(-pow((position.y-2.42)/.14,2.))*lit*.55;
 c*=.88+.24*fract(seed*97.3);
 vAlpha*=.82+.18*seed;
 if(uBotanical>.5) {
   float hole=fract(seed*137.17+position.y*2.3);
   float holeCut=(region>7.5&&region<9.5)?.30:.20;
   vAlpha*=smoothstep(holeCut,holeCut+.12,hole);
   c*=.9+.2*fract(seed*57.9);
 }
 if(uBotanical>.5 && (region>7.5 && region<9.5)) {
   float birth=(p.y+.2)/(uHeight+.4)*uReveal;
   float unfold=smoothstep(birth-.7,birth+.6,t);
   p.x*=mix(.35,1.,unfold);
   p.z*=mix(.3,1.,unfold);
 }
 float phase=clamp((t-uRelease)/max(uPhoto-uRelease,.2),0.,1.);
 float restore=smoothstep(.76,.98,phase);
 float release=0.;
 if(uWind<.5) {
   float delay=region<.5?3.+seed*1.5:region<1.5?max(0.,1.7-p.y)*1.1+seed*.5:region>3.5&&region<4.5?4.+seed*1.5:1.+seed*3.;
   float elapsed=(t-uRelease)-delay*(uPhoto-uRelease)/10.8;
   release=smoothstep(0.,1.3,elapsed)*(1.-restore)*uFlow;
   float angle=elapsed*1.8+seed*15.7;
   float radius=1.25+seed*.55+fract(seed*7.3)*.45;
   vec3 ring=vec3(.25+cos(angle)*radius,2.1+(fract(seed*13.7)-.5)*.55+sin(angle)*.18,sin(angle)*radius*.55);
   ring+=drift(position,t)*uTurbulence*.26;
   float collapse=smoothstep(.45,.74,phase);
   ring=mix(ring,vec3(.3,2.05,0.)+drift(position,t)*.40,collapse*.78);
   float dust=clamp(release,0.,1.)*(.55+.45*fract(seed*91.7));
   p=mix(p,ring,dust);
   c=mix(c,vec3(1.1,.58,.11)*(0.5+seed*.5),dust);
   float flash=exp(-pow((phase-.7222)/.018,2.));
   c+=vec3(2.4,1.8,.7)*flash;
 } else {
   float feather=region>8.5&&region<9.5?1.:region>7.5&&region<8.5?.35:region<.5?.05:.08;
   release=smoothstep(uRelease,uRelease+4.,t)*feather*uFlow;
   float age=mod(seed*8.+max(0.,t-uRelease)*.9,8.);
   float windMask=step(seed,feather*.4)*smoothstep(1.2,3.2,t-uRelease)*(1.-smoothstep(uPhoto-.2,uPhoto+2.,t));
   vec3 wind=vec3(age*.55,sin(age*.55+seed*6.)*.45-age*.12,sin(age*.4+seed*9.)*.5);
   wind+=drift(p,t)*uTurbulence*.3;
   p+=wind*windMask*uFlow;
   p.x+=sin(t*1.1+p.y*1.7)*.018*p.y*uFlow;
   vAlpha*=1.-windMask*smoothstep(6.,8.,age)*.9;
   c=mix(c,region>8.5?vec3(.69,.42,.91):vec3(.62,.61,.29),windMask*.55);
 }
 float finalMix=smoothstep(uPhoto,uPhoto+2.,t);
 p*=mix(1.,uBotanical>.5?.92:.85,finalMix);
 p.x+=finalMix*1.28;
 if(uBotanical<.5) { c=mix(c,vec3(.035,.09,.12)*(.5+seed*.7),finalMix*.96); vAlpha*=mix(1.,.35,finalMix); }
 else vAlpha*=mix(1.,.7,finalMix);
 float photoCloud=smoothstep(uPhoto-.5,uPhoto+.2,t)*(1.-smoothstep(uPhoto+1.,uPhoto+2.3,t));
 if(seed>.90) {
   vec3 target=vec3(-1.75+sin(seed*1571.)*.60,1.65+cos(seed*963.)*1.0,sin(seed*1837.)*.3);
   p=mix(p,target+drift(p,t)*.17,photoCloud);
   c+=vec3(.8,.7,.6)*photoCloud*1.2;
 }
 p+=drift(position,t*.16)*uTurbulence*.008;
 if(uBotanical>.5) p+=drift(position,t*.12)*uTurbulence*.02;
 vColor=c;
 vAlpha*=smoothstep(0.,.25,t)*(1.-smoothstep(uDuration-.8,uDuration,t));
 vec4 mvPosition=modelViewMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*mvPosition;
 gl_PointSize=clamp(uSize*uPixelRatio*(uViewportHeight/1080.)*6.5/max(-mvPosition.z,.1)*(0.72+seed*.45)*mix(1.,.8,finalMix),.6,8.);
}
`;

const fragmentShader = `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main() {
 float r=length(gl_PointCoord-.5)*2.;
 if(r>1. || vAlpha<.04) discard;
 float alpha=(1.-smoothstep(.48,1.,r))*vAlpha;
 if(alpha<.12) discard;
 gl_FragColor=vec4(vColor,alpha);
}
`;

export class ParticleStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 100);
  readonly scene = new THREE.Scene();
  readonly controls: OrbitControls;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private points?: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private observer: ResizeObserver;
  private freeCamera = false;
  private height = 3;
  private project?: ProjectRecord;
  private frameTimes: number[] = [];
  private lastFrame = 0;
  private target = new THREE.Vector3();
  private gradientTexture?: THREE.CanvasTexture;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setClearColor(0x030709, 1);
    this.renderer.domElement.setAttribute('aria-label', '实时三维粒子画布');
    container.prepend(this.renderer.domElement);
    this.camera.position.set(4, 3, 7);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enabled = false;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 15;
    this.controls.target.set(0, 1.5, 0);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.32, 0.5, 1.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container.parentElement!);
    this.resize();
  }

  setData(data: ParticleData, project: ProjectRecord) {
    if (this.points) {
      this.scene.remove(this.points);
      this.points.geometry.dispose();
      this.points.material.dispose();
    }
    let maxY = 0;
    for (let i = 1; i < data.positions.length; i += 3) maxY = Math.max(maxY, data.positions[i]);
    this.height = maxY;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geometry.setAttribute('region', new THREE.BufferAttribute(data.regions, 1));
    geometry.setAttribute('seed', new THREE.BufferAttribute(data.seeds, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 }, uDuration: { value: project.duration }, uReveal: { value: 3 }, uRelease: { value: 7 }, uPhoto: { value: 18 },
        uSize: { value: 1.3 }, uIntensity: { value: 1 }, uTurbulence: { value: 0.5 }, uFlow: { value: 1 },
        uBotanical: { value: 0 }, uWind: { value: 0 }, uHeight: { value: maxY },
        uPixelRatio: { value: this.renderer.getPixelRatio() }, uViewportHeight: { value: this.container.clientHeight },
      },
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
    this.project = project;
    this.updateSettings(project);
    this.frameTimes = [];
  }

  updateSettings(project: ProjectRecord) {
    this.project = project;
    if (!this.points) return;
    const s = project.settings;
    const uniforms = this.points.material.uniforms;
    uniforms.uReveal.value = s.revealEnd;
    uniforms.uRelease.value = s.disperseStart;
    uniforms.uPhoto.value = s.photoStart;
    uniforms.uSize.value = s.pointSize;
    uniforms.uIntensity.value = s.intensity;
    uniforms.uTurbulence.value = s.turbulence;
    uniforms.uFlow.value = s.flowStrength;
    uniforms.uWind.value = s.motion === 'wind' ? 1 : 0;
    uniforms.uBotanical.value = project.scene === 'botanical' ? 1 : 0;
    this.renderer.setClearColor(s.background, 1);
    this.renderer.toneMappingExposure = s.exposure;
    if (project.scene === 'botanical') {
      if (!this.gradientTexture) {
        const canvas = document.createElement('canvas');
        canvas.width = 2; canvas.height = 256;
        const ctx = canvas.getContext('2d')!;
        const gradient = ctx.createLinearGradient(0, 0, 0, 256);
        gradient.addColorStop(0, '#020409');
        gradient.addColorStop(0.45, '#0a0605');
        gradient.addColorStop(1, '#2a1608');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 2, 256);
        this.gradientTexture = new THREE.CanvasTexture(canvas);
        this.gradientTexture.colorSpace = THREE.SRGBColorSpace;
      }
      this.scene.background = this.gradientTexture;
    } else {
      this.scene.background = null;
    }
  }

  setFreeCamera(value: boolean) {
    this.freeCamera = value;
    this.controls.enabled = value;
    if (value) this.controls.target.copy(this.target);
  }

  render(time: number) {
    if (!this.points || !this.project) return;
    const project = this.project;
    const s = project.settings;
    const botanical = project.scene === 'botanical';
    this.points.material.uniforms.uTime.value = time;
    if (!this.freeCamera) {
      const finalMix = THREE.MathUtils.smoothstep(time, s.photoStart, s.photoStart + 2);
      const orbit = s.cameraOrbit;
      const angle = .19 + Math.sin(time * .20) * .19 * orbit + (!botanical ? Math.sin(time * .12) * .35 * orbit : 0);
      const focus = botanical ? THREE.MathUtils.smoothstep(time, 8, 10.8) * (1 - THREE.MathUtils.smoothstep(time, 12.5, 14.5)) : 0;
      const distance = THREE.MathUtils.lerp(botanical ? 8.4 : 5.6, botanical ? 4.6 : 4.2, focus);
      this.target.set(finalMix * .1, this.height * (botanical ? .34 : .42) + focus * 1.0, 0);
      this.camera.position.set(Math.sin(angle) * distance, this.height * (botanical ? .58 : .38) + (botanical ? 1.0 : .75) + focus * .2, Math.cos(angle) * distance);
      this.camera.lookAt(this.target);
    } else this.controls.update();
    const phase = (time - s.disperseStart) / (s.photoStart - s.disperseStart);
    const flash = s.motion === 'vortex' ? Math.exp(-(((phase - .7222) / .018) ** 2)) : 0;
    this.bloom.strength = .26 + flash * 1.8;
    this.composer.render();
    const now = performance.now();
    if (this.lastFrame) this.frameTimes.push(now - this.lastFrame);
    if (this.frameTimes.length > 120) this.frameTimes.shift();
    this.lastFrame = now;
  }

  capture(): Promise<Blob> {
    return new Promise((resolve, reject) => this.renderer.domElement.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法生成画布快照')), 'image/png'));
  }

  stats() {
    const frames = this.frameTimes.filter(t => t < 250);
    const average = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
    return { fps: average ? Math.round(1000 / average) : 0, points: this.points?.geometry.getAttribute('position').count ?? 0, geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures, frameSamples: frames.length };
  }

  resize() {
    const parent = this.container.parentElement!;
    const style = getComputedStyle(parent);
    const availableWidth = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const availableHeight = parent.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const width = Math.min(availableWidth, availableHeight * 16 / 9);
    const height = width * 9 / 16;
    if (width <= 0 || height <= 0) return;
    this.container.style.width = `${width}px`;
    this.container.style.height = `${height}px`;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    if (this.points) this.points.material.uniforms.uViewportHeight.value = height;
  }

  dispose() {
    this.observer.disconnect();
    this.controls.dispose();
    this.points?.geometry.dispose();
    this.points?.material.dispose();
    this.bloom.dispose();
    this.gradientTexture?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}

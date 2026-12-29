// Renderer, camera, sun, sky and seasons.
import * as T from '../../vendor/three.bundle.min.js';
import { U } from './material.js';
import { clamp, lerp, smoothstep } from '../core/util.js';
import { HALF } from '../sim/terrain.js';

const QUALITY = {
  low: { dpr: 1, shadow: 1024, aa: false, post: false },
  medium: { dpr: 1.5, shadow: 2048, aa: true, post: false },
  high: { dpr: 2, shadow: 4096, aa: true, post: false },
};
const C = (h) => new T.Color(h);
// Sky keys: hour, zenith, horizon, sun colour, sun strength, ambient strength
const SKY = [
  [0, C('#141d33'), C('#2b3a55'), C('#9db4de'), 1.5, 1.35],
  [4.6, C('#1b2744'), C('#46506e'), C('#9db4de'), 1.35, 1.25],
  [6, C('#5d7fae'), C('#e8b796'), C('#ffb27a'), 1.6, 0.75],
  [7.6, C('#6fa3cf'), C('#e9dcc6'), C('#ffe0b5'), 2.9, 0.95],
  [12.5, C('#5f9bd0'), C('#cfe0e4'), C('#fff3dd'), 3.5, 1.05],
  [16.5, C('#669cc9'), C('#e2ddcb'), C('#ffe6bd'), 3.1, 1.0],
  [18.6, C('#5a6fa3'), C('#eba883'), C('#ff9d62'), 2.1, 0.9],
  [20, C('#263252'), C('#6e5d78'), C('#c0a0cc'), 1.1, 1.0],
  [21.5, C('#161f38'), C('#2f3d5a'), C('#9db4de'), 1.45, 1.35],
  [24, C('#141d33'), C('#2b3a55'), C('#9db4de'), 1.5, 1.35],
];

export class Stage {
  constructor(canvas, quality = 'medium') {
    this.q = QUALITY[quality]; this.quality = quality;
    const r = this.renderer = new T.WebGLRenderer({ canvas, antialias: this.q.aa, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.dpr));
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene();
    this.scene.fog = new T.Fog(0xcfe0e4, 1500, 5200);
    this.camera = new T.PerspectiveCamera(36, 1, 2, 9000);
    this.cam = { x: 0, z: 0, yaw: 0.6, pitch: 0.85, dist: 620, tx: 0, tz: 0, tyaw: 0.6, tpitch: 0.85, tdist: 620, y: 0 };
    this.sun = new T.DirectionalLight(0xffffff, 3); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6; this.sun.shadow.radius = 2.2;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new T.HemisphereLight(0xcfe3f2, 0x8a7f62, 1); this.scene.add(this.hemi);
    this._sky();
    this.pmrem = new T.PMREMGenerator(r); this.envAt = -99;
    this.lockHour = null;
    this.resize();
  }
  _sky() {
    this.skyU = { top: { value: new T.Color() }, hor: { value: new T.Color() }, sun: { value: new T.Vector3(0, 1, 0) }, sunC: { value: new T.Color() }, night: { value: 0 }, plain: { value: 0 } };
    const mat = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 top,hor,sun,sunC; uniform float night,plain;
        float h(vec3 p){ return fract(sin(dot(p,vec3(12.98,78.23,37.72)))*43758.5453); }
        void main(){ vec3 n=normalize(d); float y=n.y; vec3 c=mix(hor,top,pow(clamp(y,0.,1.),.52));
          c=mix(c,hor*.93,smoothstep(0.,-.35,y)); float s=max(dot(n,sun),0.); c+=sunC*(pow(s,420.)*2.2*(1.-plain)+pow(s,14.)*.13+pow(s,3.)*.05);
          vec3 q=floor(n*190.); float st=step(.9972,h(q))*smoothstep(.05,.4,y)*night; c+=vec3(.8,.86,1.)*st*(.4+.6*h(q+3.))*(1.-plain);
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new T.Mesh(new T.SphereGeometry(100, 32, 20), mat); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
    this.envScene = new T.Scene(); this.envSky = new T.Mesh(this.sky.geometry, mat.clone()); this.envSky.material.uniforms = { ...this.skyU, plain: { value: 1 } };
    this.envSky.material.vertexShader = 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }'; this.envSky.material.toneMapped = false; this.envScene.add(this.envSky);
  }
  resize() { const w = window.innerWidth, h = window.innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.w = w; this.h = h; }

  setHour(h) {
    const hour = this.lockHour ?? h; this.hour = hour;
    let i = 0; while (i < SKY.length - 2 && SKY[i + 1][0] <= hour) i++;
    const a = SKY[i], b = SKY[i + 1], t = clamp((hour - a[0]) / (b[0] - a[0]));
    this.skyU.top.value.lerpColors(a[1], b[1], t); this.skyU.hor.value.lerpColors(a[2], b[2], t);
    this.scene.fog.color.copy(this.skyU.hor.value);
    const day = hour > 5.4 && hour < 19.9;
    // Sun by day, moon by night; both cross the sky so shadows always have a direction.
    const p = day ? (hour - 5.4) / 14.5 : ((hour < 6 ? hour + 24 : hour) - 19.9) / 9.5;
    const az = lerp(-1.25, 1.45, p) + 0.5, el = Math.sin(p * Math.PI) * (day ? 0.98 : 0.8) + 0.13;
    const v = this.sunDir ||= new T.Vector3(); v.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el) * -1).normalize();
    this.skyU.sun.value.copy(v);
    const fade = clamp(Math.min(p, 1 - p) * 9);
    this.sun.color.lerpColors(a[3], b[3], t); this.sun.intensity = lerp(a[4], b[4], t) * fade * 1.12;
    this.skyU.sunC.value.copy(this.sun.color).multiplyScalar(day ? 1 : 0.35);
    const amb = lerp(a[5], b[5], t); this.hemi.intensity = amb * 0.62;
    this.hemi.color.lerpColors(a[2], b[2], t).lerp(this.skyU.top.value, 0.5); this.hemi.groundColor.set(0x7d7458).multiplyScalar(0.35 + 0.5 * amb);
    const night = 1 - smoothstep(5.2, 6.8, hour) + smoothstep(18.2, 20, hour); U.uNight.value = clamp(night);
    // People go to bed: fewer lit windows in the small hours.
    U.uLit.value = clamp(night) * (hour < 5 ? lerp(0.55, 0.28, clamp(hour / 3)) : hour > 22 ? lerp(1, 0.55, (hour - 22) / 2) : 1);
    this.skyU.night.value = clamp(night);
    if (Math.abs(hour - this.envAt) > 0.8) { this.envAt = hour; const rt = this.pmrem.fromScene(this.envScene, 0.04, 1, 200); this.scene.environment = rt.texture; this.envRT?.dispose(); this.envRT = rt; }
    this.scene.environmentIntensity = 0.3 + 0.1 * amb;
  }
  /** Month 0 to 12 (fractional). */
  setSeason(m, on = true) {
    if (!on) { U.uSnow.value = U.uFall.value = 0; U.uDry.value = 0.3; return; }
    const d = (a) => { const x = Math.abs(((m - a + 18) % 12) - 6); return x; };
    U.uSnow.value = 1 - smoothstep(0.7, 1.7, d(0.6)); U.uFall.value = 1 - smoothstep(0.9, 1.9, d(10)); U.uDry.value = 1 - smoothstep(0.8, 2.2, d(7.4));
  }

  updateCamera(dt, terrain) {
    const c = this.cam, k = 1 - Math.exp(-dt * 11);
    c.tx = clamp(c.tx, -HALF, HALF); c.tz = clamp(c.tz, -HALF, HALF); c.tdist = clamp(c.tdist, 26, 2100); c.tpitch = clamp(c.tpitch, 0.16, 1.5);
    c.x = lerp(c.x, c.tx, k); c.z = lerp(c.z, c.tz, k); c.dist = lerp(c.dist, c.tdist, k); c.pitch = lerp(c.pitch, c.tpitch, k); c.yaw = lerp(c.yaw, c.tyaw, k);
    const gy = terrain ? Math.max(0, terrain.heightAt(c.x, c.z)) : 0; c.y = lerp(c.y, gy, 1 - Math.exp(-dt * 5));
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), px = c.x + Math.sin(c.yaw) * cp * c.dist, pz = c.z + Math.cos(c.yaw) * cp * c.dist; let py = c.y + sp * c.dist;
    if (terrain && terrain.inside(px, pz)) py = Math.max(py, terrain.heightAt(px, pz) + 5);
    this.camera.position.set(px, py, pz); this.camera.lookAt(c.x, c.y, c.z);
    this.camera.near = clamp(c.dist * 0.03, 1, 30); this.camera.far = 9000; this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
    // Fit the shadow volume to what is on screen.
    const R = clamp(c.dist * (0.75 + 0.35 * (1 - sp)), 60, 1250), sh = this.sun.shadow, s = this.sun, texel = (2 * R) / this.q.shadow;
    const cx = c.x - Math.sin(c.yaw) * R * 0.22 * cp, cz = c.z - Math.cos(c.yaw) * R * 0.22 * cp, v = this.sunDir || new T.Vector3(0.4, 0.8, 0.3);
    s.target.position.set(Math.round(cx / texel / 4) * texel * 4, c.y, Math.round(cz / texel / 4) * texel * 4); s.position.copy(s.target.position).addScaledVector(v, 1700);
    const o = sh.camera; if (o.right !== R) { o.left = -R; o.right = R; o.top = R; o.bottom = -R; o.near = 300; o.far = 3300; o.updateProjectionMatrix(); }
    sh.normalBias = clamp(texel * 1.4, 0.1, 1.6);
    this.scene.fog.near = 1300 + c.dist * 0.8; this.scene.fog.far = 5200 + c.dist * 1.6;
  }
  /** Ray through a screen point. */
  ray(sx, sy) {
    const r = this._ray ||= { o: new T.Vector3(), d: new T.Vector3() };
    r.o.setFromMatrixPosition(this.camera.matrixWorld); r.d.set((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1, 0.5).unproject(this.camera).sub(r.o).normalize();
    return r;
  }
  render() { this.renderer.render(this.scene, this.camera); }
}

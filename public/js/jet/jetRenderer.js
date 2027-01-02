// High-altitude 36km x 36km Three.js renderer for BATTLE STATION : JET (Direction A: WING-grade feel).
// Shader sky dome with sun halo, intimate chase camera, buffet shake, zoom & padlock,
// object-pooled smoke/vapor/fire particles, and true velocity-vector projection.
import * as THREE from 'three';
import { JET_MAP_HALF, getJetTerrainHeight } from '../../games/jet/jetTerrain.js';
import { getJetBasis } from '../../games/jet/JetWorld.js';
import { createCockpitFrame, createJetMesh } from './jetMesh.js';

function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(28000, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x164a96) },
      midColor: { value: new THREE.Color(0x5b97d6) },
      horizonColor: { value: new THREE.Color(0xd6e6f4) },
      sunDir: { value: new THREE.Vector3(0.55, 0.42, -0.72).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.25, h));
        col = mix(col, topColor, smoothstep(0.2, 0.85, h));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.92, 0.72) * pow(sunAmt, 240.0) * 1.4;
        col += vec3(1.0, 0.88, 0.70) * pow(sunAmt, 16.0) * 0.24;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return mesh;
}

export class JetRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xa5c6e2, 0.000044);

    this.camera = new THREE.PerspectiveCamera(66, window.innerWidth / Math.max(1, window.innerHeight), 0.4, 38000);
    this.scene.add(this.camera);

    this.skyDome = createSkyDome();
    this.scene.add(this.skyDome);

    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x3b4a3e, 0.95);
    const sun = new THREE.DirectionalLight(0xfff3d6, 1.9);
    sun.position.set(12000, 18000, -15000);
    this.scene.add(hemi, sun);

    this._buildEnvironment();
    this._buildTerrainAndClouds();

    this.jetMeshes = new Map();
    this.cockpitFrame = createCockpitFrame();
    this.camera.add(this.cockpitFrame);
    this.cockpitFrame.visible = false;

    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this._dynamic = [];

    // Object-pooled particle system (WING-grade zero-GC smoke, wingtip vapor & explosion puffs!)
    this.particles = [];
    this.particlePool = [];
    this.particleGeo = new THREE.IcosahedronGeometry(1, 0);
    this.maxParticles = 240;

    this._tmpVec = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._camPos = new THREE.Vector3(0, 1500, 4850);
    this._camLook = new THREE.Vector3(0, 1400, 0);
    this._lookYaw = 0;
    this._lookPitch = 0;
    this.currentFov = 66;
  }

  _buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(80, 20, 14);
    const pos = domeGeo.attributes.position;
    const cols = [];
    const cTop = new THREE.Color(0x2d6eb8);
    const cHor = new THREE.Color(0xcce2f5);
    const cGnd = new THREE.Color(0x4f6170);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const ny = pos.getY(i) / 80;
      if (ny >= 0) tmp.copy(cHor).lerp(cTop, Math.pow(ny, 0.65));
      else tmp.copy(cHor).lerp(cGnd, Math.min(1, -ny * 2));
      cols.push(tmp.r, tmp.g, tmp.b);
    }
    domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const rt = pmrem.fromScene(envScene, 0.03);
    this.scene.environment = rt.texture;
    if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.85;
    domeGeo.dispose();
    pmrem.dispose();
  }

  _buildTerrainAndClouds() {
    const size = JET_MAP_HALF * 2.25;
    const segs = 110;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getJetTerrainHeight(x, z);
      pos.setY(i, y);
      let r = 0.24; let g = 0.42; let b = 0.24;
      if (y <= 2) { r = 0.12; g = 0.30; b = 0.52; }
      else if (y < 45) { r = 0.58; g = 0.54; b = 0.40; }
      else if (y > 1050) { r = 0.86; g = 0.89; b = 0.92; }
      else if (y > 680) { r = 0.44; g = 0.44; b = 0.46; }
      else if (y > 320) { r = 0.30; g = 0.40; b = 0.26; }
      colors.push(r, g, b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.scene.add(new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.04 }),
    ));

    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(78000, 78000),
      new THREE.MeshStandardMaterial({ color: 0x1b4673, roughness: 0.28, metalness: 0.2 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = 1.0;
    this.scene.add(sea);

    // Scenic cloud clusters RIGHT at dogfight altitude (1400..2800m) for thrilling Mach speed sensation!
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf4f8fc, transparent: true, opacity: 0.56, depthWrite: false });
    const puffGeo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 64; i++) {
      const a = i * 2.3999;
      const r = 900 + (i % 9) * 1400;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      const cy = 1450 + (i % 6) * 230;
      const m = new THREE.Mesh(puffGeo, cloudMat);
      m.position.set(cx, cy, cz);
      m.scale.set(280 + (i % 4) * 110, 88 + (i % 3) * 24, 240 + (i % 3) * 120);
      this.scene.add(m);
    }
  }

  _spawnParticle(x, y, z, color, startScale, grow, maxLife, baseOpacity = 0.72, vx = 0, vy = 0, vz = 0) {
    if (this.particles.length >= this.maxParticles) {
      const old = this.particles.shift();
      old.mesh.visible = false;
      this.particlePool.push(old);
    }
    let pt = this.particlePool.pop();
    if (!pt) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: baseOpacity, depthWrite: false });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      this.scene.add(mesh);
      pt = { mesh, vel: new THREE.Vector3(), life: 0, maxLife: 1, grow: 1, baseOpacity: 0.7 };
    }
    pt.mesh.material.color.setHex(color);
    pt.mesh.material.opacity = baseOpacity;
    pt.mesh.position.set(x, y, z);
    pt.mesh.scale.setScalar(startScale);
    pt.mesh.visible = true;
    pt.vel.set(vx, vy, vz);
    pt.life = 0;
    pt.maxLife = maxLife;
    pt.grow = grow;
    pt.baseOpacity = baseOpacity;
    this.particles.push(pt);
  }

  _clearDynamic() {
    for (const m of this._dynamic) {
      this.fxGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    this._dynamic = [];
  }

  _project(wx, wy, wz) {
    this._tmpVec.set(wx, wy, wz);
    this._tmpVec.project(this.camera);
    const inFront = this._tmpVec.z >= -1 && this._tmpVec.z <= 1;
    return {
      inFront,
      x: (this._tmpVec.x * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (-this._tmpVec.y * 0.5 + 0.5) * this.canvas.clientHeight,
    };
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  render(snap, opts = {}, dt = 1 / 60) {
    if (!snap) return { project: () => ({ inFront: false, x: 0, y: 0 }), projected: [], noseScreen: null, velScreen: null };
    const focus = opts.focusAircraft || snap.aircraft[0];
    const viewMode = opts.viewMode || 'tps'; // 'hud' | 'tps' | 'overview'
    const zoom = Boolean(opts.zoom);
    const padlock = Boolean(opts.padlock);
    const t = snap.elapsed || 0;

    // 1. Update aircraft rigs, afterburner plumes, wingtip vapor & damage smoke
    for (const ac of snap.aircraft) {
      let rig = this.jetMeshes.get(ac.id);
      if (!rig || rig.jetType !== ac.jetType) {
        if (rig) this.scene.remove(rig.root);
        rig = createJetMesh(ac.jetType, ac.team);
        this.jetMeshes.set(ac.id, rig);
        this.scene.add(rig.root);
      }
      const hideSelf = viewMode === 'hud' && ac.id === focus?.id;
      rig.root.visible = ac.alive && !hideSelf;
      if (!ac.alive) continue;
      rig.root.position.set(ac.x, ac.y, ac.z);
      rig.root.quaternion.set(ac.q.x, ac.q.y, ac.q.z, ac.q.w);

      for (const fl of rig.abFlames) {
        fl.visible = ac.throttle > 0.35;
        const flicker = 0.88 + Math.sin(t * 48 + ac.slotIdx) * 0.14;
        const lenScale = ac.afterburner ? 1.65 * flicker : (0.38 + ac.throttle * 0.35);
        fl.scale.set(ac.afterburner ? 1.18 : 0.72, ac.afterburner ? 1.18 : 0.72, lenScale);
      }

      // High-G wingtip vapor condensation trails!
      if ((ac.gLoad > 4.2 || ac.alpha > 0.14) && Math.random() < 0.75) {
        const b = getJetBasis(ac.q);
        const span = ac.jetType === 'su27' ? 9.0 : (ac.jetType === 'f15c' ? 8.2 : 6.6);
        for (const sx of [-1, 1]) {
          this._spawnParticle(
            ac.x + b.right.x * sx * span,
            ac.y + b.right.y * sx * span,
            ac.z + b.right.z * sx * span,
            0xf2f7ff,
            1.4,
            3.8,
            0.65,
            0.42,
          );
        }
      }

      // Engine damage dark smoke
      if (ac.hp < ac.maxHp * 0.55 && Math.random() < 0.55) {
        this._spawnParticle(ac.x, ac.y, ac.z, 0x262626, 3.2, 12.0, 1.4, 0.58, 0, 2, 0);
      }
    }

    // 2. Dynamic FX: missiles + billowing smoke puffs, flares, chaff, tracers, explosions
    this._clearDynamic();

    for (const m of snap.missiles || []) {
      const mColor = m.kind === 'ir' ? 0xffe066 : 0x70d0ff;
      const head = new THREE.Mesh(new THREE.SphereGeometry(9, 6, 5), new THREE.MeshBasicMaterial({ color: mColor }));
      head.position.set(m.x, m.y, m.z);
      this.fxGroup.add(head); this._dynamic.push(head);

      // Thick pooled white smoke puffs during motor burn
      if (m.age <= m.burnSec) {
        this._spawnParticle(m.x, m.y, m.z, 0xf6f9fc, 4.5, 16.0, 1.6, 0.68);
      }

      if (m.trail.length >= 2) {
        const pts = m.trail.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        const trail = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: m.decoyId || m.lostLock ? 0x99aabb : 0xffffff, transparent: true, opacity: 0.85 }),
        );
        this.fxGroup.add(trail); this._dynamic.push(trail);
      }
    }

    for (const d of snap.decoys || []) {
      const alpha = Math.max(0.1, 1 - d.age / Math.max(0.1, d.maxLife));
      if (d.kind === 'flare') {
        const fl = new THREE.Mesh(
          new THREE.SphereGeometry(14 + d.age * 4, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffb84c, transparent: true, opacity: alpha }),
        );
        fl.position.set(d.x, d.y, d.z);
        this.fxGroup.add(fl); this._dynamic.push(fl);
        if (Math.random() < 0.7) this._spawnParticle(d.x, d.y, d.z, 0xffe5cc, 4.0, 12.0, 1.1, 0.55);
      } else {
        const ch = new THREE.Mesh(
          new THREE.SphereGeometry(28 + d.age * 16, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xd0e2ee, transparent: true, opacity: alpha * 0.45, depthWrite: false }),
        );
        ch.position.set(d.x, d.y, d.z);
        this.fxGroup.add(ch); this._dynamic.push(ch);
      }
    }

    for (const b of snap.bullets || []) {
      const pts = [
        new THREE.Vector3(b.x, b.y, b.z),
        new THREE.Vector3(b.x - b.vx * 0.05, b.y - b.vy * 0.05, b.z - b.vz * 0.05),
      ];
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xffe885 }),
      );
      this.fxGroup.add(line); this._dynamic.push(line);
    }

    for (const ex of snap.explosions || []) {
      const frac = 1 - ex.timer / Math.max(0.01, ex.maxTimer);
      const sp = new THREE.Mesh(
        new THREE.SphereGeometry(ex.radius * (0.45 + frac * 1.1), 10, 8),
        new THREE.MeshBasicMaterial({ color: frac < 0.4 ? 0xffbb44 : 0x55585c, transparent: true, opacity: Math.max(0, 1 - frac * 0.9), depthWrite: false }),
      );
      sp.position.set(ex.x, ex.y, ex.z);
      this.fxGroup.add(sp); this._dynamic.push(sp);
    }

    // Update pooled particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        pt.mesh.visible = false;
        this.particles.splice(i, 1);
        this.particlePool.push(pt);
        continue;
      }
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.scale.addScalar(pt.grow * dt);
      pt.mesh.material.opacity = pt.baseOpacity * (1 - pt.life / pt.maxLife);
    }

    // 3. Camera Positioning (intimate WING-style chase + cockpit zoom/padlock + buffet shake!)
    const targetFov = zoom ? 36 : (focus?.afterburner ? 73 : 64);
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 10);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.cockpitFrame.visible = Boolean(viewMode === 'hud' && focus?.alive);
    if (viewMode === 'overview' && focus) {
      const orbA = t * 0.14;
      const gPos = new THREE.Vector3(focus.x + Math.cos(orbA) * 320, focus.y + 110, focus.z + Math.sin(orbA) * 320);
      this._camPos.lerp(gPos, Math.min(1, dt * 4));
      this._camLook.lerp(new THREE.Vector3(focus.x, focus.y, focus.z), Math.min(1, dt * 6));
      this.camera.position.copy(this._camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this._camLook);
    } else if (focus) {
      const q = this._tmpQuat.set(focus.q.x, focus.q.y, focus.q.z, focus.q.w);
      const b = getJetBasis(focus.q);
      const shakeAmp = (focus.buffet || 0) * (viewMode === 'hud' ? 0.08 : 0.28);

      if (viewMode === 'hud' && focus.alive) {
        this.camera.position.set(
          focus.x + b.fwd.x * 4.5 + b.up.x * 1.4,
          focus.y + b.fwd.y * 4.5 + b.up.y * 1.4,
          focus.z + b.fwd.z * 4.5 + b.up.z * 1.4,
        );
        if (shakeAmp > 0) {
          this.camera.position.x += (Math.random() - 0.5) * shakeAmp;
          this.camera.position.y += (Math.random() - 0.5) * shakeAmp;
        }
        // Optional target padlock head-turn!
        let desiredLook = new THREE.Vector3(focus.x + b.fwd.x * 400, focus.y + b.fwd.y * 400, focus.z + b.fwd.z * 400);
        if (padlock && focus.targetId) {
          const tgt = snap.aircraft.find((a) => a.id === focus.targetId && a.alive);
          if (tgt) desiredLook.set(tgt.x, tgt.y, tgt.z);
        }
        this._camLook.lerp(desiredLook, Math.min(1, dt * 10));
        this.camera.up.set(b.up.x, b.up.y, b.up.z);
        this.camera.lookAt(this._camLook);
      } else {
        // Intimate WING-style chase camera (20.5m behind jet for massive speed & silhouette presence!)
        const back = 20.5 + (focus.afterburner ? 3.2 : 0) - (zoom ? 5.0 : 0);
        const offset = new THREE.Vector3(0, 4.4, back).applyQuaternion(q);
        const targetPos = new THREE.Vector3(focus.x + offset.x, focus.y + offset.y, focus.z + offset.z);
        if (shakeAmp > 0) {
          targetPos.x += (Math.random() - 0.5) * shakeAmp;
          targetPos.y += (Math.random() - 0.5) * shakeAmp;
        }
        this._camPos.lerp(targetPos, Math.min(1, dt * 12));
        const lookAhead = new THREE.Vector3(0, 1.2, -32).applyQuaternion(q);
        this._camLook.lerp(new THREE.Vector3(focus.x + lookAhead.x, focus.y + lookAhead.y, focus.z + lookAhead.z), Math.min(1, dt * 14));
        this.camera.position.copy(this._camPos);
        this.camera.up.set(b.up.x, b.up.y, b.up.z).lerp(new THREE.Vector3(0, 1, 0), 0.30).normalize();
        this.camera.lookAt(this._camLook);
      }
    }

    // Keep sky dome locked around camera so horizon is infinitely crisp
    this.skyDome.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);

    const noseScreen = focus?.alive
      ? (() => {
        const b = getJetBasis(focus.q);
        return this._project(focus.x + b.fwd.x * 500, focus.y + b.fwd.y * 500, focus.z + b.fwd.z * 500);
      })()
      : null;
    const velScreen = focus?.alive && focus.speed > 10
      ? this._project(focus.x + focus.vx * 2.5, focus.y + focus.vy * 2.5, focus.z + focus.vz * 2.5)
      : null;

    const projected = snap.aircraft
      .filter((a) => a.alive && a.id !== focus?.id)
      .map((a) => ({ ...a, screen: this._project(a.x, a.y, a.z) }));

    return {
      projected,
      noseScreen,
      velScreen,
      project: (x, y, z) => this._project(x, y, z),
    };
  }
}

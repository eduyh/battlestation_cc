// High-detail Three.js daylight PBR renderer for BATTLE STATION : SAVG
// Outdoor Plywood CQB Airsoft Field — 2048x2048 PCFSoftShadowMap, seamless PBR textures + bump maps,
// ribbed oil drums, stacked tires, safety catch-netting, fluttering flags, visible white 6mm BBs.
import * as THREE from 'three';
import {
  SAVG_COVERS,
  SAVG_EXIT_GATE_HALF_Z,
  SAVG_FLAGS,
  SAVG_HALF_X,
  SAVG_HALF_Z,
  SAVG_SAFETY_X,
  SAVG_WINDOW_LINTEL,
  SAVG_WINDOW_SILL,
} from '../../games/savg/savgField.js';
import { SAVG_WEAPONS, getSavgAimDir, getSavgEyeHeight, getSavgPlayerCenterOffset } from '../../games/savg/SavgWorld.js';
import { animateAirsofterRig, createAirsofterMesh, createFirstPersonAirsoftGun } from './savgMesh.js';
import { createSavgTextures } from './savgTextures.js';

export class SavgRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88b9df);
    this.scene.fog = new THREE.FogExp2(0xbfd6e8, 0.0085);

    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / Math.max(1, window.innerHeight), 0.08, 220);
    this.scene.add(this.camera);

    // Lighting: warm crisp outdoor daylight + soft sky bounce + 2048px shadows
    const hemi = new THREE.HemisphereLight(0xdff0ff, 0x5c5240, 0.92);
    const sun = new THREE.DirectionalLight(0xfff4dc, 2.0);
    sun.position.set(28, 44, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 140;
    sun.shadow.camera.left = -46;
    sun.shadow.camera.right = 46;
    sun.shadow.camera.top = 50;
    sun.shadow.camera.bottom = -50;
    sun.shadow.bias = -0.0005;
    this.scene.add(hemi, sun);

    this.textures = createSavgTextures();
    this._buildEnvironment();
    this._buildField();

    this.playerRigs = new Map();
    this.fpWeaponGroup = new THREE.Group();
    this.camera.add(this.fpWeaponGroup);
    this._currentFpWeaponId = null;
    this._rebuildFpWeapon('m4');

    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this._dynamic = [];
    this._flagCloths = [];
    this._camPos = new THREE.Vector3(0, 2, 34);
    this._camLook = new THREE.Vector3(0, 1.5, 0);
  }

  _buildEnvironment() {
    // Procedural outdoor sky/sun/ground PMREM environment map for realistic reflections
    // on goggles, scope lenses, gunmetal receivers, and ribbed steel oil drums!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader?.();
    const envScene = new THREE.Scene();

    const domeGeo = new THREE.SphereGeometry(60, 24, 16);
    const pos = domeGeo.attributes.position;
    const cols = [];
    const cTop = new THREE.Color(0x4c8ed8);
    const cHorizon = new THREE.Color(0xd4e4f0);
    const cGround = new THREE.Color(0x786852);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const ny = pos.getY(i) / 60;
      if (ny >= 0) tmp.copy(cHorizon).lerp(cTop, Math.pow(ny, 0.65));
      else tmp.copy(cHorizon).lerp(cGround, Math.min(1, -ny * 2.2));
      cols.push(tmp.r, tmp.g, tmp.b);
    }
    domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const dome = new THREE.Mesh(
      domeGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
    );
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(3.8, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff5da }),
    );
    sunDisc.position.set(28, 44, 22).normalize().multiplyScalar(50);
    envScene.add(dome, sunDisc);

    this._envRT = pmrem.fromScene(envScene, 0.03);
    this.scene.environment = this._envRT.texture;
    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = 0.85;
    }
    domeGeo.dispose();
    dome.material.dispose();
    sunDisc.geometry.dispose();
    sunDisc.material.dispose();
    pmrem.dispose();
  }

  _buildField() {
    const tex = this.textures;

    // 1. High-res packed dirt/gravel/scattered-BB ground plane (full PBR normal + roughness)
    const gMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.02,
      map: tex?.ground.map || null,
      normalMap: tex?.ground.normalMap || null,
      normalScale: tex?.ground.normalScale || new THREE.Vector2(1, 1),
      roughnessMap: tex?.ground.roughnessMap || null,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(116, 136), gMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Subtle white boundary tape markings inside the field
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf4f2e8, transparent: true, opacity: 0.55 });
    const makeLine = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.015, z);
      this.scene.add(m);
    };
    makeLine(SAVG_HALF_X * 2, 0.14, 0, -SAVG_HALF_Z);
    makeLine(SAVG_HALF_X * 2, 0.14, 0, SAVG_HALF_Z);
    makeLine(0.14, SAVG_HALF_Z * 2, -SAVG_HALF_X, 0);
    makeLine(0.14, SAVG_HALF_Z - SAVG_EXIT_GATE_HALF_Z, SAVG_HALF_X, (SAVG_HALF_Z + SAVG_EXIT_GATE_HALF_Z) * 0.5);
    makeLine(0.14, SAVG_HALF_Z - SAVG_EXIT_GATE_HALF_Z, SAVG_HALF_X, -(SAVG_HALF_Z + SAVG_EXIT_GATE_HALF_Z) * 0.5);

    // Shared PBR barricade materials (true RGB normalMap + roughnessMap)
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0xf4ead8,
      roughness: 1.0,
      metalness: 0.02,
      map: tex?.plywood.map || null,
      normalMap: tex?.plywood.normalMap || null,
      normalScale: tex?.plywood.normalScale || new THREE.Vector2(0.9, 0.9),
      roughnessMap: tex?.plywood.roughnessMap || null,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x7b5c3b, roughness: 0.92, metalness: 0.02 });
    const drumMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.58,
      map: tex?.drum.map || null,
      normalMap: tex?.drum.normalMap || null,
      normalScale: tex?.drum.normalScale || new THREE.Vector2(0.9, 0.9),
      roughnessMap: tex?.drum.roughnessMap || null,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.04,
      map: tex?.tire.map || null,
      normalMap: tex?.tire.normalMap || null,
      normalScale: tex?.tire.normalScale || new THREE.Vector2(1.1, 1.1),
      roughnessMap: tex?.tire.roughnessMap || null,
    });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x454e56, roughness: 0.36, metalness: 0.82 });

    // 2. Build all symmetric outdoor plywood CQB covers
    for (const c of SAVG_COVERS) {
      if (c.kind === 'plywood_window') {
        const g = new THREE.Group();
        g.position.set(c.x, 0, c.z);
        // Bottom wall (0..SILL)
        const bot = new THREE.Mesh(new THREE.BoxGeometry(c.w, SAVG_WINDOW_SILL, c.d), woodMat);
        bot.position.y = SAVG_WINDOW_SILL * 0.5;
        bot.castShadow = true; bot.receiveShadow = true;
        // Top lintel (LINTEL..h)
        const lintelH = c.h - SAVG_WINDOW_LINTEL;
        const top = new THREE.Mesh(new THREE.BoxGeometry(c.w, lintelH, c.d), woodMat);
        top.position.y = SAVG_WINDOW_LINTEL + lintelH * 0.5;
        top.castShadow = true; top.receiveShadow = true;
        // 2x4 framing posts at ends & window sides
        const winHalfW = Math.min(1.6, c.w * 0.28);
        for (const px of [-c.w * 0.5 + 0.06, -winHalfW, winHalfW, c.w * 0.5 - 0.06]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, c.h + 0.04, c.d + 0.05), postMat);
          post.position.set(px, (c.h + 0.04) * 0.5, 0);
          post.castShadow = true;
          g.add(post);
        }
        // Sill ledge trim
        const sill = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.06, 0.05, c.d + 0.08), postMat);
        sill.position.y = SAVG_WINDOW_SILL;
        g.add(bot, top, sill);
        this.scene.add(g);
      } else if (c.kind === 'drum') {
        const g = new THREE.Group();
        g.position.set(c.x, 0, c.z);
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, c.h, 18), drumMat);
        body.position.y = c.h * 0.5;
        body.castShadow = true; body.receiveShadow = true;
        g.add(body);
        for (const ry of [0.04, c.h * 0.35, c.h * 0.65, c.h - 0.04]) {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.356, 0.018, 6, 18), rimMat);
          rim.rotation.x = Math.PI / 2;
          rim.position.y = ry;
          g.add(rim);
        }
        this.scene.add(g);
      } else if (c.kind === 'tire') {
        const g = new THREE.Group();
        g.position.set(c.x, 0, c.z);
        for (let i = 0; i < 3; i++) {
          const t = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.165, 10, 18), tireMat);
          t.rotation.x = Math.PI / 2;
          t.position.set((i === 1 ? 0.03 : 0), 0.17 + i * 0.33, (i === 2 ? -0.03 : 0));
          t.castShadow = true; t.receiveShadow = true;
          g.add(t);
        }
        this.scene.add(g);
      } else {
        // Plywood full / low wall / wooden pallet barrier
        const g = new THREE.Group();
        g.position.set(c.x, 0, c.z);
        const wall = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), woodMat);
        wall.position.y = c.h * 0.5;
        wall.castShadow = true; wall.receiveShadow = true;
        g.add(wall);
        // 2x4 framing posts along the longer axis
        const isAlongX = c.w >= c.d;
        const railGeo = isAlongX
          ? new THREE.BoxGeometry(c.w + 0.06, 0.08, c.d + 0.06)
          : new THREE.BoxGeometry(c.w + 0.06, 0.08, c.d + 0.06);
        const cap = new THREE.Mesh(railGeo, postMat);
        cap.position.y = c.h;
        g.add(cap);
        if (isAlongX) {
          for (const px of [-c.w * 0.48, 0, c.w * 0.48]) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(0.10, c.h + 0.05, c.d + 0.06), postMat);
            p.position.set(px, (c.h + 0.05) * 0.5, 0);
            p.castShadow = true;
            g.add(p);
          }
        } else {
          for (const pz of [-c.d * 0.48, 0, c.d * 0.48]) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.06, c.h + 0.05, 0.10), postMat);
            p.position.set(0, (c.h + 0.05) * 0.5, pz);
            p.castShadow = true;
            g.add(p);
          }
        }
        this.scene.add(g);
      }
    }

    // 3. Perimeter high safety catch-netting + steel poles
    const netMat = new THREE.MeshBasicMaterial({
      color: 0x1b221e,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4045, roughness: 0.55, metalness: 0.65 });
    const netH = 4.6;
    const addNetWall = (len, x, z, rotY) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, netH), netMat);
      m.position.set(x, netH * 0.5, z);
      m.rotation.y = rotY;
      this.scene.add(m);
    };
    addNetWall(SAVG_HALF_X * 2, 0, -SAVG_HALF_Z, 0);
    addNetWall(SAVG_HALF_X * 2, 0, SAVG_HALF_Z, 0);
    addNetWall(SAVG_HALF_Z * 2, -SAVG_HALF_X, 0, Math.PI / 2);
    // East net split around safety exit gate (z in [-8, +8])
    const wingLen = SAVG_HALF_Z - SAVG_EXIT_GATE_HALF_Z;
    addNetWall(wingLen, SAVG_HALF_X, -(SAVG_EXIT_GATE_HALF_Z + wingLen * 0.5), Math.PI / 2);
    addNetWall(wingLen, SAVG_HALF_X, (SAVG_EXIT_GATE_HALF_Z + wingLen * 0.5), Math.PI / 2);

    for (let z = -SAVG_HALF_Z; z <= SAVG_HALF_Z; z += 12) {
      for (const x of [-SAVG_HALF_X, SAVG_HALF_X]) {
        if (x === SAVG_HALF_X && Math.abs(z) < SAVG_EXIT_GATE_HALF_Z - 1) continue;
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, netH + 0.3, 8), poleMat);
        p.position.set(x, (netH + 0.3) * 0.5, z);
        this.scene.add(p);
      }
    }

    // 4. East Safety Zone awning + wooden benches (where HIT players walk off!)
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 0.14, 18),
      new THREE.MeshStandardMaterial({ color: 0x2d4838, roughness: 0.78 }),
    );
    awning.position.set(SAVG_SAFETY_X + 2.2, 3.1, 0);
    awning.castShadow = true;
    this.scene.add(awning);
    for (const bx of [SAVG_SAFETY_X + 0.8, SAVG_SAFETY_X + 3.4]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 11), postMat);
      bench.position.set(bx, 0.225, 0);
      bench.receiveShadow = true; bench.castShadow = true;
      this.scene.add(bench);
    }
    for (const bz of [-8, 8]) {
      const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 8), new THREE.MeshBasicMaterial({ color: 0xffaa22 }));
      signPost.position.set(SAVG_HALF_X, 1.6, bz);
      this.scene.add(signPost);
    }

    // 5. Red & Yellow flag poles + fluttering cloth flags + buzzer boxes
    this._flagCloths = [];
    for (const team of ['red', 'yellow']) {
      const fp = SAVG_FLAGS[team];
      const color = team === 'red' ? 0xff2b2b : 0xffdf24;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 3.6, 8), poleMat);
      pole.position.set(fp.x, 1.8, fp.z);
      pole.castShadow = true;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.42, 0.28),
        new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.15 }),
      );
      box.position.set(fp.x, 1.25, fp.z + (team === 'red' ? -0.18 : 0.18));
      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 0.72),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
      );
      cloth.position.set(fp.x + 0.6, 3.15, fp.z);
      this.scene.add(pole, box, cloth);
      this._flagCloths.push(cloth);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.9, 2.2, 28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(fp.x, 0.02, fp.z);
      this.scene.add(ring);
    }

    // Distant perimeter tree silhouettes so horizon feels like a real Japanese outdoor airsoft park
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d3b2b, roughness: 0.96 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b5830, roughness: 0.9 });
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const dist = 52 + (i % 3) * 6;
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist * 1.15;
      if (tx > SAVG_HALF_X - 2 && tx < SAVG_SAFETY_X + 10 && Math.abs(tz) < 16) continue;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 5.5, 6), trunkMat);
      trunk.position.set(tx, 2.75, tz);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(3.4 + (i % 2) * 1.1, 8.5, 7), leafMat);
      crown.position.set(tx, 8.2, tz);
      this.scene.add(trunk, crown);
    }
  }

  _rebuildFpWeapon(weaponId) {
    if (this._currentFpWeaponId === weaponId) return;
    this._currentFpWeaponId = weaponId;
    while (this.fpWeaponGroup.children.length > 0) {
      this.fpWeaponGroup.remove(this.fpWeaponGroup.children[0]);
    }
    this.fpWeaponGroup.add(createFirstPersonAirsoftGun(weaponId, this.textures));
  }

  _clearDynamic() {
    for (const m of this._dynamic) {
      this.fxGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    this._dynamic = [];
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  render(snap, opts = {}, dt = 1 / 60) {
    if (!snap) return;
    const focusPlayer = opts.focusPlayer || snap.players[0];
    const viewMode = opts.viewMode || 'fps'; // 'fps' | 'tps' | 'overview'
    const t = snap.elapsed || 0;

    // Gentle fluttering flags
    for (let i = 0; i < this._flagCloths.length; i++) {
      this._flagCloths[i].rotation.y = Math.sin(t * 3.8 + i) * 0.22;
    }

    // 1. Update 12 realistic 7.2-head Airsofter rigs
    for (const p of snap.players) {
      let rig = this.playerRigs.get(p.id);
      if (!rig || rig.weaponId !== p.weaponId) {
        if (rig) this.scene.remove(rig.root);
        rig = createAirsofterMesh(p.team, p.weaponId, this.textures);
        this.playerRigs.set(p.id, rig);
        this.scene.add(rig.root);
      }
      const hideSelf = viewMode === 'fps' && p.id === focusPlayer?.id && p.state === 'alive';
      rig.root.visible = !hideSelf;
      if (!hideSelf) {
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        animateAirsofterRig(rig, p, dt);
      }
    }

    // 2. Render flying white 6mm BB pellets + white air-streak trails
    this._clearDynamic();
    const bbGeo = new THREE.SphereGeometry(0.038, 6, 5);
    const bbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const bb of snap.bbs || []) {
      const m = new THREE.Mesh(bbGeo, bbMat);
      m.position.set(bb.x, bb.y, bb.z);
      this.fxGroup.add(m);
      this._dynamic.push(m);
      if (bb.trail.length >= 2) {
        const pts = bb.trail.map((pt) => new THREE.Vector3(pt.x, pt.y, pt.z));
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0xf8fbff, transparent: true, opacity: 0.78 }),
        );
        this.fxGroup.add(line);
        this._dynamic.push(line);
      }
    }

    // Impact puffs (wood chips, steel sparks, dust)
    for (const imp of snap.bbImpacts || []) {
      const frac = 1 - imp.timer / Math.max(0.01, imp.maxTimer);
      const col = imp.surface === 'metal' ? 0xffe082 : (imp.surface === 'rubber' ? 0x6b675e : 0xe3d2b0);
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.07 + frac * 0.14, 6, 5),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: Math.max(0, (1 - frac) * 0.85), depthWrite: false }),
      );
      p.position.set(imp.x, imp.y, imp.z);
      this.fxGroup.add(p);
      this._dynamic.push(p);
    }

    // 3. Camera positioning
    if (viewMode === 'overview') {
      const goalPos = new THREE.Vector3(34, 34, 0);
      const goalLook = new THREE.Vector3(0, 0.8, 0);
      this._camPos.lerp(goalPos, Math.min(1, dt * 4));
      this._camLook.lerp(goalLook, Math.min(1, dt * 4));
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      this.camera.fov += (54 - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
      this.fpWeaponGroup.visible = false;
    } else if (focusPlayer) {
      const spec = SAVG_WEAPONS[focusPlayer.weaponId] || SAVG_WEAPONS.m4;
      const { ox, oz } = getSavgPlayerCenterOffset(focusPlayer);
      const eyeY = getSavgEyeHeight(focusPlayer);
      const dir = getSavgAimDir(focusPlayer.yaw, focusPlayer.pitch);

      if (viewMode === 'fps' && focusPlayer.state === 'alive') {
        this.camera.position.set(focusPlayer.x + ox, eyeY, focusPlayer.z + oz);
        this.camera.lookAt(
          focusPlayer.x + ox + dir.x * 20,
          eyeY + dir.y * 20,
          focusPlayer.z + oz + dir.z * 20,
        );
        const adsFov = spec.adsFov || 48;
        const targetFov = 70 + (adsFov - 70) * (focusPlayer.adsBlend || 0);
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
        this.camera.updateProjectionMatrix();

        // Hide 1P weapon when zoomed into VSR-10 scope overlay
        const inScope = focusPlayer.weaponId === 'vsr10' && focusPlayer.adsBlend > 0.6;
        this.fpWeaponGroup.visible = !inScope;
        if (!inScope) {
          this._rebuildFpWeapon(focusPlayer.weaponId);
          const ads = focusPlayer.adsBlend || 0;
          const bob = Math.sin(focusPlayer.walkPhase || 0) * Math.min(0.015, Math.hypot(focusPlayer.vx, focusPlayer.vz) * 0.0028);
          const reloadTilt = focusPlayer.reloadTimer > 0 ? 0.55 : 0;
          this.fpWeaponGroup.position.set(
            0.22 * (1 - ads) + bob * 0.5,
            -0.21 + 0.095 * ads + Math.abs(bob) * 0.5 - reloadTilt * 0.16,
            -0.36 + (focusPlayer.recoilKick || 0) * 0.045,
          );
          this.fpWeaponGroup.rotation.set(
            (focusPlayer.recoilKick || 0) * 0.055 - reloadTilt * 0.5,
            0,
            reloadTilt * 0.35,
          );
        }
      } else {
        // TPS over-the-shoulder (used for TPS toggle and hands-up HIT exit!)
        this.fpWeaponGroup.visible = false;
        const backDist = focusPlayer.state === 'alive' ? 3.2 : 4.2;
        const sideShift = focusPlayer.state === 'alive' ? 0.62 : 0.4;
        const rgtX = Math.cos(focusPlayer.yaw);
        const rgtZ = -Math.sin(focusPlayer.yaw);
        const camX = focusPlayer.x - dir.x * backDist + rgtX * sideShift;
        const camY = Math.max(1.25, eyeY + (focusPlayer.state === 'alive' ? 0.85 : 1.35) - dir.y * backDist * 0.45);
        const camZ = focusPlayer.z - dir.z * backDist + rgtZ * sideShift;
        this._camPos.lerp(new THREE.Vector3(camX, camY, camZ), Math.min(1, dt * 12));
        this._camLook.lerp(new THREE.Vector3(focusPlayer.x + dir.x * 8, eyeY + dir.y * 4, focusPlayer.z + dir.z * 8), Math.min(1, dt * 14));
        this.camera.position.copy(this._camPos);
        this.camera.lookAt(this._camLook);
        this.camera.fov += (64 - this.camera.fov) * Math.min(1, dt * 10);
        this.camera.updateProjectionMatrix();
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}

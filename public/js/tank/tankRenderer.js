// Three.js renderer for BATTLE STATION : TANK (1.4km WW2 battlefield + 3 views)
import * as THREE from 'three';
import {
  BRIDGES,
  BUILDINGS,
  CAP_ZONES,
  REPAIR_BASES,
  TANK_MAP_HALF,
  TANK_WATER_LEVEL,
  TREES,
  getTankGroundOnlyHeight,
  getTankTerrainNormal,
} from '../../games/tank/tankTerrain.js';
import { getGunDir, wrapAngle } from '../../games/tank/TankWorld.js';
import { createTankMesh } from './tankMesh.js';
import { createBattlefieldTextures } from './tankTextures.js';

export class TankRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88b1cc);
    this.scene.fog = new THREE.FogExp2(0x9fb8c9, 0.00105);

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / Math.max(1, window.innerHeight), 0.25, 2200);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    // Lighting (warm sun + cool sky hemisphere + subtle cool rim fill for steel bevels)
    const hemi = new THREE.HemisphereLight(0xdcebff, 0x4c5438, 0.98);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.42);
    sun.position.set(220, 320, 140);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xa8c8e8, 0.42);
    rim.position.set(-180, 160, -160);
    this.scene.add(rim);

    this.tankMeshes = new Map();
    this.capMeshes = new Map();
    this.projGroup = new THREE.Group();
    this.projMeshes = new Map();
    this.smokeGroup = new THREE.Group();
    this.smokePool = [];
    this.fxParticles = [];
    this.fxGroup = new THREE.Group();
    this.maxParticles = 140;
    this.scene.add(this.projGroup, this.smokeGroup, this.fxGroup);

    this._camEye = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camTankId = null;
    this._camViewMode = null;
    this._shake = 0;

    this._buildBattlefield();
  }

  setMaxPixelRatio(maxDpr) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(this.width, this.height, false);
    this.maxParticles = maxDpr <= 1.0 ? 65 : 140;
  }

  resize(w, h) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, false);
  }

  _buildBattlefield() {
    const tex = createBattlefieldTextures();
    const size = TANK_MAP_HALF * 2;

    // Heightfield terrain mesh (168x168 vertex-colored + procedural ground detail texture)
    const segs = 168;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTankGroundOnlyHeight(x, z);
      pos.setY(i, y);

      let r = 0.34, g = 0.44, b = 0.25;
      const dVillage = Math.hypot(x, z);
      if (y < 0.4) {
        r = 0.46; g = 0.42; b = 0.31; // riverbed mud
      } else if (dVillage < 85) {
        r = 0.48; g = 0.44; b = 0.37; // cobblestone / village dirt
      } else if (Math.abs(z) < 16) {
        r = 0.47; g = 0.43; b = 0.32; // east-west main road shoulder
      } else if (y > 18) {
        r = 0.40; g = 0.43; b = 0.28; // north ridge grass
      } else if (z > 300) {
        r = 0.27; g = 0.38; b = 0.21; // darker southern woods
      }
      const shade = 0.9 + Math.sin(x * 0.04) * Math.cos(z * 0.04) * 0.08;
      colors[i * 3] = r * shade;
      colors[i * 3 + 1] = g * shade;
      colors[i * 3 + 2] = b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: tex.groundTex,
        roughness: 0.96,
        metalness: 0.02,
      })
    );
    this.scene.add(terrain);

    // Terrain-conforming main roads & cobblestone central village plaza
    const buildRoadRibbon = (axis, start, end, width, fixedCoord) => {
      const length = Math.abs(end - start);
      const rSegs = Math.max(12, Math.round(length / 10));
      const rGeo = new THREE.BufferGeometry();
      const verts = [];
      const uvs = [];
      const indices = [];
      const halfW = width * 0.5;
      for (let i = 0; i <= rSegs; i++) {
        const t = i / rSegs;
        const along = start + (end - start) * t;
        const vCoord = t * (length / 28);
        for (let s = 0; s <= 1; s++) {
          const off = s === 0 ? -halfW : halfW;
          const x = axis === 'x' ? along : fixedCoord + off;
          const z = axis === 'x' ? fixedCoord + off : along;
          const y = getTankGroundOnlyHeight(x, z) + 0.09;
          verts.push(x, y, z);
          uvs.push(s, vCoord);
        }
        if (i < rSegs) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          indices.push(a, c, b, b, c, d);
        }
      }
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      rGeo.setIndex(indices);
      rGeo.computeVertexNormals();
      const rTex = tex.roadTex.clone();
      rTex.needsUpdate = true;
      rTex.repeat.set(1, 1);
      const roadMesh = new THREE.Mesh(
        rGeo,
        new THREE.MeshStandardMaterial({
          map: rTex,
          roughness: 0.96,
          metalness: 0.02,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        })
      );
      this.scene.add(roadMesh);
    };
    buildRoadRibbon('x', -520, 520, 14, 0);
    buildRoadRibbon('z', -245, 215, 11, 0);

    // Cobblestone central village plaza (r = 62m at 0, 0)
    const plazaY = getTankGroundOnlyHeight(0, 0) + 0.12;
    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(62, 48),
      new THREE.MeshStandardMaterial({
        map: tex.plazaTex,
        roughness: 0.94,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -3,
      })
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(0, plazaY, 0);
    this.scene.add(plaza);

    // Water plane for southern stream (glossy standard material)
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(size, 180),
      new THREE.MeshStandardMaterial({
        color: 0x2a667c,
        roughness: 0.24,
        metalness: 0.18,
        transparent: true,
        opacity: 0.80,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, TANK_WATER_LEVEL, 265);
    this.scene.add(water);

    // Stone masonry material & bridges with arch piers into riverbed
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xd0c9be,
      map: tex.stoneTex,
      bumpMap: tex.stoneBump,
      bumpScale: 0.18,
      roughness: 0.92,
      metalness: 0.04,
    });
    const bridgeRailMat = new THREE.MeshStandardMaterial({
      color: 0x9b9488,
      map: tex.stoneTex,
      bumpMap: tex.stoneBump,
      bumpScale: 0.14,
      roughness: 0.94,
    });
    for (const br of BRIDGES) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(br.w, 1.3, br.l), stoneMat);
      deck.position.set(br.x, br.deckY - 0.65, br.z);
      this.scene.add(deck);
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.15, br.l * 0.96), bridgeRailMat);
        rail.position.set(br.x + side * (br.w * 0.5 - 0.5), br.deckY + 0.52, br.z);
        this.scene.add(rail);
      }
      // Stone piers extending down into the riverbed
      for (const zOff of [-br.l * 0.34, 0, br.l * 0.34]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(br.w - 1.2, 6.4, 4.2), bridgeRailMat);
        pier.position.set(br.x, br.deckY - 4.4, br.z + zOff);
        this.scene.add(pier);
      }
    }

    // Shared procedural materials (cached by color)
    const wallMatCache = new Map();
    const isBrickColor = (hex) => {
      const r = (hex >> 16) & 255;
      const g = (hex >> 8) & 255;
      const b = hex & 255;
      return r > g * 1.22 && r > b * 1.28;
    };
    const getWallMat = (hex) => {
      if (!wallMatCache.has(hex)) {
        const brick = isBrickColor(hex);
        wallMatCache.set(hex, new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: brick ? tex.makeBrickTex(hex) : tex.makePlasterTex(hex),
          bumpMap: brick ? tex.brickBump : tex.plasterBump,
          bumpScale: brick ? 0.16 : 0.08,
          roughness: 0.92,
          metalness: 0.03,
        }));
      }
      return wallMatCache.get(hex);
    };
    const roofMatCache = new Map();
    const getRoofMat = (col = 0x753224) => {
      if (!roofMatCache.has(col)) {
        roofMatCache.set(col, new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex.makeRoofTex(col),
          bumpMap: tex.roofBump,
          bumpScale: 0.22,
          roughness: 0.88,
          metalness: 0.06,
        }));
      }
      return roofMatCache.get(col);
    };

    // Pre-rotated unit hip roof geometry (exact 1x1 axis-aligned square base -> zero skew!)
    const hipRoofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    hipRoofGeo.rotateY(Math.PI / 4);

    // Unit gable roof geometry (ridge along X, base [-0.5..0.5] x [-0.5..0.5], height 0..1)
    const gableRoofGeo = new THREE.BufferGeometry();
    gableRoofGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      // +Z slope
      -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0,
      -0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0,
      // -Z slope
      0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0,
      0.5, 0, -0.5, -0.5, 1, 0, 0.5, 1, 0,
    ], 3));
    gableRoofGeo.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
      0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
    ], 2));
    gableRoofGeo.computeVertexNormals();

    // Matching unit gable end wall triangles (at x = ±0.5)
    const gableWallGeo = new THREE.BufferGeometry();
    gableWallGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      // +X end
      0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0,
      // -X end
      -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0,
    ], 3));
    gableWallGeo.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 0.5, 0.6,
      0, 0, 1, 0, 0.5, 0.6,
    ], 2));
    gableWallGeo.computeVertexNormals();

    // Soft fake AO ground contact shadow helper (zero real-time shadowmap cost!)
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: tex.shadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -4,
    });
    const addGroundShadow = (sx, sy, sz, sw, sd) => {
      const sh = new THREE.Mesh(shadowGeo, shadowMat);
      sh.position.set(sx, sy + 0.14, sz);
      sh.scale.set(sw * 1.48, 1, sd * 1.48);
      this.scene.add(sh);
    };

    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.72, metalness: 0.18 });
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0x3b4d3e, roughness: 0.88 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x4b3322, roughness: 0.9 });
    const corniceMat = new THREE.MeshStandardMaterial({ color: 0xd0c6b5, roughness: 0.9 });
    const foundationMat = new THREE.MeshStandardMaterial({
      color: 0x827c72,
      map: tex.stoneTex,
      roughness: 0.95,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a3,
      map: tex.stoneTex,
      bumpMap: tex.stoneBump,
      bumpScale: 0.12,
      roughness: 0.94,
      metalness: 0.06,
    });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x58534a, roughness: 0.92 });
    const sandbagMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.sandbagTex,
      roughness: 0.96,
    });
    const steelBeamMat = new THREE.MeshStandardMaterial({ color: 0x3a3e42, roughness: 0.68, metalness: 0.58 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.94 });
    const clockMat = new THREE.MeshBasicMaterial({ color: 0xeae2cf });
    const earthMat = new THREE.MeshStandardMaterial({ color: 0x574835, roughness: 0.96 });
    const hedgeMatA = new THREE.MeshStandardMaterial({ color: 0x2d4d24, roughness: 0.92 });
    const hedgeMatB = new THREE.MeshStandardMaterial({ color: 0x36592b, roughness: 0.92 });
    const wreckHullMat = new THREE.MeshStandardMaterial({ color: 0x3e322a, roughness: 0.92, metalness: 0.35 });
    const wreckDarkMat = new THREE.MeshStandardMaterial({ color: 0x282422, roughness: 0.94, metalness: 0.4 });
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);

    // Instance collectors for barricades (batches all bags, posts, hedgehogs & shadows into 4 draw calls!)
    const dummy = new THREE.Object3D();
    const bagMatrices = [];
    const postMatrices = [];
    const beamMatrices = [];
    const barShadowMatrices = [];

    const addBarricadeInstances = (b, gy) => {
      const alongZ = b.d >= b.w;
      const span = alongZ ? b.d : b.w;
      // Staggered sandbag wall berm
      const bagCount = Math.max(4, Math.round(span / 2.2));
      for (let row = 0; row < 2; row++) {
        for (let bi = 0; bi < bagCount; bi++) {
          const off = -span * 0.42 + (bi / Math.max(1, bagCount - 1)) * span * 0.84 + (row === 1 ? 0.55 : -0.35);
          const clampedOff = Math.max(-span * 0.46, Math.min(span * 0.46, off));
          dummy.position.set(
            b.x + (alongZ ? (row === 0 ? -0.45 : -0.25) : clampedOff),
            gy + row * 0.56 + 0.28,
            b.z + (alongZ ? clampedOff : (row === 0 ? -0.45 : -0.25))
          );
          dummy.rotation.set(0, (alongZ ? Math.PI / 2 : 0) + ((bi + row) % 2 === 0 ? 0.08 : -0.07), 0);
          dummy.scale.set(2.1, 0.62, 1.5);
          dummy.updateMatrix();
          bagMatrices.push(dummy.matrix.clone());
        }
      }
      // Timber stakes
      for (let pi = 0; pi < 3; pi++) {
        const off = -span * 0.36 + (pi / 2) * span * 0.72;
        dummy.position.set(
          b.x + (alongZ ? -0.9 : off),
          gy + b.h * 0.42,
          b.z + (alongZ ? off : -0.9)
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.32, b.h * 0.85, 0.32);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());
      }
      // Crossed steel Czech hedgehogs
      const hhCount = span >= 14 ? 3 : 2;
      const beamRotations = [
        [0.62, 0, 0.62],
        [-0.62, 0, 0.62],
        [0.62, 0, -0.62],
      ];
      for (let hi = 0; hi < hhCount; hi++) {
        const off = -span * 0.32 + (hi / Math.max(1, hhCount - 1)) * span * 0.64;
        const hx = b.x + (alongZ ? 1.0 : off);
        const hz = b.z + (alongZ ? off : 1.0);
        const qBase = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, hi * 0.45, 0));
        const qLocal = new THREE.Quaternion();
        for (const [rx, ry, rz] of beamRotations) {
          qLocal.setFromEuler(new THREE.Euler(rx, ry, rz));
          dummy.position.set(hx, gy + 1.05, hz);
          dummy.quaternion.copy(qBase).multiply(qLocal);
          dummy.scale.set(0.24, 2.55, 0.24);
          dummy.updateMatrix();
          beamMatrices.push(dummy.matrix.clone());
        }
      }
      // Contact shadow
      dummy.position.set(b.x, gy + 0.14, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w * 1.65, 1, b.d * 1.35);
      dummy.updateMatrix();
      barShadowMatrices.push(dummy.matrix.clone());
    };

    for (let bi = 0; bi < BUILDINGS.length; bi++) {
      const b = BUILDINGS[bi];
      const gy = getTankGroundOnlyHeight(b.x, b.z);
      const kind = b.kind || (b.h >= 5.5 ? 'house' : 'wall');
      if (kind === 'barricade') {
        addBarricadeInstances(b, gy);
        continue;
      }

      const g = new THREE.Group();
      g.position.set(b.x, gy, b.z);

      if (kind === 'church') {
        const wallMat = getWallMat(b.color);
        const spireMat = getRoofMat(b.roofColor || 0x464c52);
        addGroundShadow(b.x, gy, b.z, b.w + 3, b.d + 3);
        // Main tall bell tower
        const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), wallMat);
        body.position.y = b.h * 0.5 - 0.75;
        g.add(body);
        // Foundation plinth
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.65, 1.8, b.d + 0.65), foundationMat);
        plinth.position.y = 0.5;
        g.add(plinth);
        // Corner gothic buttress pilasters
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const butt = new THREE.Mesh(new THREE.BoxGeometry(1.15, b.h * 0.74, 1.15), foundationMat);
            butt.position.set(sx * (b.w * 0.5 - 0.15), b.h * 0.36, sz * (b.d * 0.5 - 0.15));
            g.add(butt);
          }
        }
        // Stepped stone belt trims
        const midTrim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.55, 0.45, b.d + 0.55), corniceMat);
        midTrim.position.y = b.h * 0.62;
        g.add(midTrim);
        const topTrim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.75, 0.55, b.d + 0.75), corniceMat);
        topTrim.position.y = b.h - 0.1;
        g.add(topTrim);
        // Dark arched belfry louvers on all 4 sides
        for (const [rx, rz, rot] of [
          [0, b.d * 0.5 + 0.08, 0],
          [0, -b.d * 0.5 - 0.08, 0],
          [b.w * 0.5 + 0.08, 0, Math.PI / 2],
          [-b.w * 0.5 - 0.08, 0, Math.PI / 2],
        ]) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.2, 0.28), darkMat);
          win.position.set(rx, b.h - 3.6, rz);
          win.rotation.y = rot;
          g.add(win);
        }
        // Pale clock medallions on front/back
        const clockGeo = new THREE.CircleGeometry(1.15, 16);
        for (const zSide of [-1, 1]) {
          const clk = new THREE.Mesh(clockGeo, clockMat);
          clk.position.set(0, b.h - 7.8, zSide * (b.d * 0.5 + 0.1));
          if (zSide < 0) clk.rotation.y = Math.PI;
          g.add(clk);
        }
        // Soaring flush 4-sided steeple spire + iron cross finial
        const spireH = 11.8;
        const spire = new THREE.Mesh(hipRoofGeo, spireMat);
        spire.scale.set(b.w + 1.0, spireH, b.d + 1.0);
        spire.position.y = b.h + spireH * 0.5;
        g.add(spire);
        const crossStem = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.8, 0.28), steelBeamMat);
        crossStem.position.y = b.h + spireH + 1.2;
        const crossArm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.24, 0.24), steelBeamMat);
        crossArm.position.y = b.h + spireH + 1.6;
        g.add(crossStem, crossArm);
        // Attached lower nave wing with arched windows & terracotta gable roof
        const naveW = b.w * 0.95;
        const naveH = b.h * 0.48;
        const naveD = b.d * 1.15;
        const naveZ = b.d * 0.5 + naveD * 0.36;
        const nave = new THREE.Mesh(new THREE.BoxGeometry(naveW, naveH + 1.2, naveD), wallMat);
        nave.position.set(0, naveH * 0.5 - 0.6, naveZ);
        g.add(nave);
        const naveRoofH = 4.0;
        const naveRoof = new THREE.Mesh(hipRoofGeo, getRoofMat(0x8c3b29));
        naveRoof.scale.set(naveW + 0.85, naveRoofH, naveD + 0.85);
        naveRoof.position.set(0, naveH + naveRoofH * 0.5, naveZ);
        g.add(naveRoof);
        for (const xSide of [-1, 1]) {
          for (const zOff of [-naveD * 0.22, naveD * 0.22]) {
            const nWin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 1.5), darkMat);
            nWin.position.set(xSide * (naveW * 0.5 + 0.06), naveH * 0.56, naveZ + zOff);
            g.add(nWin);
          }
        }
      } else if (kind === 'tower') {
        const wallMat = getWallMat(b.color);
        addGroundShadow(b.x, gy, b.z, b.w + 2, b.d + 2);
        const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), wallMat);
        body.position.y = b.h * 0.5 - 0.75;
        g.add(body);
        for (const [rx, rz] of [[0, b.d * 0.5 + 0.08], [0, -b.d * 0.5 - 0.08]]) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.6, 0.25), darkMat);
          win.position.set(rx, b.h - 2.5, rz);
          g.add(win);
        }
        const spireH = 6.2;
        const spire = new THREE.Mesh(hipRoofGeo, getRoofMat(0x464c52));
        spire.scale.set(b.w + 0.8, spireH, b.d + 0.8);
        spire.position.y = b.h + spireH * 0.5;
        g.add(spire);
      } else if (kind === 'house') {
        const wallMat = getWallMat(b.color);
        const rMat = getRoofMat(b.roofColor);
        addGroundShadow(b.x, gy, b.z, b.w + 1.5, b.d + 1.5);
        // Stone foundation band grounding the walls
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, 1.35, b.d + 0.4), foundationMat);
        plinth.position.y = 0.28;
        g.add(plinth);
        const wall = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), wallMat);
        wall.position.y = b.h * 0.5 - 0.75;
        g.add(wall);
        // Crisp light stone cornice band below eaves
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.35, 0.35, b.d + 0.35), corniceMat);
        cornice.position.y = b.h - 0.1;
        g.add(cornice);

        // Alternate authentic Polish gable (切妻) & hip (寄棟) roofs — 100% aligned, zero skew!
        const useGable = bi % 2 === 0;
        const roofH = Math.min(4.4, Math.max(3.0, Math.min(b.w, b.d) * 0.26));
        if (useGable) {
          const alongZ = b.d > b.w;
          const rg = new THREE.Group();
          rg.position.y = b.h;
          if (alongZ) rg.rotation.y = Math.PI / 2;
          const spanX = alongZ ? b.d : b.w;
          const spanZ = alongZ ? b.w : b.d;
          const roof = new THREE.Mesh(gableRoofGeo, rMat);
          roof.scale.set(spanX + 1.0, roofH, spanZ + 1.0);
          const endWalls = new THREE.Mesh(gableWallGeo, wallMat);
          endWalls.scale.set(spanX, roofH, spanZ);
          rg.add(roof, endWalls);
          g.add(rg);
        } else {
          const roof = new THREE.Mesh(hipRoofGeo, rMat);
          roof.scale.set(b.w + 0.95, roofH, b.d + 0.95);
          roof.position.y = b.h + roofH * 0.5;
          g.add(roof);
        }

        // Chimney
        const ch = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.3, 1.15), foundationMat);
        ch.position.set(b.w * 0.24, b.h + roofH * 0.78, b.d * 0.14);
        g.add(ch);
        // Front wooden door
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.55, 0.24), doorMat);
        door.position.set(0, 1.28, b.d * 0.5 + 0.05);
        g.add(door);

        // Windows with dark frames & subtle shutters on all 4 walls
        const winCountX = b.w >= 18 ? 2 : 1;
        for (const zSide of [-1, 1]) {
          for (let wi = 0; wi < winCountX; wi++) {
            const wx = winCountX === 1 ? 0 : (wi === 0 ? -b.w * 0.26 : b.w * 0.26);
            const win = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.1, 0.2), darkMat);
            win.position.set(wx, b.h * 0.58, zSide * (b.d * 0.5 + 0.05));
            g.add(win);
            const shL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.1, 0.18), shutterMat);
            shL.position.set(wx - 1.18, b.h * 0.58, zSide * (b.d * 0.5 + 0.05));
            const shR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.1, 0.18), shutterMat);
            shR.position.set(wx + 1.18, b.h * 0.58, zSide * (b.d * 0.5 + 0.05));
            g.add(shL, shR);
          }
        }
        const winCountZ = b.d >= 18 ? 2 : 1;
        for (const xSide of [-1, 1]) {
          for (let wi = 0; wi < winCountZ; wi++) {
            const wz = winCountZ === 1 ? 0 : (wi === 0 ? -b.d * 0.26 : b.d * 0.26);
            const win = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.1, 1.9), darkMat);
            win.position.set(xSide * (b.w * 0.5 + 0.05), b.h * 0.58, wz);
            g.add(win);
          }
        }
      } else if (kind === 'ruin') {
        const wallMat = getWallMat(b.color);
        addGroundShadow(b.x, gy, b.z, b.w + 1.2, b.d + 1.2);
        const main = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h * 0.72 + 1.5, b.d), wallMat);
        main.position.y = b.h * 0.36 - 0.75;
        g.add(main);
        const peak = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.44, b.h * 0.42, b.d * 0.46), wallMat);
        peak.position.set(-b.w * 0.26, b.h * 0.85, -b.d * 0.22);
        g.add(peak);
        const rubble = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.58, 1.1, b.d * 0.48), foundationMat);
        rubble.position.set(b.w * 0.24, 0.35, b.d * 0.22);
        g.add(rubble);
      } else if (kind === 'bunker') {
        addGroundShadow(b.x, gy, b.z, b.w + 1.5, b.d + 1.5);
        const base = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), concreteMat);
        base.position.y = b.h * 0.5 - 0.75;
        g.add(base);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.9, 0.65, b.d + 0.9), capMat);
        roof.position.y = b.h + 0.25;
        g.add(roof);
        for (const zSide of [-1, 1]) {
          const slit = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.62, 0.48, 0.35), darkMat);
          slit.position.set(0, b.h * 0.68, zSide * (b.d * 0.5 + 0.04));
          g.add(slit);
        }
      } else if (kind === 'hedge') {
        const berm = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.88, b.h * 0.42 + 1.2, b.d * 0.96), earthMat);
        berm.position.y = b.h * 0.21 - 0.6;
        g.add(berm);
        const alongZ = b.d >= b.w;
        const span = alongZ ? b.d : b.w;
        const count = Math.max(3, Math.round(span / 8.5));
        for (let hi = 0; hi < count; hi++) {
          const off = -span * 0.4 + (hi / Math.max(1, count - 1)) * span * 0.8;
          const bush = new THREE.Mesh(rockGeo, hi % 2 === 0 ? hedgeMatA : hedgeMatB);
          bush.scale.set(
            alongZ ? b.w * 0.52 : (span / count) * 0.68,
            b.h * (0.52 + (hi % 2) * 0.14),
            alongZ ? (span / count) * 0.68 : b.d * 0.52
          );
          bush.position.set(alongZ ? 0 : off, b.h * 0.66, alongZ ? off : 0);
          g.add(bush);
        }
      } else if (kind === 'rock') {
        addGroundShadow(b.x, gy, b.z, b.w, b.d);
        const rockMat = new THREE.MeshStandardMaterial({
          color: b.color,
          map: tex.stoneTex,
          roughness: 0.95,
          metalness: 0.04,
        });
        const main = new THREE.Mesh(rockGeo, rockMat);
        main.scale.set(b.w * 0.52, b.h * 0.64, b.d * 0.52);
        main.position.y = b.h * 0.36;
        main.rotation.set(0.18, b.x * 0.1, 0.12);
        g.add(main);
        const sub = new THREE.Mesh(rockGeo, capMat);
        sub.scale.set(b.w * 0.34, b.h * 0.46, b.d * 0.36);
        sub.position.set(b.w * 0.24, b.h * 0.22, -b.d * 0.2);
        sub.rotation.set(0.4, 0.9, 0.2);
        g.add(sub);
      } else if (kind === 'wreck') {
        addGroundShadow(b.x, gy, b.z, b.w + 1, b.d + 1);
        const hull = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.82, 1.35, b.d * 0.88), wreckHullMat);
        hull.position.y = 0.65;
        hull.rotation.y = b.x * 0.02;
        g.add(hull);
        const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.82, 7), wreckDarkMat);
        turret.position.set(0.18, 1.62, 0.25);
        turret.rotation.set(0.18, 0.7, -0.22);
        g.add(turret);
        const barGeo = new THREE.CylinderGeometry(0.08, 0.1, 2.8, 6);
        barGeo.rotateX(Math.PI / 2);
        const barrel = new THREE.Mesh(barGeo, wreckDarkMat);
        barrel.position.set(-0.55, 1.48, -1.25);
        barrel.rotation.set(0.28, 0.6, 0);
        g.add(barrel);
      } else {
        // Low stone hull-down cover wall with stone masonry texture & capstone
        const wall = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.4, b.d), stoneMat);
        wall.position.y = b.h * 0.5 - 0.7;
        g.add(wall);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.35, 0.28, b.d + 0.35), capMat);
        cap.position.y = b.h + 0.05;
        g.add(cap);
      }
      this.scene.add(g);
    }

    // Flush batched barricade InstancedMeshes (4 draw calls total for all barricades!)
    const emitInstanced = (geometry, material, matrices, opts = {}) => {
      if (matrices.length === 0) return;
      const inst = new THREE.InstancedMesh(geometry, material, matrices.length);
      for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      if (opts.renderOrder != null) inst.renderOrder = opts.renderOrder;
      this.scene.add(inst);
    };
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), sandbagMat, bagMatrices);
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), timberMat, postMatrices);
    emitInstanced(new THREE.BoxGeometry(1, 1, 1), steelBeamMat, beamMatrices);
    emitInstanced(shadowGeo, shadowMat, barShadowMatrices);

    // Instanced pine & deciduous forest (~6 draw calls total for 300+ trees!)
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x563f2a });
    const leafMatA = new THREE.MeshLambertMaterial({ color: 0x2c4f24 });
    const leafMatB = new THREE.MeshLambertMaterial({ color: 0x355d2b });
    const decidMatA = new THREE.MeshLambertMaterial({ color: 0x4b632d });
    const decidMatB = new THREE.MeshLambertMaterial({ color: 0x626b32 });
    const trunkMatrices = [];
    const pineLowMatrices = [];
    const pineTopMatrices = [];
    const decidMainMatrices = [];
    const decidSideMatrices = [];
    const treeShadowMatrices = [];

    for (const tr of TREES) {
      const gy = getTankGroundOnlyHeight(tr.x, tr.z);
      const s = tr.s;
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(tr.x, gy + 2.6 * s, tr.z);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunkMatrices.push(dummy.matrix.clone());

      dummy.position.set(tr.x, gy + 0.14, tr.z);
      dummy.scale.set(9.2 * s, 1, 9.2 * s);
      dummy.updateMatrix();
      treeShadowMatrices.push(dummy.matrix.clone());

      if (tr.kind === 'deciduous') {
        dummy.position.set(tr.x, gy + 6.9 * s, tr.z);
        dummy.scale.set(1.05 * s, 0.92 * s, 1.0 * s);
        dummy.updateMatrix();
        decidMainMatrices.push(dummy.matrix.clone());

        dummy.position.set(tr.x + 1.6 * s, gy + 6.1 * s, tr.z - 1.1 * s);
        dummy.scale.setScalar(0.68 * s);
        dummy.updateMatrix();
        decidSideMatrices.push(dummy.matrix.clone());
      } else {
        dummy.position.set(tr.x, gy + 6.9 * s, tr.z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        pineLowMatrices.push(dummy.matrix.clone());

        dummy.position.set(tr.x, gy + 11.1 * s, tr.z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        pineTopMatrices.push(dummy.matrix.clone());
      }
    }
    emitInstanced(new THREE.CylinderGeometry(0.42, 0.62, 5.2, 6), trunkMat, trunkMatrices);
    emitInstanced(new THREE.ConeGeometry(4.4, 8.0, 7), leafMatA, pineLowMatrices);
    emitInstanced(new THREE.ConeGeometry(3.0, 6.2, 7), leafMatB, pineTopMatrices);
    emitInstanced(new THREE.DodecahedronGeometry(3.6, 0), decidMatA, decidMainMatrices);
    emitInstanced(new THREE.DodecahedronGeometry(3.6, 0), decidMatB, decidSideMatrices);
    emitInstanced(shadowGeo, shadowMat, treeShadowMatrices);

    // High-visibility Capture Zone beacons (A, B, C) visible above all buildings & forests
    for (const cz of CAP_ZONES) {
      const gy = getTankGroundOnlyHeight(cz.x, cz.z) + 0.45;
      const ringGeo = new THREE.RingGeometry(cz.radius - 1.8, cz.radius, 48);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xe6eef7,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(cz.x, gy, cz.z);
      this.scene.add(ring);

      // 2.8m-tall translucent perimeter collar around zone
      const collarMat = new THREE.MeshBasicMaterial({
        color: 0xe6eef7,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(cz.radius, cz.radius, 2.8, 40, 1, true), collarMat);
      collar.position.set(cz.x, gy + 1.4, cz.z);
      this.scene.add(collar);

      // 68m tall translucent vertical beacon light pillar
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xe6eef7,
        alphaMap: tex.beamTex,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 2.4, 68, 12, 1, true), beamMat);
      beam.position.set(cz.x, gy + 34, cz.z);
      this.scene.add(beam);

      // Tall 38m steel/white flagpole + large banner flag
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.42, 38, 8),
        new THREE.MeshBasicMaterial({ color: 0xe8eff5 })
      );
      pole.position.set(cz.x, gy + 19, cz.z);
      this.scene.add(pole);

      const flagMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 6.5), flagMat);
      flag.position.set(cz.x + 5.6, gy + 34, cz.z);
      this.scene.add(flag);

      // High-altitude floating 3D sprite badge (A / B / C)
      const badgeMat = new THREE.SpriteMaterial({
        map: tex.makeCapBadgeTex(cz.id),
        color: 0xffffff,
        transparent: true,
        fog: false,
        depthTest: false,
      });
      const badge = new THREE.Sprite(badgeMat);
      badge.scale.set(16, 16, 1);
      badge.position.set(cz.x, gy + 44, cz.z);
      badge.renderOrder = 10;
      this.scene.add(badge);

      this.capMeshes.set(cz.id, { ringMat, collarMat, beamMat, flagMat, badgeMat });
    }

    // Repair bases (BLUE west, RED east)
    for (const base of REPAIR_BASES) {
      const gy = getTankGroundOnlyHeight(base.x, base.z) + 0.35;
      const ringGeo = new THREE.RingGeometry(base.radius - 1.6, base.radius, 40);
      ringGeo.rotateX(-Math.PI / 2);
      const color = base.team === 'blue' ? 0x4ca3ff : 0xff6b5c;
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.48 })
      );
      ring.position.set(base.x, gy, base.z);
      this.scene.add(ring);
    }

    // Sunlit European late-afternoon sky dome with soft horizon clouds
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(1700, 24, 14),
      new THREE.MeshBasicMaterial({ map: tex.skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(sky);
  }

  triggerShake(amount = 0.35) {
    this._shake = Math.min(1.0, Math.max(this._shake, amount));
  }

  spawnFx(pos, color = 0xffc04d, count = 8, speed = 14, size = 0.65, life = 0.55, opts = {}) {
    const gravity = opts.gravity ?? 18;
    const grow = opts.grow ?? 0;
    const rise = opts.rise ?? 2;
    const dir = opts.dir || null;
    const spread = opts.spread ?? 1.0;

    for (let i = 0; i < count; i++) {
      if (this.fxParticles.length >= this.maxParticles) {
        const old = this.fxParticles.shift();
        if (old) {
          this.fxGroup.remove(old.mesh);
          old.mesh.geometry.dispose();
          old.mesh.material.dispose();
        }
      }
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(size, size, size),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opts.opacity ?? 0.9 })
      );
      mesh.position.set(pos[0], pos[1], pos[2]);
      let vel;
      if (dir) {
        vel = new THREE.Vector3(
          dir[0] * speed + (Math.random() - 0.5) * speed * 0.7 * spread,
          dir[1] * speed + (Math.random() - 0.5) * speed * 0.5 * spread + rise,
          dir[2] * speed + (Math.random() - 0.5) * speed * 0.7 * spread
        );
      } else {
        vel = new THREE.Vector3(
          (Math.random() - 0.5) * speed * 2 * spread,
          Math.random() * speed + rise,
          (Math.random() - 0.5) * speed * 2 * spread
        );
      }
      this.fxGroup.add(mesh);
      this.fxParticles.push({
        mesh,
        vel,
        life,
        maxLife: life,
        gravity,
        grow,
        baseOpacity: opts.opacity ?? 0.9,
      });
    }
  }

  spawnGroundImpact(pos, isHe = false) {
    if (!pos) return;
    // Tall earthy dirt & stone plume
    this.spawnFx(pos, 0x7d6b52, isHe ? 14 : 9, isHe ? 10 : 7.5, isHe ? 1.1 : 0.85, isHe ? 1.1 : 0.85, {
      gravity: 16, rise: isHe ? 12 : 9, spread: 0.48, grow: 1.5, opacity: 0.85,
    });
    this.spawnFx(pos, 0x594d3b, isHe ? 7 : 5, isHe ? 8 : 5.5, isHe ? 0.85 : 0.65, 0.75, {
      gravity: 22, rise: 8, spread: 0.65, opacity: 0.8,
    });
    if (isHe) {
      this.spawnFx(pos, 0xff9a3c, 8, 9, 0.95, 0.42, {
        gravity: 2, rise: 4, grow: 1.8, opacity: 0.92,
      });
    }
  }

  spawnMuzzleSmoke(pos, dir) {
    if (!pos) return;
    this.spawnFx(pos, 0xdce2e6, 7, 11, 0.78, 0.82, {
      gravity: -1.6, rise: 1.8, grow: 2.1, spread: 0.85, dir: dir || null, opacity: 0.65,
    });
    this.spawnFx(pos, 0xffd27a, 4, 7, 0.45, 0.24, {
      gravity: 6, rise: 1, dir: dir || null, spread: 0.7, opacity: 0.92,
    });
  }

  spawnRicochetSparks(pos) {
    if (!pos) return;
    this.spawnFx(pos, 0xfff2b2, 10, 22, 0.28, 0.36, { gravity: 24, rise: 6, opacity: 0.95 });
    this.spawnFx(pos, 0xffffff, 6, 16, 0.22, 0.28, { gravity: 18, rise: 4, opacity: 0.95 });
  }

  spawnPenetrationSparks(pos) {
    if (!pos) return;
    this.spawnFx(pos, 0xff7b3b, 10, 14, 0.42, 0.44, { gravity: 20, rise: 5, opacity: 0.95 });
    this.spawnFx(pos, 0x2f3134, 5, 4.5, 0.78, 0.95, { gravity: -2.2, rise: 3.5, grow: 1.6, opacity: 0.75 });
  }

  spawnKillExplosion(pos, tankId) {
    if (pos) {
      this.spawnFx(pos, 0xff6a22, 14, 13, 1.05, 0.72, { gravity: 4, rise: 6, grow: 1.9, opacity: 0.94 });
      this.spawnFx(pos, 0xffd266, 8, 16, 0.75, 0.48, { gravity: 10, rise: 9, opacity: 0.95 });
      this.spawnFx(pos, 0x222426, 10, 5.5, 1.15, 1.65, { gravity: -3.2, rise: 5, grow: 2.2, opacity: 0.82 });
    }
    const entry = this.tankMeshes.get(tankId);
    if (entry && !entry.turretBlown) {
      entry.turretBlown = true;
      entry.turretPop = {
        x: 0,
        y: 0,
        z: 0,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 4.8 + Math.random() * 2.2,
        vz: (Math.random() - 0.5) * 1.4,
        rx: 0,
        rz: 0,
        vrX: (Math.random() - 0.5) * 3.8,
        vrZ: (Math.random() - 0.5) * 3.8,
      };
    }
  }

  _updateParticles(dt) {
    for (let i = this.fxParticles.length - 1; i >= 0; i--) {
      const p = this.fxParticles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.fxGroup.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.fxParticles.splice(i, 1);
        continue;
      }
      p.vel.y -= (p.gravity ?? 18) * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const frac = Math.max(0, p.life / p.maxLife);
      p.mesh.material.opacity = (p.baseOpacity ?? 0.9) * frac;
      if (p.grow > 0) {
        const sc = 1 + (1 - frac) * p.grow;
        p.mesh.scale.setScalar(sc);
      }
    }
  }

  triggerMuzzleFlash(tankId) {
    const entry = this.tankMeshes.get(tankId);
    if (!entry || !entry.muzzleFlash) return;
    entry.muzzleFlashTimer = 0.095;
    entry.muzzleFlash.visible = true;
    entry.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    entry.muzzleFlash.scale.setScalar(1.0);
  }

  _disposeTankEntry(entry) {
    this.scene.remove(entry.root);
    entry.leftTrackMat?.map?.dispose();
    entry.rightTrackMat?.map?.dispose();
  }

  _syncTanks(snapshot, dt = 0.016) {
    const aliveIds = new Set();
    for (const t of snapshot.tanks) {
      aliveIds.add(t.id);
      let entry = this.tankMeshes.get(t.id);
      if (!entry || entry.spec.id !== t.tankType) {
        if (entry) this._disposeTankEntry(entry);
        entry = createTankMesh(t.tankType, t.team);
        entry._prevHullYaw = t.hullYaw;
        entry.turretBasePos = entry.turretGroup.position.clone();
        entry.turretBlown = false;
        entry.turretPop = null;
        entry.dustTimer = 0;
        entry.wreckSmokeTimer = 0;
        this.tankMeshes.set(t.id, entry);
        this.scene.add(entry.root);
      }

      entry.root.position.set(t.pos[0], t.pos[1], t.pos[2]);

      // Align hull to terrain normal while keeping hullYaw heading
      const n = getTankTerrainNormal(t.pos[0], t.pos[2]);
      const fwd = new THREE.Vector3(-Math.sin(t.hullYaw), 0, -Math.cos(t.hullYaw));
      const up = new THREE.Vector3(n.x, n.y, n.z).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
      const orthoFwd = new THREE.Vector3().crossVectors(up, right).normalize();
      const basis = new THREE.Matrix4().makeBasis(right, up, orthoFwd.clone().negate());
      entry.root.quaternion.setFromRotationMatrix(basis);

      // Relative turret yaw, gun elevation & longitudinal suspension pitch kick
      entry.hullGroup.rotation.x = t.pitchKick || 0;
      if (t.alive) {
        if (entry.turretBlown) {
          entry.turretBlown = false;
          entry.turretPop = null;
          if (entry.turretBasePos) entry.turretGroup.position.copy(entry.turretBasePos);
          entry.turretGroup.rotation.x = 0;
          entry.turretGroup.rotation.z = 0;
        }
        entry.turretGroup.rotation.y = t.turretYaw - t.hullYaw;
      } else if (entry.turretPop && entry.turretBasePos) {
        const pop = entry.turretPop;
        if (pop.y > 0.25 || pop.vy > 0) {
          pop.vy -= 14 * dt;
          pop.x += pop.vx * dt;
          pop.y += pop.vy * dt;
          pop.z += pop.vz * dt;
          pop.rx += pop.vrX * dt;
          pop.rz += pop.vrZ * dt;
          if (pop.y <= 0.25 && pop.vy < 0) {
            pop.y = 0.25;
            pop.vy = Math.abs(pop.vy) > 1.8 ? -pop.vy * 0.28 : 0;
            pop.vx *= 0.4;
            pop.vz *= 0.4;
            pop.vrX *= 0.35;
            pop.vrZ *= 0.35;
          }
          entry.turretGroup.position.set(
            entry.turretBasePos.x + pop.x,
            entry.turretBasePos.y + pop.y,
            entry.turretBasePos.z + pop.z
          );
          entry.turretGroup.rotation.x = Math.max(-0.65, Math.min(0.65, pop.rx));
          entry.turretGroup.rotation.z = Math.max(-0.65, Math.min(0.65, pop.rz));
        }
      }
      entry.gunPivot.rotation.x = t.gunPitch;
      entry.barrelGroup.position.z = t.recoil * 0.42;

      // Spin road wheels & scroll track textures (supports zero-speed pivot turns!)
      let dYaw = t.hullYaw - (entry._prevHullYaw ?? t.hullYaw);
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      entry._prevHullYaw = t.hullYaw;

      const baseDisp = t.alive ? (t.speed || 0) * dt : 0;
      const turnDisp = t.alive && t.pivotTurning ? dYaw * (entry.spec.size.w * 0.5) : 0;
      const leftDelta = baseDisp - turnDisp;
      const rightDelta = baseDisp + turnDisp;

      if (entry.leftWheels) {
        for (const w of entry.leftWheels) {
          w.rotation.x -= leftDelta / Math.max(0.15, w.userData.radius || 0.35);
        }
      }
      if (entry.rightWheels) {
        for (const w of entry.rightWheels) {
          w.rotation.x -= rightDelta / Math.max(0.15, w.userData.radius || 0.35);
        }
      }
      if (entry.leftTrackMat?.map) {
        entry.leftTrackMat.map.offset.y -= leftDelta * 0.62;
      }
      if (entry.rightTrackMat?.map) {
        entry.rightTrackMat.map.offset.y -= rightDelta * 0.62;
      }

      // Muzzle flash animation
      if (entry.muzzleFlash) {
        if (entry.muzzleFlashTimer > 0) {
          entry.muzzleFlashTimer = Math.max(0, entry.muzzleFlashTimer - dt);
          const ratio = entry.muzzleFlashTimer / 0.095;
          entry.muzzleFlash.visible = ratio > 0;
          entry.muzzleFlash.rotation.z += dt * 28;
          entry.muzzleFlash.scale.set(0.75 + ratio * 0.5, 0.75 + ratio * 0.5, 0.7 + ratio * 0.75);
        } else {
          entry.muzzleFlash.visible = false;
        }
      }

      // Subtle dark exhaust smoke puffs when engine is damaged
      if (t.alive && t.engineDamaged) {
        entry.exhaustTimer = (entry.exhaustTimer || 0) + dt;
        if (entry.exhaustTimer >= 0.38) {
          entry.exhaustTimer = 0;
          if (this.fxParticles.length < this.maxParticles * 0.75) {
            const backX = Math.sin(t.hullYaw);
            const backZ = Math.cos(t.hullYaw);
            this.spawnFx(
              [t.pos[0] + backX * (entry.spec.size.l * 0.35), t.pos[1] + entry.spec.size.h + 0.25, t.pos[2] + backZ * (entry.spec.size.l * 0.35)],
              0x3a3d40,
              1,
              2.2,
              0.75,
              0.9,
              { gravity: -2.0, rise: 2.5, grow: 1.4, opacity: 0.75 }
            );
          }
        }
      } else {
        entry.exhaustTimer = 0;
      }

      // Low earthy track dust puffs while moving
      if (t.alive && Math.abs(t.speed || 0) > 2.2) {
        entry.dustTimer = (entry.dustTimer || 0) + dt;
        if (entry.dustTimer >= 0.18) {
          entry.dustTimer = 0;
          if (this.fxParticles.length < this.maxParticles * 0.75) {
            const backX = Math.sin(t.hullYaw);
            const backZ = Math.cos(t.hullYaw);
            const sideSign = Math.random() < 0.5 ? -1 : 1;
            const rgtX = Math.cos(t.hullYaw) * sideSign * (entry.spec.size.w * 0.42);
            const rgtZ = -Math.sin(t.hullYaw) * sideSign * (entry.spec.size.w * 0.42);
            this.spawnFx(
              [t.pos[0] + backX * (entry.spec.size.l * 0.42) + rgtX, t.pos[1] + 0.35, t.pos[2] + backZ * (entry.spec.size.l * 0.42) + rgtZ],
              0x8e836a,
              1,
              1.4,
              0.55,
              0.7,
              { gravity: -1.0, rise: 0.9, grow: 1.4, opacity: 0.48 }
            );
          }
        }
      } else {
        entry.dustTimer = 0;
      }

      // Rising black smoke column from burning wrecks
      if (!t.alive) {
        entry.wreckSmokeTimer = (entry.wreckSmokeTimer || 0) + dt;
        if (entry.wreckSmokeTimer >= 0.32) {
          entry.wreckSmokeTimer = 0;
          if (this.fxParticles.length < this.maxParticles * 0.85) {
            this.spawnFx(
              [t.pos[0], t.pos[1] + entry.spec.size.h + 0.5, t.pos[2]],
              0x222426,
              1,
              1.5,
              1.05,
              1.65,
              { gravity: -2.8, rise: 3.5, grow: 2.0, opacity: 0.78 }
            );
          }
        }
      } else {
        entry.wreckSmokeTimer = 0;
      }

      // Hatch lid & visible commander figure
      const open = Boolean(t.hatchOpen && !t.commanderInjured && t.alive);
      entry.cupolaGroup.visible = true;
      entry.hatchLidPivot.visible = true;
      entry.hatchLidPivot.rotation.x = open ? 1.75 : 0;
      entry.commanderGroup.visible = open;

      // Damaged / dead visual cue
      entry.fireGlow.visible = !t.alive || t.engineDamaged;
      const dark = t.alive ? 1 : 0.35;
      entry.hullMat.color.setHex(entry.spec.hullColor).multiplyScalar(dark);
      entry.turretMat.color.setHex(entry.spec.turretColor).multiplyScalar(dark);
    }

    for (const [id, entry] of this.tankMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this._disposeTankEntry(entry);
        this.tankMeshes.delete(id);
      }
    }
  }

  _syncWorldProps(snapshot) {
    // Capture zones colors
    if (snapshot.capZones) {
      for (const cz of snapshot.capZones) {
        const m = this.capMeshes.get(cz.id);
        if (!m) continue;
        const col = cz.contested
          ? 0xffd24d
          : cz.owner === 'blue'
            ? 0x4ca3ff
            : cz.owner === 'red'
              ? 0xff6b5c
              : 0xe6eef7;
        m.ringMat.color.setHex(col);
        m.collarMat?.color.setHex(col);
        m.beamMat?.color.setHex(col);
        m.flagMat.color.setHex(col);
        m.badgeMat?.color.setHex(col);
      }
    }

    // Projectiles
    const seenProj = new Set();
    for (const p of snapshot.projectiles || []) {
      seenProj.add(p.id);
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        const col = p.k === 'he' ? 0xff9248 : p.k === 'ricochet' ? 0xffffff : p.k === 'mg' ? 0xffe48a : 0xffdd66;
        const sz = p.k === 'mg' ? 0.14 : p.k === 'ricochet' ? 0.24 : 0.36;
        mesh = new THREE.Mesh(
          new THREE.BoxGeometry(sz, sz, p.k === 'mg' ? 1.4 : 2.6),
          new THREE.MeshBasicMaterial({ color: col })
        );
        this.projMeshes.set(p.id, mesh);
        this.projGroup.add(mesh);
      }
      mesh.position.set(p.p[0], p.p[1], p.p[2]);
      mesh.lookAt(p.p[0] + p.v[0], p.p[1] + p.v[1], p.p[2] + p.v[2]);
    }
    for (const [id, mesh] of this.projMeshes.entries()) {
      if (!seenProj.has(id)) {
        this.projGroup.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.projMeshes.delete(id);
      }
    }

    // Smoke screen spheres
    const clouds = snapshot.smokeClouds || [];
    while (this.smokePool.length < clouds.length) {
      const m = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1, 1),
        new THREE.MeshLambertMaterial({ color: 0xdce2e8, transparent: true, opacity: 0.78 })
      );
      this.smokePool.push(m);
      this.smokeGroup.add(m);
    }
    this.smokePool.forEach((m, i) => {
      const c = clouds[i];
      if (!c) {
        m.visible = false;
        return;
      }
      m.visible = true;
      m.position.set(c.x, c.y, c.z);
      m.scale.set(c.r, c.r * 0.7, c.r);
      m.material.opacity = 0.82 * c.a;
    });
  }

  projectToScreen(worldPos) {
    const v = new THREE.Vector3(worldPos[0], worldPos[1], worldPos[2]).project(this.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * this.width,
      y: (-v.y * 0.5 + 0.5) * this.height,
      inFront: v.z < 1 && v.z > -1,
    };
  }

  render(snapshot, viewOpts, dt) {
    this._updateParticles(dt);
    if (!snapshot?.tanks?.length) {
      this.renderer.render(this.scene, this.camera);
      return { self: null, aimScreen: null, targetScreen: null, yawLag: 0, projectedEnemies: [] };
    }

    this._syncTanks(snapshot, dt);
    this._syncWorldProps(snapshot);

    const self = snapshot.tanks.find((t) => t.id === viewOpts.playerId) || snapshot.tanks[0];
    const selfEntry = this.tankMeshes.get(self.id);
    const sz = selfEntry?.spec?.size || { h: 2.0, turretH: 0.9, barrelL: 3.4 };

    // Determine effective camera & FOV
    const viewMode = viewOpts.viewMode || 'external';
    const zoomActive = Boolean(viewOpts.zoomActive);
    const scopeMag = viewOpts.scopeMag || 2.5;
    const matchEnded = Boolean(snapshot.match?.ended);

    let targetFov = 62;
    const eye = new THREE.Vector3();
    const lookAt = new THREE.Vector3();

    const dir = getGunDir(self.turretYaw, self.gunPitch);
    const camYaw = viewOpts.desiredAimYaw ?? self.turretYaw;
    const camPitch = viewOpts.desiredAimPitch ?? self.gunPitch;
    const camDir = getGunDir(camYaw, camPitch);
    const turretBaseY = self.pos[1] + sz.h * 0.96;

    if (matchEnded) {
      const ang = (viewOpts.cinematicOrbit || 0) * 0.45 + self.turretYaw + 0.6;
      eye.set(self.pos[0] + Math.sin(ang) * 18, self.pos[1] + 9, self.pos[2] + Math.cos(ang) * 18);
      lookAt.set(self.pos[0], turretBaseY + 1.0, self.pos[2]);
      targetFov = 58;
      if (selfEntry) selfEntry.root.visible = true;
    } else if (viewMode === 'gunner') {
      // Gunner view is always looking through the tank's optical sight (unzoomed wide view abolished)
      const mag = Math.max(1.2, scopeMag || 2.5);
      targetFov = Math.max(10, Math.min(40, 56 / mag));
      eye.set(
        self.pos[0] + camDir.x * 1.15,
        turretBaseY + sz.turretH * 0.56 + camDir.y * 1.15,
        self.pos[2] + camDir.z * 1.15
      );
      lookAt.set(eye.x + camDir.x * 200, eye.y + camDir.y * 200, eye.z + camDir.z * 200);
      if (selfEntry) selfEntry.root.visible = false;
    } else if (viewMode === 'commander') {
      const open = Boolean(self.hatchOpen && !self.commanderInjured);
      targetFov = open && zoomActive ? 20 : (open ? 64 : 52);
      const lookYaw = viewOpts.commanderLookYaw ?? camYaw;
      const lookPitch = viewOpts.commanderLookPitch ?? camPitch;
      const cDir = getGunDir(lookYaw, lookPitch);
      if (open && zoomActive) {
        // Binoculars: hide self mesh completely to avoid narrow-FOV cupola/lid clipping
        eye.set(
          self.pos[0] + cDir.x * 0.4,
          turretBaseY + sz.turretH + 1.05 + cDir.y * 0.4,
          self.pos[2] + cDir.z * 0.4
        );
        lookAt.set(eye.x + cDir.x * 180, eye.y + cDir.y * 180, eye.z + cDir.z * 180);
        if (selfEntry) selfEntry.root.visible = false;
      } else if (open) {
        // Turned-out commander: keep hull/barrel visible below, hide figure & open hatch lid
        eye.set(self.pos[0], turretBaseY + sz.turretH + 1.15, self.pos[2]);
        lookAt.set(eye.x + cDir.x * 150, eye.y + cDir.y * 150, eye.z + cDir.z * 150);
        if (selfEntry) {
          selfEntry.root.visible = true;
          selfEntry.commanderGroup.visible = false;
          selfEntry.hatchLidPivot.visible = false;
        }
      } else {
        // Buttoned-up periscope: hide cupola so camera sees cleanly over turret edge
        eye.set(self.pos[0], turretBaseY + sz.turretH + 0.55, self.pos[2]);
        lookAt.set(eye.x + cDir.x * 150, eye.y + cDir.y * 150, eye.z + cDir.z * 150);
        if (selfEntry) {
          selfEntry.root.visible = true;
          selfEntry.commanderGroup.visible = false;
          selfEntry.cupolaGroup.visible = false;
        }
      }
    } else {
      // External chase camera leads freely with player's desired aim cursor
      const backX = Math.sin(camYaw);
      const backZ = Math.cos(camYaw);
      targetFov = zoomActive ? 42 : 62;
      const dist = zoomActive ? 7.5 : 10.5;
      const height = zoomActive ? 4.3 : 5.0;
      const idealX = self.pos[0] + backX * dist;
      const idealZ = self.pos[2] + backZ * dist;
      const groundAtCam = getTankGroundOnlyHeight(idealX, idealZ);
      eye.set(idealX, Math.max(groundAtCam + 1.8, self.pos[1] + height), idealZ);
      lookAt.set(self.pos[0] + camDir.x * 65, turretBaseY + sz.turretH * 0.4 + camDir.y * 65, self.pos[2] + camDir.z * 65);
      if (selfEntry) selfEntry.root.visible = true;
    }

    const snapCam = this._camTankId !== self.id || this._camViewMode !== viewMode || matchEnded;
    this._camTankId = self.id;
    this._camViewMode = viewMode;
    if (snapCam) {
      this._camEye.copy(eye);
      this._camLook.copy(lookAt);
    } else {
      const kPos = viewMode === 'gunner' ? 16 : 20;
      const kPosY = viewMode === 'gunner' ? 10 : 14;
      const kLook = viewMode === 'gunner' ? 28 : 26;
      const aPos = 1 - Math.exp(-kPos * dt);
      const aPosY = 1 - Math.exp(-kPosY * dt);
      const aLook = 1 - Math.exp(-kLook * dt);
      this._camEye.x += (eye.x - this._camEye.x) * aPos;
      this._camEye.y += (eye.y - this._camEye.y) * aPosY;
      this._camEye.z += (eye.z - this._camEye.z) * aPos;
      this._camLook.lerp(lookAt, aLook);
    }

    // Damped camera shake on cannon fire / impacts / explosions
    let sx = 0, sy = 0, szOff = 0;
    if (this._shake > 0.001) {
      this._shake = Math.max(0, this._shake - dt * 2.6);
      const amp = this._shake * this._shake * (viewMode === 'gunner' && zoomActive ? 0.14 : 0.42);
      sx = (Math.random() - 0.5) * 2 * amp;
      sy = (Math.random() - 0.5) * 2 * amp;
      szOff = (Math.random() - 0.5) * 2 * amp;
    }

    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-14 * dt));
    this.camera.updateProjectionMatrix();
    this.camera.position.set(this._camEye.x + sx, this._camEye.y + sy, this._camEye.z + szOff);
    this.camera.lookAt(this._camLook.x + sx * 1.4, this._camLook.y + sy * 1.4, this._camLook.z + szOff * 1.4);

    this.renderer.render(this.scene, this.camera);

    // Project both player's desired target crosshair and actual gun-barrel reticle
    const targetPoint = [
      self.pos[0] + camDir.x * 180,
      turretBaseY + sz.turretH * 0.48 + camDir.y * 180,
      self.pos[2] + camDir.z * 180,
    ];
    const targetScreen = this.projectToScreen(targetPoint);
    const aimPoint = [
      self.pos[0] + dir.x * 180,
      turretBaseY + sz.turretH * 0.48 + dir.y * 180,
      self.pos[2] + dir.z * 180,
    ];
    const aimScreen = this.projectToScreen(aimPoint);
    const yawLag = wrapAngle(camYaw - self.turretYaw);

    // Project spotted enemies
    const isTeamMode = snapshot.mode?.isTeamMode !== false;
    const spottedList = new Set(snapshot.spottedByTeam?.[self.team] || []);
    const projectedEnemies = [];
    for (const t of snapshot.tanks) {
      if (t.id === self.id || !t.alive) continue;
      const isAlly = isTeamMode && t.team === self.team;
      if (!isAlly && !snapshot.rules?.alwaysSpotEnemies && !spottedList.has(t.id)) continue;
      const sp = this.projectToScreen([t.pos[0], t.pos[1] + 4.0, t.pos[2]]);
      if (sp && sp.inFront) {
        const dist = Math.hypot(t.pos[0] - self.pos[0], t.pos[2] - self.pos[2]);
        projectedEnemies.push({ tank: t, screen: sp, isAlly, dist: Math.round(dist) });
      }
    }

    // Project capture zone high beacons for non-intrusive HUD objective diamonds
    const projectedCaps = [];
    if (snapshot.mode?.hasCapZones && snapshot.capZones) {
      for (const cz of snapshot.capZones) {
        const gy = getTankGroundOnlyHeight(cz.x, cz.z);
        const sp = this.projectToScreen([cz.x, gy + 28, cz.z]);
        if (sp && sp.inFront) {
          const dist = Math.round(Math.hypot(cz.x - self.pos[0], cz.z - self.pos[2]));
          projectedCaps.push({
            id: cz.id,
            owner: cz.owner,
            contested: cz.contested,
            progress: cz.progress || 0,
            screen: sp,
            dist,
          });
        }
      }
    }

    return { self, aimScreen, targetScreen, yawLag, projectedEnemies, projectedCaps, eye: [eye.x, eye.y, eye.z] };
  }
}

// Three.js renderer for BATTLE STATION : TANK (1.4km WW2 battlefield + 3 views)
import * as THREE from 'three';
import {
  TANK_BOUNDARY,
  TANK_MAP_HALF,
  TANK_WATER_LEVEL,
  getRiverCenter,
  getTankGroundOnlyHeight,
  getTankMap,
  getTankTerrainHeight,
  getTankTerrainNormal,
} from '../../games/tank/tankTerrain.js';
import { getGunDir, wrapAngle } from '../../games/tank/TankWorld.js';
import { createTankMesh } from './tankMesh.js';
import { createBattlefieldTextures } from './tankTextures.js';

export class TankRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxPixelRatio = 2;
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this._sizedOnce = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88b1cc);
    this.scene.fog = new THREE.FogExp2(0x9fb8c9, 0.00105);

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / Math.max(1, window.innerHeight), 0.25, 2200);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    // Lighting (warm sun w/ texel-snapped PCF shadows + cool sky hemisphere + subtle cool rim fill for steel bevels)
    const hemi = new THREE.HemisphereLight(0xdcebff, 0x4c5438, 0.96);
    this.scene.add(hemi);
    this._sunDir = new THREE.Vector3(220, 320, 140).normalize();
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.48);
    sun.position.copy(this._sunDir).multiplyScalar(290);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    sun.shadow.camera.near = 40;
    sun.shadow.camera.far = 640;
    sun.shadow.camera.left = -115;
    sun.shadow.camera.right = 115;
    sun.shadow.camera.top = 115;
    sun.shadow.camera.bottom = -115;
    this.sun = sun;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    sun.target = this.sunTarget;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xa8c8e8, 0.42);
    rim.position.set(-180, 160, -160);
    this.scene.add(rim);

    // Pooled transient cannon muzzle flash lights
    this._muzzleLights = [];
    this._nextMuzzleLight = 0;
    for (let i = 0; i < 3; i++) {
      const ml = new THREE.PointLight(0xffae42, 0, 32, 1.8);
      this.scene.add(ml);
      this._muzzleLights.push(ml);
    }
    this._tmpMuzzlePos = new THREE.Vector3();
    this._tmpBarrelDir = new THREE.Vector3();

    this.tankMeshes = new Map();
    this.capMeshes = new Map();
    this.buildingVisuals = new Map();
    this.barricadeInst = null;
    this.fallenTreeInst = null;
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.currentMapId = null;
    this.tex = createBattlefieldTextures();
    const maxAniso = Math.min(8, this.renderer.capabilities?.getMaxAnisotropy?.() || 4);
    for (const val of Object.values(this.tex)) {
      if (val?.isTexture) val.anisotropy = maxAniso;
    }
    this._envMap = this._buildSkyEnvMap();
    this.scene.environment = this._envMap;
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
    this._paneCams = new Map();

    this._buildBattlefield('eastern_front');
  }

  _buildSkyEnvMap() {
    if (!this.renderer || typeof document === 'undefined' || !THREE.PMREMGenerator || !this.tex?.skyTex) return null;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const skyGeo = new THREE.SphereGeometry(20, 24, 16);
      const skyMat = new THREE.MeshBasicMaterial({ map: this.tex.skyTex, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));
      const rt = pmrem.fromScene(envScene, 0.04);
      skyGeo.dispose();
      skyMat.dispose();
      pmrem.dispose();
      return rt.texture;
    } catch {
      return null;
    }
  }

  setMaxPixelRatio(maxDpr) {
    this.maxPixelRatio = maxDpr;
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.maxParticles = maxDpr <= 1.0 ? 65 : 140;
    const isHigh = maxDpr > 1.0;
    this.renderer.shadowMap.enabled = isHigh;
    if (this.sun) this.sun.castShadow = isHigh;
    this.scene.environment = isHigh ? this._envMap : null;
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w));
    const nh = Math.max(1, Math.floor(h));
    const desiredPR = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    if (this._sizedOnce && nw === this.width && nh === this.height && Math.abs(this.currentPixelRatio - desiredPR) <= 0.01) {
      return;
    }
    this.width = nw;
    this.height = nh;
    this.currentPixelRatio = desiredPR;
    this.renderer.setPixelRatio(desiredPR);
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
    this._sizedOnce = true;
  }

  _buildBattlefield(mapId = 'eastern_front') {
    const map = getTankMap(mapId);
    this.currentMapId = map.id;
    const tex = this.tex;
    const size = TANK_MAP_HALF * 2 + 280; // seamless outer horizon skirt past ±520m boundary

    // Dispose old map geometry safely when switching maps (cached textures remain alive!)
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children.pop();
      this.worldGroup.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
    this.capMeshes.clear();
    this.buildingVisuals.clear();
    this.barricadeInst = null;
    this.fallenTreeInst = null;

    // Adjust sky/fog atmosphere subtly per theater
    const fogMap = {
      capital: { bg: 0x8b96a0, fog: 0x9aa4ad, dens: 0.00125 },
      western: { bg: 0x83aec8, fog: 0x99b5c8, dens: 0.00105 },
      plains: { bg: 0x87b5d4, fog: 0xa2c1d6, dens: 0.00088 },
      eastern: { bg: 0x88b1cc, fog: 0x9fb8c9, dens: 0.00105 },
    };
    const atmo = fogMap[map.theme] || fogMap.eastern;
    this.scene.background.setHex(atmo.bg);
    this.scene.fog.color.setHex(atmo.fog);
    this.scene.fog.density = atmo.dens;

    // Fast deterministic 2D noise helpers for multi-biome ground patchwork
    const hash2i = (ix, iz) => {
      let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
      n = (n ^ (n >>> 13)) >>> 0;
      n = Math.imul(n, 1274126177) >>> 0;
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const valNoise2 = (x, z) => {
      const ix = Math.floor(x);
      const iz = Math.floor(z);
      const fx = x - ix;
      const fz = z - iz;
      const u = fx * fx * (3 - 2 * fx);
      const v = fz * fz * (3 - 2 * fz);
      const a = hash2i(ix, iz);
      const b = hash2i(ix + 1, iz);
      const c = hash2i(ix, iz + 1);
      const d = hash2i(ix + 1, iz + 1);
      return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
    };
    const fbm2 = (x, z) => valNoise2(x, z) * 0.55 + valNoise2(x * 2.07 + 13.1, z * 2.07 - 7.7) * 0.30 + valNoise2(x * 4.1 + 31.7, z * 4.1 + 19.3) * 0.15;
    const mix3 = (c1, c2, t) => {
      const k = Math.max(0, Math.min(1, t));
      return [c1[0] + (c2[0] - c1[0]) * k, c1[1] + (c2[1] - c1[1]) * k, c1[2] + (c2[2] - c1[2]) * k];
    };

    // Heightfield terrain mesh (168x168 rich multi-biome vertex colors + 512px detail & bump relief!)
    const segs = 168;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTankGroundOnlyHeight(x, z, map);
      pos.setY(i, y);

      const nMacro = fbm2(x * 0.0085, z * 0.0085);
      const nMid = fbm2(x * 0.022 + 5.2, z * 0.022 - 3.4);
      const nFine = valNoise2(x * 0.065, z * 0.065);
      // Grid-aligned agricultural patch selector (wheat / plowed brown / pasture)
      const patchId = hash2i(Math.floor((x + 1200) / 145), Math.floor((z + 1200) / 125));
      // Local slope estimate for rocky hillside scree blending
      const sx = getTankGroundOnlyHeight(x + 6, z, map) - getTankGroundOnlyHeight(x - 6, z, map);
      const sz = getTankGroundOnlyHeight(x, z + 6, map) - getTankGroundOnlyHeight(x, z - 6, map);
      const slope = Math.hypot(sx, sz) / 12;

      let col = [0.34, 0.44, 0.25];
      if (map.theme === 'capital') {
        const paving = [0.46, 0.43, 0.39];
        const plasterDust = [0.56, 0.51, 0.44];
        const soot = [0.27, 0.25, 0.23];
        const parkGrass = [0.30, 0.38, 0.23];
        col = mix3(paving, plasterDust, nMid > 0.58 ? (nMid - 0.58) * 1.9 : 0);
        if (nMacro < 0.42) col = mix3(col, soot, (0.42 - nMacro) * 2.1);
        if (Math.hypot(x, z) < 92) col = mix3(col, [0.52, 0.48, 0.42], 0.45);
        else if (Math.hypot(x, z) > 450) col = mix3(col, parkGrass, 0.65);
        else if (patchId > 0.78 && Math.abs(z) > 50) col = mix3(col, parkGrass, 0.38);
      } else if (map.theme === 'western') {
        const meadow = [0.32, 0.45, 0.24];
        const wheat = [0.56, 0.49, 0.27];
        const plowed = [0.38, 0.31, 0.21];
        const wetMud = [0.39, 0.35, 0.26];
        const rx = getRiverCenter(map.river, z);
        const dRiv = Math.abs(x - rx);
        if (patchId < 0.28) {
          const furrow = 0.88 + 0.12 * Math.sin(z * 0.45);
          col = [plowed[0] * furrow, plowed[1] * furrow, plowed[2] * furrow];
        } else if (patchId < 0.54) {
          col = mix3(meadow, wheat, 0.62);
        } else {
          col = mix3(meadow, [0.27, 0.39, 0.21], nMid);
        }
        if (dRiv < map.river.halfWidth + 24) {
          const mudBlend = 1 - Math.max(0, (dRiv - map.river.halfWidth) / 24);
          col = mix3(col, wetMud, mudBlend * 0.9);
        }
        if (y > 11.5) col = mix3(col, [0.40, 0.42, 0.29], Math.min(0.65, (y - 11.5) / 8));
      } else if (map.theme === 'plains') {
        const lush = [0.35, 0.47, 0.23];
        const golden = [0.60, 0.52, 0.26];
        const loam = [0.39, 0.31, 0.20];
        const forestFloor = [0.24, 0.33, 0.18];
        if (patchId < 0.34) {
          col = mix3(golden, lush, nMacro * 0.38);
        } else if (patchId < 0.58) {
          const furrow = 0.86 + 0.14 * Math.sin((x + z * 0.35) * 0.42);
          col = [loam[0] * furrow, loam[1] * furrow, loam[2] * furrow];
        } else {
          col = mix3(lush, forestFloor, nMacro > 0.56 ? (nMacro - 0.56) * 1.6 : 0);
        }
        if (y > 13.5) col = mix3(col, [0.48, 0.44, 0.30], Math.min(0.6, (y - 13.5) / 10));
      } else {
        // Eastern Front: Polish countryside patchwork (wheat, plowed soil, pasture, village dust, dark pine floor)
        const pasture = [0.33, 0.44, 0.24];
        const wheat = [0.57, 0.49, 0.27];
        const plowed = [0.40, 0.32, 0.22];
        const villageEarth = [0.49, 0.44, 0.36];
        const forestFloor = [0.24, 0.34, 0.18];
        if (patchId < 0.26) {
          const furrow = 0.88 + 0.12 * Math.sin(x * 0.42);
          col = [plowed[0] * furrow, plowed[1] * furrow, plowed[2] * furrow];
        } else if (patchId < 0.52) {
          col = mix3(pasture, wheat, 0.65);
        } else {
          col = mix3(pasture, forestFloor, nMacro * 0.45);
        }
        const dVillage = Math.hypot(x, z);
        if (y < 0.4) col = mix3(col, [0.44, 0.39, 0.28], 0.85);
        else if (dVillage < 105) col = mix3(col, villageEarth, 1 - dVillage / 105);
        else if (Math.abs(z) < 18) col = mix3(col, [0.47, 0.42, 0.31], 0.62);
        else if (z > 290) col = mix3(col, forestFloor, 0.58);
        if (y > 17) col = mix3(col, [0.43, 0.42, 0.30], Math.min(0.65, (y - 17) / 10));
      }

      // Blend grey-brown rock scree on steeper hillsides/riverbanks
      if (slope > 0.22) {
        const rockTint = map.theme === 'capital' ? [0.38, 0.36, 0.34] : [0.44, 0.42, 0.37];
        col = mix3(col, rockTint, Math.min(0.75, (slope - 0.22) * 2.2));
      }

      const shade = 0.86 + nFine * 0.14 + (nMid - 0.5) * 0.14;
      colors[i * 3] = Math.min(1, col[0] * shade);
      colors[i * 3 + 1] = Math.min(1, col[1] * shade);
      colors[i * 3 + 2] = Math.min(1, col[2] * shade);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: map.theme === 'capital' ? tex.urbanGroundTex : tex.groundTex,
        bumpMap: tex.groundBump,
        bumpScale: map.theme === 'capital' ? 0.16 : 0.24,
        roughness: 0.96,
        metalness: 0.02,
      })
    );
    terrain.receiveShadow = true;
    this.worldGroup.add(terrain);

    // Terrain-conforming main roads & cobblestone squares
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
          const y = getTankGroundOnlyHeight(x, z, map) + 0.09;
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
          bumpMap: tex.roadBump || null,
          bumpScale: 0.09,
          roughness: 0.94,
          metalness: 0.02,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        })
      );
      roadMesh.receiveShadow = true;
      this.worldGroup.add(roadMesh);
    };

    const addPlaza = (px, pz, rad) => {
      const plazaY = getTankGroundOnlyHeight(px, pz, map) + 0.12;
      const plaza = new THREE.Mesh(
        new THREE.CircleGeometry(rad, 40),
        new THREE.MeshStandardMaterial({
          map: tex.plazaTex,
          bumpMap: tex.plazaBump || null,
          bumpScale: 0.10,
          roughness: 0.90,
          metalness: 0.04,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -3,
        })
      );
      plaza.receiveShadow = true;
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.set(px, plazaY, pz);
      this.worldGroup.add(plaza);
    };

    if (map.theme === 'capital') {
      buildRoadRibbon('x', -450, 450, 18, 0);
      for (const bz of [-180, 180]) buildRoadRibbon('x', -418, 418, 18, bz);
      buildRoadRibbon('z', -445, 445, 16, 0);
      for (const ax of [-160, 160]) buildRoadRibbon('z', -422, 422, 16, ax);
      for (const ax of [-310, 310]) buildRoadRibbon('z', -332, 332, 16, ax);
      addPlaza(0, 0, 56);
    } else if (map.theme === 'western') {
      for (const br of map.bridges) {
        const span = Math.round(Math.sqrt(Math.max(0, 455 * 455 - br.z * br.z)));
        buildRoadRibbon('x', -span, span, 15, br.z);
      }
    } else if (map.theme === 'plains') {
      buildRoadRibbon('x', -450, 450, 12, 0);
      buildRoadRibbon('z', -260, 260, 10, 0);
    } else {
      buildRoadRibbon('x', -450, 450, 14, 0);
      buildRoadRibbon('z', -245, 215, 11, 0);
      addPlaza(0, 0, 62);
    }

    // Water plane (only on maps with a river/stream)
    if (map.river) {
      const isNs = map.river.axis === 'ns';
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(isNs ? map.river.halfWidth * 5.0 : size, isNs ? size : 180),
        new THREE.MeshStandardMaterial({
          color: isNs ? 0x1e5a78 : 0x2a667c,
          map: tex.waterTex || null,
          bumpMap: tex.waterBump || null,
          bumpScale: 0.06,
          roughness: 0.18,
          metalness: 0.42,
          transparent: true,
          opacity: isNs ? 0.88 : 0.80,
        })
      );
      water.receiveShadow = true;
      water.rotation.x = -Math.PI / 2;
      water.position.set(isNs ? map.river.center : 0, isNs ? 0.8 : TANK_WATER_LEVEL, isNs ? 0 : map.river.center);
      this.worldGroup.add(water);
    }

    // Stone masonry material & bridges (supports both N-S and E-W bridges!)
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
    for (const br of map.bridges) {
      const isEw = br.axis === 'ew';
      const deck = new THREE.Mesh(new THREE.BoxGeometry(br.w, 1.3, br.l), stoneMat);
      deck.position.set(br.x, br.deckY - 0.65, br.z);
      deck.castShadow = true;
      deck.receiveShadow = true;
      this.worldGroup.add(deck);
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(isEw ? br.w * 0.96 : 1.0, 1.25, isEw ? 1.0 : br.l * 0.96),
          bridgeRailMat
        );
        rail.castShadow = true;
        rail.receiveShadow = true;
        rail.position.set(
          isEw ? br.x : br.x + side * (br.w * 0.5 - 0.5),
          br.deckY + 0.58,
          isEw ? br.z + side * (br.l * 0.5 - 0.5) : br.z
        );
        this.worldGroup.add(rail);
      }
      for (const off of [-0.34, 0, 0.34]) {
        const pier = new THREE.Mesh(
          new THREE.BoxGeometry(isEw ? 4.4 : br.w - 1.2, 8.2, isEw ? br.l - 1.2 : 4.2),
          bridgeRailMat
        );
        pier.position.set(
          isEw ? br.x + br.w * off : br.x,
          br.deckY - 5.2,
          isEw ? br.z : br.z + br.l * off
        );
        this.worldGroup.add(pier);
      }
    }

    // Shared procedural materials (cached by color)
    const wallMatCache = new Map();
    const facadeMatCache = new Map();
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
    const getFacadeMat = (hex) => {
      if (!facadeMatCache.has(hex)) {
        const brick = isBrickColor(hex);
        facadeMatCache.set(hex, new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex.makeHouseFacadeTex(hex, brick),
          bumpMap: brick ? tex.brickBump : tex.plasterBump,
          bumpScale: brick ? 0.14 : 0.08,
          roughness: 0.92,
          metalness: 0.03,
        }));
      }
      return facadeMatCache.get(hex);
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
          side: THREE.DoubleSide,
        }));
      }
      return roofMatCache.get(col);
    };

    // Pre-rotated unit hip roof geometry (exact 1x1 axis-aligned square base -> zero skew!)
    const hipRoofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    hipRoofGeo.rotateY(Math.PI / 4);

    // Closed solid unit gable roof prism (ridge along X, base [-0.5..0.5] x [-0.5..0.5], height 0..1)
    // Includes +Z/-Z slopes, +X/-X triangular gable ends, and bottom soffit cap (1 draw call!)
    const gableRoofGeo = new THREE.BufferGeometry();
    gableRoofGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      // +Z slope (outward normal +Y,+Z)
      -0.5, 0, 0.5,  0.5, 0, 0.5,  0.5, 1, 0,
      -0.5, 0, 0.5,  0.5, 1, 0,   -0.5, 1, 0,
      // -Z slope (outward normal +Y,-Z)
      0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0,
      0.5, 0, -0.5, -0.5, 1, 0,    0.5, 1, 0,
      // +X gable end triangle (outward normal +X)
      0.5, 0, 0.5,   0.5, 0, -0.5,  0.5, 1, 0,
      // -X gable end triangle (outward normal -X)
      -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0,
      // Bottom soffit cap (outward normal -Y)
      -0.5, 0, -0.5,  0.5, 0, -0.5,  0.5, 0, 0.5,
      -0.5, 0, -0.5,  0.5, 0, 0.5,  -0.5, 0, 0.5,
    ], 3));
    gableRoofGeo.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
      0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
      0, 0, 1, 0, 0.5, 1,
      0, 0, 1, 0, 0.5, 1,
      0, 0, 1, 0, 1, 1,  0, 0, 1, 1, 0, 1,
    ], 2));
    gableRoofGeo.computeVertexNormals();
    gableRoofGeo.computeBoundingSphere();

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
    const bldShadowMatrices = [];
    const addGroundShadow = (sx, sy, sz, sw, sd) => {
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(sx, sy + 0.14, sz);
      dummy.scale.set(sw * 1.48, 1, sd * 1.48);
      dummy.updateMatrix();
      bldShadowMatrices.push(dummy.matrix.clone());
      return null;
    };

    // Shared scorched & rubble materials for 2-stage building destruction (reuses existing procedural maps!)
    this._scorchedBrickMat = new THREE.MeshStandardMaterial({
      color: 0x5c423b,
      map: tex.makeBrickTex(0x6b3a30),
      bumpMap: tex.brickBump,
      bumpScale: 0.22,
      roughness: 0.96,
      metalness: 0.04,
    });
    this._scorchedStoneMat = new THREE.MeshStandardMaterial({
      color: 0x5a5550,
      map: tex.stoneTex,
      bumpMap: tex.stoneBump,
      bumpScale: 0.20,
      roughness: 0.96,
      metalness: 0.05,
    });
    this._rubbleMat = new THREE.MeshStandardMaterial({
      color: 0x726458,
      map: tex.stoneTex,
      bumpMap: tex.stoneBump,
      bumpScale: 0.24,
      roughness: 0.97,
      metalness: 0.03,
    });
    this._charredWoodMat = new THREE.MeshStandardMaterial({ color: 0x2f251d, roughness: 0.96 });
    this._zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    this._rubbleBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this._rubbleChunkGeo = new THREE.DodecahedronGeometry(1, 0);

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
      bumpMap: tex.sandbagBump || null,
      bumpScale: 0.08,
      roughness: 0.95,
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
    const barricadeRanges = new Map();

    // Instance collectors for destructible fallen trees (3 draw calls total!)
    const fTrunkMatrices = [];
    const fStumpMatrices = [];
    const fShadowMatrices = [];
    const fallenTreeRanges = new Map();

    const addFallenTreeInstances = (b, gy) => {
      const trunkStart = fTrunkMatrices.length;
      const stumpStart = fStumpMatrices.length;
      const shadowIdx = fShadowMatrices.length;
      const alongZ = b.d >= b.w;
      const len = alongZ ? b.d : b.w;
      const yaw = alongZ ? 0 : Math.PI * 0.5;
      // Horizontal fallen log resting on ground
      dummy.position.set(b.x, gy + 0.58, b.z);
      dummy.rotation.set(Math.PI * 0.5, yaw, (alongZ ? 0.04 : -0.04));
      dummy.scale.set(0.68, len * 0.94, 0.58);
      dummy.updateMatrix();
      fTrunkMatrices.push(dummy.matrix.clone());
      // Broken tree stump at one end
      dummy.position.set(
        b.x + (alongZ ? 0 : -len * 0.44),
        gy + 0.65,
        b.z + (alongZ ? -len * 0.44 : 0)
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(0.76, 1.35, 0.76);
      dummy.updateMatrix();
      fStumpMatrices.push(dummy.matrix.clone());
      // Contact shadow strip
      dummy.position.set(b.x, gy + 0.14, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w * 1.35, 1, b.d * 1.35);
      dummy.updateMatrix();
      fShadowMatrices.push(dummy.matrix.clone());
      fallenTreeRanges.set(b.id, {
        b, gy, trunkStart, stumpStart, shadowIdx, state: 0, rubbleGroup: null,
      });
    };

    const addBarricadeInstances = (b, gy) => {
      const bagStart = bagMatrices.length;
      const postStart = postMatrices.length;
      const beamStart = beamMatrices.length;
      const shadowIdx = barShadowMatrices.length;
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
      barricadeRanges.set(b.id, {
        b,
        gy,
        bagStart,
        bagCount: bagMatrices.length - bagStart,
        postStart,
        postCount: postMatrices.length - postStart,
        beamStart,
        beamCount: beamMatrices.length - beamStart,
        shadowIdx,
        state: 0,
        rubbleGroup: null,
      });
    };

    for (let bi = 0; bi < map.buildings.length; bi++) {
      const b = map.buildings[bi];
      const gy = getTankGroundOnlyHeight(b.x, b.z, map);
      const kind = b.kind || (b.h >= 5.5 ? 'house' : 'wall');
      if (kind === 'barricade') {
        addBarricadeInstances(b, gy);
        continue;
      }
      if (kind === 'fallen_tree') {
        addFallenTreeInstances(b, gy);
        continue;
      }

      const g = new THREE.Group();
      g.position.set(b.x, gy, b.z);
      const upperParts = [];
      const wallMeshes = [];
      let shadowMesh = null;
      let scorchedMat = this._scorchedStoneMat;

      if (kind === 'church') {
        const wallMat = getWallMat(b.color);
        scorchedMat = isBrickColor(b.color) ? this._scorchedBrickMat : this._scorchedStoneMat;
        const spireMat = getRoofMat(b.roofColor || 0x464c52);
        shadowMesh = addGroundShadow(b.x, gy, b.z, b.w + 3, b.d + 3);
        // Main tall bell tower
        const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), wallMat);
        body.position.y = b.h * 0.5 - 0.75;
        g.add(body);
        wallMeshes.push({ mesh: body, origMat: wallMat, origScaleY: 1, origPosY: body.position.y, targetHalfPosY: b.h * 0.31 - 0.75, halfScaleY: 0.62 });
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
            upperParts.push(butt);
          }
        }
        // Stepped stone belt trims
        const midTrim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.55, 0.45, b.d + 0.55), corniceMat);
        midTrim.position.y = b.h * 0.62;
        g.add(midTrim);
        upperParts.push(midTrim);
        const topTrim = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.75, 0.55, b.d + 0.75), corniceMat);
        topTrim.position.y = b.h - 0.1;
        g.add(topTrim);
        upperParts.push(topTrim);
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
          upperParts.push(win);
        }
        // Pale clock medallions on front/back
        const clockGeo = new THREE.CircleGeometry(1.15, 16);
        for (const zSide of [-1, 1]) {
          const clk = new THREE.Mesh(clockGeo, clockMat);
          clk.position.set(0, b.h - 7.8, zSide * (b.d * 0.5 + 0.1));
          if (zSide < 0) clk.rotation.y = Math.PI;
          g.add(clk);
          upperParts.push(clk);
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
        upperParts.push(spire, crossStem, crossArm);
        // Attached lower nave wing with arched windows & terracotta gable roof
        const naveW = b.w * 0.95;
        const naveH = b.h * 0.48;
        const naveD = b.d * 1.15;
        const naveZ = b.d * 0.5 + naveD * 0.36;
        const nave = new THREE.Mesh(new THREE.BoxGeometry(naveW, naveH + 1.2, naveD), wallMat);
        nave.position.set(0, naveH * 0.5 - 0.6, naveZ);
        g.add(nave);
        wallMeshes.push({ mesh: nave, origMat: wallMat, origScaleY: 1, origPosY: nave.position.y, targetHalfPosY: nave.position.y, halfScaleY: 1 });
        const naveRoofH = 4.0;
        const naveRoof = new THREE.Mesh(hipRoofGeo, getRoofMat(0x8c3b29));
        naveRoof.scale.set(naveW + 0.85, naveRoofH, naveD + 0.85);
        naveRoof.position.set(0, naveH + naveRoofH * 0.5, naveZ);
        g.add(naveRoof);
        upperParts.push(naveRoof);
        for (const xSide of [-1, 1]) {
          for (const zOff of [-naveD * 0.22, naveD * 0.22]) {
            const nWin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 1.5), darkMat);
            nWin.position.set(xSide * (naveW * 0.5 + 0.06), naveH * 0.56, naveZ + zOff);
            g.add(nWin);
          }
        }
      } else if (kind === 'tower') {
        const wallMat = getWallMat(b.color);
        scorchedMat = isBrickColor(b.color) ? this._scorchedBrickMat : this._scorchedStoneMat;
        shadowMesh = addGroundShadow(b.x, gy, b.z, b.w + 2, b.d + 2);
        const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), wallMat);
        body.position.y = b.h * 0.5 - 0.75;
        g.add(body);
        wallMeshes.push({ mesh: body, origMat: wallMat, origScaleY: 1, origPosY: body.position.y, targetHalfPosY: b.h * 0.31 - 0.75, halfScaleY: 0.62 });
        for (const [rx, rz] of [[0, b.d * 0.5 + 0.08], [0, -b.d * 0.5 - 0.08]]) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.6, 0.25), darkMat);
          win.position.set(rx, b.h - 2.5, rz);
          g.add(win);
          upperParts.push(win);
        }
        const spireH = 6.2;
        const spire = new THREE.Mesh(hipRoofGeo, getRoofMat(0x464c52));
        spire.scale.set(b.w + 0.8, spireH, b.d + 0.8);
        spire.position.y = b.h + spireH * 0.5;
        g.add(spire);
        upperParts.push(spire);
      } else if (kind === 'house') {
        // Lightweight 2-draw-call house: single baked-facade box + single aligned roof!
        const facadeMat = getFacadeMat(b.color);
        scorchedMat = isBrickColor(b.color) ? this._scorchedBrickMat : this._scorchedStoneMat;
        const rMat = getRoofMat(b.roofColor);
        shadowMesh = addGroundShadow(b.x, gy, b.z, b.w + 1.5, b.d + 1.5);
        const wall = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h + 1.5, b.d), facadeMat);
        wall.position.y = b.h * 0.5 - 0.75;
        g.add(wall);
        wallMeshes.push({ mesh: wall, origMat: facadeMat, origScaleY: 1, origPosY: wall.position.y, targetHalfPosY: b.h * 0.34 - 0.75, halfScaleY: 0.68 });

        const roofH = Math.min(4.4, Math.max(3.0, Math.min(b.w, b.d) * 0.26));
        const useGable = bi % 2 === 0;
        if (useGable) {
          const alongZ = b.d > b.w;
          const roof = new THREE.Mesh(gableRoofGeo, rMat);
          roof.position.y = b.h - 0.06;
          if (alongZ) roof.rotation.y = Math.PI / 2;
          roof.scale.set((alongZ ? b.d : b.w) + 1.0, roofH, (alongZ ? b.w : b.d) + 1.0);
          g.add(roof);
          upperParts.push(roof);
        } else {
          const roof = new THREE.Mesh(hipRoofGeo, rMat);
          roof.scale.set(b.w + 0.95, roofH, b.d + 0.95);
          roof.position.y = b.h + roofH * 0.5 - 0.06;
          g.add(roof);
          upperParts.push(roof);
        }
      } else if (kind === 'ruin') {
        const wallMat = getWallMat(b.color);
        scorchedMat = isBrickColor(b.color) ? this._scorchedBrickMat : this._scorchedStoneMat;
        shadowMesh = addGroundShadow(b.x, gy, b.z, b.w + 1.2, b.d + 1.2);
        const main = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h * 0.72 + 1.5, b.d), wallMat);
        main.position.y = b.h * 0.36 - 0.75;
        g.add(main);
        wallMeshes.push({ mesh: main, origMat: wallMat, origScaleY: 1, origPosY: main.position.y, targetHalfPosY: main.position.y, halfScaleY: 1 });
        const peak = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.44, b.h * 0.42, b.d * 0.46), wallMat);
        peak.position.set(-b.w * 0.26, b.h * 0.85, -b.d * 0.22);
        g.add(peak);
        upperParts.push(peak);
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
        wallMeshes.push({ mesh: wall, origMat: stoneMat, origScaleY: 1, origPosY: wall.position.y, targetHalfPosY: b.h * 0.34 - 0.7, halfScaleY: 0.68 });
        const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.35, 0.28, b.d + 0.35), capMat);
        cap.position.y = b.h + 0.05;
        g.add(cap);
        upperParts.push(cap);
      }
      this.worldGroup.add(g);
      if (kind === 'house' || kind === 'ruin' || kind === 'church' || kind === 'tower' || kind === 'wall' || kind === 'hedge') {
        this.buildingVisuals.set(b.id, {
          b,
          gy,
          kind,
          group: g,
          upperParts,
          wallMeshes,
          scorchedMat,
          shadowMesh,
          rubbleGroup: null,
          state: 0,
          collapseAnim: null,
        });
      }
    }

    // Flush batched barricade InstancedMeshes (4 draw calls total for all barricades!)
    const emitInstanced = (geometry, material, matrices, opts = {}) => {
      if (matrices.length === 0) return null;
      const inst = new THREE.InstancedMesh(geometry, material, matrices.length);
      for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      if (opts.renderOrder != null) inst.renderOrder = opts.renderOrder;
      if (opts.castShadow) inst.castShadow = true;
      if (opts.receiveShadow) inst.receiveShadow = true;
      this.worldGroup.add(inst);
      return inst;
    };
    emitInstanced(shadowGeo, shadowMat, bldShadowMatrices);
    const bagInst = emitInstanced(new THREE.BoxGeometry(1, 1, 1), sandbagMat, bagMatrices, { castShadow: true, receiveShadow: true });
    const postInst = emitInstanced(new THREE.BoxGeometry(1, 1, 1), timberMat, postMatrices, { castShadow: true, receiveShadow: true });
    const beamInst = emitInstanced(new THREE.BoxGeometry(1, 1, 1), steelBeamMat, beamMatrices, { castShadow: true, receiveShadow: true });
    const shadowInst = emitInstanced(shadowGeo, shadowMat, barShadowMatrices);
    this.barricadeInst = {
      bagInst, postInst, beamInst, shadowInst,
      bagMatrices, postMatrices, beamMatrices, barShadowMatrices,
      ranges: barricadeRanges,
    };

    // Flush batched fallen tree InstancedMeshes (3 draw calls total!)
    const fTrunkInst = emitInstanced(new THREE.CylinderGeometry(0.45, 0.62, 1.0, 6), timberMat, fTrunkMatrices, { castShadow: true, receiveShadow: true });
    const fStumpInst = emitInstanced(new THREE.CylinderGeometry(0.55, 0.78, 1.0, 6), timberMat, fStumpMatrices, { castShadow: true, receiveShadow: true });
    const fShadowInst = emitInstanced(shadowGeo, shadowMat, fShadowMatrices);
    this.fallenTreeInst = {
      trunkInst: fTrunkInst,
      stumpInst: fStumpInst,
      shadowInst: fShadowInst,
      trunkMatrices: fTrunkMatrices,
      stumpMatrices: fStumpMatrices,
      shadowMatrices: fShadowMatrices,
      ranges: fallenTreeRanges,
    };

    // Batched terrain-normal-aligned ground decals (shell craters + irregular mud/scorch/dry patches = 2 draw calls!)
    const upVec = new THREE.Vector3(0, 1, 0);
    const decalQuat = new THREE.Quaternion();
    const spinQuat = new THREE.Quaternion();
    const craterMatrices = [];
    const mudMatrices = [];
    const seedBase = map.theme === 'capital' ? 911 : map.theme === 'western' ? 733 : map.theme === 'plains' ? 547 : 389;
    const isInWater = (dx, dz) => {
      if (!map.river) return false;
      const rc = getRiverCenter(map.river, map.river.axis === 'ns' ? dz : dx);
      return Math.abs((map.river.axis === 'ns' ? dx : dz) - rc) < map.river.halfWidth + 8;
    };
    const pushDecal = (arr, dx, dz, radX, radZ, rotY) => {
      if (Math.hypot(dx, dz) > 455) return;
      if (isInWater(dx, dz)) return;
      const dy = getTankGroundOnlyHeight(dx, dz, map);
      const n = getTankTerrainNormal(dx, dz, map);
      decalQuat.setFromUnitVectors(upVec, new THREE.Vector3(n.x, n.y, n.z));
      spinQuat.setFromAxisAngle(upVec, rotY);
      dummy.position.set(dx, dy + 0.16, dz);
      dummy.quaternion.copy(decalQuat).multiply(spinQuat);
      dummy.scale.set(radX, 1, radZ);
      dummy.updateMatrix();
      arr.push(dummy.matrix.clone());
    };
    // ~52 artillery shell craters
    for (let i = 0; i < 90 && craterMatrices.length < 52; i++) {
      const dx = (hash2i(i, seedBase) - 0.5) * 910;
      const dz = (hash2i(i, seedBase + 1) - 0.5) * 910;
      const rad = 5.5 + hash2i(i, seedBase + 2) * 8.5;
      pushDecal(craterMatrices, dx, dz, rad, rad * (0.85 + hash2i(i, seedBase + 3) * 0.3), hash2i(i, seedBase + 4) * Math.PI * 2);
    }
    // ~64 broad mud / dry-earth / soot ground patches
    for (let i = 0; i < 110 && mudMatrices.length < 64; i++) {
      const dx = (hash2i(i, seedBase + 11) - 0.5) * 910;
      const dz = (hash2i(i, seedBase + 12) - 0.5) * 910;
      const rad = 18 + hash2i(i, seedBase + 13) * 28;
      pushDecal(mudMatrices, dx, dz, rad, rad * (0.72 + hash2i(i, seedBase + 14) * 0.55), hash2i(i, seedBase + 15) * Math.PI * 2);
    }
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI / 2);
    const craterMat = new THREE.MeshBasicMaterial({
      map: tex.craterTex,
      transparent: true,
      depthWrite: false,
      opacity: map.theme === 'capital' ? 0.88 : 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    });
    const mudTint = map.theme === 'capital' ? 0x3a3632 : map.theme === 'plains' ? 0x7c6844 : 0x5c4c36;
    const mudMat = new THREE.MeshBasicMaterial({
      color: mudTint,
      map: tex.mudPatchTex,
      transparent: true,
      depthWrite: false,
      opacity: map.theme === 'capital' ? 0.52 : 0.44,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    emitInstanced(decalGeo, mudMat, mudMatrices);
    emitInstanced(decalGeo, craterMat, craterMatrices);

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

    for (const tr of map.trees) {
      const gy = getTankGroundOnlyHeight(tr.x, tr.z, map);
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
    emitInstanced(new THREE.CylinderGeometry(0.42, 0.62, 5.2, 6), trunkMat, trunkMatrices, { castShadow: true, receiveShadow: true });
    emitInstanced(new THREE.ConeGeometry(4.4, 8.0, 7), leafMatA, pineLowMatrices, { castShadow: true, receiveShadow: true });
    emitInstanced(new THREE.ConeGeometry(3.0, 6.2, 7), leafMatB, pineTopMatrices, { castShadow: true, receiveShadow: true });
    emitInstanced(new THREE.DodecahedronGeometry(3.6, 0), decidMatA, decidMainMatrices, { castShadow: true, receiveShadow: true });
    emitInstanced(new THREE.DodecahedronGeometry(3.6, 0), decidMatB, decidSideMatrices, { castShadow: true, receiveShadow: true });
    emitInstanced(shadowGeo, shadowMat, treeShadowMatrices);

    // Enable shadow casting & receiving on all building visuals (intact, damaged, rubble groups)
    for (const vis of this.buildingVisuals.values()) {
      for (const grp of [vis.intactGroup, vis.damagedGroup, vis.rubbleGroup]) {
        grp?.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
      }
    }

    // Clean Capture Zone indicators: terrain-conforming colored ring + floating A/B/C badge (no hiding pillar!)
    const waterFloor = map.river ? (map.river.axis === 'ns' ? 0.85 : TANK_WATER_LEVEL + 0.15) : -Infinity;
    const sampleCapY = (px, pz) => Math.max(getTankTerrainHeight(px, pz, map), waterFloor) + 0.32;
    for (const cz of map.capZones) {
      const segs = 64;
      const innerR = Math.max(1, cz.radius - 2.2);
      const outerR = cz.radius;
      const verts = [];
      const indices = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const ix = cz.x + ca * innerR;
        const iz = cz.z + sa * innerR;
        const ox = cz.x + ca * outerR;
        const oz = cz.z + sa * outerR;
        verts.push(ix, sampleCapY(ix, iz), iz);
        verts.push(ox, sampleCapY(ox, oz), oz);
        if (i < segs) {
          const v0 = i * 2;
          const v1 = v0 + 1;
          const v2 = v0 + 2;
          const v3 = v0 + 3;
          indices.push(v0, v1, v2, v1, v3, v2);
        }
      }
      const ringGeo = new THREE.BufferGeometry();
      ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      ringGeo.setIndex(indices);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xe6eef7,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -3,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      this.worldGroup.add(ring);

      // Floating 3D sprite badge (A / B / C) at 22m above ground
      const badgeMat = new THREE.SpriteMaterial({
        map: tex.makeCapBadgeTex(cz.id),
        color: 0xffffff,
        transparent: true,
        fog: false,
        depthTest: false,
      });
      const badge = new THREE.Sprite(badgeMat);
      badge.scale.set(14, 14, 1);
      badge.position.set(cz.x, sampleCapY(cz.x, cz.z) + 22, cz.z);
      badge.renderOrder = 10;
      this.worldGroup.add(badge);

      this.capMeshes.set(cz.id, { ringMat, badgeMat });
    }

    // Repair bases (BLUE west, RED east)
    for (const base of map.repairBases) {
      const gy = getTankGroundOnlyHeight(base.x, base.z, map) + 0.35;
      const ringGeo = new THREE.RingGeometry(base.radius - 1.6, base.radius, 40);
      ringGeo.rotateX(-Math.PI / 2);
      const color = base.team === 'blue' ? 0x4ca3ff : 0xff6b5c;
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.48 })
      );
      ring.position.set(base.x, gy, base.z);
      this.worldGroup.add(ring);
    }

    // Subtle terrain-conforming circular playable boundary ring (r = TANK_BOUNDARY)
    const boundPts = [];
    const boundSegs = 96;
    for (let i = 0; i < boundSegs; i++) {
      const a = (i / boundSegs) * Math.PI * 2;
      const bx = Math.cos(a) * TANK_BOUNDARY;
      const bz = Math.sin(a) * TANK_BOUNDARY;
      boundPts.push(new THREE.Vector3(bx, getTankGroundOnlyHeight(bx, bz, map) + 0.35, bz));
    }
    const boundLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(boundPts),
      new THREE.LineBasicMaterial({ color: 0xe08a4c, transparent: true, opacity: 0.42 })
    );
    this.worldGroup.add(boundLine);

    // Sunlit European late-afternoon sky dome with soft horizon clouds
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(1700, 24, 14),
      new THREE.MeshBasicMaterial({ map: tex.skyTex, side: THREE.BackSide, fog: false })
    );
    this.worldGroup.add(sky);
  }

  triggerShake(amount = 0.35, paneIdx = null) {
    if (paneIdx != null) {
      const st = this._paneCams.get(paneIdx);
      if (st) st.shake = Math.min(1.0, Math.max(st.shake, amount));
      if (paneIdx === 0) this._shake = Math.min(1.0, Math.max(this._shake, amount));
      return;
    }
    this._shake = Math.min(1.0, Math.max(this._shake, amount));
    for (const st of this._paneCams.values()) {
      st.shake = Math.min(1.0, Math.max(st.shake, amount));
    }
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

  spawnBuildingFx(pos, w = 10, d = 10, h = 6, kind = 'house', isCollapse = false) {
    if (!pos) return;
    const isLarge = kind === 'house' || kind === 'ruin' || kind === 'church' || kind === 'tower';
    const debrisCol = kind === 'hedge' ? 0x3b592c : (kind === 'fallen_tree' ? 0x6e4f32 : (kind === 'barricade' ? 0x8a7554 : 0x8c5646));
    const dustCol = kind === 'hedge' ? 0x5c6848 : (kind === 'fallen_tree' ? 0x7c684c : 0xa39788);
    const span = Math.max(4, Math.min(18, (w + d) * 0.35));
    const jitterPos = () => [
      pos[0] + (Math.random() - 0.5) * span * (isCollapse ? 0.9 : 0.35),
      pos[1] + (isCollapse ? Math.random() * Math.min(h * 0.4, 3.0) : 0),
      pos[2] + (Math.random() - 0.5) * span * (isCollapse ? 0.9 : 0.35),
    ];

    // Heavy billowing plaster/brick dust plume
    const dustCount = isCollapse ? (isLarge ? 18 : 10) : 6;
    const dustBursts = isCollapse ? (isLarge ? 3 : 2) : 1;
    for (let i = 0; i < dustBursts; i++) {
      this.spawnFx(jitterPos(), dustCol, Math.ceil(dustCount / dustBursts), isCollapse ? 10 : 6.5, isCollapse ? 1.8 : 1.05, isCollapse ? 1.85 : 0.95, {
        gravity: -1.4, rise: isCollapse ? 5.5 : 3.5, spread: 0.9, grow: isCollapse ? 2.4 : 1.6, opacity: isCollapse ? 0.80 : 0.65,
      });
    }
    // Tumbling brick / stone / splinter chunks
    this.spawnFx(pos, debrisCol, isCollapse ? (isLarge ? 16 : 9) : 6, isCollapse ? 16 : 11, isCollapse ? 0.62 : 0.42, isCollapse ? 0.95 : 0.62, {
      gravity: 24, rise: isCollapse ? 10 : 6, spread: 0.95, opacity: 0.95,
    });
    if (isCollapse && isLarge) {
      this.spawnFx(pos, 0x3b2f26, 7, 13, 0.72, 1.0, {
        gravity: 22, rise: 8, spread: 0.85, opacity: 0.9,
      });
    }
  }

  _createRubbleGroup(entry) {
    const { b, gy, kind } = entry;
    const rg = new THREE.Group();
    rg.position.set(b.x, gy, b.z);
    const isBuilding = kind === 'house' || kind === 'ruin' || kind === 'church' || kind === 'tower';
    if (isBuilding) {
      // Impassable low rubble mound (~1.35m tall) so shells/LOS pass over while hull stays blocked
      const slab = new THREE.Mesh(this._rubbleBoxGeo, this._rubbleMat);
      slab.scale.set(b.w * 0.96, 0.95, b.d * 0.96);
      slab.position.y = 0.25;
      rg.add(slab);

      const core = new THREE.Mesh(this._rubbleBoxGeo, entry.scorchedMat || this._scorchedStoneMat);
      core.scale.set(b.w * 0.68, 1.35, b.d * 0.66);
      core.position.set(-b.w * 0.06, 0.58, b.d * 0.05);
      core.rotation.set(0.06, 0.14, -0.05);
      rg.add(core);

      const chunkOffsets = [
        [-0.32, -0.25, 0.22], [0.28, -0.22, 0.18], [-0.18, 0.28, 0.20], [0.26, 0.24, 0.24],
      ];
      for (let i = 0; i < chunkOffsets.length; i++) {
        const [ox, oz, sc] = chunkOffsets[i];
        const ch = new THREE.Mesh(this._rubbleChunkGeo, i % 2 === 0 ? this._rubbleMat : (entry.scorchedMat || this._scorchedBrickMat));
        ch.scale.set(b.w * sc, 0.92 + (i % 2) * 0.35, b.d * sc);
        ch.position.set(b.w * ox, 0.42, b.d * oz);
        ch.rotation.set(0.2 * i, 0.8 * i, 0.15 * i);
        rg.add(ch);
      }
      // Tilted charred roof timber beams
      for (let bi = 0; bi < 2; bi++) {
        const beam = new THREE.Mesh(this._rubbleBoxGeo, this._charredWoodMat);
        beam.scale.set(Math.min(b.w * 0.65, 9), 0.32, 0.42);
        beam.position.set(bi === 0 ? -b.w * 0.12 : b.w * 0.15, 1.05, bi === 0 ? b.d * 0.1 : -b.d * 0.12);
        beam.rotation.set(0.18, bi === 0 ? 0.55 : -0.68, bi === 0 ? 0.22 : -0.18);
        rg.add(beam);
      }
    } else {
      // Flat passable ground-hugging debris for smashed walls / barricades / hedgerows
      const mat = kind === 'hedge' ? this._charredWoodMat : this._rubbleMat;
      const alongZ = b.d >= b.w;
      const span = alongZ ? b.d : b.w;
      const pieces = 4;
      for (let i = 0; i < pieces; i++) {
        const off = -span * 0.36 + (i / (pieces - 1)) * span * 0.72;
        const p = new THREE.Mesh(this._rubbleBoxGeo, mat);
        p.scale.set(alongZ ? 1.8 : 2.2, 0.16, alongZ ? 2.2 : 1.8);
        p.position.set(alongZ ? ((i % 2 === 0 ? 0.5 : -0.5)) : off, 0.08, alongZ ? off : ((i % 2 === 0 ? 0.5 : -0.5)));
        p.rotation.y = i * 0.75;
        rg.add(p);
      }
    }
    this.worldGroup.add(rg);
    return rg;
  }

  _syncBuildings(snapshot, dt = 0.016) {
    const states = snapshot?.buildingStates || {};

    // 1. Sync instanced barricades
    if (this.barricadeInst) {
      const { bagInst, postInst, beamInst, shadowInst, bagMatrices, postMatrices, beamMatrices, barShadowMatrices, ranges } = this.barricadeInst;
      let dirtyBag = false;
      let dirtyPost = false;
      let dirtyBeam = false;
      let dirtyShadow = false;
      for (const [id, r] of ranges.entries()) {
        const want = states[id] || 0;
        if (want === r.state) continue;
        r.state = want;
        const hide = want >= 2;
        if (bagInst) {
          for (let i = 0; i < r.bagCount; i++) {
            const idx = r.bagStart + i;
            bagInst.setMatrixAt(idx, hide ? this._zeroMatrix : bagMatrices[idx]);
          }
          dirtyBag = true;
        }
        if (postInst) {
          for (let i = 0; i < r.postCount; i++) {
            const idx = r.postStart + i;
            postInst.setMatrixAt(idx, hide ? this._zeroMatrix : postMatrices[idx]);
          }
          dirtyPost = true;
        }
        if (beamInst) {
          for (let i = 0; i < r.beamCount; i++) {
            const idx = r.beamStart + i;
            beamInst.setMatrixAt(idx, hide ? this._zeroMatrix : beamMatrices[idx]);
          }
          dirtyBeam = true;
        }
        if (shadowInst) {
          shadowInst.setMatrixAt(r.shadowIdx, hide ? this._zeroMatrix : barShadowMatrices[r.shadowIdx]);
          dirtyShadow = true;
        }
        if (hide) {
          if (!r.rubbleGroup) r.rubbleGroup = this._createRubbleGroup({ b: r.b, gy: r.gy, kind: 'barricade', scorchedMat: this._rubbleMat });
          r.rubbleGroup.visible = true;
        } else if (r.rubbleGroup) {
          r.rubbleGroup.visible = false;
        }
      }
      if (dirtyBag && bagInst) bagInst.instanceMatrix.needsUpdate = true;
      if (dirtyPost && postInst) postInst.instanceMatrix.needsUpdate = true;
      if (dirtyBeam && beamInst) beamInst.instanceMatrix.needsUpdate = true;
      if (dirtyShadow && shadowInst) shadowInst.instanceMatrix.needsUpdate = true;
    }

    // 1b. Sync instanced fallen trees
    if (this.fallenTreeInst) {
      const { trunkInst, stumpInst, shadowInst, trunkMatrices, stumpMatrices, shadowMatrices, ranges } = this.fallenTreeInst;
      let dirtyTrunk = false;
      let dirtyStump = false;
      let dirtyShadow = false;
      for (const [id, r] of ranges.entries()) {
        const want = states[id] || 0;
        if (want === r.state) continue;
        r.state = want;
        const hide = want >= 2;
        if (trunkInst) { trunkInst.setMatrixAt(r.trunkStart, hide ? this._zeroMatrix : trunkMatrices[r.trunkStart]); dirtyTrunk = true; }
        if (stumpInst) { stumpInst.setMatrixAt(r.stumpStart, hide ? this._zeroMatrix : stumpMatrices[r.stumpStart]); dirtyStump = true; }
        if (shadowInst) { shadowInst.setMatrixAt(r.shadowIdx, hide ? this._zeroMatrix : shadowMatrices[r.shadowIdx]); dirtyShadow = true; }
        if (hide) {
          if (!r.rubbleGroup) r.rubbleGroup = this._createRubbleGroup({ b: r.b, gy: r.gy, kind: 'fallen_tree', scorchedMat: this._charredWoodMat });
          r.rubbleGroup.visible = true;
        } else if (r.rubbleGroup) {
          r.rubbleGroup.visible = false;
        }
      }
      if (dirtyTrunk && trunkInst) trunkInst.instanceMatrix.needsUpdate = true;
      if (dirtyStump && stumpInst) stumpInst.instanceMatrix.needsUpdate = true;
      if (dirtyShadow && shadowInst) shadowInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Sync houses, ruins, churches, towers, walls & hedgerows
    for (const [id, entry] of this.buildingVisuals.entries()) {
      const want = states[id] || 0;
      if (want !== entry.state) {
        entry.state = want;
        const isLarge = entry.kind === 'house' || entry.kind === 'ruin' || entry.kind === 'church' || entry.kind === 'tower';
        if (want === 0) {
          // Restore intact building on rematch
          entry.collapseAnim = null;
          entry.group.visible = true;
          entry.group.position.set(entry.b.x, entry.gy, entry.b.z);
          entry.group.rotation.set(0, 0, 0);
          entry.group.scale.set(1, 1, 1);
          if (entry.shadowMesh) entry.shadowMesh.visible = true;
          for (const part of entry.upperParts) part.visible = true;
          for (const wm of entry.wallMeshes) {
            wm.mesh.material = wm.origMat;
            wm.mesh.scale.y = wm.origScaleY;
            wm.mesh.position.y = wm.origPosY;
          }
          if (entry.rubbleGroup) entry.rubbleGroup.visible = false;
        } else if (want === 1) {
          // Stage 1: roof/upper parts blown off, scorched shortened walls
          for (const part of entry.upperParts) part.visible = false;
          for (const wm of entry.wallMeshes) {
            wm.mesh.material = entry.scorchedMat;
            wm.mesh.scale.y = wm.halfScaleY;
            wm.mesh.position.y = wm.targetHalfPosY;
          }
          if (entry.rubbleGroup) entry.rubbleGroup.visible = false;
        } else if (want >= 2) {
          // Stage 2: smooth collapse into impassable rubble (buildings) or flat debris (walls/hedges)
          if (!entry.rubbleGroup) entry.rubbleGroup = this._createRubbleGroup(entry);
          entry.rubbleGroup.visible = true;
          if (isLarge) {
            for (const part of entry.upperParts) part.visible = false;
            for (const wm of entry.wallMeshes) wm.mesh.material = entry.scorchedMat;
            entry.collapseAnim = {
              t: 0,
              dur: 0.45,
              tiltX: (Math.random() < 0.5 ? -1 : 1) * 0.14,
              tiltZ: (Math.random() < 0.5 ? -1 : 1) * 0.16,
            };
          } else {
            entry.group.visible = false;
            if (entry.shadowMesh) entry.shadowMesh.visible = false;
          }
        }
      }

      if (entry.collapseAnim) {
        const ca = entry.collapseAnim;
        ca.t += dt;
        const p = Math.min(1, ca.t / ca.dur);
        const ease = p * p;
        entry.group.position.y = entry.gy - ease * Math.min(entry.b.h * 0.88, 12.0);
        entry.group.rotation.set(ca.tiltX * ease, 0, ca.tiltZ * ease);
        entry.group.scale.y = Math.max(0.12, 1 - ease * 0.82);
        if (p >= 1) {
          entry.collapseAnim = null;
          entry.group.visible = false;
        }
      }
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
    if (entry && !entry.turretBlown && !entry.spec?.casemateYawLimitDeg) {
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

    // World-space muzzle position & barrel forward direction (local -Z)
    entry.muzzleFlash.getWorldPosition(this._tmpMuzzlePos);
    if (entry.barrelGroup) {
      entry.barrelGroup.getWorldDirection(this._tmpBarrelDir).negate();
    } else {
      this._tmpBarrelDir.set(0, 0, -1);
    }

    // Dynamic warm cannon flash point light
    if (this._muzzleLights?.length) {
      const ml = this._muzzleLights[this._nextMuzzleLight % this._muzzleLights.length];
      this._nextMuzzleLight++;
      ml.position.copy(this._tmpMuzzlePos);
      ml.intensity = 14;
    }

    const mp = [this._tmpMuzzlePos.x, this._tmpMuzzlePos.y, this._tmpMuzzlePos.z];
    const dir = [this._tmpBarrelDir.x, this._tmpBarrelDir.y, this._tmpBarrelDir.z];
    // Expanding cannon blast smoke + bright muzzle sparks
    this.spawnFx(mp, 0xc8c2b8, 5, 11, 0.9, 0.72, {
      dir, spread: 0.75, gravity: -1.5, rise: 1.4, grow: 2.2, opacity: 0.62,
    });
    this.spawnFx(mp, 0xffd27a, 4, 19, 0.34, 0.24, {
      dir, spread: 0.9, gravity: 14, rise: 0.8, opacity: 0.95,
    });
    // Low ground shockwave dust burst directly beneath the muzzle
    const gy = getTankGroundOnlyHeight(this._tmpMuzzlePos.x, this._tmpMuzzlePos.z, this.currentMapId);
    if (this._tmpMuzzlePos.y - gy < 6.5) {
      this.spawnFx(
        [this._tmpMuzzlePos.x, gy + 0.35, this._tmpMuzzlePos.z],
        0x9c8e74,
        5,
        7.5,
        1.05,
        0.85,
        { gravity: 1.5, rise: 1.6, grow: 2.4, opacity: 0.50 },
      );
    }
  }

  _disposeTankEntry(entry) {
    this.scene.remove(entry.root);
    entry.leftTrackMat?.map?.dispose();
    entry.rightTrackMat?.map?.dispose();
  }

  _syncTanks(snapshot, dt = 0.016, selfId = 1) {
    const aliveIds = new Set();
    const lowDetailMode = snapshot.tanks.length >= 10;
    this.maxParticles = lowDetailMode ? 72 : 140;
    for (const t of snapshot.tanks) {
      aliveIds.add(t.id);
      let entry = this.tankMeshes.get(t.id);
      if (!entry || entry.spec.id !== t.tankType) {
        if (entry) this._disposeTankEntry(entry);
        entry = createTankMesh(t.tankType, t.team);
        entry.root.traverse((n) => {
          if (n.isMesh && !n.userData?.noShadow) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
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

      // Far-tank LOD for >= 10 tanks (hides tiny wheels/cupola past 220m)
      const camDist = Math.hypot(t.pos[0] - this._camEye.x, t.pos[2] - this._camEye.z);
      const isFarLod = lowDetailMode && t.id !== selfId && camDist > 220;
      if (entry.leftWheels) for (const w of entry.leftWheels) w.visible = !isFarLod;
      if (entry.rightWheels) for (const w of entry.rightWheels) w.visible = !isFarLod;
      if (entry.cupolaGroup) entry.cupolaGroup.visible = !isFarLod;

      // Align hull to terrain normal while keeping hullYaw heading
      const n = getTankTerrainNormal(t.pos[0], t.pos[2], this.currentMapId);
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

      if (!isFarLod && entry.leftWheels) {
        for (const w of entry.leftWheels) {
          w.rotation.x -= leftDelta / Math.max(0.15, w.userData.radius || 0.35);
        }
      }
      if (!isFarLod && entry.rightWheels) {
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

      // Hatch lid & visible commander figure (skip when far LOD)
      const open = Boolean(t.hatchOpen && !t.commanderInjured && t.alive);
      entry.cupolaGroup.visible = !isFarLod;
      entry.hatchLidPivot.visible = !isFarLod;
      entry.hatchLidPivot.rotation.x = open ? 1.75 : 0;
      entry.commanderGroup.visible = !isFarLod && open;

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

  projectToScreen(worldPos, vpW = this.width, vpH = this.height) {
    const v = new THREE.Vector3(worldPos[0], worldPos[1], worldPos[2]).project(this.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * vpW,
      y: (-v.y * 0.5 + 0.5) * vpH,
      inFront: v.z < 1 && v.z > -1,
    };
  }

  _getPaneCamState(paneIdx) {
    let st = this._paneCams.get(paneIdx);
    if (!st) {
      st = {
        eye: new THREE.Vector3(),
        look: new THREE.Vector3(),
        tankId: null,
        viewMode: null,
        fov: 62,
        shake: 0,
      };
      this._paneCams.set(paneIdx, st);
    }
    return st;
  }

  renderViewports(snapshot, panes, dt) {
    this._updateParticles(dt);
    // Decay transient cannon muzzle flash lights & scroll river ripples
    if (this._muzzleLights) {
      for (const ml of this._muzzleLights) {
        if (ml.intensity > 0.02) {
          ml.intensity *= Math.exp(-28 * dt);
          if (ml.intensity < 0.04) ml.intensity = 0;
        }
      }
    }
    if (this.tex?.waterTex) {
      this.tex.waterTex.offset.y = (this.tex.waterTex.offset.y + dt * 0.045) % 1;
      if (this.tex.waterBump) this.tex.waterBump.offset.y = this.tex.waterTex.offset.y;
    }

    const list = Array.isArray(panes) ? panes : [];
    if (!snapshot?.tanks?.length || list.length === 0) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, this.width, this.height);
      this.renderer.render(this.scene, this.camera);
      return list.map(() => ({ self: null, aimScreen: null, targetScreen: null, yawLag: 0, projectedEnemies: [], projectedCaps: [], projectedById: new Map(), eye: [0, 0, 0] }));
    }

    if (snapshot.mapId && snapshot.mapId !== this.currentMapId) {
      this._buildBattlefield(snapshot.mapId);
    }

    this._syncTanks(snapshot, dt, list[0].viewOpts?.playerId ?? 1);
    this._syncBuildings(snapshot, dt);
    this._syncWorldProps(snapshot);

    // Texel-snapped directional sun shadow tracking around the primary pane tank
    if (this.sun?.castShadow && this.sunTarget) {
      const primaryId = list[0]?.viewOpts?.playerId ?? 1;
      const focusTank = snapshot.tanks.find((t) => t.id === primaryId) || snapshot.tanks[0];
      const fx = focusTank?.pos?.[0] ?? 0;
      const fz = focusTank?.pos?.[2] ?? 0;
      const texelStep = 230 / 2048;
      const sx = Math.round(fx / texelStep) * texelStep;
      const sz = Math.round(fz / texelStep) * texelStep;
      this.sunTarget.position.set(sx, 0, sz);
      this.sun.position.set(
        sx + this._sunDir.x * 290,
        this._sunDir.y * 290,
        sz + this._sunDir.z * 290,
      );
      this.sunTarget.updateMatrixWorld();
    }

    const useSplit = list.length > 1;
    this.renderer.setScissorTest(useSplit);
    const matchEnded = Boolean(snapshot.match?.ended);
    const results = [];

    for (let idx = 0; idx < list.length; idx++) {
      const pane = list[idx];
      const vp = pane.vp || { x: 0, y: 0, w: this.width, h: this.height };
      const vpW = Math.max(1, Math.floor(vp.w));
      const vpH = Math.max(1, Math.floor(vp.h));
      const glY = this.height - Math.floor(vp.y) - vpH;
      const viewOpts = pane.viewOpts || {};
      const camSt = this._getPaneCamState(idx);

      const self = snapshot.tanks.find((t) => t.id === viewOpts.playerId) || snapshot.tanks[0];
      const selfEntry = this.tankMeshes.get(self.id);
      const sz = selfEntry?.spec?.size || { h: 2.0, turretH: 0.9, barrelL: 3.4 };

      // Save self mesh visibility so hiding it for gunner/binoculars never affects other panes
      const savedVis = selfEntry ? {
        root: selfEntry.root.visible,
        commander: selfEntry.commanderGroup ? selfEntry.commanderGroup.visible : true,
        hatch: selfEntry.hatchLidPivot ? selfEntry.hatchLidPivot.visible : true,
        cupola: selfEntry.cupolaGroup ? selfEntry.cupolaGroup.visible : true,
      } : null;

      const viewMode = viewOpts.viewMode || 'external';
      const zoomActive = Boolean(viewOpts.zoomActive);
      const scopeMag = viewOpts.scopeMag || 2.5;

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
        const mag = Math.max(1.2, scopeMag || 2.5);
        targetFov = Math.max(10, Math.min(40, 56 / mag));
        eye.set(
          self.pos[0] + dir.x * 1.15,
          turretBaseY + sz.turretH * 0.56 + dir.y * 1.15,
          self.pos[2] + dir.z * 1.15
        );
        lookAt.set(eye.x + dir.x * 200, eye.y + dir.y * 200, eye.z + dir.z * 200);
        if (selfEntry) selfEntry.root.visible = false;
      } else if (viewMode === 'commander') {
        const open = Boolean(self.hatchOpen && !self.commanderInjured);
        targetFov = open && zoomActive ? 20 : (open ? 64 : 52);
        const lookYaw = viewOpts.commanderLookYaw ?? camYaw;
        const lookPitch = viewOpts.commanderLookPitch ?? camPitch;
        const cDir = getGunDir(lookYaw, lookPitch);
        if (open && zoomActive) {
          eye.set(
            self.pos[0] + cDir.x * 0.4,
            turretBaseY + sz.turretH + 1.05 + cDir.y * 0.4,
            self.pos[2] + cDir.z * 0.4
          );
          lookAt.set(eye.x + cDir.x * 180, eye.y + cDir.y * 180, eye.z + cDir.z * 180);
          if (selfEntry) selfEntry.root.visible = false;
        } else if (open) {
          eye.set(self.pos[0], turretBaseY + sz.turretH + 1.15, self.pos[2]);
          lookAt.set(eye.x + cDir.x * 150, eye.y + cDir.y * 150, eye.z + cDir.z * 150);
          if (selfEntry) {
            selfEntry.root.visible = true;
            if (selfEntry.commanderGroup) selfEntry.commanderGroup.visible = false;
            if (selfEntry.hatchLidPivot) selfEntry.hatchLidPivot.visible = false;
          }
        } else {
          eye.set(self.pos[0], turretBaseY + sz.turretH + 0.55, self.pos[2]);
          lookAt.set(eye.x + cDir.x * 150, eye.y + cDir.y * 150, eye.z + cDir.z * 150);
          if (selfEntry) {
            selfEntry.root.visible = true;
            if (selfEntry.commanderGroup) selfEntry.commanderGroup.visible = false;
            if (selfEntry.cupolaGroup) selfEntry.cupolaGroup.visible = false;
          }
        }
      } else {
        const backX = Math.sin(camYaw);
        const backZ = Math.cos(camYaw);
        targetFov = zoomActive ? 42 : 62;
        const dist = zoomActive ? 7.5 : 10.5;
        const height = zoomActive ? 4.3 : 5.0;
        const idealX = self.pos[0] + backX * dist;
        const idealZ = self.pos[2] + backZ * dist;
        const groundAtCam = getTankGroundOnlyHeight(idealX, idealZ, this.currentMapId);
        eye.set(idealX, Math.max(groundAtCam + 1.8, self.pos[1] + height), idealZ);
        lookAt.set(self.pos[0] + camDir.x * 65, turretBaseY + sz.turretH * 0.4 + camDir.y * 65, self.pos[2] + camDir.z * 65);
        if (selfEntry) selfEntry.root.visible = true;
      }

      const snapCam = camSt.tankId !== self.id || camSt.viewMode !== viewMode || matchEnded;
      camSt.tankId = self.id;
      camSt.viewMode = viewMode;
      if (snapCam) {
        camSt.eye.copy(eye);
        camSt.look.copy(lookAt);
      } else if (viewMode === 'gunner') {
        const aPos = 1 - Math.exp(-24 * dt);
        const aPosY = 1 - Math.exp(-16 * dt);
        camSt.eye.x += (eye.x - camSt.eye.x) * aPos;
        camSt.eye.y += (eye.y - camSt.eye.y) * aPosY;
        camSt.eye.z += (eye.z - camSt.eye.z) * aPos;
        camSt.look.set(camSt.eye.x + dir.x * 200, camSt.eye.y + dir.y * 200, camSt.eye.z + dir.z * 200);
      } else {
        const kPos = 20;
        const kPosY = 14;
        const kLook = 26;
        const aPos = 1 - Math.exp(-kPos * dt);
        const aPosY = 1 - Math.exp(-kPosY * dt);
        const aLook = 1 - Math.exp(-kLook * dt);
        camSt.eye.x += (eye.x - camSt.eye.x) * aPos;
        camSt.eye.y += (eye.y - camSt.eye.y) * aPosY;
        camSt.eye.z += (eye.z - camSt.eye.z) * aPos;
        camSt.look.lerp(lookAt, aLook);
      }

      let sx = 0, sy = 0, szOff = 0;
      if (camSt.shake > 0.001) {
        camSt.shake = Math.max(0, camSt.shake - dt * 2.6);
        const amp = camSt.shake * camSt.shake * (viewMode === 'gunner' && zoomActive ? 0.14 : 0.42);
        sx = (Math.random() - 0.5) * 2 * amp;
        sy = (Math.random() - 0.5) * 2 * amp;
        szOff = (Math.random() - 0.5) * 2 * amp;
      }
      if (idx === 0) {
        this._camEye.copy(camSt.eye);
        this._camLook.copy(camSt.look);
        this._camTankId = camSt.tankId;
        this._camViewMode = camSt.viewMode;
        this._shake = camSt.shake;
      }

      camSt.fov += (targetFov - camSt.fov) * (1 - Math.exp(-14 * dt));
      this.camera.fov = camSt.fov;
      this.camera.aspect = vpW / vpH;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(camSt.eye.x + sx, camSt.eye.y + sy, camSt.eye.z + szOff);
      this.camera.lookAt(camSt.look.x + sx * 1.4, camSt.look.y + sy * 1.4, camSt.look.z + szOff * 1.4);

      this.renderer.setViewport(Math.floor(vp.x), glY, vpW, vpH);
      if (useSplit) this.renderer.setScissor(Math.floor(vp.x), glY, vpW, vpH);
      this.renderer.render(this.scene, this.camera);

      // Restore visibility immediately so subsequent panes render this tank cleanly
      if (selfEntry && savedVis) {
        selfEntry.root.visible = savedVis.root;
        if (selfEntry.commanderGroup) selfEntry.commanderGroup.visible = savedVis.commander;
        if (selfEntry.hatchLidPivot) selfEntry.hatchLidPivot.visible = savedVis.hatch;
        if (selfEntry.cupolaGroup) selfEntry.cupolaGroup.visible = savedVis.cupola;
      }

      const targetPoint = [
        self.pos[0] + camDir.x * 180,
        turretBaseY + sz.turretH * 0.48 + camDir.y * 180,
        self.pos[2] + camDir.z * 180,
      ];
      const targetScreen = this.projectToScreen(targetPoint, vpW, vpH);
      const aimY = viewMode === 'gunner'
        ? turretBaseY + sz.turretH * 0.56
        : turretBaseY + sz.turretH * 0.48;
      const aimPoint = [
        self.pos[0] + dir.x * 180,
        aimY + dir.y * 180,
        self.pos[2] + dir.z * 180,
      ];
      const aimScreen = this.projectToScreen(aimPoint, vpW, vpH);
      const yawLag = viewMode === 'gunner' ? 0 : wrapAngle(camYaw - self.turretYaw);

      const isTeamMode = snapshot.mode?.isTeamMode !== false;
      const spottedList = new Set(snapshot.spottedByTeam?.[self.team] || []);
      const projectedEnemies = [];
      const projectedById = new Map();
      for (const t of snapshot.tanks) {
        if (t.id === self.id || !t.alive) continue;
        const bodySp = this.projectToScreen([t.pos[0], t.pos[1] + 2.2, t.pos[2]], vpW, vpH);
        if (bodySp) projectedById.set(t.id, bodySp);
        const isAlly = isTeamMode && t.team === self.team;
        if (!isAlly && !snapshot.rules?.alwaysSpotEnemies && !spottedList.has(t.id)) continue;
        const sp = this.projectToScreen([t.pos[0], t.pos[1] + 4.0, t.pos[2]], vpW, vpH);
        if (sp && sp.inFront) {
          const dist = Math.hypot(t.pos[0] - self.pos[0], t.pos[2] - self.pos[2]);
          projectedEnemies.push({ tank: t, screen: sp, isAlly, dist: Math.round(dist) });
        }
      }

      const projectedCaps = [];
      if (snapshot.mode?.hasCapZones && snapshot.capZones) {
        for (const cz of snapshot.capZones) {
          const gy = getTankGroundOnlyHeight(cz.x, cz.z);
          const sp = this.projectToScreen([cz.x, gy + 28, cz.z], vpW, vpH);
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

      results.push({ self, aimScreen, targetScreen, yawLag, projectedEnemies, projectedCaps, projectedById, eye: [eye.x, eye.y, eye.z] });
    }

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, this.width, this.height);
    return results;
  }

  render(snapshot, viewOpts, dt) {
    return this.renderViewports(snapshot, [{ vp: { x: 0, y: 0, w: this.width, h: this.height }, viewOpts }], dt)[0];
  }
}

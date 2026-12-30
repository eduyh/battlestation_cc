// Three.js renderer for BATTLE STATION : ARTY (10km x 10km 3vs3 Combined-Arms Artillery Battle)
// Reuses real WW2 TANK (createTankMesh) and ARMY (createSoldierMesh) 3D models.
import * as THREE from 'three';
import {
  ARTY_AMMO_TYPES,
  ARTY_CELL_SIZE,
  ARTY_COL_LABELS,
  ARTY_GRID_COLS,
  ARTY_GRID_ROWS,
  ARTY_MAP_HALF,
  ARTY_MAX_GUN_RANGE,
  getAmmoSpeed,
  getArtyTerrainHeight,
  getBatteryMuzzlePos,
  isVisibleToTeam,
  sampleBallisticArc,
} from '../../games/arty/ArtyWorld.js';
import { createSoldierMesh } from '../army/armyMesh.js';
import { createTankMesh } from '../tank/tankMesh.js';

function makeLabelSprite(text, bg = 'rgba(14,22,30,0.84)', fg = '#ffe8a8') {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(4, 4, 88, 56);
  ctx.strokeStyle = 'rgba(255,232,168,0.6)';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 84, 52);
  ctx.fillStyle = fg;
  ctx.font = '900 36px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 48, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(240, 160, 1);
  return sp;
}

function makeHowitzerMesh(team = 'blue', bodyColor = 0x4b7454) {
  const root = new THREE.Group();
  const bagMat = new THREE.MeshStandardMaterial({ color: 0xa2906b, roughness: 0.92 });
  const metalMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.56, metalness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2e30, roughness: 0.65, metalness: 0.45 });
  const crewMat = new THREE.MeshStandardMaterial({ color: team === 'blue' ? 0x4a5d3e : 0x4c5250, roughness: 0.85 });
  const pennantColor = team === 'blue' ? 0x5eb0ff : 0xff6b5c;

  // Sandbag parapet pit
  const bagGeo = new THREE.BoxGeometry(10.5, 3.4, 4.8);
  const parapet = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 0.72 + (i / 8) * Math.PI * 1.44;
    const bag = new THREE.Mesh(bagGeo, bagMat);
    bag.position.set(Math.sin(a) * 16.5, 1.8, -Math.cos(a) * 16.5);
    bag.rotation.y = -a;
    parapet.add(bag);
  }
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(18.5, 21.0, 1.4, 14),
    new THREE.MeshStandardMaterial({ color: 0x6c5a44, roughness: 0.95 }),
  );
  pad.position.y = 0.7;
  parapet.add(pad);
  root.add(parapet);

  // Team pennant flag so batteries pop clearly from 10km overview
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 36, 6), darkMat);
  pole.position.set(16, 18, 12);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(18, 9, 0.8), new THREE.MeshBasicMaterial({ color: pennantColor }));
  flag.position.set(25, 31, 12);
  root.add(pole, flag);

  // Crew silhouettes
  const crew = new THREE.Group();
  for (const cx of [-7.0, 7.0]) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 4.6, 7), crewMat);
    body.position.set(cx, 3.5, 6.2);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), darkMat);
    helm.position.set(cx, 6.3, 6.2);
    crew.add(body, helm);
  }
  root.add(crew);

  // Heavy field gun carriage
  const carriage = new THREE.Group();
  carriage.position.y = 4.2;
  root.add(carriage);
  for (const side of [-1, 1]) {
    const trail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.4, 16.5), metalMat);
    trail.position.set(side * 4.0, -2.0, 7.8);
    trail.rotation.y = side * 0.34;
    trail.rotation.x = -0.18;
    carriage.add(trail);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 1.2, 12), darkMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 5.6, -0.5, 0);
    carriage.add(wheel);
  }

  const shield = new THREE.Mesh(new THREE.BoxGeometry(10.0, 6.0, 0.7), metalMat);
  shield.position.set(0, 2.2, -1.2);
  shield.rotation.x = -0.14;
  carriage.add(shield);

  const elevPivot = new THREE.Group();
  elevPivot.position.set(0, 2.5, 0);
  carriage.add(elevPivot);
  const recoilGroup = new THREE.Group();
  elevPivot.add(recoilGroup);

  const breech = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.8, 4.8), darkMat);
  breech.position.z = 1.6;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.15, 20.5, 10), metalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.15, -10.2);
  const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.8, 2.6), darkMat);
  muzzleBrake.position.set(0, 0.15, -20.6);
  recoilGroup.add(breech, barrel, muzzleBrake);

  // Tow truck (shown only while relocating!)
  const towTruck = new THREE.Group();
  const truckBody = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.2, 16.5), metalMat);
  truckBody.position.set(0, 4.2, -26);
  const truckCab = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.4, 6.0), darkMat);
  truckCab.position.set(0, 7.6, -30);
  const towBar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 12), darkMat);
  towBar.position.set(0, 2.2, -14);
  towTruck.add(truckBody, truckCab, towBar);
  towTruck.visible = false;
  root.add(towTruck);

  // Scale up so 3vs3 batteries read sharply on the 10km battlefield
  root.scale.setScalar(2.4);
  return { root, carriage, elevPivot, recoilGroup, parapet, crew, towTruck, flag };
}

function makeWindsock() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.5, 58, 8),
    new THREE.MeshStandardMaterial({ color: 0xccd2d8, roughness: 0.6 }),
  );
  pole.position.y = 29;
  g.add(pole);

  const flagPivot = new THREE.Group();
  flagPivot.position.y = 56;
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(6.8, 30, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff7043, side: THREE.DoubleSide }),
  );
  sock.rotation.x = Math.PI / 2;
  sock.position.z = -15;
  flagPivot.add(sock);
  g.add(flagPivot);
  return { root: g, flagPivot, sock };
}

function makeBunkerMesh(team = 'blue') {
  const g = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({ color: 0xa6aba6, roughness: 0.92 });
  const darkConcrete = new THREE.MeshStandardMaterial({ color: 0x555a58, roughness: 0.95 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(58, 68, 34, 8), concrete);
  base.position.y = 15;
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(54, 62, 10, 8), darkConcrete);
  roof.position.y = 35;
  const slit = new THREE.Mesh(new THREE.BoxGeometry(46, 7.5, 9), new THREE.MeshBasicMaterial({ color: 0x101315 }));
  slit.position.set(0, 23, team === 'blue' ? -56 : 56);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.8, 66, 6), darkConcrete);
  pole.position.set(0, 68, 0);
  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(42, 20, 1.6),
    new THREE.MeshBasicMaterial({ color: team === 'blue' ? 0x5eb0ff : 0xff6b5c }),
  );
  flag.position.set(21, 90, 0);
  g.add(base, roof, slit, pole, flag);
  return { root: g, flag };
}

function makeHqMesh(team = 'blue') {
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: team === 'blue' ? 0x5f6b56 : 0x5a5852, roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: team === 'blue' ? 0x3b4534 : 0x3a3734, roughness: 0.92 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x262a2d, roughness: 0.8 });

  const mainBldg = new THREE.Mesh(new THREE.BoxGeometry(118, 42, 76), wallMat);
  mainBldg.position.set(0, 21, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(126, 8, 84), roofMat);
  roof.position.set(0, 44, 0);
  const sideTent = new THREE.Mesh(new THREE.BoxGeometry(64, 28, 52), roofMat);
  sideTent.position.set(-72, 14, 18);
  const depot = new THREE.Mesh(new THREE.BoxGeometry(58, 24, 48), wallMat);
  depot.position.set(74, 12, -16);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.8, 125, 6), darkMat);
  mast.position.set(0, 62, 0);
  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(64, 30, 2.2),
    new THREE.MeshBasicMaterial({ color: team === 'blue' ? 0x4ca3ff : 0xff5a4e }),
  );
  flag.position.set(32, 108, 0);
  g.add(mainBldg, roof, sideTent, depot, mast, flag);
  return { root: g, flag };
}

function makeInfantrySquadMesh(team = 'blue') {
  const root = new THREE.Group();
  const classes = ['officer', 'rifleman', 'gunner'];
  const offsets = [[0, 0], [-36, 26], [36, 26]];
  const soldiers = [];
  for (let i = 0; i < classes.length; i++) {
    const s = createSoldierMesh(team, classes[i], 'painted');
    s.root.scale.setScalar(28);
    s.root.position.set(offsets[i][0], 0, offsets[i][1]);
    root.add(s.root);
    soldiers.push(s);
  }
  // Subtle base marker disc so infantry squads stay easy to read at 10km overview scale
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(64, 16),
    new THREE.MeshBasicMaterial({
      color: team === 'blue' ? 0x5eb0ff : 0xff6b5c,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 1.6;
  root.add(disc);
  return { root, soldiers, disc };
}

export class ArtyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88b0d0);
    this.scene.fog = new THREE.FogExp2(0xa5c4dc, 0.000068);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / Math.max(1, window.innerHeight), 2.0, 20000);
    this._camPos = new THREE.Vector3(0, 8200, 3800);
    this._camLook = new THREE.Vector3(0, 0, -200);

    const hemi = new THREE.HemisphereLight(0xdceeff, 0x455038, 0.96);
    const sun = new THREE.DirectionalLight(0xfff1d2, 1.5);
    sun.position.set(2800, 4200, 2100);
    this.scene.add(hemi, sun);

    // 10km x 10km rolling terrain
    const segs = 80;
    const size = ARTY_MAP_HALF * 2.16;
    const terGeo = new THREE.PlaneGeometry(size, size, segs, segs);
    terGeo.rotateX(-Math.PI / 2);
    const pos = terGeo.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getArtyTerrainHeight(x, z);
      pos.setY(i, y);

      const roadNS = Math.abs(x) < 120 || Math.abs(x + 2500) < 105 || Math.abs(x - 2500) < 105;
      const roadEW = Math.abs(z) < 110 || Math.abs(z - 2200) < 100 || Math.abs(z + 2200) < 100;
      let r = 0.34; let g = 0.48; let b = 0.25;
      if (y > 54) { r = 0.46; g = 0.49; b = 0.29; }
      else if (roadNS || roadEW) { r = 0.50; g = 0.44; b = 0.33; }
      if (Math.abs(x) > ARTY_MAP_HALF || Math.abs(z) > ARTY_MAP_HALF) {
        r *= 0.62; g *= 0.62; b *= 0.62;
      }
      colors.push(r, g, b);
    }
    terGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    terGeo.computeVertexNormals();
    this.terrainMesh = new THREE.Mesh(
      terGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.02 }),
    );
    this.scene.add(this.terrainMesh);

    // 10x10 Grid Lines conforming to terrain height (1km cells)
    const gridMat = new THREE.LineBasicMaterial({ color: 0xf4f0cf, transparent: true, opacity: 0.38 });
    const gridGroup = new THREE.Group();
    const samples = 56;
    for (let i = 0; i <= ARTY_GRID_COLS; i++) {
      const x = -ARTY_MAP_HALF + i * ARTY_CELL_SIZE;
      const pts = [];
      for (let s = 0; s <= samples; s++) {
        const z = -ARTY_MAP_HALF + (s / samples) * (ARTY_MAP_HALF * 2);
        pts.push(new THREE.Vector3(x, getArtyTerrainHeight(x, z) + 5.0, z));
      }
      gridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
    for (let r = 0; r <= ARTY_GRID_ROWS; r++) {
      const z = -ARTY_MAP_HALF + r * ARTY_CELL_SIZE;
      const pts = [];
      for (let s = 0; s <= samples; s++) {
        const x = -ARTY_MAP_HALF + (s / samples) * (ARTY_MAP_HALF * 2);
        pts.push(new THREE.Vector3(x, getArtyTerrainHeight(x, z) + 5.0, z));
      }
      gridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
    this.scene.add(gridGroup);

    // Edge coordinate labels
    for (let c = 0; c < ARTY_GRID_COLS; c++) {
      const x = -ARTY_MAP_HALF + (c + 0.5) * ARTY_CELL_SIZE;
      for (const z of [-ARTY_MAP_HALF - 220, ARTY_MAP_HALF + 220]) {
        const sp = makeLabelSprite(ARTY_COL_LABELS[c]);
        sp.position.set(x, getArtyTerrainHeight(x, z) + 95, z);
        this.scene.add(sp);
      }
    }
    for (let r = 0; r < ARTY_GRID_ROWS; r++) {
      const z = -ARTY_MAP_HALF + (r + 0.5) * ARTY_CELL_SIZE;
      for (const x of [-ARTY_MAP_HALF - 220, ARTY_MAP_HALF + 220]) {
        const sp = makeLabelSprite(String(r + 1));
        sp.position.set(x, getArtyTerrainHeight(x, z) + 95, z);
        this.scene.add(sp);
      }
    }

    // Animated windsock near Blue #1
    this.windsock = makeWindsock();
    this.scene.add(this.windsock.root);

    this.batteryMeshes = new Map();
    this.unitMeshes = new Map();
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this._dynamic = [];
    this._tmpVec = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  raycastGround(ndcX, ndcY) {
    this._raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const hits = this._raycaster.intersectObject(this.terrainMesh, false);
    if (!hits.length) return null;
    const p = hits[0].point;
    return { x: p.x, y: p.y, z: p.z };
  }

  _clearDynamic() {
    for (const m of this._dynamic) {
      this.fxGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    this._dynamic = [];
  }

  _addDyn(mesh) {
    this.fxGroup.add(mesh);
    this._dynamic.push(mesh);
    return mesh;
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

  _canSee(snap, fogPerspective, team, x, z) {
    if (fogPerspective === 'all') return true;
    if (team === fogPerspective) return true;
    return isVisibleToTeam(snap, fogPerspective, x, z);
  }

  render(snap, opts = {}, dt = 1 / 60) {
    const viewMode = opts.viewMode || 'overview'; // 'overview' | 'gunner' | 'shell'
    const zoomOn = Boolean(opts.zoomOn && viewMode === 'gunner');
    const guideOn = Boolean(opts.guideOn);
    const fogPerspective = opts.fogPerspective || 'all'; // 'all' | 'blue' | 'red'
    const followShellId = opts.followShellId || null;
    const lastImpactHold = opts.lastImpactHold || null;
    const selectedUnitId = opts.selectedUnitId || null;
    const aimPin = opts.aimPin || null;
    const t = snap.elapsed || 0;

    // 1. Update 6 Batteries (3v3)
    const playerBat = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];
    for (const bat of snap.batteries) {
      let rig = this.batteryMeshes.get(bat.id);
      if (!rig) {
        const bodyCol = bat.team === 'blue' ? 0x4b7454 : 0x5c514d;
        rig = makeHowitzerMesh(bat.team, bodyCol);
        this.batteryMeshes.set(bat.id, rig);
        this.scene.add(rig.root);
      }
      const vis = this._canSee(snap, fogPerspective, bat.team, bat.x, bat.z);
      rig.root.visible = vis;
      if (!vis) continue;

      rig.root.position.set(bat.x, bat.y, bat.z);
      if (!bat.alive) {
        rig.root.scale.set(2.4, 0.75, 2.4);
        rig.parapet.visible = true;
        rig.crew.visible = false;
        rig.towTruck.visible = false;
        rig.flag.visible = false;
        rig.recoilGroup.position.z = 0;
        continue;
      }
      rig.root.scale.setScalar(2.4);
      const moving = bat.moveTimer > 0 && bat.moveTo && bat.moveFrom;
      const stowed = Boolean(bat.stowed) || moving;
      rig.parapet.visible = !stowed;
      rig.crew.visible = !stowed;
      rig.towTruck.visible = stowed;
      if (moving) {
        const moveYaw = Math.atan2(-(bat.moveTo.x - bat.moveFrom.x), -(bat.moveTo.z - bat.moveFrom.z));
        rig.carriage.rotation.y = moveYaw;
        rig.towTruck.rotation.y = moveYaw;
        rig.elevPivot.rotation.x = 0.08;
      } else if (bat.stowed) {
        const dyaw = Number.isFinite(bat.driveYaw) ? bat.driveYaw : (-(bat.azimuthDeg * Math.PI) / 180);
        rig.carriage.rotation.y = dyaw;
        rig.towTruck.rotation.y = dyaw;
        rig.elevPivot.rotation.x = 0.08;
      } else {
        rig.carriage.rotation.y = -(bat.azimuthDeg * Math.PI) / 180;
        rig.elevPivot.rotation.x = (bat.elevationDeg * Math.PI) / 180;
      }
      rig.recoilGroup.position.z = bat.recoil * 5.0;
      rig.flag.visible = true;
    }

    // Windsock next to Blue #1
    if (playerBat && snap.wind) {
      const wx = playerBat.x + 88;
      const wz = playerBat.z - 35;
      this.windsock.root.position.set(wx, getArtyTerrainHeight(wx, wz), wz);
      const windYaw = Math.atan2(-snap.wind.vx, -snap.wind.vz);
      this.windsock.flagPivot.rotation.y = windYaw + Math.sin(t * 5.2) * 0.14;
      const wSpd = Math.hypot(snap.wind.vx, snap.wind.vz);
      this.windsock.sock.scale.set(1, Math.max(0.65, Math.min(1.45, wSpd / 5)), 1);
    }

    // 2. Update Ground Units (TANK meshes, ARMY 3-soldier squads, Bunkers, HQs)
    const activeIds = new Set();
    const visibleUnitsForHud = [];
    for (const u of snap.units || []) {
      activeIds.add(u.id);
      let obj = this.unitMeshes.get(u.id);
      if (!obj) {
        if (u.kind === 'tank' || u.kind === 'scout') {
          const tank = createTankMesh(u.tankType || (u.kind === 'scout' ? 'pz2l' : 'sherman'), u.team);
          tank.root.scale.setScalar(u.kind === 'scout' ? 15.5 : 18.5);
          obj = { root: tank.root, tank, kind: u.kind, deadStyled: false };
        } else if (u.kind === 'infantry') {
          obj = { ...makeInfantrySquadMesh(u.team), kind: 'infantry', deadStyled: false };
        } else if (u.kind === 'bunker') {
          obj = { ...makeBunkerMesh(u.team), kind: 'bunker', deadStyled: false };
        } else {
          obj = { ...makeHqMesh(u.team), kind: 'hq', deadStyled: false };
        }
        this.unitMeshes.set(u.id, obj);
        this.scene.add(obj.root);
      }

      const vis = this._canSee(snap, fogPerspective, u.team, u.x, u.z);
      obj.root.visible = vis;
      if (!vis) continue;

      obj.root.position.set(u.x, u.y, u.z);
      if (u.kind === 'tank' || u.kind === 'scout') {
        obj.root.rotation.y = u.yaw;
        if (obj.tank?.turretGroup) {
          obj.tank.turretGroup.rotation.y = (u.turretYaw ?? u.yaw) - u.yaw;
        }
        if (!u.alive && !obj.deadStyled) {
          obj.deadStyled = true;
          if (obj.tank?.hullMat) obj.tank.hullMat.color.setHex(0x282422);
          if (obj.tank?.turretMat) obj.tank.turretMat.color.setHex(0x282422);
        }
      } else if (u.kind === 'infantry') {
        obj.root.rotation.y = u.yaw;
        if (!u.alive && !obj.deadStyled) {
          obj.deadStyled = true;
          obj.root.scale.set(1, 0.25, 1);
          if (obj.disc) obj.disc.visible = false;
        }
      } else if (!u.alive && !obj.deadStyled) {
        obj.deadStyled = true;
        obj.root.scale.set(1, 0.35, 1);
        if (obj.flag) obj.flag.visible = false;
      }

      if (u.alive) visibleUnitsForHud.push(u);
    }

    for (const [id, obj] of this.unitMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(obj.root);
        this.unitMeshes.delete(id);
      }
    }

    // 3. Dynamic FX
    this._clearDynamic();

    // Persistent craters
    for (const cr of snap.craters || []) {
      const geo = new THREE.CircleGeometry(cr.r, 12);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x261e17, transparent: true, opacity: 0.65, depthWrite: false }));
      m.position.set(cr.x, cr.y + 3.0, cr.z);
      this._addDyn(m);
    }

    // Ground combat fire tracers
    for (const tr of snap.fireTracers || []) {
      const alpha = Math.max(0.15, tr.timer / Math.max(0.01, tr.maxTimer));
      const pts = [new THREE.Vector3(tr.x1, tr.y1, tr.z1), new THREE.Vector3(tr.x2, tr.y2, tr.z2)];
      this._addDyn(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: tr.team === 'blue' ? 0x99dcff : 0xffaa66, transparent: true, opacity: alpha }),
      ));
    }

    // Billowing 380m tactical smoke clouds
    for (const sc of snap.smokeClouds || []) {
      const fade = Math.min(1, sc.timer / 4.5);
      const baseAlpha = 0.56 * fade;
      const puffs = 5;
      for (let i = 0; i < puffs; i++) {
        const ang = (i / puffs) * Math.PI * 2 + t * 0.08;
        const dist = i === 0 ? 0 : sc.radius * 0.42;
        const rad = i === 0 ? sc.radius * 0.65 : sc.radius * 0.48;
        const driftX = (snap.wind?.vx || 0) * i * 6.0;
        const driftZ = (snap.wind?.vz || 0) * i * 6.0;
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(rad, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xe4ebf2, transparent: true, opacity: baseAlpha * (i === 0 ? 1 : 0.8), depthWrite: false }),
        );
        m.scale.set(1.0, 0.42, 1.0);
        m.position.set(sc.x + Math.cos(ang) * dist + driftX, sc.y + rad * 0.28, sc.z + Math.sin(ang) * dist + driftZ);
        this._addDyn(m);
      }
    }

    // Tall lingering spotting-smoke pillars
    for (const sm of snap.spotSmokes || []) {
      const alpha = Math.max(0.12, (sm.timer / sm.maxTimer) * 0.62);
      for (let i = 0; i < 4; i++) {
        const h = 48 + i * 75;
        const driftX = (snap.wind?.vx || 0) * i * 7.5;
        const driftZ = (snap.wind?.vz || 0) * i * 7.5;
        const puff = new THREE.Mesh(
          new THREE.SphereGeometry(32 + i * 20, 8, 6),
          new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffe4b5 : 0xf4f7fa, transparent: true, opacity: alpha * (1 - i * 0.14), depthWrite: false }),
        );
        puff.position.set(sm.x + driftX, sm.y + h, sm.z + driftZ);
        this._addDyn(puff);
      }
    }

    // 5km max gun range ring around player battery in overview
    if (viewMode === 'overview' && playerBat) {
      const rGeo = new THREE.RingGeometry(ARTY_MAX_GUN_RANGE - 28, ARTY_MAX_GUN_RANGE + 28, 72);
      rGeo.rotateX(-Math.PI / 2);
      const rMesh = new THREE.Mesh(
        rGeo,
        new THREE.MeshBasicMaterial({ color: 0x7dffb2, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
      );
      rMesh.position.set(playerBat.x, getArtyTerrainHeight(playerBat.x, playerBat.z) + 18, playerBat.z);
      this._addDyn(rMesh);
    }

    // Pulsing amber artillery support request rings
    if (viewMode === 'overview') {
      const pulse = 1 + Math.sin(t * 5.0) * 0.16;
      for (const sr of snap.supportRequests || []) {
        if (fogPerspective !== 'all' && sr.team !== fogPerspective) continue;
        const srGeo = new THREE.RingGeometry(155, 205, 28);
        srGeo.rotateX(-Math.PI / 2);
        const srRing = new THREE.Mesh(
          srGeo,
          new THREE.MeshBasicMaterial({
            color: sr.team === 'blue' ? 0xffc857 : 0xff7057,
            transparent: true,
            opacity: 0.58,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        srRing.scale.set(pulse, 1, pulse);
        srRing.position.set(sr.x, getArtyTerrainHeight(sr.x, sr.z) + 22, sr.z);
        this._addDyn(srRing);
      }
    }

    // Selected unit ground highlight ring
    const selU = snap.units?.find((x) => x.id === selectedUnitId && x.alive);
    if (selU && this._canSee(snap, fogPerspective, selU.team, selU.x, selU.z)) {
      const rGeo = new THREE.RingGeometry(selU.hitRadius + 16, selU.hitRadius + 38, 28);
      rGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ color: 0xffe875, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }));
      ring.position.set(selU.x, selU.y + 8.0, selU.z);
      this._addDyn(ring);
    }

    // Aim pin
    if (aimPin) {
      const pGeo = new THREE.RingGeometry(40, 62, 24);
      pGeo.rotateX(-Math.PI / 2);
      const pRing = new THREE.Mesh(pGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
      pRing.position.set(aimPin.x, aimPin.y + 8.0, aimPin.z);
      this._addDyn(pRing);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(4.0, 4.0, 220, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }),
      );
      pole.position.set(aimPin.x, aimPin.y + 110, aimPin.z);
      this._addDyn(pole);
    }

    // Optional practice guide arc for Blue #1
    let previewImpact = null;
    if (playerBat) {
      const ammo = ARTY_AMMO_TYPES[playerBat.ammoId] || ARTY_AMMO_TYPES.he;
      const speed = getAmmoSpeed(playerBat.ammoId, playerBat.charge);
      const muzzle = getBatteryMuzzlePos(playerBat);
      const arc = sampleBallisticArc(muzzle, playerBat.azimuthDeg, playerBat.elevationDeg, speed, snap.wind, 24, 0.16, ammo.burstHeight || 0);
      previewImpact = arc.impact;

      if (guideOn) {
        const pts = arc.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        this._addDyn(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: ammo.color, transparent: true, opacity: 0.72 })));
        const imp = arc.impact;
        const rOuter = ammo.blastRadius;
        const rInner = Math.max(20, rOuter - 20);
        const lGeo = new THREE.RingGeometry(rInner, rOuter, 40);
        lGeo.rotateX(-Math.PI / 2);
        const lRing = new THREE.Mesh(lGeo, new THREE.MeshBasicMaterial({ color: ammo.color, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }));
        lRing.position.set(imp.x, getArtyTerrainHeight(imp.x, imp.z) + 10, imp.z);
        this._addDyn(lRing);
      }
    }

    // Shells & glowing trails (all 6 batteries!)
    let followedShell = null;
    for (const sh of snap.shells || []) {
      if (sh.id === followShellId) followedShell = sh;
      const ammo = ARTY_AMMO_TYPES[sh.ammoId] || ARTY_AMMO_TYPES.he;
      const orbColor = sh.team === 'blue' ? (sh.isPlayer ? 0xfff5b0 : 0x8cd0ff) : 0xff7b66;
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(sh.isPlayer ? 20 : 15, 8, 6),
        new THREE.MeshBasicMaterial({ color: orbColor }),
      );
      orb.position.set(sh.x, sh.y, sh.z);
      this._addDyn(orb);

      if (sh.trail.length >= 2) {
        const tPts = sh.trail.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        this._addDyn(new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(tPts),
          new THREE.LineBasicMaterial({ color: sh.ammoId === 'smoke' ? 0xe6f0f8 : (sh.team === 'blue' ? ammo.color : 0xff6b5c), transparent: true, opacity: 0.78 }),
        ));
      }
    }

    // Explosions (including mid-air airburst puffs + downward shrapnel cone!)
    for (const b of snap.blasts || []) {
      const frac = 1 - b.timer / b.maxTimer;
      const alpha = Math.max(0, 1 - frac * 0.88);
      if (b.airburst) {
        // High-altitude shrapnel burst cloud
        const puff = new THREE.Mesh(
          new THREE.SphereGeometry(Math.max(24, b.radius * (0.28 + frac * 0.45)), 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xffe49c, transparent: true, opacity: alpha * 0.85, depthWrite: false }),
        );
        puff.position.set(b.x, b.y, b.z);
        this._addDyn(puff);

        // Downward shrapnel spark cone toward ground
        const coneH = Math.max(20, b.y - b.groundY);
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(b.radius * (0.55 + frac * 0.45), coneH, 14, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: alpha * 0.35, side: THREE.DoubleSide, depthWrite: false }),
        );
        cone.position.set(b.x, b.groundY + coneH * 0.5, b.z);
        this._addDyn(cone);
      } else if (b.ammoId === 'smoke') {
        const puff = new THREE.Mesh(
          new THREE.SphereGeometry(Math.max(20, b.radius * (0.3 + frac * 0.6)), 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xebf2f7, transparent: true, opacity: alpha * 0.75, depthWrite: false }),
        );
        puff.scale.set(1, 0.45, 1);
        puff.position.set(b.x, b.groundY + 32, b.z);
        this._addDyn(puff);
      } else {
        const isHe = b.ammoId === 'he';
        const plumeH = (isHe ? 290 : 210) * Math.sin(Math.min(1, frac * 1.5) * Math.PI * 0.65);
        const plumeR = (isHe ? b.radius * 0.48 : b.radius * 0.72) * (0.5 + frac * 0.85);
        const smoke = new THREE.Mesh(
          new THREE.CylinderGeometry(plumeR * 0.32, plumeR * 0.82, Math.max(12, plumeH), 10),
          new THREE.MeshBasicMaterial({ color: b.isSpotting ? 0xeef3f7 : (isHe ? 0x5c5347 : 0x767a80), transparent: true, opacity: alpha * 0.85, depthWrite: false }),
        );
        smoke.position.set(b.x, b.groundY + plumeH * 0.5, b.z);
        this._addDyn(smoke);

        if (frac < 0.45) {
          const fire = new THREE.Mesh(
            new THREE.SphereGeometry(Math.max(22, b.radius * (0.52 - frac * 0.65)), 10, 8),
            new THREE.MeshBasicMaterial({ color: b.ammoId === 'ap' ? 0x8be2ff : 0xffaa44, transparent: true, opacity: (1 - frac / 0.45) * 0.92, depthWrite: false }),
          );
          fire.position.set(b.x, b.groundY + 24, b.z);
          this._addDyn(fire);
        }
      }

      const swR = b.radius * (0.4 + frac * 1.0);
      const swGeo = new THREE.RingGeometry(Math.max(8, swR - 22), swR, 28);
      swGeo.rotateX(-Math.PI / 2);
      const sw = new THREE.Mesh(swGeo, new THREE.MeshBasicMaterial({ color: ARTY_AMMO_TYPES[b.ammoId]?.color || 0xffbb66, transparent: true, opacity: alpha * 0.62, side: THREE.DoubleSide, depthWrite: false }));
      sw.position.set(b.x, b.groundY + 8.0, b.z);
      this._addDyn(sw);
    }

    // 4. Camera positioning
    const goalPos = new THREE.Vector3();
    const goalLook = new THREE.Vector3();
    let targetFov = 52;

    if (viewMode === 'shell' && followedShell) {
      const spd = Math.hypot(followedShell.vx, followedShell.vz) || 1;
      const bx = -followedShell.vx / spd;
      const bz = -followedShell.vz / spd;
      goalPos.set(
        followedShell.x + bx * 260,
        Math.max(getArtyTerrainHeight(followedShell.x, followedShell.z) + 120, followedShell.y + 130),
        followedShell.z + bz * 260,
      );
      goalLook.set(followedShell.x, Math.max(0, followedShell.y - 25), followedShell.z);
      targetFov = 50;
    } else if (viewMode === 'shell' && lastImpactHold) {
      goalPos.set(lastImpactHold.x + 340, lastImpactHold.y + 280, lastImpactHold.z + 520);
      goalLook.set(lastImpactHold.x, lastImpactHold.y + 60, lastImpactHold.z);
      targetFov = 46;
    } else if (viewMode === 'overview') {
      goalPos.set(0, 8600, 4100);
      goalLook.set(0, 0, -200);
      targetFov = 48;
    } else {
      const azRad = ((playerBat?.azimuthDeg || 0) * Math.PI) / 180;
      const fx = Math.sin(azRad);
      const fz = -Math.cos(azRad);
      const px = playerBat?.x || -2500;
      const py = playerBat?.y || 60;
      const pz = playerBat?.z || 3500;
      if (zoomOn) {
        goalPos.set(px + fx * 55, py + 72, pz + fz * 55);
        goalLook.set(px + fx * 3600, py - 24, pz + fz * 3600);
        targetFov = 18;
      } else {
        goalPos.set(px - fx * 220, py + 150, pz - fz * 220);
        goalLook.set(px + fx * 2600, py - 15, pz + fz * 2600);
        targetFov = 56;
      }
    }

    const damp = (viewMode === 'shell' || zoomOn) ? Math.min(1, dt * 8.5) : (1 - Math.exp(-5.5 * dt));
    this._camPos.lerp(goalPos, damp);
    this._camLook.lerp(goalLook, damp);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 10);
    this.camera.updateProjectionMatrix();

    this.renderer.render(this.scene, this.camera);

    const projectedUnits = visibleUnitsForHud.map((u) => ({
      ...u,
      screen: this._project(u.x, u.y + (u.kind === 'hq' ? 115 : 70), u.z),
    }));

    return {
      projectedUnits,
      previewImpact,
      previewImpactScreen: previewImpact ? this._project(previewImpact.x, previewImpact.y + 12, previewImpact.z) : null,
      project: (x, y, z) => this._project(x, y, z),
    };
  }
}

// Three.js renderer for BATTLE STATION : ARTY (2.0km x 2.0km Combined-Arms Battlefield)
// Reuses TANK (createTankMesh, createBattlefieldTextures) and ARMY (createSoldierMesh) at 1:1 scale.
import * as THREE from 'three';
import {
  ARTY_AMMO_TYPES,
  ARTY_BUILDINGS,
  ARTY_CAP_ZONES,
  ARTY_FORMATION_SPECS,
  ARTY_MAP_HALF,
  ARTY_MAX_GUN_RANGE,
  ARTY_TREES,
  getAmmoSpeed,
  getArtyTerrainHeight,
  getBatteryMuzzlePos,
  isSpottedForArtillery,
  isVisibleToTeam,
  sampleBallisticArc,
} from '../../games/arty/ArtyWorld.js';
import { createSoldierMesh } from '../army/armyMesh.js';
import { createTankMesh } from '../tank/tankMesh.js';
import { createBattlefieldTextures } from '../tank/tankTextures.js';
import { getTankSpec } from '../../games/tank/tankTypes.js';
import { getGunDir, wrapAngle } from '../../games/tank/TankWorld.js';

function makeHowitzerMesh(team = 'blue', bodyColor = 0x4b6e4e) {
  const root = new THREE.Group();
  const bagMat = new THREE.MeshStandardMaterial({ color: 0xa2906b, roughness: 0.92 });
  const metalMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.56, metalness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2e30, roughness: 0.65, metalness: 0.45 });
  const crewMat = new THREE.MeshStandardMaterial({ color: team === 'blue' ? 0x4a5d3e : 0x4c5250, roughness: 0.85 });

  // Sandbag parapet pit (1:1 field artillery scale)
  const bagGeo = new THREE.BoxGeometry(3.8, 1.3, 1.7);
  const parapet = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 0.72 + (i / 8) * Math.PI * 1.44;
    const bag = new THREE.Mesh(bagGeo, bagMat);
    bag.position.set(Math.sin(a) * 6.0, 0.65, -Math.cos(a) * 6.0);
    bag.rotation.y = -a;
    parapet.add(bag);
  }
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(6.6, 7.6, 0.5, 14),
    new THREE.MeshStandardMaterial({ color: 0x6c5a44, roughness: 0.95 }),
  );
  pad.position.y = 0.25;
  parapet.add(pad);
  root.add(parapet);

  // Small team marker flag
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.2, 6), darkMat);
  pole.position.set(5.4, 3.6, 4.0);
  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 1.3, 0.14),
    new THREE.MeshBasicMaterial({ color: team === 'blue' ? 0x5eb0ff : 0xff6b5c }),
  );
  flag.position.set(6.7, 6.4, 4.0);
  root.add(pole, flag);

  // Crew silhouettes
  const crew = new THREE.Group();
  for (const cx of [-2.4, 2.4]) {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 1.5, 7), crewMat);
    body.position.set(cx, 1.15, 2.1);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 6), darkMat);
    helm.position.set(cx, 2.05, 2.1);
    crew.add(body, helm);
  }
  root.add(crew);

  // Medium/heavy field gun carriage
  const carriage = new THREE.Group();
  carriage.position.y = 1.5;
  root.add(carriage);
  for (const side of [-1, 1]) {
    const trail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 5.8), metalMat);
    trail.position.set(side * 1.4, -0.7, 2.7);
    trail.rotation.y = side * 0.32;
    trail.rotation.x = -0.18;
    carriage.add(trail);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.45, 12), darkMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 1.95, -0.2, 0);
    carriage.add(wheel);
  }

  const shield = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.1, 0.25), metalMat);
  shield.position.set(0, 0.78, -0.45);
  shield.rotation.x = -0.14;
  carriage.add(shield);

  const elevPivot = new THREE.Group();
  elevPivot.position.set(0, 0.88, 0);
  carriage.add(elevPivot);
  const recoilGroup = new THREE.Group();
  elevPivot.add(recoilGroup);

  const breech = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.98, 1.7), darkMat);
  breech.position.z = 0.55;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 7.6, 10), metalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.05, -3.7);
  const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.64, 0.92), darkMat);
  muzzleBrake.position.set(0, 0.05, -7.5);
  recoilGroup.add(breech, barrel, muzzleBrake);

  // Prime-mover tow truck (shown while stowed / WASD towing!)
  const towTruck = new THREE.Group();
  const truckBody = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.0, 6.2), metalMat);
  truckBody.position.set(0, 1.5, -9.2);
  const truckCab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.6, 2.2), darkMat);
  truckCab.position.set(0, 2.8, -10.8);
  const towBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 4.4), darkMat);
  towBar.position.set(0, 0.85, -5.0);
  towTruck.add(truckBody, truckCab, towBar);
  towTruck.visible = false;
  root.add(towTruck);

  return { root, carriage, elevPivot, recoilGroup, parapet, crew, towTruck, flag };
}

export class ArtyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88b1cc);
    this.scene.fog = new THREE.FogExp2(0x9fb8c9, 0.00048);

    this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / Math.max(1, window.innerHeight), 0.35, 4200);
    this._camPos = new THREE.Vector3(0, 520, 740);
    this._camLook = new THREE.Vector3(0, 0, -40);

    const hemi = new THREE.HemisphereLight(0xdceeff, 0x4b5438, 0.98);
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.45);
    sun.position.set(420, 620, 340);
    const rim = new THREE.DirectionalLight(0xa8c8e8, 0.35);
    rim.position.set(-320, 260, -280);
    this.scene.add(hemi, sun, rim);

    this.tex = createBattlefieldTextures();
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.batMeshes = new Map();
    this.tankMeshes = new Map();
    this.squadMeshes = new Map();
    this.buildingMeshes = new Map();
    this.capMeshes = new Map();
    this.shellMeshes = new Map();
    this.tankShellMeshes = new Map();
    this.blastMeshes = new Map();
    this.smokeMeshes = new Map();
    this.spotMeshes = new Map();
    this.craterMeshes = [];
    this.tracerGroup = new THREE.Group();
    this.markerBeamGroup = new THREE.Group();
    this.scene.add(this.tracerGroup, this.markerBeamGroup);

    this._buildTerrain();
    this._buildBuildings();
    this._buildCapZones();
    this._buildTrees();
    this._buildAimOverlay();
  }

  _buildTerrain() {
    const segs = 96;
    const size = ARTY_MAP_HALF * 2 + 400;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getArtyTerrainHeight(x, z);
      pos.setY(i, y);
      const roadNS = Math.abs(x) < 9;
      const roadEW = Math.abs(z) < 9;
      let r = 0.36; let g = 0.48; let b = 0.25;
      if (y > 19) { r = 0.46; g = 0.49; b = 0.28; }
      else if (roadNS || roadEW) { r = 0.56; g = 0.48; b = 0.35; }
      if (Math.abs(x) > ARTY_MAP_HALF || Math.abs(z) > ARTY_MAP_HALF) {
        r *= 0.65; g *= 0.65; b *= 0.65;
      }
      colors.push(r, g, b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    if (this.tex.groundTex) {
      this.tex.groundTex.repeat.set(36, 36);
      this.tex.groundTex.wrapS = THREE.RepeatWrapping;
      this.tex.groundTex.wrapT = THREE.RepeatWrapping;
    }
    if (this.tex.groundBump) {
      this.tex.groundBump.repeat.set(36, 36);
      this.tex.groundBump.wrapS = THREE.RepeatWrapping;
      this.tex.groundBump.wrapT = THREE.RepeatWrapping;
    }
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.tex.groundTex || null,
      bumpMap: this.tex.groundBump || null,
      bumpScale: 0.22,
      roughness: 0.94,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.terrainMesh = mesh;
    this.scene.add(mesh);

    // Subtle 200m tactical grid lines on terrain
    const gridPts = [];
    for (let v = -ARTY_MAP_HALF; v <= ARTY_MAP_HALF; v += 200) {
      for (let t = -ARTY_MAP_HALF; t < ARTY_MAP_HALF; t += 100) {
        gridPts.push(v, getArtyTerrainHeight(v, t) + 0.35, t, v, getArtyTerrainHeight(v, t + 100) + 0.35, t + 100);
        gridPts.push(t, getArtyTerrainHeight(t, v) + 0.35, v, t + 100, getArtyTerrainHeight(t + 100, v) + 0.35, v);
      }
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3));
    this.gridLines = new THREE.LineSegments(
      gGeo,
      new THREE.LineBasicMaterial({ color: 0xffe4a0, transparent: true, opacity: 0.14 }),
    );
    this.scene.add(this.gridLines);
  }

  _buildBuildings() {
    for (const b of ARTY_BUILDINGS) {
      const grp = new THREE.Group();
      const gy = getArtyTerrainHeight(b.x, b.z);
      grp.position.set(b.x, gy, b.z);

      const isWall = b.kind === 'wall' || b.kind === 'barricade';
      const wallMat = new THREE.MeshStandardMaterial({
        color: b.color || 0x8e5645,
        map: isWall ? this.tex.stoneTex : this.tex.makeBrickTex(b.color || 0x8e5645),
        bumpMap: isWall ? this.tex.stoneBump : this.tex.brickBump,
        bumpScale: 0.18,
        roughness: 0.88,
      });
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), wallMat);
      body.position.y = b.h * 0.5;
      grp.add(body);

      let roof = null;
      if (b.kind === 'house') {
        const rMat = new THREE.MeshStandardMaterial({
          color: b.roofColor || 0x7c3424,
          map: this.tex.makeRoofTex(b.roofColor || 0x7c3424),
          bumpMap: this.tex.roofBump,
          bumpScale: 0.2,
          roughness: 0.86,
        });
        const rGeo = new THREE.ConeGeometry(Math.hypot(b.w, b.d) * 0.52, 4.4, 4);
        roof = new THREE.Mesh(rGeo, rMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = b.h + 2.1;
        grp.add(roof);
      } else if (b.kind === 'church') {
        const sGeo = new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.45, 11.5, 4);
        roof = new THREE.Mesh(sGeo, new THREE.MeshStandardMaterial({ color: b.roofColor || 0x464c52, roughness: 0.72 }));
        roof.rotation.y = Math.PI / 4;
        roof.position.y = b.h + 5.7;
        grp.add(roof);
      }

      this.scene.add(grp);
      this.buildingMeshes.set(b.id, { grp, body, roof, wallMat, origH: b.h, lastState: 0 });
    }
  }

  _buildCapZones() {
    for (const cz of ARTY_CAP_ZONES) {
      const grp = new THREE.Group();
      const gy = getArtyTerrainHeight(cz.x, cz.z);
      grp.position.set(cz.x, gy, cz.z);

      const ringMat = new THREE.MeshBasicMaterial({ color: 0xe6e6e6, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(cz.radius - 1.8, cz.radius, 36), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.6;
      grp.add(ring);

      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.36, 18, 6),
        new THREE.MeshStandardMaterial({ color: 0x383c40, roughness: 0.6 }),
      );
      pole.position.y = 9;
      const flagMat = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
      const flag = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.8, 0.2), flagMat);
      flag.position.set(3.6, 16.0, 0);
      grp.add(pole, flag);

      this.scene.add(grp);
      this.capMeshes.set(cz.id, { grp, ringMat, flagMat });
    }
  }

  _buildTrees() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x563d28, roughness: 0.96 });
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x2f5328, roughness: 0.92 });
    const decMat = new THREE.MeshStandardMaterial({ color: 0x456b2e, roughness: 0.92 });
    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.72, 6.2, 6);
    const pineGeo = new THREE.ConeGeometry(4.2, 13.5, 7);
    const decGeo = new THREE.DodecahedronGeometry(4.8, 0);
    for (const tr of ARTY_TREES) {
      const grp = new THREE.Group();
      const gy = getArtyTerrainHeight(tr.x, tr.z);
      grp.position.set(tr.x, gy, tr.z);
      const t = new THREE.Mesh(trunkGeo, trunkMat);
      t.position.y = 3.1;
      const fol = tr.kind === 'deciduous'
        ? new THREE.Mesh(decGeo, decMat)
        : new THREE.Mesh(pineGeo, pineMat);
      fol.position.y = tr.kind === 'deciduous' ? 8.8 : 9.4;
      grp.add(t, fol);
      grp.scale.setScalar(tr.s || 1.0);
      this.scene.add(grp);
    }
  }

  _buildAimOverlay() {
    this.arcLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffe07d, transparent: true, opacity: 0.8 }),
    );
    this.arcLine.visible = false;
    this.scene.add(this.arcLine);

    this.aimRing = new THREE.Mesh(
      new THREE.RingGeometry(12, 15, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthTest: false }),
    );
    this.aimRing.rotation.x = -Math.PI / 2;
    this.aimRing.visible = false;
    this.scene.add(this.aimRing);

    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(ARTY_MAX_GUN_RANGE - 6, ARTY_MAX_GUN_RANGE + 6, 72),
      new THREE.MeshBasicMaterial({ color: 0x7dffb2, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.visible = false;
    this.scene.add(this.rangeRing);
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w));
    const nh = Math.max(1, Math.floor(h));
    this.width = nw;
    this.height = nh;
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  raycastGround(ndcX, ndcY) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const hits = raycaster.intersectObject(this.terrainMesh, false);
    if (hits.length > 0) return hits[0].point;
    return null;
  }

  _project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.width,
      y: (-v.y * 0.5 + 0.5) * this.height,
      inFront: v.z > -1 && v.z < 1,
    };
  }

  _syncBatteries(snap, fogPerspective) {
    for (const bat of snap.batteries) {
      let obj = this.batMeshes.get(bat.id);
      if (!obj) {
        const col = bat.team === 'blue' ? 0x4b7454 : 0x625a52;
        obj = makeHowitzerMesh(bat.team, col);
        this.scene.add(obj.root);
        this.batMeshes.set(bat.id, obj);
      }
      const visible = bat.alive && (fogPerspective === 'all' || bat.team === fogPerspective || isVisibleToTeam(snap, fogPerspective, bat.x, bat.z) || bat.revealTimer > 0);
      obj.root.visible = visible;
      if (!visible) continue;
      obj.root.position.set(bat.x, bat.y, bat.z);
      obj.root.rotation.y = bat.stowed ? bat.driveYaw : 0;
      obj.carriage.rotation.y = bat.stowed ? 0 : (-(bat.azimuthDeg * Math.PI) / 180);
      obj.elevPivot.rotation.x = bat.stowed ? 0.08 : ((bat.elevationDeg * Math.PI) / 180);
      obj.recoilGroup.position.z = (bat.recoil || 0) * 1.4;
      obj.parapet.visible = !bat.stowed;
      obj.crew.visible = !bat.stowed;
      obj.towTruck.visible = Boolean(bat.stowed);
    }
  }

  _syncTanks(snap, fogPerspective) {
    for (const t of snap.tanks) {
      let obj = this.tankMeshes.get(t.id);
      if (!obj) {
        obj = createTankMesh(t.tankType);
        this.scene.add(obj.root);
        this.tankMeshes.set(t.id, obj);
      }
      const canSee = fogPerspective === 'all' || t.team === fogPerspective || isVisibleToTeam(snap, fogPerspective, t.pos.x, t.pos.z);
      obj.root.visible = canSee;
      if (!canSee) continue;

      obj.root.position.set(t.pos.x, t.pos.y, t.pos.z);
      obj.hullGroup.rotation.y = t.hullYaw;
      obj.turretGroup.rotation.y = t.turretYaw - t.hullYaw;
      obj.gunPivot.rotation.x = t.gunPitch;
      obj.barrelGroup.position.z = (t.recoil || 0) * 0.45;
      if (obj.hatchLidPivot) obj.hatchLidPivot.rotation.x = t.hatchOpen ? -1.45 : 0;
      if (obj.commanderGroup) obj.commanderGroup.visible = Boolean(t.hatchOpen && !t.commanderInjured);
      obj.fireGlow.visible = !t.alive;
      if (obj.muzzleFlash) obj.muzzleFlash.visible = (t.fireFlashTimer || 0) > 0;
    }
  }

  _syncSquads(snap, fogPerspective) {
    for (const sq of snap.squads) {
      let obj = this.squadMeshes.get(sq.id);
      if (!obj) {
        const root = new THREE.Group();
        const roles = ['officer', 'rifleman', 'rifleman', 'rifleman', 'gunner'];
        const soldiers = roles.map((r) => {
          const s = createSoldierMesh(sq.team, r, 'painted');
          s.root.scale.setScalar(1.35);
          root.add(s.root);
          return s;
        });
        const sightMat = new THREE.MeshBasicMaterial({
          color: sq.team === 'blue' ? 0x5eb0ff : 0xff6b5c,
          transparent: true,
          opacity: 0.14,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const sightRing = new THREE.Mesh(new THREE.RingGeometry(1, 1.03, 40), sightMat);
        sightRing.rotation.x = -Math.PI / 2;
        this.scene.add(root, sightRing);
        obj = { root, soldiers, sightRing, sightMat };
        this.squadMeshes.set(sq.id, obj);
      }
      const canSeeSquad = sq.aliveCount > 0 && (fogPerspective === 'all' || sq.team === fogPerspective || isVisibleToTeam(snap, fogPerspective, sq.x, sq.z));
      obj.root.visible = canSeeSquad;
      const showRing = sq.aliveCount > 0 && (fogPerspective === 'all' || sq.team === fogPerspective);
      obj.sightRing.visible = showRing;
      if (showRing) {
        const formSpec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;
        obj.sightRing.scale.setScalar(formSpec.sight);
        obj.sightRing.position.set(sq.x, getArtyTerrainHeight(sq.x, sq.z) + 0.55, sq.z);
      }
      if (!canSeeSquad) continue;
      for (let i = 0; i < sq.members.length; i++) {
        const m = sq.members[i];
        const s = obj.soldiers[i];
        if (!s) continue;
        s.root.visible = m.alive;
        if (!m.alive) continue;
        s.root.position.set(m.x, m.y, m.z);
        s.root.rotation.y = m.yaw;
        s.root.scale.set(1.35, m.crouched ? 0.96 : 1.35, 1.35);
      }
    }
  }

  _syncBuildingsAndCaps(snap) {
    for (const [id, vis] of this.buildingMeshes) {
      const st = snap.buildingStates?.[id]?.state ?? 0;
      if (st === vis.lastState) continue;
      vis.lastState = st;
      if (st === 1) {
        vis.body.scale.y = 0.68;
        vis.body.position.y = vis.origH * 0.34;
        if (vis.roof) vis.roof.visible = false;
        vis.wallMat.color.multiplyScalar(0.75);
      } else if (st >= 2) {
        vis.body.scale.y = 0.16;
        vis.body.position.y = vis.origH * 0.08;
        if (vis.roof) vis.roof.visible = false;
        vis.wallMat.color.setHex(0x4b4640);
      }
    }
    for (const cz of snap.capZones || []) {
      const vis = this.capMeshes.get(cz.id);
      if (!vis) continue;
      const col = cz.owner === 'blue' ? 0x4ca3ff : (cz.owner === 'red' ? 0xff5a4e : 0xe8e8e8);
      vis.ringMat.color.setHex(col);
      vis.flagMat.color.setHex(col);
    }
  }

  _syncProjectilesAndFx(snap) {
    // Artillery shells
    const liveS = new Set();
    for (const sh of snap.shells) {
      liveS.add(sh.id);
      let obj = this.shellMeshes.get(sh.id);
      if (!obj) {
        const col = ARTY_AMMO_TYPES[sh.ammoId]?.color || '#ffe07d';
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), new THREE.MeshBasicMaterial({ color: col }));
        const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.72 }));
        this.scene.add(mesh, line);
        obj = { mesh, line };
        this.shellMeshes.set(sh.id, obj);
      }
      obj.mesh.position.set(sh.x, sh.y, sh.z);
      if (sh.trail.length >= 2) {
        const pts = sh.trail.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        obj.line.geometry.setFromPoints(pts);
      }
    }
    for (const [id, obj] of this.shellMeshes) {
      if (!liveS.has(id)) { this.scene.remove(obj.mesh, obj.line); obj.line.geometry.dispose(); this.shellMeshes.delete(id); }
    }

    // Tank shells
    const liveTS = new Set();
    for (const ts of snap.tankShells || []) {
      liveTS.add(ts.id);
      let mesh = this.tankShellMeshes.get(ts.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 6, 4),
          new THREE.MeshBasicMaterial({ color: ts.ammoType === 'he' ? 0xff9b44 : 0xfff0a0 }),
        );
        this.scene.add(mesh);
        this.tankShellMeshes.set(ts.id, mesh);
      }
      mesh.position.set(ts.x, ts.y, ts.z);
    }
    for (const [id, mesh] of this.tankShellMeshes) {
      if (!liveTS.has(id)) { this.scene.remove(mesh); this.tankShellMeshes.delete(id); }
    }

    // Blasts
    const liveB = new Set();
    for (const bl of snap.blasts) {
      liveB.add(bl.id);
      let mesh = this.blastMeshes.get(bl.id);
      if (!mesh) {
        const col = bl.ammoId === 'smoke' ? 0xe6f0f8 : (bl.airburst ? 0xffd166 : 0xff7b36);
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(1, 12, 8),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72, depthWrite: false }),
        );
        this.scene.add(mesh);
        this.blastMeshes.set(bl.id, mesh);
      }
      const frac = 1 - bl.timer / Math.max(0.1, bl.maxTimer);
      mesh.position.set(bl.x, bl.y, bl.z);
      mesh.scale.setScalar(Math.max(1.5, bl.radius * (0.28 + frac * 0.72)));
      mesh.material.opacity = Math.max(0, 0.72 * (1 - frac));
    }
    for (const [id, mesh] of this.blastMeshes) {
      if (!liveB.has(id)) { this.scene.remove(mesh); this.blastMeshes.delete(id); }
    }

    // Smoke clouds
    const liveSm = new Set();
    for (const sc of snap.smokeClouds || []) {
      liveSm.add(sc.id);
      let mesh = this.smokeMeshes.get(sc.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(1, 12, 8),
          new THREE.MeshBasicMaterial({ color: 0xe6eef4, transparent: true, opacity: 0.56, depthWrite: false }),
        );
        this.scene.add(mesh);
        this.smokeMeshes.set(sc.id, mesh);
      }
      mesh.position.set(sc.x, sc.y + sc.radius * 0.25, sc.z);
      mesh.scale.set(sc.radius, sc.radius * 0.52, sc.radius);
      mesh.material.opacity = Math.min(0.58, (sc.timer / Math.max(1, sc.maxTimer)) * 0.75);
    }
    for (const [id, mesh] of this.smokeMeshes) {
      if (!liveSm.has(id)) { this.scene.remove(mesh); this.smokeMeshes.delete(id); }
    }

    // Tracers (MG + infantry rifles)
    while (this.tracerGroup.children.length > 0) {
      const c = this.tracerGroup.children.pop();
      c.geometry.dispose();
    }
    for (const tr of snap.fireTracers || []) {
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(tr.x1, tr.y1, tr.z1),
        new THREE.Vector3(tr.x2, tr.y2, tr.z2),
      ]);
      const col = tr.team === 'blue' ? 0x99d6ff : 0xffaa77;
      this.tracerGroup.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 })));
    }
  }

  _updateCamera(snap, opts, dt) {
    const viewMode = opts.viewMode || 'overview';
    const zoomOn = Boolean(opts.zoomOn);
    const bat = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];
    const pTank = snap.tanks?.find((t) => t.id === 'blue_t1') || snap.tanks?.[0];
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    let desiredFov = 56;

    if (viewMode === 'tank' && pTank) {
      const spec = getTankSpec(pTank.tankType);
      const tView = opts.tankViewMode || 'external';
      if (tView === 'gunner') {
        const mag = Math.max(1, opts.scopeMag || 2.5);
        desiredFov = 52 / mag;
        const gdir = getGunDir(pTank.turretYaw, pTank.gunPitch);
        const gy = pTank.pos.y + spec.size.h + spec.size.turretH * 0.52;
        desiredPos.set(pTank.pos.x + gdir.x * 1.4, gy + gdir.y * 0.4, pTank.pos.z + gdir.z * 1.4);
        desiredLook.set(pTank.pos.x + gdir.x * 160, gy + gdir.y * 160, pTank.pos.z + gdir.z * 160);
      } else if (tView === 'commander') {
        const open = Boolean(pTank.hatchOpen && !pTank.commanderInjured);
        desiredFov = open && zoomOn ? 18 : 56;
        const cy = pTank.pos.y + spec.size.h + spec.size.turretH + (open ? 1.05 : 0.48);
        const lookYaw = typeof opts.commanderLookYaw === 'number' ? opts.commanderLookYaw : pTank.turretYaw;
        const lookPitch = typeof opts.commanderLookPitch === 'number' ? opts.commanderLookPitch : 0;
        const cdir = getGunDir(lookYaw, lookPitch);
        desiredPos.set(pTank.pos.x - cdir.x * (open ? 0.2 : 0.0), cy, pTank.pos.z - cdir.z * (open ? 0.2 : 0.0));
        desiredLook.set(pTank.pos.x + cdir.x * 140, cy + cdir.y * 140, pTank.pos.z + cdir.z * 140);
      } else {
        desiredFov = 58;
        const backYaw = typeof opts.desiredAimYaw === 'number' ? opts.desiredAimYaw : pTank.turretYaw;
        const lookPitch = typeof opts.desiredAimPitch === 'number' ? opts.desiredAimPitch : 0;
        const dist = 12.5;
        desiredPos.set(
          pTank.pos.x + Math.sin(backYaw) * dist,
          pTank.pos.y + 4.8 + Math.max(-1.2, -lookPitch * 4.0),
          pTank.pos.z + Math.cos(backYaw) * dist,
        );
        desiredLook.set(
          pTank.pos.x - Math.sin(backYaw) * 32,
          pTank.pos.y + 2.2 + Math.sin(lookPitch) * 28,
          pTank.pos.z - Math.cos(backYaw) * 32,
        );
      }
    } else if (viewMode === 'gunner' && bat) {
      const azRad = bat.stowed ? (-bat.driveYaw) : ((bat.azimuthDeg * Math.PI) / 180);
      if (zoomOn) {
        desiredFov = 20;
        desiredPos.set(bat.x, bat.y + 4.8, bat.z);
        desiredLook.set(bat.x + Math.sin(azRad) * 240, bat.y + 6, bat.z - Math.cos(azRad) * 240);
      } else {
        desiredPos.set(bat.x - Math.sin(azRad) * 28, bat.y + 13.5, bat.z + Math.cos(azRad) * 28);
        desiredLook.set(bat.x + Math.sin(azRad) * 95, bat.y + 3.0, bat.z - Math.cos(azRad) * 95);
      }
    } else if (viewMode === 'shell' && (opts.followShellId || opts.lastImpactHold)) {
      const sh = snap.shells.find((s) => s.id === opts.followShellId);
      if (sh) {
        desiredPos.set(sh.x - sh.vx * 0.25, sh.y + 18, sh.z - sh.vz * 0.25);
        desiredLook.set(sh.x, sh.y, sh.z);
      } else if (opts.lastImpactHold) {
        const h = opts.lastImpactHold;
        desiredPos.set(h.x, h.y + 48, h.z + 62);
        desiredLook.set(h.x, h.y, h.z);
      }
    } else {
      // Sweeping 2km combined-arms tactical overview
      desiredFov = 48;
      desiredPos.set(0, 560, 790);
      desiredLook.set(0, 0, -40);
    }

    const alpha = (viewMode === 'tank' && (opts.tankViewMode === 'gunner' || opts.tankViewMode === 'commander'))
      ? 1.0
      : Math.min(1, dt * 8.0);
    this._camPos.lerp(desiredPos, alpha);
    this._camLook.lerp(desiredLook, alpha);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
    if (Math.abs(this.camera.fov - desiredFov) > 0.1) {
      this.camera.fov += (desiredFov - this.camera.fov) * Math.min(1, dt * 10);
      this.camera.updateProjectionMatrix();
    }
  }

  render(snap, opts = {}, dt = 0.016) {
    const fogPerspective = opts.fogPerspective || 'all';
    this._syncBatteries(snap, fogPerspective);
    this._syncTanks(snap, fogPerspective);
    this._syncSquads(snap, fogPerspective);
    this._syncBuildingsAndCaps(snap);
    this._syncProjectilesAndFx(snap);

    const bat = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];
    if (opts.aimPin && bat) {
      this.aimRing.visible = true;
      this.aimRing.position.set(opts.aimPin.x, getArtyTerrainHeight(opts.aimPin.x, opts.aimPin.z) + 0.8, opts.aimPin.z);
      const spec = ARTY_AMMO_TYPES[bat.ammoId] || ARTY_AMMO_TYPES.he;
      this.aimRing.scale.setScalar(spec.blastRadius / 14);
    } else {
      this.aimRing.visible = false;
    }

    if (opts.guideOn && bat && bat.alive && !bat.stowed) {
      const spd = getAmmoSpeed(bat.ammoId, bat.charge, 900);
      const arc = sampleBallisticArc(getBatteryMuzzlePos(bat), bat.azimuthDeg, bat.elevationDeg, spd, snap.wind, 14, 0.2, ARTY_AMMO_TYPES[bat.ammoId]?.burstHeight || 0);
      this.arcLine.geometry.setFromPoints(arc.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
      this.arcLine.visible = true;
      this.rangeRing.visible = true;
      this.rangeRing.position.set(bat.x, bat.y + 1.2, bat.z);
    } else {
      this.arcLine.visible = false;
      this.rangeRing.visible = false;
    }

    this._updateCamera(snap, opts, dt);
    this.renderer.render(this.scene, this.camera);

    // Project spotted enemy targets for clickable 3D field markers
    const projectedRequests = [];
    if (opts.showFieldMarkers !== false) {
      for (const r of snap.supportRequests || []) {
        if (r.team !== 'blue') continue;
        const py = getArtyTerrainHeight(r.x, r.z) + 7.5;
        projectedRequests.push({ ...r, screen: this._project(r.x, py, r.z) });
      }
    }

    // 3D flare beacons for active blue support requests
    while (this.markerBeamGroup.children.length > 0) {
      const c = this.markerBeamGroup.children.pop();
      c.geometry.dispose();
    }
    if (opts.showFieldMarkers) {
      for (const r of snap.supportRequests || []) {
        if (r.team !== 'blue') continue;
        const gy = getArtyTerrainHeight(r.x, r.z);
        const col = r.targetKind === 'tank' ? 0xffaa44 : (r.targetKind === 'battery' ? 0xff5a5a : 0x7dffb2);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.6, 1.4, 38, 6),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.36, depthWrite: false }),
        );
        beam.position.set(r.x, gy + 19, r.z);
        this.markerBeamGroup.add(beam);
      }
    }

    const projectedTanks = (snap.tanks || []).filter((t) => t.alive && (fogPerspective === 'all' || t.team === fogPerspective || isSpottedForArtillery(snap, fogPerspective, t.pos.x, t.pos.z) || isVisibleToTeam(snap, fogPerspective, t.pos.x, t.pos.z))).map((t) => ({
      id: t.id, team: t.team, name: t.name, hp: t.hp, maxHp: t.maxHp,
      screen: this._project(t.pos.x, t.pos.y + 5.2, t.pos.z),
    }));

    const projectedSquads = (snap.squads || []).filter((s) => s.aliveCount > 0 && (fogPerspective === 'all' || s.team === fogPerspective || isVisibleToTeam(snap, fogPerspective, s.x, s.z))).map((s) => ({
      id: s.id, team: s.team, name: s.name, aliveCount: s.aliveCount, formation: s.formation, state: s.state,
      screen: this._project(s.x, getArtyTerrainHeight(s.x, s.z) + 4.5, s.z),
    }));

    const lastImpactScreen = opts.lastPlayerImpact
      ? this._project(opts.lastPlayerImpact.x, getArtyTerrainHeight(opts.lastPlayerImpact.x, opts.lastPlayerImpact.z) + 4, opts.lastPlayerImpact.z)
      : null;

    // Authentic TankHud projections for the player tank (blue_t1)
    const pTank = (snap.tanks || []).find((t) => t.id === 'blue_t1') || null;
    let aimScreen = null;
    let targetScreen = null;
    let yawLag = 0;
    const projectedEnemies = [];
    const projectedById = new Map();
    const projectedCaps = [];
    if (pTank) {
      const pSpec = getTankSpec(pTank.tankType);
      const gunY = pTank.pos.y + pSpec.size.h + pSpec.size.turretH * 0.48;
      const gdir = getGunDir(pTank.turretYaw, pTank.gunPitch);
      aimScreen = this._project(pTank.pos.x + gdir.x * 220, gunY + gdir.y * 220, pTank.pos.z + gdir.z * 220);

      const dYaw = typeof opts.desiredAimYaw === 'number' ? opts.desiredAimYaw : pTank.turretYaw;
      const dPitch = typeof opts.desiredAimPitch === 'number' ? opts.desiredAimPitch : pTank.gunPitch;
      const tdir = getGunDir(dYaw, dPitch);
      targetScreen = this._project(pTank.pos.x + tdir.x * 220, gunY + tdir.y * 220, pTank.pos.z + tdir.z * 220);
      yawLag = wrapAngle(dYaw - pTank.turretYaw);

      for (const t of snap.tanks || []) {
        if (!t.alive || t.id === pTank.id) continue;
        const sc = this._project(t.pos.x, t.pos.y + 2.8, t.pos.z);
        projectedById.set(t.id, sc);
        if (!sc.inFront) continue;
        const dist = Math.round(Math.hypot(t.pos.x - pTank.pos.x, t.pos.z - pTank.pos.z));
        projectedEnemies.push({
          tank: { ...t, pos: [t.pos.x, t.pos.y, t.pos.z] },
          screen: sc,
          isAlly: t.team === pTank.team,
          dist,
        });
      }
      for (const cz of snap.capZones || []) {
        const cy = getArtyTerrainHeight(cz.x, cz.z) + 12;
        const sc = this._project(cz.x, cy, cz.z);
        if (!sc.inFront) continue;
        const dist = Math.round(Math.hypot(cz.x - pTank.pos.x, cz.z - pTank.pos.z));
        projectedCaps.push({
          id: cz.id,
          owner: cz.owner,
          progress: Math.round((cz.progress || 0) * 100),
          contested: false,
          dist,
          screen: sc,
        });
      }
    }

    return {
      projectedRequests,
      projectedTanks,
      projectedSquads,
      lastImpactScreen,
      aimScreen,
      targetScreen,
      yawLag,
      projectedEnemies,
      projectedById,
      projectedCaps,
    };
  }
}

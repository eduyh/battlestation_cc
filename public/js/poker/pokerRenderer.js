// Three.js WW2 Bunker Poker Table Renderer for BATTLE STATION : POKER (max 10 soldiers)
// Reuses real WW2 soldier rigs from ../army/armyMesh.js seated on ammo crates around an oval green-baize table.
import * as THREE from 'three';
import {
  POKER_MAX_SEATS,
  POKER_RANK_LABEL,
  POKER_SUIT_SYMBOL,
  parseCard,
} from '../../games/poker/PokerEngine.js';
import { createSoldierMesh } from '../army/armyMesh.js';

const TABLE_RX = 2.65;
const TABLE_RZ = 1.62;
const TABLE_TOP_Y = 0.78;
const SEAT_RX = 3.25;
const SEAT_RZ = 2.15;

function makeFeltTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(256, 160, 20, 256, 160, 280);
  grad.addColorStop(0, '#2a6c48');
  grad.addColorStop(0.7, '#1d5235');
  grad.addColorStop(1, '#123622');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 320);

  // Subtle woven baize grain
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 1600; i++) {
    ctx.fillRect((i * 73) % 512, (i * 197) % 320, 2, 1);
  }

  // Painted oval betting line
  ctx.strokeStyle = 'rgba(242, 222, 152, 0.34)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(256, 160, 196, 108, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Stenciled bunker emblem in center
  ctx.fillStyle = 'rgba(242, 222, 152, 0.14)';
  ctx.font = '900 22px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BATTLE STATION', 256, 114);
  ctx.font = '700 13px monospace';
  ctx.fillText('OFFICERS & ENLISTED MESS • HOLD\'EM', 256, 208);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCardBackTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 176;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f1e6c9';
  ctx.fillRect(0, 0, 128, 176);
  ctx.fillStyle = '#3b4a33';
  ctx.fillRect(8, 8, 112, 160);
  ctx.strokeStyle = '#d6b46c';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, 100, 148);
  ctx.fillStyle = '#d6b46c';
  ctx.beginPath();
  ctx.moveTo(64, 52);
  ctx.lineTo(74, 82);
  ctx.lineTo(104, 82);
  ctx.lineTo(80, 100);
  ctx.lineTo(88, 130);
  ctx.lineTo(64, 112);
  ctx.lineTo(40, 130);
  ctx.lineTo(48, 100);
  ctx.lineTo(24, 82);
  ctx.lineTo(54, 82);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCardFaceTexture(code) {
  const card = parseCard(code);
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 176;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f7efdc';
  ctx.fillRect(0, 0, 128, 176);
  ctx.strokeStyle = '#b4a585';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 124, 172);
  if (card) {
    const red = card.suit === 'h' || card.suit === 'd';
    const col = red ? '#b72822' : '#1f2326';
    const rTxt = POKER_RANK_LABEL[card.rank];
    const sTxt = POKER_SUIT_SYMBOL[card.suit];
    ctx.fillStyle = col;
    ctx.font = '900 32px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(rTxt, 12, 10);
    ctx.font = '700 26px serif';
    ctx.fillText(sTxt, 14, 42);
    ctx.font = '700 68px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sTxt, 64, 96);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PokerRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this._disposed = false;
    this._ownedGeos = [];
    this._ownedMats = [];
    this._ownedTexs = [];

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16120e);
    this.scene.fog = new THREE.FogExp2(0x1a140f, 0.068);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 40);
    this._camPos = new THREE.Vector3(0, 4.6, 5.4);
    this._camLook = new THREE.Vector3(0, 0.9, 0);
    this._tmpVec = new THREE.Vector3();
    this._tmpDealerGoal = new THREE.Vector3();
    this._goalPos = new THREE.Vector3();
    this._goalLook = new THREE.Vector3();

    // Warm WW2 bunker lamp lighting
    const hemi = new THREE.HemisphereLight(0xffdfb0, 0x261d14, 0.55);
    this.scene.add(hemi);

    const lampSpot = new THREE.SpotLight(0xffdf9e, 38, 18, Math.PI * 0.42, 0.55, 1.4);
    lampSpot.position.set(0, 3.6, 0);
    lampSpot.target.position.set(0, 0.5, 0);
    this.scene.add(lampSpot, lampSpot.target);

    const fillWarm = new THREE.PointLight(0xffba6e, 8, 14);
    fillWarm.position.set(0, 2.2, 2.5);
    this.scene.add(fillWarm);

    this._buildRoom();
    this._buildTable();

    this._cardBackTex = this._ownTex(makeCardBackTexture());
    this._cardTexCache = new Map();
    this._cardGeo = this._ownGeo(new THREE.PlaneGeometry(0.28, 0.39));
    this._cardBackMat = this._ownMat(new THREE.MeshStandardMaterial({ map: this._cardBackTex, roughness: 0.72, side: THREE.DoubleSide }));

    // Shared chip & ring geometries/materials (zero per-frame GPU allocations)
    this._chipGeo = this._ownGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.026, 14));
    this._chipMatGold = this._ownMat(new THREE.MeshStandardMaterial({ color: 0xe8b948, roughness: 0.45, metalness: 0.15 }));
    this._chipMatBlue = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x3b86d6, roughness: 0.45, metalness: 0.15 }));
    this._chipMatRed = this._ownMat(new THREE.MeshStandardMaterial({ color: 0xc9493e, roughness: 0.45, metalness: 0.15 }));
    this._ringGeo = this._ownGeo(new THREE.RingGeometry(0.42, 0.50, 24));
    this._ringGeo.rotateX(-Math.PI / 2);

    // Shared articulated arm & hand geometries/materials (attached when building soldier rigs)
    const armR = 0.054;
    this._armUpperGeo = this._ownGeo(new THREE.CylinderGeometry(armR * 1.08, armR * 0.90, 0.26, 8));
    this._armUpperGeo.translate(0, -0.13, 0);
    this._armElbowGeo = this._ownGeo(new THREE.SphereGeometry(armR * 0.90, 8, 6));
    this._armForeGeo = this._ownGeo(new THREE.CylinderGeometry(armR * 0.88, armR * 0.72, 0.24, 8));
    this._armForeGeo.translate(0, -0.12, 0);
    this._armCuffGeo = this._ownGeo(new THREE.CylinderGeometry(armR * 0.78, armR * 0.78, 0.034, 8));
    this._handPalmGeo = this._ownGeo(new THREE.SphereGeometry(0.044, 8, 6));
    this._handFingersGeo = this._ownGeo(new THREE.BoxGeometry(0.050, 0.046, 0.024));
    this._handThumbGeo = this._ownGeo(new THREE.CylinderGeometry(0.013, 0.011, 0.048, 6));

    this._armMats = {
      blue: {
        uniform: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x6e6a46, roughness: 0.86, metalness: 0.03 })),
        uniformAlt: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x586240, roughness: 0.86, metalness: 0.03 })),
        skin: this._ownMat(new THREE.MeshStandardMaterial({ color: 0xddb593, roughness: 0.78, metalness: 0.0 })),
      },
      red: {
        uniform: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x4f5a55, roughness: 0.86, metalness: 0.03 })),
        uniformAlt: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x434d49, roughness: 0.86, metalness: 0.03 })),
        skin: this._ownMat(new THREE.MeshStandardMaterial({ color: 0xd9b18f, roughness: 0.78, metalness: 0.0 })),
      },
    };

    this._seatPos = [];
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      // Seat 0 sits front-center (+Z), advancing clockwise around the oval
      const theta = Math.PI * 0.5 + (i / POKER_MAX_SEATS) * Math.PI * 2;
      this._seatPos.push({
        theta,
        x: Math.cos(theta) * SEAT_RX,
        z: Math.sin(theta) * SEAT_RZ,
        tx: Math.cos(theta) * (TABLE_RX - 0.55),
        tz: Math.sin(theta) * (TABLE_RZ - 0.40),
        bx: Math.cos(theta) * (TABLE_RX - 1.05),
        bz: Math.sin(theta) * (TABLE_RZ - 0.72),
      });
    }

    // Wooden ammo-crate stools for all 10 seats
    const crateGeo = this._ownGeo(new THREE.BoxGeometry(0.56, 0.44, 0.44));
    const crateMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x4b422d, roughness: 0.92 }));
    this._stools = this._seatPos.map((sp) => {
      const m = new THREE.Mesh(crateGeo, crateMat);
      m.position.set(sp.x, 0.22, sp.z);
      m.lookAt(0, 0.22, 0);
      this.scene.add(m);
      return m;
    });

    // Dealer brass button puck
    this.dealerBtn = new THREE.Mesh(
      this._ownGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.032, 18)),
      this._ownMat(new THREE.MeshStandardMaterial({ color: 0xefc96c, roughness: 0.35, metalness: 0.7 })),
    );
    this.dealerBtn.position.set(0, TABLE_TOP_Y + 0.02, 0.95);
    this.scene.add(this.dealerBtn);

    // Center deck shoe
    this.deckShoe = new THREE.Mesh(
      this._ownGeo(new THREE.BoxGeometry(0.30, 0.11, 0.40)),
      this._cardBackMat,
    );
    this.deckShoe.position.set(-0.98, TABLE_TOP_Y + 0.06, -0.45);
    this.deckShoe.rotation.y = 0.2;
    this.scene.add(this.deckShoe);

    this.soldierRigs = new Map(); // seat -> { key, rig }
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

    // Pre-allocated dynamic pools (reused every frame without creating/destroying GPU buffers)
    this._boardCardMeshes = [];
    for (let cIdx = 0; cIdx < 5; cIdx++) {
      const m = new THREE.Mesh(this._cardGeo, this._cardBackMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((cIdx - 2) * 0.36, TABLE_TOP_Y + 0.052, 0.0);
      m.visible = false;
      this.fxGroup.add(m);
      this._boardCardMeshes.push(m);
    }

    this._potStack = this._makePooledChipStack(8, this._chipMatGold);
    this._potStack.position.set(0.0, TABLE_TOP_Y + 0.04, 0.44);

    this._seatRingMeshes = [];
    this._seatChipStacks = [];
    this._seatBetStacks = [];
    this._holeCardMeshes = [];
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      const sp = this._seatPos[i];

      const ringMat = this._ownMat(new THREE.MeshBasicMaterial({
        color: 0x5eb0ff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      }));
      const ring = new THREE.Mesh(this._ringGeo, ringMat);
      ring.position.set(sp.x, 0.03, sp.z);
      ring.visible = false;
      this.fxGroup.add(ring);
      this._seatRingMeshes.push(ring);

      const chipStack = this._makePooledChipStack(8, this._chipMatBlue);
      chipStack.position.set(sp.tx + Math.sin(sp.theta) * 0.16, TABLE_TOP_Y + 0.04, sp.tz - Math.cos(sp.theta) * 0.16);
      this._seatChipStacks.push(chipStack);

      const betStack = this._makePooledChipStack(8, this._chipMatGold);
      betStack.position.set(sp.bx, TABLE_TOP_Y + 0.04, sp.bz);
      this._seatBetStacks.push(betStack);

      const holes = [];
      for (let h = 0; h < 2; h++) {
        const cardMesh = new THREE.Mesh(this._cardGeo, this._cardBackMat);
        cardMesh.rotation.x = -Math.PI / 2;
        cardMesh.rotation.z = -(sp.theta - Math.PI / 2) + (h === 0 ? 0.12 : -0.12);
        const off = (h === 0 ? -0.11 : 0.11);
        cardMesh.position.set(
          sp.tx + Math.sin(sp.theta) * off,
          TABLE_TOP_Y + 0.05 + h * 0.004,
          sp.tz - Math.cos(sp.theta) * off,
        );
        cardMesh.visible = false;
        this.fxGroup.add(cardMesh);
        holes.push(cardMesh);
      }
      this._holeCardMeshes.push(holes);
    }

    this._elapsed = 0;
  }

  _ownGeo(g) {
    this._ownedGeos.push(g);
    return g;
  }

  _ownMat(m) {
    this._ownedMats.push(m);
    return m;
  }

  _ownTex(t) {
    this._ownedTexs.push(t);
    return t;
  }

  _makePooledChipStack(maxChips = 8, defaultMat = this._chipMatGold) {
    const g = new THREE.Group();
    for (let i = 0; i < maxChips; i++) {
      const chip = new THREE.Mesh(this._chipGeo, defaultMat);
      chip.position.set((i % 2 === 0 ? 0.008 : -0.006), i * 0.027 + 0.014, 0);
      chip.visible = false;
      g.add(chip);
    }
    g.visible = false;
    this.fxGroup.add(g);
    return g;
  }

  _setChipStack(stackGroup, amount, mat) {
    if (!amount || amount <= 0) {
      stackGroup.visible = false;
      return;
    }
    stackGroup.visible = true;
    const count = Math.max(1, Math.min(stackGroup.children.length, Math.ceil(amount / 120)));
    for (let i = 0; i < stackGroup.children.length; i++) {
      const chip = stackGroup.children[i];
      const vis = i < count;
      chip.visible = vis;
      if (vis && chip.material !== mat) chip.material = mat;
    }
  }

  _buildRoom() {
    const floorMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x2c241c, roughness: 0.96 }));
    const floor = new THREE.Mesh(this._ownGeo(new THREE.PlaneGeometry(20, 20)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const wallMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x3b3328, roughness: 0.95 }));
    const walls = [
      [0, 2.5, -5.8, 16, 5.2, 0.3],
      [0, 2.5, 5.8, 16, 5.2, 0.3],
      [-7.2, 2.5, 0, 0.3, 5.2, 12],
      [7.2, 2.5, 0, 0.3, 5.2, 12],
    ];
    for (const [x, y, z, w, h, d] of walls) {
      const m = new THREE.Mesh(this._ownGeo(new THREE.BoxGeometry(w, h, d)), wallMat);
      m.position.set(x, y, z);
      this.scene.add(m);
    }

    // Timber ceiling beams
    const beamMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x2a1f16, roughness: 0.92 }));
    const beamGeo = this._ownGeo(new THREE.BoxGeometry(14.6, 0.28, 0.32));
    for (const bz of [-3.6, -1.2, 1.2, 3.6]) {
      const b = new THREE.Mesh(beamGeo, beamMat);
      b.position.set(0, 4.4, bz);
      this.scene.add(b);
    }

    // Hanging enamel lamp shade
    const cord = new THREE.Mesh(
      this._ownGeo(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6)),
      this._ownMat(new THREE.MeshBasicMaterial({ color: 0x111111 })),
    );
    cord.position.set(0, 3.7, 0);
    const shade = new THREE.Mesh(
      this._ownGeo(new THREE.ConeGeometry(0.55, 0.30, 16, 1, true)),
      this._ownMat(new THREE.MeshStandardMaterial({ color: 0x2f5a3f, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide })),
    );
    shade.position.set(0, 2.95, 0);
    const bulb = new THREE.Mesh(
      this._ownGeo(new THREE.SphereGeometry(0.09, 10, 8)),
      this._ownMat(new THREE.MeshBasicMaterial({ color: 0xfff0c0 })),
    );
    bulb.position.set(0, 2.86, 0);
    this.scene.add(cord, shade, bulb);
  }

  _buildTable() {
    const railMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x4c2d19, roughness: 0.52, metalness: 0.12 }));
    const rail = new THREE.Mesh(this._ownGeo(new THREE.CylinderGeometry(1, 1, 0.16, 40)), railMat);
    rail.scale.set(TABLE_RX, 1, TABLE_RZ);
    rail.position.y = TABLE_TOP_Y - 0.05;
    this.scene.add(rail);

    const feltTex = this._ownTex(makeFeltTexture());
    const feltGeo = this._ownGeo(new THREE.CylinderGeometry(1, 1, 0.06, 40));
    const felt = new THREE.Mesh(
      feltGeo,
      this._ownMat(new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.94, metalness: 0.0 })),
    );
    felt.scale.set(TABLE_RX - 0.18, 1, TABLE_RZ - 0.14);
    felt.position.y = TABLE_TOP_Y + 0.01;
    this.scene.add(felt);

    // Table pedestal legs
    const legMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x352012, roughness: 0.85 }));
    const legGeo = this._ownGeo(new THREE.CylinderGeometry(0.18, 0.28, TABLE_TOP_Y - 0.1, 10));
    for (const lx of [-1.2, 1.2]) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(lx, (TABLE_TOP_Y - 0.1) * 0.5, 0);
      this.scene.add(leg);
    }
  }

  _attachPokerArms(rig, team) {
    const spec = rig.spec;
    const pal = team === 'red' ? this._armMats.red : this._armMats.blue;
    const buildArm = (sx) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * spec.shoulderX * 0.96, spec.torsoH - 0.055, -0.01);

      const upper = new THREE.Mesh(this._armUpperGeo, pal.uniform);
      const elbowBall = new THREE.Mesh(this._armElbowGeo, pal.uniform);
      elbowBall.position.set(0, -0.26, 0);
      shoulder.add(upper, elbowBall);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.26, 0);
      const fore = new THREE.Mesh(this._armForeGeo, pal.uniform);
      const cuff = new THREE.Mesh(this._armCuffGeo, pal.uniformAlt);
      cuff.position.set(0, -0.225, 0);

      const hand = new THREE.Group();
      hand.position.set(0, -0.26, 0);
      const palm = new THREE.Mesh(this._handPalmGeo, pal.skin);
      palm.scale.set(0.88, 1.12, 0.62);
      const fingers = new THREE.Mesh(this._handFingersGeo, pal.skin);
      fingers.position.set(0, -0.034, -0.004);
      const thumb = new THREE.Mesh(this._handThumbGeo, pal.skin);
      thumb.position.set(-sx * 0.030, -0.008, -0.018);
      thumb.rotation.z = sx * 0.55;
      thumb.rotation.x = 0.35;
      hand.add(palm, fingers, thumb);

      elbow.add(fore, cuff, hand);
      shoulder.add(elbow);
      rig.upperPivot.add(shoulder);
      return { shoulder, elbow, hand };
    };
    const arms = { leftArm: buildArm(-1), rightArm: buildArm(1) };
    rig.pokerArms = arms;
    return arms;
  }

  _getCardMat(code) {
    if (!code) return this._cardBackMat;
    if (!this._cardTexCache.has(code)) {
      const tex = makeCardFaceTexture(code);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65, side: THREE.DoubleSide });
      this._cardTexCache.set(code, mat);
    }
    return this._cardTexCache.get(code);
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
    if (this._disposed) return;
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  render(state, { viewMode = 'seat', yourSeat = 0, spectatorRevealHands = false } = {}, dt = 1 / 60) {
    if (this._disposed) return { projectedSeats: [] };
    this._elapsed += dt;
    const t = this._elapsed;

    // 1. Update seated WW2 soldier rigs
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      const s = state?.seats?.[i];
      const existing = this.soldierRigs.get(i);
      if (!s || !s.occupied) {
        if (existing) {
          this.scene.remove(existing.rig.root);
          this.soldierRigs.delete(i);
        }
        continue;
      }

      const key = `${s.team}:${s.classId}`;
      let entry = existing;
      if (!entry || entry.key !== key) {
        if (entry) this.scene.remove(entry.rig.root);
        const rig = createSoldierMesh(s.team, s.classId, 'painted');
        if (rig.weaponGroup) rig.weaponGroup.visible = false;
        this._attachPokerArms(rig, s.team);
        rig.root.scale.setScalar(1.02);
        this.scene.add(rig.root);
        entry = { key, rig };
        this.soldierRigs.set(i, entry);
      }

      const sp = this._seatPos[i];
      const rig = entry.rig;
      rig.root.position.set(sp.x, 0.0, sp.z);
      rig.root.lookAt(0, 0, 0);
      rig.root.rotateY(Math.PI); // ARMY mesh faces -Z

      // Seated pose on ammo crate
      rig.bodyPivot.position.y = -0.34;
      rig.leftLeg.rotation.x = 1.42;
      rig.rightLeg.rotation.x = 1.42;
      rig.leftKnee.rotation.x = -1.42;
      rig.rightKnee.rotation.x = -1.42;

      const isActing = state.actingSeat === i;
      const isWinner = state.winners?.some((w) => w.seat === i);
      const bob = isWinner ? Math.abs(Math.sin(t * 7.0)) * 0.07 : Math.sin(t * 1.4 + i) * 0.012;
      rig.upperPivot.position.y = rig.spec.waistY + bob;

      if (s.folded) {
        rig.upperPivot.rotation.x = 0.14;
        rig.headPivot.rotation.y = Math.sin(i + 1) * 0.25;
      } else if (isActing) {
        rig.upperPivot.rotation.x = -0.18 + Math.sin(t * 3.0) * 0.03;
        rig.headPivot.rotation.y = 0;
      } else {
        rig.upperPivot.rotation.x = -0.05;
        // Turn head subtly toward active player or center
        const lookSeat = state.actingSeat >= 0 ? state.actingSeat : -1;
        if (lookSeat >= 0 && lookSeat !== i) {
          const lsp = this._seatPos[lookSeat];
          const toAct = Math.atan2(-(lsp.x - sp.x), -(lsp.z - sp.z)) - rig.root.rotation.y;
          const clamped = Math.max(-0.55, Math.min(0.55, Math.atan2(Math.sin(toAct), Math.cos(toAct))));
          rig.headPivot.rotation.y += (clamped - rig.headPivot.rotation.y) * Math.min(1, dt * 4);
        } else {
          rig.headPivot.rotation.y *= 0.92;
        }
      }

      // Animate seated soldier arms & hands (positive rotation.x swings forward toward table)
      if (rig.pokerArms) {
        const { leftArm, rightArm } = rig.pokerArms;
        if (isWinner) {
          const wave = Math.sin(t * 8 + i) * 0.22;
          leftArm.shoulder.rotation.set(2.25 + wave, 0, -0.34);
          leftArm.elbow.rotation.set(0.42, 0, 0.10);
          rightArm.shoulder.rotation.set(2.25 - wave, 0, 0.34);
          rightArm.elbow.rotation.set(0.42, 0, -0.10);
        } else if (s.folded || s.busted) {
          leftArm.shoulder.rotation.set(0.22, 0, 0.06);
          leftArm.elbow.rotation.set(0.68, 0, 0.26);
          rightArm.shoulder.rotation.set(0.22, 0, -0.06);
          rightArm.elbow.rotation.set(0.68, 0, -0.26);
        } else if (isActing) {
          const tap = Math.sin(t * 4.5);
          leftArm.shoulder.rotation.set(0.62, 0, 0.10);
          leftArm.elbow.rotation.set(1.18, 0, 0.34);
          rightArm.shoulder.rotation.set(0.56 + tap * 0.05, 0, -0.08);
          rightArm.elbow.rotation.set(1.02 + tap * 0.08, 0, -0.24);
        } else {
          const sway = Math.sin(t * 1.4 + i) * 0.03;
          leftArm.shoulder.rotation.set(0.48 + sway, 0, 0.08);
          leftArm.elbow.rotation.set(1.06 - sway * 0.5, 0, 0.26);
          rightArm.shoulder.rotation.set(0.46 - sway, 0, -0.08);
          rightArm.elbow.rotation.set(1.04 + sway * 0.5, 0, -0.26);
        }
      }
    }

    // 2. Pooled dynamic cards, chips, turn halos (zero GPU allocations per frame)
    const projectedSeats = [];
    if (state) {
      // Dealer button slides smoothly
      if (state.dealerSeat >= 0) {
        const dsp = this._seatPos[state.dealerSeat];
        this.dealerBtn.visible = true;
        this._tmpDealerGoal.set(dsp.bx * 0.92, TABLE_TOP_Y + 0.04, dsp.bz * 0.92);
        this.dealerBtn.position.lerp(this._tmpDealerGoal, Math.min(1, dt * 8));
      } else {
        this.dealerBtn.visible = false;
      }

      // Community cards (5 centered slots on felt)
      for (let cIdx = 0; cIdx < 5; cIdx++) {
        const code = state.communityCards?.[cIdx];
        const m = this._boardCardMeshes[cIdx];
        if (!code) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        const mat = this._getCardMat(code);
        if (m.material !== mat) m.material = mat;
      }

      // Center pot chip stack
      this._setChipStack(this._potStack, state.pot, this._chipMatGold);

      // Per-seat hole cards, bet stacks & status rings
      for (let i = 0; i < POKER_MAX_SEATS; i++) {
        const s = state.seats?.[i];
        const ring = this._seatRingMeshes[i];
        const chipStack = this._seatChipStacks[i];
        const betStack = this._seatBetStacks[i];
        const holes = this._holeCardMeshes[i];

        if (!s || !s.occupied) {
          ring.visible = false;
          chipStack.visible = false;
          betStack.visible = false;
          holes[0].visible = false;
          holes[1].visible = false;
          continue;
        }

        const sp = this._seatPos[i];
        const isActing = state.actingSeat === i;
        const isWinner = state.winners?.some((w) => w.seat === i);
        const isYou = i === yourSeat;

        // Subtle ring on table edge / floor
        if (isActing || isWinner || isYou) {
          const rCol = isWinner ? 0x52ffa8 : (isActing ? 0xffd166 : 0x5eb0ff);
          ring.visible = true;
          ring.material.color.setHex(rCol);
          ring.material.opacity = isActing ? (0.55 + Math.sin(t * 6) * 0.3) : 0.65;
        } else {
          ring.visible = false;
        }

        // Seat chip stack
        this._setChipStack(chipStack, s.chips, s.team === 'blue' ? this._chipMatBlue : this._chipMatRed);

        // Seat current street bet stack
        this._setChipStack(betStack, s.bet, this._chipMatGold);

        // Seat 2 hole cards on felt (face-down during play unless showdown or spectator reveal ON!)
        if (s.holeCards?.length >= 2 && !s.folded) {
          const revealOnTable = (state.phase === 'showdown' && Boolean(state.showdownRevealed) && !s.folded)
            || (Boolean(spectatorRevealHands) && Boolean(s.holeCards[0]));
          for (let h = 0; h < 2; h++) {
            const cardMat = revealOnTable ? this._getCardMat(s.holeCards[h]) : this._cardBackMat;
            const cardMesh = holes[h];
            cardMesh.visible = true;
            if (cardMesh.material !== cardMat) cardMesh.material = cardMat;
          }
        } else {
          holes[0].visible = false;
          holes[1].visible = false;
        }

        projectedSeats.push({
          seat: i,
          screen: this._project(sp.x, 1.56, sp.z),
        });
      }
    } else {
      this.dealerBtn.visible = false;
      this._potStack.visible = false;
      for (let cIdx = 0; cIdx < 5; cIdx++) this._boardCardMeshes[cIdx].visible = false;
      for (let i = 0; i < POKER_MAX_SEATS; i++) {
        this._seatRingMeshes[i].visible = false;
        this._seatChipStacks[i].visible = false;
        this._seatBetStacks[i].visible = false;
        this._holeCardMeshes[i][0].visible = false;
        this._holeCardMeshes[i][1].visible = false;
      }
    }

    // 3. Camera positioning
    if (viewMode === 'seat' && yourSeat >= 0) {
      const sp = this._seatPos[yourSeat];
      const out = 1.48;
      this._goalPos.set(sp.x * out, 2.25, sp.z * out);
      this._goalLook.set(0, TABLE_TOP_Y + 0.18, 0);
    } else {
      this._goalPos.set(Math.sin(t * 0.08) * 1.4, 4.9, 5.2);
      this._goalLook.set(0, 0.72, 0);
    }
    this._camPos.lerp(this._goalPos, Math.min(1, dt * 4.5));
    this._camLook.lerp(this._goalLook, Math.min(1, dt * 5.0));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);

    this.renderer.render(this.scene, this.camera);
    return { projectedSeats };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    for (const entry of this.soldierRigs.values()) {
      this.scene.remove(entry.rig.root);
    }
    this.soldierRigs.clear();

    for (const mat of this._cardTexCache.values()) {
      mat.map?.dispose?.();
      mat.dispose?.();
    }
    this._cardTexCache.clear();

    for (const tex of this._ownedTexs) tex.dispose?.();
    for (const geo of this._ownedGeos) geo.dispose?.();
    for (const mat of this._ownedMats) mat.dispose?.();
    this._ownedTexs = [];
    this._ownedGeos = [];
    this._ownedMats = [];

    this.renderer.renderLists?.dispose?.();
    this.renderer.dispose?.();
    this.renderer.forceContextLoss?.();
  }
}

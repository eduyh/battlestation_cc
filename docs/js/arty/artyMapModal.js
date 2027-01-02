// Interactive 2.0km 2D Tactical Map (作戦地図) for BATTLE STATION : ARTY
// Displays tanks, destructible buildings, cap zones A/B/C, 5-man spotter squads + sight rings,
// dotted squad order lines, and enemies ONLY when spotted by friendly spotter infantry!
import {
  ARTY_AMMO_TYPES,
  ARTY_BUILDINGS,
  ARTY_COL_LABELS,
  ARTY_FORMATION_SPECS,
  ARTY_GRID_COLS,
  ARTY_GRID_ROWS,
  ARTY_MAP_HALF,
  ARTY_MAX_GUN_RANGE,
  getArtyTerrainHeight,
  isSpottedForArtillery,
  worldToGrid,
} from '../../games/arty/ArtyWorld.js';

export class ArtyMapModal {
  constructor(canvas, { onAimPoint, onSquadOrder, onReadOnlyNotice } = {}) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext('2d') || null;
    this.onAimPoint = onAimPoint || (() => {});
    this.onSquadOrder = onSquadOrder || (() => {});
    this.onReadOnlyNotice = onReadOnlyNotice || (() => {});
    this.readOnlyAim = false;
    this.mode = 'aim'; // 'aim' | 'squad'
    this.size = 520;
    this.pad = 24;
    this._baseCanvas = null;
    this._latestSnap = null;

    if (this.canvas) {
      this._buildTerrainCache();
      this._bindPointer();
    }
  }

  setMode(mode) {
    this.mode = mode === 'squad' ? 'squad' : 'aim';
  }

  setReadOnlyAim(flag) {
    this.readOnlyAim = Boolean(flag);
  }

  _buildTerrainCache() {
    const res = 200;
    const off = document.createElement('canvas');
    off.width = res;
    off.height = res;
    const octx = off.getContext('2d');
    const img = octx.createImageData(res, res);
    const data = img.data;
    for (let py = 0; py < res; py++) {
      const z = -ARTY_MAP_HALF + (py / (res - 1)) * (ARTY_MAP_HALF * 2);
      for (let px = 0; px < res; px++) {
        const x = -ARTY_MAP_HALF + (px / (res - 1)) * (ARTY_MAP_HALF * 2);
        const h = getArtyTerrainHeight(x, z);
        const road = Math.abs(x) < 12 || Math.abs(z) < 12;
        let r = 52 + h * 1.4;
        let g = 70 + h * 1.25;
        let b = 42 + h * 0.7;
        if (road) { r = 132; g = 116; b = 88; }
        else if (Math.abs(h % 5) < 0.45) { r *= 0.85; g *= 0.85; b *= 0.85; }
        const i = (py * res + px) * 4;
        data[i] = Math.max(0, Math.min(255, Math.round(r)));
        data[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[i + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    this._baseCanvas = off;
  }

  _pointToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const inner = rect.width - this.pad * 2;
    if (inner <= 10) return null;
    const u = Math.max(0, Math.min(1, (lx - this.pad) / inner));
    const v = Math.max(0, Math.min(1, (ly - this.pad) / inner));
    const x = -ARTY_MAP_HALF + u * (ARTY_MAP_HALF * 2);
    const z = -ARTY_MAP_HALF + v * (ARTY_MAP_HALF * 2);
    return { x, z, grid: worldToGrid(x, z) };
  }

  _bindPointer() {
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const pt = this._pointToWorld(e.clientX, e.clientY);
      if (pt) this.onSquadOrder(pt.x, pt.z);
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return;
      const pt = this._pointToWorld(e.clientX, e.clientY);
      if (!pt) return;
      if (this.mode === 'squad') {
        this.onSquadOrder(pt.x, pt.z);
      } else {
        if (this.readOnlyAim) {
          this.onReadOnlyNotice();
          return;
        }
        this.onAimPoint(pt.x, pt.z, pt.grid);
      }
    });
  }

  draw(snap, { aimPin = null, fogPerspective = 'all' } = {}) {
    if (!this.ctx || !snap) return;
    this._latestSnap = snap;
    const ctx = this.ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const cssSize = Math.max(220, Math.round(rect.width || this.size));
    if (this.canvas.width !== Math.round(cssSize * dpr) || this.canvas.height !== Math.round(cssSize * dpr)) {
      this.canvas.width = Math.round(cssSize * dpr);
      this.canvas.height = Math.round(cssSize * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);

    const pad = this.pad;
    const inner = cssSize - pad * 2;
    const toPx = (wx, wz) => ({
      x: pad + ((wx + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * inner,
      y: pad + ((wz + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * inner,
    });
    const mToPx = (m) => (m / (ARTY_MAP_HALF * 2)) * inner;

    ctx.fillStyle = '#0e161d';
    ctx.fillRect(0, 0, cssSize, cssSize);
    if (this._baseCanvas) ctx.drawImage(this._baseCanvas, pad, pad, inner, inner);

    // 10x10 grid lines & labels (A..J, 1..10)
    ctx.strokeStyle = 'rgba(255, 240, 190, 0.24)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= ARTY_GRID_COLS; i++) {
      const p = pad + (i / ARTY_GRID_COLS) * inner;
      ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, pad + inner); ctx.stroke();
    }
    for (let j = 0; j <= ARTY_GRID_ROWS; j++) {
      const p = pad + (j / ARTY_GRID_ROWS) * inner;
      ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(pad + inner, p); ctx.stroke();
    }
    ctx.fillStyle = '#f2deb0';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < ARTY_GRID_COLS; i++) {
      ctx.fillText(ARTY_COL_LABELS[i], pad + ((i + 0.5) / ARTY_GRID_COLS) * inner, pad * 0.5);
    }
    for (let j = 0; j < ARTY_GRID_ROWS; j++) {
      ctx.fillText(String(j + 1), pad * 0.5, pad + ((j + 0.5) / ARTY_GRID_ROWS) * inner);
    }

    // Cap zones A/B/C
    for (const cz of snap.capZones || []) {
      const p = toPx(cz.x, cz.z);
      const r = mToPx(cz.radius);
      const col = cz.owner === 'blue' ? 'rgba(90,175,255,0.28)' : (cz.owner === 'red' ? 'rgba(255,100,90,0.28)' : 'rgba(240,240,240,0.18)');
      const stroke = cz.owner === 'blue' ? '#5eb0ff' : (cz.owner === 'red' ? '#ff6b5c' : '#e6e6e6');
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = stroke; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '900 11px monospace';
      ctx.fillText(cz.id, p.x, p.y);
    }

    // Destructible building footprints
    for (const b of ARTY_BUILDINGS) {
      const st = snap.buildingStates?.[b.id]?.state ?? 0;
      const p = toPx(b.x, b.z);
      const w = Math.max(2, mToPx(b.w));
      const h = Math.max(2, mToPx(b.d));
      ctx.fillStyle = st >= 2 ? 'rgba(70,62,56,0.45)' : (st === 1 ? 'rgba(130,90,68,0.75)' : 'rgba(190,145,112,0.85)');
      ctx.fillRect(p.x - w * 0.5, p.y - h * 0.5, w, h);
    }

    // Smoke clouds
    for (const sc of snap.smokeClouds || []) {
      const p = toPx(sc.x, sc.z);
      ctx.fillStyle = 'rgba(232,240,248,0.45)';
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(4, mToPx(sc.radius)), 0, Math.PI * 2); ctx.fill();
    }

    const canSeeEnemy = (team, x, z) => {
      if (fogPerspective === 'all') return true;
      if (team === fogPerspective) return true;
      return isSpottedForArtillery(snap, fogPerspective, x, z);
    };

    // 5-man spotter infantry sight rings & order lines (Artillery's Eyes!)
    for (const sq of snap.squads || []) {
      if (sq.aliveCount <= 0) continue;
      if (fogPerspective !== 'all' && sq.team !== fogPerspective) continue;
      const p = toPx(sq.x, sq.z);
      const formSpec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;
      ctx.strokeStyle = sq.team === 'blue' ? 'rgba(94,176,255,0.45)' : 'rgba(255,107,92,0.4)';
      ctx.fillStyle = sq.team === 'blue' ? 'rgba(94,176,255,0.08)' : 'rgba(255,107,92,0.07)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, mToPx(formSpec.sight), 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      if (sq.orderTarget) {
        const op = toPx(sq.orderTarget.x, sq.orderTarget.z);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = sq.id === 'sq_blue_1' ? '#7dffb2' : 'rgba(255,255,255,0.45)';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(op.x, op.y); ctx.stroke();
        ctx.restore();
        ctx.fillStyle = sq.id === 'sq_blue_1' ? '#7dffb2' : '#fff';
        ctx.beginPath(); ctx.arc(op.x, op.y, 3.2, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Tanks
    for (const t of snap.tanks || []) {
      if (!t.alive || !canSeeEnemy(t.team, t.pos.x, t.pos.z)) continue;
      const p = toPx(t.pos.x, t.pos.z);
      ctx.fillStyle = t.team === 'blue' ? '#5eb0ff' : '#ff6b5c';
      ctx.strokeStyle = t.id === 'blue_t1' ? '#ffe07d' : '#10161d';
      ctx.lineWidth = t.id === 'blue_t1' ? 2 : 1;
      ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
      ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
    }

    // Spotter Squad dots
    for (const sq of snap.squads || []) {
      if (sq.aliveCount <= 0 || !canSeeEnemy(sq.team, sq.x, sq.z)) continue;
      const p = toPx(sq.x, sq.z);
      const isP = sq.id === 'sq_blue_1';
      ctx.fillStyle = sq.state === 'taking_cover' ? '#ffd166' : (sq.team === 'blue' ? '#7dffb2' : '#ff9480');
      ctx.beginPath(); ctx.arc(p.x, p.y, isP ? 5.5 : 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0c131a'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`${sq.aliveCount}${sq.formation === 'dispersed' ? '散' : '密'}`, p.x, p.y - 10);
    }

    // Batteries + gun range ring + barrel ray
    for (const b of snap.batteries || []) {
      if (!b.alive) continue;
      const visible = b.team === fogPerspective || fogPerspective === 'all' || b.revealTimer > 0 || isSpottedForArtillery(snap, fogPerspective, b.x, b.z);
      if (!visible) continue;
      const p = toPx(b.x, b.z);
      if (b.id === 'blue_1') {
        ctx.strokeStyle = 'rgba(125,255,178,0.28)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, mToPx(ARTY_MAX_GUN_RANGE), 0, Math.PI * 2); ctx.stroke();
        const azRad = (b.azimuthDeg * Math.PI) / 180;
        ctx.strokeStyle = b.slewing ? 'rgba(255,210,102,0.85)' : 'rgba(125,255,178,0.8)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.sin(azRad) * 28, p.y - Math.cos(azRad) * 28);
        ctx.stroke();
      }
      ctx.fillStyle = b.team === 'blue' ? '#2c8eff' : '#ff4d42';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 6.5); ctx.lineTo(p.x + 6, p.y + 5.5); ctx.lineTo(p.x - 6, p.y + 5.5);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = b.revealTimer > 0 ? '#ffd166' : '#ffffff';
      ctx.lineWidth = 1.4; ctx.stroke();
    }

    // Aim pin & blast radius
    if (aimPin) {
      const p = toPx(aimPin.x, aimPin.z);
      const b1 = snap.batteries?.find((b) => b.id === 'blue_1');
      const blastM = ARTY_AMMO_TYPES[b1?.ammoId || 'he']?.blastRadius || 30;
      ctx.strokeStyle = '#ffe07d';
      ctx.fillStyle = 'rgba(255,224,125,0.18)';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(5, mToPx(blastM)), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x - 7, p.y); ctx.lineTo(p.x + 7, p.y); ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x, p.y + 7); ctx.stroke();
    }
  }
}

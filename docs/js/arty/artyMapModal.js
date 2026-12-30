// Large Interactive 2D Tactical Grid Map (作戦地図) for BATTLE STATION : ARTY (10km x 10km 3vs3)
import {
  ARTY_AMMO_TYPES,
  ARTY_COL_LABELS,
  ARTY_GRID_COLS,
  ARTY_GRID_ROWS,
  ARTY_MAP_HALF,
  ARTY_MAX_GUN_RANGE,
  ARTY_MIN_BLUE_ROW,
  ARTY_UNIT_TYPES,
  getAmmoSpeed,
  getArtyTerrainHeight,
  getBatteryMuzzlePos,
  isVisibleToTeam,
  sampleBallisticArc,
  worldToGrid,
} from '../../games/arty/ArtyWorld.js';

export class ArtyMapModal {
  constructor(canvas, { onAimPoint, onMoveStep, onScoutOrder } = {}) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext('2d') || null;
    this.onAimPoint = onAimPoint || (() => {});
    this.onMoveStep = onMoveStep || (() => {});
    this.onScoutOrder = onScoutOrder || (() => {});
    this.mode = 'aim'; // 'aim' | 'move' | 'scout'
    this.size = 480;
    this.pad = 26;
    this._dragging = false;
    this._baseCanvas = null;
    this._latestSnap = null;

    if (this.canvas) {
      this._buildTerrainCache();
      this._bindPointer();
    }
  }

  setMode(mode) {
    if (mode === 'move' || mode === 'scout') this.mode = mode;
    else this.mode = 'aim';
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
        const contour = (Math.floor(h / 16) % 2 === 0) ? 1.0 : 0.92;
        const lineHit = Math.abs(h % 16) < 0.85;
        const roadNS = Math.abs(x) < 120 || Math.abs(x + 2500) < 105 || Math.abs(x - 2500) < 105;
        const roadEW = Math.abs(z) < 110 || Math.abs(z - 2200) < 100 || Math.abs(z + 2200) < 100;

        let r = 56 + h * 0.95;
        let g = 74 + h * 0.82;
        let b = 46 + h * 0.42;
        if (roadNS || roadEW) {
          r = 126; g = 110; b = 82;
        } else if (lineHit) {
          r *= 0.80; g *= 0.80; b *= 0.80;
        } else {
          r *= contour; g *= contour; b *= contour;
        }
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

  _handlePointer(e, isInitialTap) {
    const pt = this._pointToWorld(e.clientX, e.clientY);
    if (!pt) return;
    if (this.mode === 'move') {
      if (!isInitialTap) return;
      const bat = this._latestSnap?.batteries?.find((b) => b.id === 'blue_1');
      if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0 || bat.moveTimer > 0) return;
      const dc = pt.grid.col - bat.col;
      const dr = pt.grid.row - bat.row;
      if (Math.abs(dc) + Math.abs(dr) === 1 && pt.grid.row >= ARTY_MIN_BLUE_ROW) {
        this.onMoveStep(dc, dr);
        this.mode = 'aim';
      } else if (Math.abs(dc) <= 1 && Math.abs(dr) <= 1 && (dc !== 0 || dr !== 0) && pt.grid.row >= ARTY_MIN_BLUE_ROW) {
        if (Math.abs(dc) >= Math.abs(dr)) this.onMoveStep(Math.sign(dc), 0);
        else this.onMoveStep(0, Math.sign(dr));
        this.mode = 'aim';
      }
      return;
    }
    if (this.mode === 'scout') {
      if (!isInitialTap) return;
      this.onScoutOrder(pt.x, pt.z);
      this.mode = 'aim';
      return;
    }
    this.onAimPoint(pt.x, pt.z);
  }

  _bindPointer() {
    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._dragging = true;
      this.canvas.setPointerCapture?.(e.pointerId);
      this._handlePointer(e, true);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging || this.mode !== 'aim') return;
      this._handlePointer(e, false);
    });
    const end = () => { this._dragging = false; };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('pointerleave', end);
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssSize = Math.max(200, Math.floor(Math.min(rect.width || 480, rect.height || 480)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.size = cssSize;
    this.pad = cssSize < 340 ? 20 : 26;
    if (this.canvas.width !== Math.floor(cssSize * dpr) || this.canvas.height !== Math.floor(cssSize * dpr)) {
      this.canvas.width = Math.floor(cssSize * dpr);
      this.canvas.height = Math.floor(cssSize * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _canSee(snap, fogPerspective, team, x, z) {
    if (fogPerspective === 'all') return true;
    if (team === fogPerspective) return true;
    return isVisibleToTeam(snap, fogPerspective, x, z);
  }

  draw(snap, {
    aimPin = null,
    selectedUnitId = null,
    guideOn = false,
    fogPerspective = 'all',
  } = {}) {
    if (!this.canvas || !this.ctx || !snap) return;
    this._latestSnap = snap;
    this.resize();
    const ctx = this.ctx;
    const S = this.size;
    const P = this.pad;
    const inner = S - P * 2;
    const cell = inner / ARTY_GRID_COLS;
    const toPx = (wx, wz) => ({
      x: P + ((wx + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * inner,
      y: P + ((wz + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * inner,
    });
    const toScale = (meters) => (meters / (ARTY_MAP_HALF * 2)) * inner;

    ctx.fillStyle = '#0c131a';
    ctx.fillRect(0, 0, S, S);

    if (this._baseCanvas) {
      ctx.drawImage(this._baseCanvas, P, P, inner, inner);
    }

    // Fog of War overlay when viewing Blue or Red fog perspective
    if (fogPerspective === 'blue' || fogPerspective === 'red') {
      const fogArr = fogPerspective === 'blue' ? snap.fogBlue : snap.fogRed;
      if (fogArr) {
        for (let r = 0; r < ARTY_GRID_ROWS; r++) {
          for (let c = 0; c < ARTY_GRID_COLS; c++) {
            const v = fogArr[r * ARTY_GRID_COLS + c];
            if (v >= 0.99) continue;
            ctx.fillStyle = v >= 0.4 ? 'rgba(8, 14, 20, 0.40)' : 'rgba(8, 14, 20, 0.78)';
            ctx.fillRect(P + c * cell, P + r * cell, cell + 0.5, cell + 0.5);
          }
        }
      }
    }

    // Allowed relocation cells for Blue #1 in 'move' mode
    const player = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];
    if (this.mode === 'move' && player && player.alive && !player.stowed && player.deployTimer <= 0 && player.moveTimer <= 0) {
      for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nc = player.col + dc;
        const nr = player.row + dr;
        if (nc < 0 || nc >= ARTY_GRID_COLS || nr < ARTY_MIN_BLUE_ROW || nr >= ARTY_GRID_ROWS) continue;
        const occupied = snap.batteries.some((b) => b.id !== player.id && ((b.col === nc && b.row === nr) || (b.targetCol === nc && b.targetRow === nr)));
        if (occupied) continue;
        ctx.fillStyle = 'rgba(125, 255, 178, 0.30)';
        ctx.fillRect(P + nc * cell, P + nr * cell, cell, cell);
        ctx.strokeStyle = '#7dffb2';
        ctx.lineWidth = 2;
        ctx.strokeRect(P + nc * cell + 2, P + nr * cell + 2, cell - 4, cell - 4);
      }
    }

    // 10x10 Grid lines
    ctx.strokeStyle = 'rgba(244, 240, 207, 0.28)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= ARTY_GRID_COLS; i++) {
      const gx = P + i * cell;
      ctx.beginPath(); ctx.moveTo(gx, P); ctx.lineTo(gx, P + inner); ctx.stroke();
    }
    for (let r = 0; r <= ARTY_GRID_ROWS; r++) {
      const gy = P + r * cell;
      ctx.beginPath(); ctx.moveTo(P, gy); ctx.lineTo(P + inner, gy); ctx.stroke();
    }

    // Axis labels
    ctx.fillStyle = '#ffe8a8';
    ctx.font = `800 ${S < 340 ? 9.5 : 11}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < ARTY_GRID_COLS; c++) {
      const lx = P + (c + 0.5) * cell;
      ctx.fillText(ARTY_COL_LABELS[c], lx, P * 0.5);
      ctx.fillText(ARTY_COL_LABELS[c], lx, S - P * 0.5);
    }
    for (let r = 0; r < ARTY_GRID_ROWS; r++) {
      const ly = P + (r + 0.5) * cell;
      ctx.fillText(String(r + 1), P * 0.5, ly);
      ctx.fillText(String(r + 1), S - P * 0.5, ly);
    }

    // 5km max gun range ring around Blue #1
    if (player) {
      const pp = toPx(player.x, player.z);
      ctx.save();
      ctx.beginPath();
      ctx.rect(P, P, inner, inner);
      ctx.clip();
      ctx.strokeStyle = 'rgba(125, 255, 178, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, toScale(ARTY_MAX_GUN_RANGE), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Craters
    for (const cr of snap.craters || []) {
      const p = toPx(cr.x, cr.z);
      ctx.fillStyle = 'rgba(24, 18, 12, 0.5)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2.0, toScale(cr.r)), 0, Math.PI * 2);
      ctx.fill();
    }

    // Tactical smoke clouds (LOS-blocking!)
    for (const sc of snap.smokeClouds || []) {
      const p = toPx(sc.x, sc.z);
      const rPx = Math.max(6, toScale(sc.radius));
      const alpha = Math.min(0.72, (sc.timer / 5.0) * 0.65);
      ctx.fillStyle = `rgba(225, 236, 244, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Spotting smoke rings
    for (const sm of snap.spotSmokes || []) {
      const p = toPx(sm.x, sm.z);
      ctx.strokeStyle = 'rgba(255, 245, 200, 0.9)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Fire tracers
    for (const tr of snap.fireTracers || []) {
      const p1 = toPx(tr.x1, tr.z1);
      const p2 = toPx(tr.x2, tr.z2);
      ctx.strokeStyle = tr.team === 'blue' ? 'rgba(130, 210, 255, 0.8)' : 'rgba(255, 160, 100, 0.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }

    // Optional practice guide landing ring for Blue #1
    if (guideOn && player) {
      const ammo = ARTY_AMMO_TYPES[player.ammoId] || ARTY_AMMO_TYPES.he;
      const speed = getAmmoSpeed(player.ammoId, player.charge);
      const arc = sampleBallisticArc(getBatteryMuzzlePos(player), player.azimuthDeg, player.elevationDeg, speed, snap.wind, 24, 0.16, ammo.burstHeight || 0);
      if (arc.impact && !arc.impact.outOfBounds) {
        const ip = toPx(arc.impact.x, arc.impact.z);
        ctx.strokeStyle = ammo.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ip.x, ip.y, Math.max(4, toScale(ammo.blastRadius)), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Ground units (respecting fogPerspective!)
    for (const u of snap.units || []) {
      if (!u.alive) continue;
      if (!this._canSee(snap, fogPerspective, u.team, u.x, u.z)) continue;
      const p = toPx(u.x, u.z);
      const col = u.team === 'blue' ? '#5eb0ff' : '#ff6b5c';
      const spec = ARTY_UNIT_TYPES[u.kind] || ARTY_UNIT_TYPES.infantry;

      if (u.orderTarget && u.team === 'blue') {
        const op = toPx(u.orderTarget.x, u.orderTarget.z);
        ctx.save();
        ctx.strokeStyle = 'rgba(125, 255, 178, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(op.x, op.y); ctx.stroke();
        ctx.restore();
      }

      if (u.id === selectedUnitId) {
        ctx.strokeStyle = '#ffe875';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = col;
      ctx.strokeStyle = '#081014';
      ctx.lineWidth = 1;
      if (u.kind === 'hq') {
        ctx.fillRect(p.x - 8, p.y - 8, 16, 16);
        ctx.strokeRect(p.x - 8, p.y - 8, 16, 16);
        ctx.fillStyle = '#fff';
        ctx.font = '900 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HQ', p.x, p.y + 0.5);
      } else if (u.kind === 'bunker') {
        ctx.fillRect(p.x - 5.5, p.y - 5.5, 11, 11);
        ctx.strokeRect(p.x - 5.5, p.y - 5.5, 11, 11);
      } else if (u.kind === 'tank') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (u.kind === 'scout') {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 5);
        ctx.lineTo(p.x + 5, p.y);
        ctx.lineTo(p.x, p.y + 5);
        ctx.lineTo(p.x - 5, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Tiny HP bar for major units
      if (u.kind === 'hq' || u.kind === 'bunker' || u.kind === 'tank') {
        const bw = u.kind === 'hq' ? 22 : 16;
        const frac = Math.max(0, Math.min(1, u.hp / u.maxHp));
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillRect(p.x - bw * 0.5, p.y + (u.kind === 'hq' ? 10 : 7), bw, 2.5);
        ctx.fillStyle = col;
        ctx.fillRect(p.x - bw * 0.5, p.y + (u.kind === 'hq' ? 10 : 7), bw * frac, 2.5);
      }

      if (u.kind === 'hq' || u.kind === 'bunker') {
        ctx.font = '700 8px sans-serif';
        ctx.fillStyle = '#fff8dc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(spec.short, p.x, p.y - (u.kind === 'hq' ? 10 : 7));
      }
    }

    // Aim pin
    if (aimPin) {
      const p = toPx(aimPin.x, aimPin.z);
      const ammo = ARTY_AMMO_TYPES[player?.ammoId] || ARTY_AMMO_TYPES.he;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(5, toScale(ammo.blastRadius)), 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x - 9, p.y); ctx.lineTo(p.x + 9, p.y);
      ctx.moveTo(p.x, p.y - 9); ctx.lineTo(p.x, p.y + 9);
      ctx.stroke();
    }

    // Active shells
    for (const sh of snap.shells || []) {
      const p = toPx(sh.x, sh.z);
      ctx.fillStyle = sh.team === 'blue' ? (sh.isPlayer ? '#fff6b0' : '#8cd0ff') : '#ff8c75';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pulsing amber artillery support request markers
    const pulse = (Math.sin((snap.elapsed || 0) * 5.2) + 1) * 0.5;
    for (const sr of snap.supportRequests || []) {
      if (fogPerspective !== 'all' && sr.team !== fogPerspective) continue;
      const p = toPx(sr.x, sr.z);
      const r = 10 + pulse * 6;
      ctx.save();
      ctx.strokeStyle = sr.team === 'blue' ? 'rgba(255, 208, 86, 0.92)' : 'rgba(255, 112, 86, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '800 8.5px sans-serif';
      ctx.fillStyle = sr.team === 'blue' ? '#ffe082' : '#ffab91';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('支援要請', p.x, p.y - r - 1);
      ctx.restore();
    }

    // 6 Batteries (3v3)
    for (const bat of snap.batteries) {
      if (!this._canSee(snap, fogPerspective, bat.team, bat.x, bat.z)) continue;
      const p = toPx(bat.x, bat.z);
      if (bat.alive && bat.revealTimer > 0) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 92, 72, ${(0.55 + pulse * 0.4).toFixed(2)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 11 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (!bat.alive) {
        ctx.strokeStyle = 'rgba(165, 175, 185, 0.72)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - 5, p.y - 5); ctx.lineTo(p.x + 5, p.y + 5);
        ctx.moveTo(p.x + 5, p.y - 5); ctx.lineTo(p.x - 5, p.y + 5);
        ctx.stroke();
      } else {
        ctx.fillStyle = bat.team === 'blue' ? '#7dffb2' : '#ff6b5c';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 7);
        ctx.lineTo(p.x + 6.5, p.y + 5.5);
        ctx.lineTo(p.x - 6.5, p.y + 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#081014';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.font = '800 8.5px monospace';
      ctx.fillStyle = !bat.alive ? '#a8b2bc' : (bat.team === 'blue' ? '#a8ffd0' : '#ffb8ac');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(bat.id.replace('blue_', 'B').replace('red_', 'R'), p.x, p.y + 7);
    }

    // Wind compass arrow
    if (snap.wind) {
      const cx = P + 38;
      const cy = P + 38;
      ctx.fillStyle = 'rgba(10, 16, 22, 0.80)';
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 196, 120, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      const wa = Math.atan2(snap.wind.vx, snap.wind.vz);
      const ax = cx + Math.sin(wa) * 16;
      const ay = cy + Math.cos(wa) * 16;
      ctx.strokeStyle = '#ffb86c';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - Math.sin(wa) * 11, cy - Math.cos(wa) * 11);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.fillStyle = '#ffe0a8';
      ctx.beginPath();
      ctx.arc(ax, ay, 3.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '800 8.5px sans-serif';
      ctx.fillStyle = '#ffcf94';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`${Math.hypot(snap.wind.vx, snap.wind.vz).toFixed(1)}m/s`, cx, cy + 26);
    }

    ctx.strokeStyle = 'rgba(255, 224, 130, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(P, P, inner, inner);
  }
}

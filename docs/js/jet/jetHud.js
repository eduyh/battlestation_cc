// Modern Green Fighter HUD with TRUE 6-DoF Velocity Vector (FPM), Waterline Boresight,
// AoA/Stall warning, Blackout/Redout G-Overlay, Mouse Virtual Stick, Off-Screen Edge Chevrons,
// 360° RWR Scope, 20km Heading-Up Air Radar & Kill Feed for BATTLE STATION : JET.
import { JET_TYPES } from '../../games/jet/jetTypes.js';
import { getJetBasis } from '../../games/jet/JetWorld.js';

function fmtClock(sec) {
  const s = Math.max(0, Math.ceil(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class JetHud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1;
    this.height = 1;
    this.resize();
  }

  resize(w = null, h = null) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.width = nw;
    this.height = nh;
    this.canvas.width = Math.floor(nw * dpr);
    this.canvas.height = Math.floor(nh * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw({
    snap,
    rendered,
    focus,
    viewMode = 'tps',
    aiWatch = false,
    mouseStick = null,
    killFeed = [],
    toasts = [],
  }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);
    if (!snap || !focus) return;

    const compact = w < 860 || h < 520;
    const green = 'rgba(82, 255, 136, 0.90)';

    // 1. Real Blackout / Redout G-Overlay (matching WING!)
    const bo = focus.alive ? (focus.blackout || 0) : 0;
    const ro = focus.alive ? (focus.redout || 0) : 0;
    if (bo > 0.05 || ro > 0.05) {
      const a = Math.min(0.75, Math.max(bo, ro) * 0.85);
      const isRed = ro > bo;
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * (0.34 - a * 0.18), w * 0.5, h * 0.5, Math.max(w, h) * 0.62);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, isRed ? `rgba(180,22,18,${a.toFixed(2)})` : `rgba(0,0,0,${a.toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Center Fighter HUD Symbology (Waterline + TRUE Flight Path Marker -o- + AoA + STALL!)
    if (focus.alive) {
      this._drawFighterSymbology(ctx, w, h, focus, rendered, green, compact);
    }

    // 3. Mouse Virtual Flight Stick Ring (when pointer-locked mouse stick active)
    if (mouseStick?.active && !aiWatch && focus.alive) {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = 46;
      ctx.save();
      ctx.strokeStyle = 'rgba(82, 255, 136, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255, 224, 130, 0.82)';
      ctx.beginPath();
      ctx.arc(cx + mouseStick.roll * r, cy + mouseStick.pitch * r, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Projected 3D Target Diamonds / Lock Box / EEGS Pipper / Off-Screen Chevrons
    this._drawTargetMarkers(ctx, w, h, snap, rendered, focus, green);

    // 5. Top-center Scoreboard
    this._drawTopBar(ctx, w, snap, aiWatch, compact);

    // 6. Bottom-left 360° RWR Scope
    this._drawRwrScope(ctx, h, focus, compact);

    // 7. Top-right 20km Heading-Up Air Radar + Kill Feed below it
    const radarBottom = this._drawAirRadar(ctx, w, snap, focus, compact);
    this._drawKillFeed(ctx, w, killFeed, radarBottom + 10, compact);

    // 8. Bottom-right Stores & Countermeasures
    this._drawStores(ctx, w, h, focus, compact);

    // 9. Flashing red missile launch warning
    const inbound = (focus.rwrContacts || []).filter((c) => c.threat === 'missile');
    if (focus.alive && inbound.length > 0) {
      const pulse = Math.sin((snap.elapsed || 0) * 16) > 0;
      if (pulse) {
        const isIr = inbound[0].kind === 'ir';
        const txt = `⚠ MISSILE ${inbound[0].ttiSec}s!  [${isIr ? 'F: FLARE + AB OFF' : 'C: CHAFF + 90° NOTCH'}]`;
        ctx.save();
        ctx.font = `900 ${compact ? 11.5 : 14}px monospace`;
        const tw = ctx.measureText(txt).width + 22;
        ctx.fillStyle = 'rgba(210, 32, 24, 0.88)';
        ctx.fillRect((w - tw) * 0.5, compact ? 64 : 72, tw, 28);
        ctx.strokeStyle = '#ffdf78';
        ctx.strokeRect((w - tw) * 0.5, compact ? 64 : 72, tw, 28);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, w * 0.5, (compact ? 64 : 72) + 14);
        ctx.restore();
      }
    }

    if (!focus.alive) {
      ctx.save();
      ctx.font = '900 18px monospace';
      ctx.fillStyle = '#ff7b6b';
      ctx.textAlign = 'center';
      ctx.fillText(`SPLASHED — RESPAWN ${Math.ceil(focus.respawnTimer)}s`, w * 0.5, h * 0.48);
      ctx.restore();
    }

    if (toasts.length > 0) {
      ctx.save();
      ctx.font = '700 11.5px monospace';
      ctx.textAlign = 'center';
      let ty = h - (compact ? 118 : 138);
      for (const item of toasts.slice(0, 2)) {
        ctx.globalAlpha = Math.min(1, item.timer / 0.6);
        const tw = ctx.measureText(item.text).width + 16;
        ctx.fillStyle = 'rgba(8, 16, 20, 0.78)';
        ctx.fillRect((w - tw) * 0.5, ty - 10, tw, 20);
        ctx.fillStyle = item.color || green;
        ctx.textBaseline = 'middle';
        ctx.fillText(item.text, w * 0.5, ty);
        ty -= 24;
      }
      ctx.restore();
    }
  }

  _drawFighterSymbology(ctx, w, h, ac, rendered, green, compact) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const basis = getJetBasis(ac.q);
    const hdg = Math.round(((Math.atan2(basis.fwd.x, -basis.fwd.z) * 180) / Math.PI + 360) % 360);
    const pitchDeg = Math.round((Math.asin(Math.max(-1, Math.min(1, basis.fwd.y))) * 180) / Math.PI);
    const kt = Math.round(ac.speed * 1.94384);

    ctx.save();
    ctx.strokeStyle = green;
    ctx.fillStyle = green;
    ctx.lineWidth = 1.4;

    // Fixed waterline nose boresight (-v-) at noseScreen
    const nx = rendered.noseScreen?.inFront ? rendered.noseScreen.x : cx;
    const ny = rendered.noseScreen?.inFront ? rendered.noseScreen.y : cy;
    ctx.beginPath();
    ctx.moveTo(nx - 10, ny); ctx.lineTo(nx - 4, ny);
    ctx.moveTo(nx + 4, ny); ctx.lineTo(nx + 10, ny);
    ctx.moveTo(nx, ny - 5); ctx.lineTo(nx, ny + 5);
    ctx.stroke();

    // TRUE Aerodynamic Velocity Vector / Flight Path Marker (-o-) showing real AoA & sideslip!
    const vx = rendered.velScreen?.inFront ? Math.max(40, Math.min(w - 40, rendered.velScreen.x)) : cx;
    const vy = rendered.velScreen?.inFront ? Math.max(40, Math.min(h - 40, rendered.velScreen.y)) : cy;
    ctx.beginPath();
    ctx.arc(vx, vy, 7, 0, Math.PI * 2);
    ctx.moveTo(vx - 16, vy); ctx.lineTo(vx - 7, vy);
    ctx.moveTo(vx + 7, vy); ctx.lineTo(vx + 16, vy);
    ctx.moveTo(vx, vy - 12); ctx.lineTo(vx, vy - 7);
    ctx.stroke();

    // Horizon / pitch ladder lines
    const roll = Math.atan2(basis.right.y, basis.up.y);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-roll);
    for (const pLine of [-20, -10, 0, 10, 20]) {
      const ly = (pitchDeg - pLine) * 3.8;
      if (Math.abs(ly) > h * 0.24) continue;
      const half = pLine === 0 ? 78 : 42;
      ctx.beginPath();
      ctx.moveTo(-half, ly); ctx.lineTo(-18, ly);
      ctx.moveTo(18, ly); ctx.lineTo(half, ly);
      ctx.stroke();
      if (pLine !== 0) {
        ctx.font = '700 9px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(String(pLine), half + 4, ly + 3);
      }
    }
    ctx.restore();

    // Left Airspeed, Mach, G & AoA readout
    const lx = cx - (compact ? 115 : 190);
    ctx.fillStyle = 'rgba(0, 20, 10, 0.45)';
    ctx.fillRect(lx - 60, cy - 14, 64, 26);
    ctx.strokeRect(lx - 60, cy - 14, 64, 26);
    ctx.fillStyle = green;
    ctx.font = `900 ${compact ? 11 : 13}px monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(`${kt}`, lx, cy + 4);
    ctx.font = '700 10px monospace';
    ctx.fillText(`M${ac.mach.toFixed(2)}`, lx, cy + 28);
    ctx.fillText(`G:${ac.gLoad.toFixed(1)}`, lx, cy + 42);
    ctx.fillStyle = (ac.stallFactor || 0) > 0.05 ? '#ff5c5c' : green;
    ctx.fillText(`AOA:${(ac.aoaDeg || 0).toFixed(0)}°`, lx, cy + 56);
    ctx.fillStyle = ac.afterburner ? '#ffbb55' : green;
    ctx.fillText(ac.afterburner ? 'AB' : `${Math.round(ac.throttle * 100)}%`, lx, cy - 22);

    if ((ac.stallFactor || 0) > 0.08) {
      ctx.fillStyle = '#ff4444';
      ctx.font = '900 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('STALL', cx, cy + 72);
    }

    // Right Altitude readout
    const rx = cx + (compact ? 115 : 190);
    ctx.fillStyle = 'rgba(0, 20, 10, 0.45)';
    ctx.fillRect(rx - 4, cy - 14, 68, 26);
    ctx.strokeRect(rx - 4, cy - 14, 68, 26);
    ctx.fillStyle = green;
    ctx.font = `900 ${compact ? 11 : 13}px monospace`;
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(ac.y)}m`, rx + 2, cy + 4);

    // Top Heading readout
    ctx.textAlign = 'center';
    ctx.font = '800 11px monospace';
    ctx.fillText(`HDG ${String(hdg).padStart(3, '0')}`, cx, compact ? 58 : 64);

    // Seeker circle when in IR/BVR mode
    if (ac.weaponMode === 'ir' || ac.weaponMode === 'bvr') {
      const r = ac.weaponMode === 'ir' ? 54 : 84;
      ctx.strokeStyle = ac.lockedTargetId ? '#ff4444' : 'rgba(82, 255, 136, 0.52)';
      ctx.lineWidth = ac.lockedTargetId ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      if (ac.lockProgress > 0 && ac.lockProgress < 1) {
        ctx.strokeStyle = '#ffdf66';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, -Math.PI * 0.5, -Math.PI * 0.5 + ac.lockProgress * Math.PI * 2);
        ctx.stroke();
      }
      if (ac.lockedTargetId) {
        ctx.fillStyle = '#ff4444';
        ctx.font = '900 12px monospace';
        ctx.fillText('SHOOT', cx, cy + r + 16);
      }
    }
    ctx.restore();
  }

  _drawTargetMarkers(ctx, w, h, snap, rendered, focus, green) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    for (const ac of rendered.projected || []) {
      const dist = Math.hypot(ac.x - focus.x, ac.y - focus.y, ac.z - focus.z);
      const isEnemy = ac.team !== focus.team;
      const isTarget = ac.id === focus.targetId;
      const isLocked = ac.id === focus.lockedTargetId;

      const onScreen = ac.screen?.inFront && ac.screen.x >= 0 && ac.screen.x <= w && ac.screen.y >= 0 && ac.screen.y <= h;
      if (!onScreen) {
        // Off-screen edge chevron pointing toward locked/primary enemy target!
        if (isEnemy && isTarget && focus.alive) {
          let dx = (ac.screen?.x ?? cx) - cx;
          let dy = (ac.screen?.y ?? cy) - cy;
          if (!ac.screen?.inFront) { dx = -dx; dy = -dy; }
          const ang = Math.atan2(dy, dx);
          const pad = 54;
          const rx = w * 0.5 - pad;
          const ry = h * 0.5 - pad;
          const ex = cx + Math.cos(ang) * Math.min(rx, ry * 1.4);
          const ey = cy + Math.sin(ang) * Math.min(ry, rx * 0.8);
          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(ang);
          ctx.fillStyle = isLocked ? '#ff3a3a' : '#ffdf66';
          ctx.beginPath();
          ctx.moveTo(11, 0); ctx.lineTo(-7, -7); ctx.lineTo(-7, 7);
          ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        continue;
      }

      const sx = ac.screen.x; const sy = ac.screen.y;
      ctx.save();
      if (!isEnemy) {
        ctx.strokeStyle = '#5eb0ff';
        ctx.beginPath();
        ctx.moveTo(sx, sy - 8); ctx.lineTo(sx + 7, sy + 5); ctx.lineTo(sx - 7, sy + 5);
        ctx.closePath(); ctx.stroke();
      } else {
        ctx.strokeStyle = isLocked ? '#ff3a3a' : (isTarget ? '#ffdf66' : '#ff8a7a');
        ctx.lineWidth = isTarget ? 2.0 : 1.3;
        if (isTarget) {
          ctx.strokeRect(sx - 12, sy - 12, 24, 24);
        } else {
          ctx.beginPath();
          ctx.moveTo(sx, sy - 9); ctx.lineTo(sx + 9, sy); ctx.lineTo(sx, sy + 9); ctx.lineTo(sx - 9, sy);
          ctx.closePath(); ctx.stroke();
        }
        ctx.fillStyle = ctx.strokeStyle;
        ctx.font = '800 9.5px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${JET_TYPES[ac.jetType].short} ${(dist / 1000).toFixed(1)}k`, sx, sy + 22);

        if (isTarget && dist < 1800) {
          const tti = dist / 1050;
          const lp = rendered.project(ac.x + ac.vx * tti, ac.y + ac.vy * tti, ac.z + ac.vz * tti);
          if (lp.inFront) {
            ctx.strokeStyle = green;
            ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(lp.x, lp.y, 10, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(lp.x, lp.y); ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }

  _drawTopBar(ctx, w, snap, aiWatch, compact) {
    const bw = compact ? 280 : 380;
    const bh = 36;
    const x = Math.floor((w - bw) * 0.5);
    ctx.save();
    ctx.fillStyle = 'rgba(6, 14, 20, 0.80)';
    ctx.fillRect(x, 8, bw, bh);
    ctx.strokeStyle = 'rgba(82, 255, 136, 0.40)';
    ctx.strokeRect(x, 8, bw, bh);
    ctx.font = `900 ${compact ? 11 : 13}px monospace`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5eb0ff';
    ctx.fillText(`BLUE ${snap.teamKills.blue}/${snap.targetKills}`, x + 10, 26);
    ctx.textAlign = 'center';
    ctx.fillStyle = aiWatch ? '#ffe082' : '#52ff88';
    ctx.fillText(fmtClock(snap.remaining), x + bw * 0.5, 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff6b5c';
    ctx.fillText(`${snap.teamKills.red}/${snap.targetKills} RED`, x + bw - 10, 26);
    ctx.restore();
  }

  _drawRwrScope(ctx, h, ac, compact) {
    const r = compact ? 44 : 60;
    const cx = r + 14;
    const cy = h - r - (compact ? 14 : 18);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 18, 10, 0.80)';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(82, 255, 136, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#52ff88';
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 8.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RWR', cx, cy - r - 5);

    for (const c of ac.rwrContacts || []) {
      const a = ((c.bearingDeg - 90) * Math.PI) / 180;
      const distFrac = c.threat === 'missile' ? Math.max(0.22, Math.min(0.88, c.dist / 8000)) : 0.78;
      const px = cx + Math.cos(a) * r * distFrac;
      const py = cy + Math.sin(a) * r * distFrac;
      const col = c.threat === 'missile' ? '#ff3a3a' : '#ffcf4c';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = c.threat === 'missile' ? 1.8 : 1.0;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
      ctx.font = '900 8.5px monospace';
      ctx.fillText(c.threat === 'missile' ? 'M' : 'L', px, py + 3);
    }
    ctx.restore();
  }

  _drawAirRadar(ctx, w, snap, focus, compact) {
    const size = compact ? 104 : 138;
    const x0 = w - size - 12;
    const y0 = 10;
    const cx = x0 + size * 0.5;
    const cy = y0 + size * 0.5;
    const range = 20000;
    const basis = getJetBasis(focus.q);
    const fLen = Math.hypot(basis.fwd.x, basis.fwd.z) || 1;
    const fx = basis.fwd.x / fLen; const fz = basis.fwd.z / fLen;
    const rx = -fz; const rz = fx;

    ctx.save();
    ctx.fillStyle = 'rgba(0, 18, 12, 0.80)';
    ctx.fillRect(x0, y0, size, size);
    ctx.strokeStyle = 'rgba(82, 255, 136, 0.45)';
    ctx.strokeRect(x0, y0, size, size);
    ctx.beginPath(); ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2); ctx.stroke();

    const plot = (wx, wz, col, rad = 2.6, isBox = false) => {
      const dx = wx - focus.x; const dz = wz - focus.z;
      const localR = (dx * rx + dz * rz) / range * (size * 0.5);
      const localF = (dx * fx + dz * fz) / range * (size * 0.5);
      if (Math.abs(localR) > size * 0.48 || Math.abs(localF) > size * 0.48) return;
      ctx.fillStyle = col;
      if (isBox) ctx.fillRect(cx + localR - rad, cy - localF - rad, rad * 2, rad * 2);
      else { ctx.beginPath(); ctx.arc(cx + localR, cy - localF, rad, 0, Math.PI * 2); ctx.fill(); }
    };

    for (const ac of snap.aircraft) {
      if (!ac.alive || ac.id === focus.id) continue;
      plot(ac.x, ac.z, ac.team === focus.team ? '#5eb0ff' : (ac.id === focus.targetId ? '#ffdf66' : '#ff5c5c'), ac.id === focus.targetId ? 3.5 : 2.6, ac.team !== focus.team);
    }
    for (const m of snap.missiles || []) plot(m.x, m.z, '#ffffff', 1.6, false);

    ctx.fillStyle = '#52ff88';
    ctx.beginPath(); ctx.moveTo(cx, cy - 4); ctx.lineTo(cx + 3.5, cy + 3); ctx.lineTo(cx - 3.5, cy + 3); ctx.closePath(); ctx.fill();
    ctx.restore();
    return y0 + size;
  }

  _drawKillFeed(ctx, w, feed, yStart, compact) {
    if (!feed || !feed.length) return;
    let y = yStart;
    ctx.save();
    ctx.font = `700 ${compact ? 9.5 : 10.5}px monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    for (const item of feed.slice(0, compact ? 4 : 5)) {
      const a = Math.max(0, Math.min(1, item.timer / 1.4));
      let curX = w - 12;
      const seg = (txt, col) => {
        ctx.fillStyle = `rgba(0,0,0,${0.65 * a})`;
        ctx.fillText(txt, curX + 1, y + 1);
        ctx.fillStyle = col;
        ctx.fillText(txt, curX, y);
        curX -= ctx.measureText(txt).width;
      };
      seg(item.victimName, item.victimTeam === 'blue' ? `rgba(110,185,255,${a})` : `rgba(255,120,105,${a})`);
      seg(` [${item.weaponLabel}] → `, `rgba(235,245,240,${a})`);
      seg(item.killerName, item.killerTeam === 'blue' ? `rgba(110,185,255,${a})` : `rgba(255,120,105,${a})`);
      y += compact ? 14 : 16;
    }
    ctx.restore();
  }

  _drawStores(ctx, w, h, ac, compact) {
    const spec = JET_TYPES[ac.jetType] || JET_TYPES.f15c;
    const bw = compact ? 168 : 206;
    const bh = compact ? 66 : 74;
    const x = w - bw - 12;
    const y = h - bh - (compact ? 14 : 18);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 18, 12, 0.80)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = 'rgba(82, 255, 136, 0.45)';
    ctx.strokeRect(x, y, bw, bh);
    ctx.font = `900 ${compact ? 10.5 : 12}px monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = ac.weaponMode === 'bvr' ? '#70d0ff' : (ac.weaponMode === 'ir' ? '#ffe066' : '#52ff88');
    const wLbl = ac.weaponMode === 'bvr' ? `BVR ${spec.bvrLabel}: ${ac.bvrAmmo}` : (ac.weaponMode === 'ir' ? `IR ${spec.irLabel}: ${ac.irAmmo}` : `GUN: ${ac.gunAmmo}`);
    ctx.fillText(wLbl, x + 10, y + 8);
    ctx.font = '700 10px monospace';
    ctx.fillStyle = '#c8f5d6';
    ctx.fillText(`BVR:${ac.bvrAmmo}  IR:${ac.irAmmo}  GUN:${ac.gunAmmo}`, x + 10, y + 29);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`CHAFF:${ac.chaff}  FLARE:${ac.flare}`, x + 10, y + 48);
    ctx.restore();
  }
}

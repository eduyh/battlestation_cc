// Client loop & input controller for BATTLE STATION : SAVG (Outdoor Plywood CQB Airsoft)
import { computeSavgAiInput, resetSavgAiMemory } from '../../games/savg/SavgAi.js';
import { hasSavgLineOfSight } from '../../games/savg/savgField.js';
import {
  SAVG_SIM_DT,
  SAVG_WEAPON_ORDER,
  SAVG_WEAPONS,
  SavgWorld,
  getSavgAimDir,
  getSavgEyeHeight,
  wrapYaw,
} from '../../games/savg/SavgWorld.js';
import { attachViewportSync } from '../viewportSync.js';
import { SavgAudio } from './savgAudio.js';
import { SavgHud } from './savgHud.js';
import { SavgRenderer } from './savgRenderer.js';

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const audioBanner = document.getElementById('audio-banner');
const btnAiWatch = document.getElementById('btn-aiwatch');
const btnView = document.getElementById('btn-view');
const btnAutoAim = document.getElementById('btn-autoaim');
const btnRestart = document.getElementById('btn-restart');
const btnHelp = document.getElementById('btn-help');
const btnHelpClose = document.getElementById('btn-help-close');
const helpOverlay = document.getElementById('savg-help-overlay');
const weaponBtns = Array.from(document.querySelectorAll('[data-weapon]'));

const elimDock = document.getElementById('savg-elim-dock');
const btnSpecNext = document.getElementById('btn-spec-next');
const btnSpecSpeed = document.getElementById('btn-spec-speed');
const roundBanner = document.getElementById('savg-round-banner');
const roundBannerTitle = document.getElementById('savg-round-title');
const roundBannerSub = document.getElementById('savg-round-sub');
const resultOverlay = document.getElementById('savg-result-overlay');
const resultTitle = document.getElementById('savg-result-title');
const resultSub = document.getElementById('savg-result-sub');
const resultTbody = document.getElementById('savg-result-tbody');
const btnResRematch = document.getElementById('btn-res-rematch');

const touchLayer = document.getElementById('savg-touch');
const touchStickZone = document.getElementById('savg-stick-zone');
const touchStickKnob = document.getElementById('savg-stick-knob');
const touchLookZone = document.getElementById('savg-look-zone');
const tBtnFire = document.getElementById('t-btn-fire');
const tBtnAds = document.getElementById('t-btn-ads');
const tBtnCrouch = document.getElementById('t-btn-crouch');
const tBtnReload = document.getElementById('t-btn-reload');
const tBtnView = document.getElementById('t-btn-view');

const world = new SavgWorld({ perTeam: 6, humanWeaponId: 'm4' });
const renderer = new SavgRenderer(glCanvas);
const hud = new SavgHud(hudCanvas);
const audio = new SavgAudio();

let aiWatch = false;
let viewMode = 'fps'; // 'fps' | 'tps' | 'overview'
let autoAimOn = true;
let specSpeed = 1;
let specTargetId = null;

let yaw = 0;
let pitch = 0;
let crouch = false;
let adsToggle = false;
let mouseDownL = false;
let mouseDownR = false;
let reloadReq = false;
let hitConfirmTimer = 0;
let autoAimLocked = false;
let accumulator = 0;
let lastMs = performance.now();
let hitFeed = [];
let toasts = [];
const keys = new Set();

const touchState = {
  stickId: null, stickOriginX: 0, stickOriginY: 0, moveX: 0, moveY: 0,
  lookId: null, lookX: 0, lookY: 0, firing: false, ads: false,
};
const isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (isTouchDevice) touchLayer?.classList.add('on');

function addToast(text, color = '#fff4cc', dur = 2.6) {
  toasts.unshift({ text, color, timer: dur });
  if (toasts.length > 3) toasts.pop();
}

function syncUi() {
  if (btnAiWatch) {
    btnAiWatch.textContent = aiWatch ? 'AI観戦: ON' : 'AI観戦: OFF';
    btnAiWatch.classList.toggle('active', aiWatch);
  }
  if (btnView) {
    const lbl = viewMode === 'fps' ? '視点: FPS (V)' : (viewMode === 'tps' ? '視点: TPS (V)' : '視点: 俯瞰 (V)');
    btnView.textContent = lbl;
  }
  if (btnAutoAim) {
    btnAutoAim.textContent = autoAimOn ? 'オートエイム: ON' : 'オートエイム: OFF';
    btnAutoAim.classList.toggle('active', autoAimOn);
  }
  if (btnSpecSpeed) {
    btnSpecSpeed.textContent = specSpeed > 1 ? '倍速観戦: 2x' : '倍速観戦: 1x';
    btnSpecSpeed.classList.toggle('active', specSpeed > 1);
  }
  const human = world.getPlayer('red_1');
  const activeW = human?.nextWeaponId || human?.weaponId || 'm4';
  for (const b of weaponBtns) b.classList.toggle('active', b.dataset.weapon === activeW);
}

function selectWeapon(wId) {
  if (!SAVG_WEAPONS[wId]) return;
  world.setPlayerWeapon('red_1', wId);
  const spec = SAVG_WEAPONS[wId];
  addToast(`装備: ${spec.name}（次ラウンドから反映/開幕5秒は即時切替）`, '#ffe59c', 2.4);
  syncUi();
}

function cycleSpectator() {
  const aliveTeam = world.players.filter((p) => p.team === 'red' && p.state === 'alive');
  if (!aliveTeam.length) {
    specTargetId = null;
    return;
  }
  const idx = aliveTeam.findIndex((p) => p.id === specTargetId);
  specTargetId = aliveTeam[(idx + 1) % aliveTeam.length].id;
}

function restartMatch() {
  resetSavgAiMemory();
  world.resetMatch({ humanWeaponId: world.humanWeaponId });
  yaw = 0;
  pitch = 0;
  crouch = false;
  adsToggle = false;
  specTargetId = null;
  specSpeed = 1;
  hitFeed = [];
  resultOverlay?.classList.add('hidden');
  roundBanner?.classList.add('hidden');
  syncUi();
  addToast('新マッチ開始！ベニヤCQB・1発ヒット退場', '#7dffb2', 3.0);
}

btnAiWatch?.addEventListener('click', () => {
  aiWatch = !aiWatch;
  if (aiWatch) viewMode = 'overview';
  else viewMode = 'fps';
  syncUi();
});
btnView?.addEventListener('click', () => {
  if (aiWatch) viewMode = viewMode === 'overview' ? 'tps' : 'overview';
  else viewMode = viewMode === 'fps' ? 'tps' : 'fps';
  syncUi();
});
btnAutoAim?.addEventListener('click', () => {
  autoAimOn = !autoAimOn;
  syncUi();
});
btnRestart?.addEventListener('click', restartMatch);
btnResRematch?.addEventListener('click', restartMatch);
btnHelp?.addEventListener('click', () => helpOverlay?.classList.remove('hidden'));
btnHelpClose?.addEventListener('click', () => helpOverlay?.classList.add('hidden'));
helpOverlay?.addEventListener('click', (e) => { if (e.target === helpOverlay) helpOverlay.classList.add('hidden'); });
btnSpecNext?.addEventListener('click', cycleSpectator);
btnSpecSpeed?.addEventListener('click', () => {
  specSpeed = specSpeed === 1 ? 2 : 1;
  syncUi();
});
for (const b of weaponBtns) b.addEventListener('click', () => selectWeapon(b.dataset.weapon));

const unlockAudio = async () => {
  const ok = await audio.unlock();
  if (ok) audioBanner?.classList.add('hidden');
};
audioBanner?.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', () => { if (!audio.unlocked) unlockAudio(); }, { once: true });

glCanvas.addEventListener('click', () => {
  if (!isTouchDevice && !aiWatch && document.pointerLockElement !== glCanvas) {
    glCanvas.requestPointerLock?.();
  }
});
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== glCanvas || aiWatch) return;
  const sens = (adsToggle || mouseDownR) ? 0.0014 : 0.0023;
  yaw = wrapYaw(yaw - e.movementX * sens);
  pitch = Math.max(-1.25, Math.min(1.25, pitch - e.movementY * sens));
});
window.addEventListener('mousedown', (e) => {
  if (e.target !== glCanvas) return;
  if (e.button === 0) mouseDownL = true;
  if (e.button === 2) mouseDownR = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDownL = false;
  if (e.button === 2) mouseDownR = false;
});
window.addEventListener('contextmenu', (e) => { if (e.target === glCanvas) e.preventDefault(); });

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyV') {
    if (aiWatch) viewMode = viewMode === 'overview' ? 'tps' : 'overview';
    else viewMode = viewMode === 'fps' ? 'tps' : 'fps';
    syncUi();
  } else if (e.code === 'KeyC') crouch = !crouch;
  else if (e.code === 'KeyZ') adsToggle = !adsToggle;
  else if (e.code === 'KeyR') reloadReq = true;
  else if (e.code === 'Tab') { e.preventDefault(); cycleSpectator(); }
  else if (e.code === 'Digit1') selectWeapon('m4');
  else if (e.code === 'Digit2') selectWeapon('mp5');
  else if (e.code === 'Digit3') selectWeapon('m870');
  else if (e.code === 'Digit4') selectWeapon('vsr10');
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// Touch controls
if (touchStickZone && touchStickKnob) {
  touchStickZone.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    if (!t || touchState.stickId !== null) return;
    const rect = touchStickZone.getBoundingClientRect();
    touchState.stickId = t.identifier;
    touchState.stickOriginX = rect.left + rect.width * 0.5;
    touchState.stickOriginY = rect.top + rect.height * 0.5;
  }, { passive: true });
  touchStickZone.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchState.stickId) continue;
      const dx = t.clientX - touchState.stickOriginX;
      const dy = t.clientY - touchState.stickOriginY;
      const maxR = 44;
      const d = Math.hypot(dx, dy);
      const scale = d > maxR ? maxR / d : 1;
      const cx = dx * scale;
      const cy = dy * scale;
      touchState.moveX = cx / maxR;
      touchState.moveY = -cy / maxR;
      touchStickKnob.style.transform = `translate(${cx}px, ${cy}px)`;
    }
  }, { passive: true });
  const endStick = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchState.stickId) continue;
      touchState.stickId = null;
      touchState.moveX = 0;
      touchState.moveY = 0;
      touchStickKnob.style.transform = 'translate(0px, 0px)';
    }
  };
  touchStickZone.addEventListener('touchend', endStick, { passive: true });
  touchStickZone.addEventListener('touchcancel', endStick, { passive: true });
}
if (touchLookZone) {
  touchLookZone.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    if (!t || touchState.lookId !== null) return;
    touchState.lookId = t.identifier;
    touchState.lookX = t.clientX;
    touchState.lookY = t.clientY;
  }, { passive: true });
  touchLookZone.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchState.lookId) continue;
      const dx = t.clientX - touchState.lookX;
      const dy = t.clientY - touchState.lookY;
      touchState.lookX = t.clientX;
      touchState.lookY = t.clientY;
      const sens = touchState.ads ? 0.004 : 0.0062;
      yaw = wrapYaw(yaw - dx * sens);
      pitch = Math.max(-1.25, Math.min(1.25, pitch - dy * sens));
    }
  }, { passive: true });
  const endLook = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === touchState.lookId) touchState.lookId = null;
    }
  };
  touchLookZone.addEventListener('touchend', endLook, { passive: true });
  touchLookZone.addEventListener('touchcancel', endLook, { passive: true });
}
tBtnFire?.addEventListener('touchstart', (e) => { e.preventDefault(); touchState.firing = true; });
tBtnFire?.addEventListener('touchend', () => { touchState.firing = false; });
tBtnAds?.addEventListener('touchstart', (e) => { e.preventDefault(); touchState.ads = !touchState.ads; adsToggle = touchState.ads; });
tBtnCrouch?.addEventListener('touchstart', (e) => { e.preventDefault(); crouch = !crouch; });
tBtnReload?.addEventListener('touchstart', (e) => { e.preventDefault(); reloadReq = true; });
tBtnView?.addEventListener('touchstart', (e) => { e.preventDefault(); viewMode = viewMode === 'fps' ? 'tps' : 'fps'; syncUi(); });

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => {
    renderer.resize(w, h);
    hud.resize(w, h);
  },
});

function applyGentleAutoAim(human, dt) {
  autoAimLocked = false;
  if (!autoAimOn || aiWatch || !human || human.state !== 'alive') return;
  const eyeY = getSavgEyeHeight(human);
  const fwd = getSavgAimDir(yaw, pitch);
  let best = null;
  let bestDot = Math.cos((7.5 * Math.PI) / 180);

  for (const e of world.players) {
    if (e.state !== 'alive' || e.team === human.team) continue;
    const ey = e.crouchBlend > 0.5 ? 0.85 : 1.25;
    const dx = e.x - human.x;
    const dy = ey - eyeY;
    const dz = e.z - human.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 42 || dist < 1.2) continue;
    const dot = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / dist;
    if (dot <= bestDot) continue;
    if (!hasSavgLineOfSight(human.x, eyeY, human.z, e.x, ey, e.z)) continue;
    bestDot = dot;
    best = { dx, dy, dz, hDist: Math.hypot(dx, dz) };
  }
  if (!best) return;
  autoAimLocked = true;
  const tYaw = Math.atan2(-best.dx, -best.dz);
  const tPitch = Math.max(-1.2, Math.min(1.2, Math.atan2(best.dy, Math.max(0.1, best.hDist))));
  const dyaw = wrapYaw(tYaw - yaw);
  const dpitch = tPitch - pitch;
  const pull = Math.min(1, dt * 4.5);
  yaw = wrapYaw(yaw + dyaw * pull);
  pitch = Math.max(-1.25, Math.min(1.25, pitch + dpitch * pull));
}

function handleEvents(events, focusPlayer) {
  const listener = focusPlayer || world.getPlayer('red_1');
  for (const ev of events) {
    if (ev.type === 'bbFire') {
      const dist = listener ? Math.hypot(ev.x - listener.x, ev.z - listener.z) : 10;
      audio.playShot(ev.weaponId, dist);
    } else if (ev.type === 'bbImpact') {
      const dist = listener ? Math.hypot(ev.x - listener.x, ev.z - listener.z) : 10;
      audio.playImpact(ev.surface, dist);
    } else if (ev.type === 'reload' && ev.playerId === 'red_1' && !aiWatch) {
      audio.playReload();
    } else if (ev.type === 'hitCall') {
      hitFeed.unshift({
        killerName: ev.killerName,
        killerTeam: ev.killerTeam,
        victimName: ev.victimName,
        victimTeam: ev.victimTeam,
        weaponName: ev.weaponName,
        timer: 6.5,
      });
      if (hitFeed.length > 8) hitFeed.pop();
      if (ev.killerId === 'red_1' && !aiWatch) {
        hitConfirmTimer = 0.35;
        audio.playHitConfirm(false);
        addToast(`ヒット奪取！ → ${ev.victimName} (${ev.weaponName})`, '#ffe082', 2.2);
      } else if (ev.victimId === 'red_1' && !aiWatch) {
        audio.playHitConfirm(true);
        document.exitPointerLock?.();
      }
    } else if (ev.type === 'roundStart') {
      audio.playBuzzer(true);
      roundBanner?.classList.add('hidden');
      specTargetId = null;
      specSpeed = 1;
      const h = world.getPlayer('red_1');
      if (h) { yaw = h.yaw; pitch = 0; crouch = false; }
      syncUi();
      addToast(`ROUND ${ev.roundNumber} スタート！`, '#7dffb2', 2.5);
    } else if (ev.type === 'roundEnd') {
      audio.playBuzzer(false);
      if (roundBanner && roundBannerTitle && roundBannerSub) {
        roundBannerTitle.textContent = ev.winner === 'red'
          ? `ROUND ${ev.roundNumber} — 赤チーム勝利！`
          : (ev.winner === 'yellow' ? `ROUND ${ev.roundNumber} — 黄チーム勝利` : `ROUND ${ev.roundNumber} — ドロー`);
        roundBannerSub.textContent = `${ev.reason} ｜ ${ev.roundWins.red} - ${ev.roundWins.yellow}`;
        roundBanner.classList.remove('hidden');
      }
    } else if (ev.type === 'matchEnd') {
      document.exitPointerLock?.();
      roundBanner?.classList.add('hidden');
      if (resultOverlay && resultTitle && resultSub && resultTbody) {
        resultTitle.textContent = ev.winner === 'red' ? 'VICTORY（赤チーム勝利）' : 'DEFEAT（黄チーム勝利）';
        resultSub.textContent = `最終スコア：赤 ${ev.roundWins.red} - ${ev.roundWins.yellow} 黄`;
        resultTbody.innerHTML = '';
        for (const p of world.players) {
          const tr = document.createElement('tr');
          const spec = SAVG_WEAPONS[p.weaponId] || SAVG_WEAPONS.m4;
          [p.team === 'red' ? '赤' : '黄', p.name, spec.short, `${p.kills}`, `${p.hitsTaken}`].forEach((val) => {
            const td = document.createElement('td');
            td.textContent = val;
            tr.appendChild(td);
          });
          resultTbody.appendChild(tr);
        }
        resultOverlay.classList.remove('hidden');
      }
    }
  }
}

syncUi();
addToast('屋外ベニヤCQB・1発ヒット退場（クリックでマウス操作 / 1-4で装備切替）', '#ffe59c', 4.0);

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;

  const human = world.getPlayer('red_1');
  const effectiveSpeed = (!aiWatch && human && human.state === 'out') ? specSpeed : 1;
  applyGentleAutoAim(human, dt);

  let fwd = 0;
  let right = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1;
  if (Math.abs(touchState.moveY) > 0.05 || Math.abs(touchState.moveX) > 0.05) {
    fwd = touchState.moveY;
    right = touchState.moveX;
  }

  let lean = 0;
  if (keys.has('KeyQ')) lean -= 1;
  if (keys.has('KeyE')) lean += 1;

  const ads = Boolean(adsToggle || mouseDownR || touchState.ads);
  const fire = Boolean(mouseDownL || touchState.firing || keys.has('Space'));
  const sprint = Boolean((keys.has('ShiftLeft') || keys.has('ShiftRight')) && !ads);

  accumulator = Math.min(accumulator + dt * effectiveSpeed, SAVG_SIM_DT * 10);
  while (accumulator >= SAVG_SIM_DT) {
    const inputs = {};
    for (const p of world.players) {
      if (p.isHuman && !aiWatch) {
        inputs[p.id] = { yaw, pitch, forward: fwd, right, crouch, lean, ads, sprint, fire, reload: reloadReq };
        reloadReq = false;
      } else {
        inputs[p.id] = computeSavgAiInput(p.id, world, SAVG_SIM_DT);
      }
    }
    world.step(inputs, SAVG_SIM_DT);
    accumulator -= SAVG_SIM_DT;
  }

  const snap = world.getSnapshot();
  const snapHuman = snap.players.find((p) => p.isHuman);
  let focusPlayer = snapHuman;
  if (aiWatch) {
    focusPlayer = snap.players.find((p) => p.state === 'alive') || snapHuman;
  } else if (snapHuman && snapHuman.state === 'out') {
    const spec = snap.players.find((p) => p.id === specTargetId && p.state === 'alive')
      || snap.players.find((p) => p.team === 'red' && p.state === 'alive');
    if (spec) {
      specTargetId = spec.id;
      focusPlayer = spec;
    }
  }

  elimDock?.classList.toggle('hidden', aiWatch || !snapHuman || snapHuman.state === 'alive' || snap.matchEnded);

  handleEvents(snap.events, focusPlayer);

  if (hitConfirmTimer > 0) hitConfirmTimer = Math.max(0, hitConfirmTimer - dt);
  for (let i = hitFeed.length - 1; i >= 0; i--) {
    hitFeed[i].timer -= dt;
    if (hitFeed[i].timer <= 0) hitFeed.splice(i, 1);
  }
  for (let i = toasts.length - 1; i >= 0; i--) {
    toasts[i].timer -= dt;
    if (toasts[i].timer <= 0) toasts.splice(i, 1);
  }

  const activeView = (!aiWatch && snapHuman && snapHuman.state !== 'alive')
    ? (snapHuman.state === 'hit_exit' ? 'tps' : 'tps')
    : viewMode;
  renderer.render(snap, { focusPlayer, viewMode: activeView }, dt);
  hud.draw({
    snap,
    focusPlayer,
    viewMode: activeView,
    aiWatch,
    autoAimLocked,
    hitConfirmTimer,
    hitFeed,
    toasts,
  });

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

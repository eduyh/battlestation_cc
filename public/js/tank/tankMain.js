// Main client loop for BATTLE STATION : TANK
import { TANK_RULE_PRESETS, normalizeTankRules } from '../../games/tank/tankModes.js';
import { GRAVITY, evaluateArmorHit, getGunDir, raycastTankHit, wrapAngle } from '../../games/tank/TankWorld.js';
import { getTankTerrainHeight, hasTankLineOfSight, raycastTankCover } from '../../games/tank/tankTerrain.js';
import { getTankSpec } from '../../games/tank/tankTypes.js';
import { TankAudio } from './tankAudio.js';
import { TankHud } from './tankHud.js';
import { TankLocalTransport } from './tankLocalTransport.js';
import { TankRenderer } from './tankRenderer.js';
import { computeTankDriveInput, resolveGearStepAction, stepPadLtPress } from '../../games/tank/tankDriveControl.js';

const params = new URLSearchParams(window.location.search);
const presetKey = params.get('preset') || 'casual';
const presetBase = TANK_RULE_PRESETS[presetKey] || TANK_RULE_PRESETS.casual;
const rules = normalizeTankRules({
  gameMode: params.get('mode') || presetBase.gameMode,
  mapId: params.get('map') || presetBase.mapId,
  showPenMarker: params.has('pen') ? params.get('pen') !== '0' : presetBase.showPenMarker,
  allowExternalView: params.has('ext') ? params.get('ext') !== '0' : presetBase.allowExternalView,
  alwaysSpotEnemies: params.has('spot') ? params.get('spot') !== '0' : presetBase.alwaysSpotEnemies,
  enableModuleDamage: params.has('mod') ? params.get('mod') !== '0' : presetBase.enableModuleDamage,
  enableCommanderInjury: params.has('cmdr') ? params.get('cmdr') !== '0' : presetBase.enableCommanderInjury,
  matchTimeSec: params.has('time') ? Number.parseInt(params.get('time'), 10) : presetBase.matchTimeSec,
}, presetKey);

const slotsParam = params.get('slots');
const customSlots = slotsParam
  ? slotsParam.split(',').map((tok) => {
      const [tankType, controller, aiSkill] = tok.trim().split(':');
      return { tankType: tankType || 'sherman', controller: controller === 'ai' ? 'ai' : 'human', aiSkill: aiSkill || 'normal' };
    }).filter(Boolean)
  : null;

const isTouch = params.get('touch') === '1';
const isOnline = params.get('online') === '1' && !location.hostname.endsWith('.github.io') && location.protocol !== 'file:';
const onlineSlotId = Number.parseInt(params.get('slot') || '1', 10) || 1;
const pilotName = params.get('name') || '';
const isAiWatch = params.get('spectate') === '1' || (!isOnline && Array.isArray(customSlots) && customSlots[0]?.controller === 'ai');
const showDebugBar = params.get('debug') === 'force' || (!isTouch && params.get('debug') !== '0');

const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const audioBanner = document.getElementById('audio-banner');
const touchLayer = document.getElementById('tank-touch-layer');
const ttHatch = document.getElementById('tt-hatch');
const ttFire = document.getElementById('tt-fire');
const ttFireLabel = document.getElementById('tt-fire-label');
const ttFireRingFg = document.getElementById('tt-fire-ring-fg');
const ttScope = document.getElementById('tt-scope');
const ttAmmo = document.getElementById('tt-ammo');
const ttSmoke = document.getElementById('tt-smoke');
const ttView = document.getElementById('tt-view');
const ttFollow = document.getElementById('tt-follow');
const ttGearN = document.getElementById('tt-gear-n');
const ttStickMode = document.getElementById('tt-stick-mode');
const tankDebugBar = document.getElementById('tank-debug-bar');
const dbgViewBtns = Array.from(document.querySelectorAll('[data-dbg-view]'));
const dbgZoomBtn = document.getElementById('dbg-zoom-btn');
const dbgHatchBtn = document.getElementById('dbg-hatch');
const dbgDriveBtn = document.getElementById('dbg-drive');
const tankAiBar = document.getElementById('tank-ai-bar');
const tabTankLabel = document.getElementById('tab-tank-label');
const pauseOverlay = document.getElementById('pause-menu-overlay');
const resultOverlay = document.getElementById('result-overlay');
const resultWinnerEl = document.getElementById('result-winner');
const resultSubtitleEl = document.getElementById('result-subtitle');
const resultTbodyEl = document.getElementById('result-tbody');

const renderer = new TankRenderer(glCanvas);
const hud = new TankHud(hudCanvas);
const audio = new TankAudio();
if (isTouch && !isAiWatch) {
  renderer.setMaxPixelRatio(1.0);
  touchLayer?.classList.remove('hidden');
}
if (tankDebugBar) {
  tankDebugBar.style.display = showDebugBar ? 'flex' : 'none';
}
if (tankAiBar) {
  tankAiBar.style.display = isAiWatch ? 'flex' : 'none';
  tankAiBar.style.top = showDebugBar ? '48px' : '10px';
  tankAiBar.classList.toggle('hidden', !isAiWatch);
}

const transport = isOnline ? null : new TankLocalTransport({ rules, presetKey, customSlots });
let tankWs = null;
let lastWsInputMs = 0;
let latestSnap = null;
let watchedTankId = isOnline && !isAiWatch ? onlineSlotId : 1;
let viewMode = isAiWatch ? 'external' : (rules.allowExternalView ? 'external' : 'commander');
let debugZoomMode = null; // null | 'binoculars'
let scopeMagIdx = 0;
let followDrive = params.has('follow') ? params.get('follow') !== '0' : (presetKey === 'casual' || presetKey === 'mobile');
let padLtGunnerActive = false;
let padBinoToggle = false;
let emergencyBrakeTimer = 0;

function getTankMags(spec) {
  return Array.isArray(spec?.scopeMags) && spec.scopeMags.length > 0 ? spec.scopeMags : [2.5, 5.0];
}

function getActiveScopeMag(spec, holdHigh = false) {
  const mags = getTankMags(spec);
  if (mags.length === 1) return mags[0];
  return holdHigh ? mags[mags.length - 1] : mags[scopeMagIdx % mags.length];
}

function toggleScopeMag(step = 1) {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
  const spec = getTankSpec(self?.tankType);
  const mags = getTankMags(spec);
  if (mags.length <= 1) return;
  scopeMagIdx = ((scopeMagIdx + step) % mags.length + mags.length) % mags.length;
}
let commanderLookYaw = null;
let commanderLookPitch = 0;
let toast = null;
let injuryFlash = 0;
let lastHitFeedback = null; // { zone, outcome, timer }
let pauseOpen = false;
let finishElapsed = 0;
let wasEnded = false;
let lastResultSig = '';

const keys = new Set();
const edges = {
  toggleHatch: false,
  toggleAmmo: false,
  deploySmoke: false,
  respawn: false,
  toggleView: false,
  gearStepUp: false,
  gearStepDown: false,
  gearNeutral: false,
};
const prevPad = {};
let mouseYawDelta = 0;
let mousePitchDelta = 0;
let mouseFire = false;
let mouseZoom = false;
let isDragging = false;

// Touch state
let touchThrottle = 0;
let touchSteer = 0;
let touchFire = false;
// 同軸機銃は効果がなかったため廃止（歩兵戦流用向けに保持）
// let touchMg = false;
let touchZoom = false;
let touchAimYawDelta = 0;
let touchAimPitchDelta = 0;

function showToast(text, color = '#ffe082', timer = 1.6) {
  toast = { text, color, timer };
}

function toggleFollowDrive() {
  followDrive = !followDrive;
  showToast(
    followDrive ? '追従走行 ON（カメラ基準）' : '追従走行 OFF（戦車操縦）',
    followDrive ? '#7ec0ff' : '#ffd580',
    1.6,
  );
}

function applyGearStep(dir, self) {
  const action = resolveGearStepAction({
    dir,
    followDrive,
    speed: self?.speed || 0,
    gearNotch: self?.gearNotch || 0,
  });
  if (action === 'emergency_brake') {
    edges.gearNeutral = true;
    emergencyBrakeTimer = 0.7;
    showToast('急ブレーキ (N)', '#ff9e80', 0.9);
  } else if (action === 'step_up') {
    emergencyBrakeTimer = 0;
    edges.gearStepUp = true;
  } else {
    emergencyBrakeTimer = 0;
    edges.gearStepDown = true;
  }
}

function triggerNeutralBrake() {
  edges.gearNeutral = true;
  emergencyBrakeTimer = 0.7;
  showToast('ニュートラル / 急ブレーキ', '#ff9e80', 0.9);
}

function triggerOpticsCycle(self) {
  const nextOptics = stepPadLtPress({
    viewMode,
    allowExternalView: rules.allowExternalView,
    hatchOpen: Boolean(self?.hatchOpen),
    commanderInjured: Boolean(self?.commanderInjured),
    mags: getTankMags(getTankSpec(self?.tankType)),
    padLtGunnerActive,
    padBinoToggle,
    scopeMagIdx,
  });
  padLtGunnerActive = nextOptics.padLtGunnerActive;
  padBinoToggle = nextOptics.padBinoToggle;
  scopeMagIdx = nextOptics.scopeMagIdx;
  if (nextOptics.toast) showToast(nextOptics.toast, '#ffd580', 1.4);
}

const lastTouchUiCache = {};
const FIRE_RING_CIRCUMFERENCE = 219.91;
function setTextCached(key, el, val) {
  if (!el || lastTouchUiCache[key] === val) return;
  lastTouchUiCache[key] = val;
  el.textContent = val;
}

function updateTouchUi(self, effectiveView, zoomActive, currentScopeMag) {
  if (!isTouch || isAiWatch || !self) return;
  const spec = getTankSpec(self.tankType);
  const rMax = Math.max(0.1, self.reloadMax || spec?.reloadSec || 5);
  const ready = self.reloadTimer <= 0;
  const reloadPct = ready ? 1 : Math.max(0, Math.min(1, 1 - self.reloadTimer / rMax));

  if (ttFire) {
    ttFire.classList.toggle('is-ready', ready);
    ttFire.classList.toggle('is-reloading', !ready);
  }
  setTextCached('fireLabel', ttFireLabel, ready ? 'FIRE' : `${self.reloadTimer.toFixed(1)}s`);
  if (ttFireRingFg) {
    const off = (FIRE_RING_CIRCUMFERENCE * (1 - reloadPct)).toFixed(1);
    if (lastTouchUiCache.fireRing !== off) {
      lastTouchUiCache.fireRing = off;
      ttFireRingFg.style.strokeDashoffset = off;
    }
  }

  const open = Boolean(self.hatchOpen && !self.commanderInjured);
  const scopeLabel = effectiveView === 'gunner'
    ? `${(currentScopeMag || 2.5).toFixed(1)}x`
    : (effectiveView === 'commander' && zoomActive && open ? '双眼鏡' : '覗く');
  setTextCached('scopeLabel', ttScope, scopeLabel);
  ttScope?.classList.toggle('is-active', Boolean(zoomActive || touchZoom));

  const isAp = self.ammoType === 'ap';
  const clipTxt = (self.clipSize || 1) > 1 ? ` [${self.clipLeft ?? 0}/${self.clipSize}]` : '';
  setTextCached('ammoLabel', ttAmmo, (isAp ? `AP ${self.ammoAp}` : `HE ${self.ammoHe}`) + clipTxt);
  if (ttAmmo) {
    ttAmmo.classList.toggle('is-amber', isAp);
    ttAmmo.classList.toggle('is-orange', !isAp);
  }

  setTextCached('smokeLabel', ttSmoke, `煙幕 ${self.smokeCharges}`);
  ttSmoke?.classList.toggle('is-dim', (self.smokeCharges || 0) <= 0);

  const viewTxt = viewMode === 'gunner' ? '砲手' : viewMode === 'commander' ? '車長' : '車外';
  setTextCached('viewLabel', ttView, viewTxt);
  ttView?.classList.toggle('is-active', viewMode !== 'external');

  const hatchTxt = self.commanderInjured ? '負傷' : (open ? 'ハッチ開' : 'ハッチ閉');
  setTextCached('hatchLabel', ttHatch, hatchTxt);
  if (ttHatch) {
    ttHatch.classList.toggle('is-active', open && viewMode === 'commander');
    ttHatch.classList.toggle('is-dim', viewMode !== 'commander' || Boolean(self.commanderInjured));
  }

  setTextCached('followLabel', ttFollow, followDrive ? '追従:ON' : '追従:OFF');
  ttFollow?.classList.toggle('is-active', followDrive);
  setTextCached('stickMode', ttStickMode, followDrive ? '追従' : '戦車');

  const activeGear = self.activeGear != null ? self.activeGear : (self.gearNotch || 0);
  const gearTxt = activeGear > 0 ? String(activeGear) : activeGear < 0 ? `R${Math.abs(activeGear)}` : 'N';
  setTextCached('gearN', ttGearN, gearTxt);
  ttGearN?.classList.toggle('is-amber', Boolean(self.gearNotch && self.gearNotch !== 0));
}

function cycleWatchedTank(delta = 1) {
  const list = latestSnap?.tanks;
  if (!Array.isArray(list) || list.length === 0) return;
  const idx = Math.max(0, list.findIndex((t) => t.id === watchedTankId));
  watchedTankId = list[((idx + delta) % list.length + list.length) % list.length].id;
}

function getAllowedViews() {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId);
  if (self?.commanderInjured) return (isAiWatch || rules.allowExternalView) ? ['external', 'gunner'] : ['gunner'];
  return (isAiWatch || rules.allowExternalView) ? ['external', 'commander', 'gunner'] : ['commander', 'gunner'];
}

function updateDebugBarUi(effectiveView, zoomActive, self) {
  if (!showDebugBar) return;
  const open = Boolean(self?.hatchOpen && !self?.commanderInjured);
  let activeKey = effectiveView;
  if (debugZoomMode === 'binoculars' || (effectiveView === 'commander' && zoomActive && open)) {
    activeKey = 'binoculars';
  } else if (effectiveView === 'commander') {
    activeKey = open ? 'commander_open' : 'commander_closed';
  } else if (effectiveView === 'gunner') {
    activeKey = 'gunner';
  }
  dbgViewBtns.forEach((btn) => {
    btn.classList.toggle('btn-accent', btn.dataset.dbgView === activeKey);
  });
  if (dbgZoomBtn) {
    const spec = getTankSpec(self?.tankType);
    const mags = getTankMags(spec);
    const curMag = getActiveScopeMag(spec, false);
    dbgZoomBtn.textContent = mags.length <= 1 ? `倍率 ${curMag.toFixed(1)}x固定` : `倍率 ${curMag.toFixed(1)}x`;
  }
  if (dbgHatchBtn) {
    dbgHatchBtn.textContent = self?.commanderInjured ? 'ハッチ:負傷' : (open ? 'ハッチ:開 (H)' : 'ハッチ:閉 (H)');
  }
  if (dbgDriveBtn) {
    dbgDriveBtn.textContent = followDrive ? '追従:ON' : '追従:OFF';
    dbgDriveBtn.classList.toggle('btn-accent', followDrive);
  }
}

function requestHatchState(wantOpen) {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
  if (!self || self.commanderInjured) return;
  if (!isOnline && transport) {
    transport.setTankHatch(watchedTankId, wantOpen);
    self.hatchOpen = Boolean(wantOpen);
  } else if (Boolean(self.hatchOpen) !== Boolean(wantOpen)) {
    edges.toggleHatch = true;
  }
}

function setDebugView(mode) {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
  padLtGunnerActive = false;
  padBinoToggle = false;
  if (mode === 'external') {
    viewMode = 'external';
    debugZoomMode = null;
  } else if (mode === 'commander_open') {
    viewMode = 'commander';
    debugZoomMode = null;
    commanderLookYaw = self ? self.turretYaw : commanderLookYaw;
    commanderLookPitch = 0;
    requestHatchState(true);
  } else if (mode === 'commander_closed') {
    viewMode = 'commander';
    debugZoomMode = null;
    commanderLookYaw = self ? self.turretYaw : commanderLookYaw;
    commanderLookPitch = 0;
    requestHatchState(false);
  } else if (mode === 'binoculars') {
    viewMode = 'commander';
    debugZoomMode = 'binoculars';
    commanderLookYaw = self ? self.turretYaw : commanderLookYaw;
    commanderLookPitch = 0;
    requestHatchState(true);
  } else if (mode === 'gunner') {
    viewMode = 'gunner';
    debugZoomMode = null;
  }
}

dbgZoomBtn?.addEventListener('click', () => {
  viewMode = 'gunner';
  debugZoomMode = null;
  toggleScopeMag(1);
});

dbgViewBtns.forEach((btn) => btn.addEventListener('click', () => setDebugView(btn.dataset.dbgView)));
dbgHatchBtn?.addEventListener('click', () => {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
  if (!self || self.commanderInjured) return;
  const nextOpen = !self.hatchOpen;
  if (!nextOpen) {
    padBinoToggle = false;
    if (debugZoomMode === 'binoculars') {
      debugZoomMode = null;
      viewMode = 'commander';
    }
  }
  requestHatchState(nextOpen);
});
dbgDriveBtn?.addEventListener('click', () => toggleFollowDrive());
document.getElementById('dbg-ammo')?.addEventListener('click', () => { edges.toggleAmmo = true; });
document.getElementById('dbg-smoke')?.addEventListener('click', () => { edges.deploySmoke = true; });
document.getElementById('dbg-fs')?.addEventListener('click', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
});

function cycleView() {
  debugZoomMode = null;
  padLtGunnerActive = false;
  padBinoToggle = false;
  const allowed = getAllowedViews();
  const idx = allowed.indexOf(viewMode);
  viewMode = allowed[(idx + 1) % allowed.length];
  if (viewMode === 'commander') {
    const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId);
    commanderLookYaw = self ? self.turretYaw : 0;
    commanderLookPitch = 0;
  }
}

document.getElementById('tab-tank-prev')?.addEventListener('click', () => cycleWatchedTank(-1));
document.getElementById('tab-tank-next')?.addEventListener('click', () => cycleWatchedTank(1));
document.getElementById('tab-tank-view')?.addEventListener('click', () => cycleView());

function togglePause(force = null) {
  pauseOpen = force != null ? force : !pauseOpen;
  pauseOverlay?.classList.toggle('hidden', !pauseOpen);
}

document.getElementById('t-menu-exit')?.addEventListener('click', () => { location.href = './tank.html'; });
document.getElementById('t-menu-respawn')?.addEventListener('click', () => { edges.respawn = true; togglePause(false); });
document.getElementById('t-menu-fs')?.addEventListener('click', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
  togglePause(false);
});
document.getElementById('t-menu-cancel')?.addEventListener('click', () => togglePause(false));
document.getElementById('btn-rematch')?.addEventListener('click', () => {
  if (isOnline && tankWs?.readyState === 1) {
    tankWs.send(JSON.stringify({ type: 'tankResetMatch' }));
  } else {
    transport?.resetMatch();
  }
  resultOverlay?.classList.add('hidden');
  wasEnded = false;
  finishElapsed = 0;
  lastResultSig = '';
});
document.getElementById('btn-back-lobby')?.addEventListener('click', () => { location.href = './tank.html'; });

audioBanner?.addEventListener('click', async () => {
  if (await audio.unlock()) audioBanner.classList.add('hidden');
});
window.addEventListener('pointerdown', async () => {
  if (await audio.unlock()) audioBanner?.classList.add('hidden');
}, { once: true });

// Keyboard & mouse
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape') { e.preventDefault(); togglePause(); return; }
  if (e.code === 'Tab' && isAiWatch) { e.preventDefault(); cycleWatchedTank(1); return; }
  keys.add(e.code);
  if (e.code === 'KeyV') cycleView();
  if (e.code === 'KeyH') edges.toggleHatch = true;
  if (e.code === 'KeyQ') edges.toggleAmmo = true;
  if (e.code === 'KeyC') edges.deploySmoke = true;
  if (e.code === 'KeyZ') toggleScopeMag(1);
  if (e.code === 'KeyF') toggleFollowDrive();
  if (e.code === 'KeyR') edges.respawn = true;
  if (e.code === 'ArrowUp') {
    e.preventDefault();
    const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
    applyGearStep(1, self);
  }
  if (e.code === 'ArrowDown') {
    e.preventDefault();
    const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
    applyGearStep(-1, self);
  }
  if (e.code === 'KeyX') triggerNeutralBrake();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

glCanvas.addEventListener('mousedown', (e) => {
  if (pauseOpen || isTouch) return;
  if (e.button === 0) {
    mouseFire = true;
    isDragging = true;
  } else if (e.button === 2) {
    mouseZoom = true;
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) { mouseFire = false; isDragging = false; }
  if (e.button === 2) mouseZoom = false;
});
glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (pauseOpen || isTouch) return;
  if (document.pointerLockElement === glCanvas || isDragging || e.buttons & 2) {
    mouseYawDelta += e.movementX;
    mousePitchDelta += e.movementY;
  }
});
window.addEventListener('wheel', (e) => {
  if (viewMode === 'gunner' || mouseZoom) {
    const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
    const mags = getTankMags(getTankSpec(self?.tankType));
    if (mags.length > 1) scopeMagIdx = e.deltaY < 0 ? mags.length - 1 : 0;
  }
}, { passive: true });

// Mobile touch bindings
const stickZone = document.getElementById('tank-stick-zone');
const stickKnob = document.getElementById('tank-stick-knob');
if (stickZone && stickKnob) {
  let stickId = null;
  const updateStick = (clientX, clientY) => {
    const r = stickZone.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    const maxR = r.width * 0.42;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    const nx = dx / maxR;
    const ny = -dy / maxR;
    const mag = Math.hypot(nx, ny);
    if (mag < 0.08) {
      touchSteer = 0;
      touchThrottle = 0;
    } else {
      const scaled = (Math.min(1, mag) - 0.08) / 0.92;
      touchSteer = (nx / mag) * scaled;
      touchThrottle = (ny / mag) * scaled;
    }
  };
  stickZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const t = e.changedTouches[0];
    stickId = t.identifier;
    stickZone.classList.add('dragging');
    updateStick(t.clientX, t.clientY);
  }, { passive: false });
  stickZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    e.stopPropagation();
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) updateStick(t.clientX, t.clientY);
    }
  }, { passive: false });
  const endStick = (e) => {
    if (e?.changedTouches) {
      let endedMine = false;
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) endedMine = true;
      }
      if (!endedMine) return;
    }
    stickId = null;
    touchThrottle = 0;
    touchSteer = 0;
    stickZone.classList.remove('dragging');
    stickKnob.style.transform = '';
  };
  stickZone.addEventListener('touchend', endStick);
  stickZone.addEventListener('touchcancel', endStick);
}

// Multi-touch screen drag for turret (ignores bottom-left joystick corner)
let aimTouchId = null;
let lastAimX = 0;
let lastAimY = 0;
glCanvas.addEventListener('touchstart', (e) => {
  if (!isTouch || pauseOpen || aimTouchId !== null) return;
  for (const t of e.changedTouches) {
    const inStickCorner = t.clientX < 175 && t.clientY > window.innerHeight - 175;
    if (!inStickCorner) {
      aimTouchId = t.identifier;
      lastAimX = t.clientX;
      lastAimY = t.clientY;
      break;
    }
  }
}, { passive: false });
glCanvas.addEventListener('touchmove', (e) => {
  if (!isTouch || aimTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === aimTouchId) {
      e.preventDefault();
      touchAimYawDelta += t.clientX - lastAimX;
      touchAimPitchDelta += t.clientY - lastAimY;
      lastAimX = t.clientX;
      lastAimY = t.clientY;
      break;
    }
  }
}, { passive: false });
const endAimTouch = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === aimTouchId) aimTouchId = null;
  }
};
glCanvas.addEventListener('touchend', endAimTouch);
glCanvas.addEventListener('touchcancel', endAimTouch);

const bindTap = (el, fn) => {
  if (!el) return;
  let lastTouchTapMs = 0;
  el.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    lastTouchTapMs = performance.now();
    el.classList.add('pressed');
    fn();
  }, { passive: false });
  el.addEventListener('touchend', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('pressed');
  }, { passive: false });
  el.addEventListener('touchcancel', () => el.classList.remove('pressed'));
  el.addEventListener('click', (e) => {
    if (performance.now() - lastTouchTapMs < 450) return;
    e.stopPropagation();
    fn();
  });
};

const bindHold = (id, onSet) => {
  const el = document.getElementById(id);
  if (!el) return;
  const set = (v) => {
    el.classList.toggle('pressed', v);
    onSet(v);
  };
  el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); set(true); }, { passive: false });
  el.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); set(false); }, { passive: false });
  el.addEventListener('touchcancel', () => set(false));
  el.addEventListener('mousedown', (e) => { e.stopPropagation(); set(true); });
  el.addEventListener('mouseup', () => set(false));
  el.addEventListener('mouseleave', () => set(false));
};

const getCurrentSelf = () => latestSnap?.tanks?.find((t) => t.id === watchedTankId) || null;
bindHold('tt-fire', (v) => { touchFire = v; });
// 同軸機銃は効果がなかったため廃止（歩兵戦流用向けに保持）
// bindHold('tt-mg', (v) => { touchMg = v; });
bindTap(ttScope, () => triggerOpticsCycle(getCurrentSelf()));
bindTap(ttFollow, () => toggleFollowDrive());
bindTap(document.getElementById('tt-gear-up'), () => applyGearStep(1, getCurrentSelf()));
bindTap(document.getElementById('tt-gear-down'), () => applyGearStep(-1, getCurrentSelf()));
bindTap(ttGearN, () => triggerNeutralBrake());
bindTap(ttView, () => cycleView());
bindTap(ttAmmo, () => { edges.toggleAmmo = true; });
bindTap(ttSmoke, () => { edges.deploySmoke = true; });
bindTap(ttHatch, () => {
  const self = getCurrentSelf();
  if (viewMode === 'commander' && !self?.commanderInjured) {
    edges.toggleHatch = true;
  } else {
    showToast('車長視点でハッチ開閉可能', '#ffd580', 1.2);
  }
});
bindTap(document.getElementById('tank-touch-menu'), () => togglePause());

let prevWatchedId = null;
let prevTurretYaw = null;
let prevShifting = false;
let prevReloadTimer = 0;
let prevReloadMax = 0;
let desiredAimYaw = null;
let desiredAimPitch = 0;
let wasSelfAlive = false;
let lastZoomActive = false;
let hitMarker = null; // { outcome, damage, timer }
const damageIndicators = [];
const killFeed = [];

function pushDamageIndicator(attackerId, outcome, fallbackPos = null) {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId);
  const att = latestSnap?.tanks?.find((t) => t.id === attackerId);
  const srcPos = att?.pos || fallbackPos;
  if (!self || !srcPos) return;
  const dx = srcPos[0] - self.pos[0];
  const dz = srcPos[2] - self.pos[2];
  const attYaw = Math.atan2(-dx, -dz);
  const refYaw = desiredAimYaw ?? self.turretYaw;
  // Positive relAngle means attacker is to the right of camera view
  const relAngle = -wrapAngle(attYaw - refYaw);
  damageIndicators.push({ relAngle, worldYaw: attYaw, outcome, timer: 2.6, maxTimer: 2.6 });
  if (damageIndicators.length > 6) damageIndicators.shift();
}

function computeEventDistScale(evtPos) {
  if (!evtPos || !latestSnap?.tanks?.length) return 0;
  const self = latestSnap.tanks.find((t) => t.id === watchedTankId) || latestSnap.tanks[0];
  if (!self) return 0;
  const d = Math.hypot(evtPos[0] - self.pos[0], evtPos[2] - self.pos[2]);
  if (d > 360) return 0;
  return Math.max(0.18, 1.0 - (d / 360) * 0.82);
}

function handleEvents(events) {
  for (const evt of events || []) {
    if (evt.type === 'shot') {
      renderer.triggerMuzzleFlash(evt.tankId);
      if (evt.pos) renderer.spawnMuzzleSmoke(evt.pos, evt.dir);
      if (evt.tankId === watchedTankId) {
        const isAuto = Boolean(evt.isAutocannon);
        audio.playCannon(evt.ammoType, 1.0, isAuto);
        renderer.triggerShake(isAuto ? 0.08 : (lastZoomActive ? 0.14 : 0.38));
      } else if (evt.pos) {
        const scale = computeEventDistScale(evt.pos);
        if (scale > 0.16) audio.playCannon(evt.ammoType, scale * 0.65, Boolean(evt.isAutocannon));
      }
    } else if (evt.type === 'groundHit') {
      if (evt.pos) {
        const isHe = evt.kind === 'he';
        renderer.spawnGroundImpact(evt.pos, isHe);
        const scale = computeEventDistScale(evt.pos);
        if (scale > 0.14) audio.playGroundImpact(isHe, scale * 0.85);
      }
    } else if (evt.type === 'buildingDamage') {
      if (evt.pos) {
        renderer.spawnBuildingFx(evt.pos, evt.w, evt.d, evt.h, evt.kind, false);
        const scale = computeEventDistScale(evt.pos);
        if (scale > 0.14) audio.playBuildingHit(scale);
        if (evt.transitioned && scale > 0.25) renderer.triggerShake(0.24 * scale);
      }
    } else if (evt.type === 'buildingCollapse') {
      if (evt.pos) {
        const isLarge = evt.kind === 'house' || evt.kind === 'ruin' || evt.kind === 'church' || evt.kind === 'tower';
        renderer.spawnBuildingFx(evt.pos, evt.w, evt.d, evt.h, evt.kind, true);
        const scale = computeEventDistScale(evt.pos);
        if (scale > 0.12) audio.playBuildingCollapse(scale, isLarge);
        if (scale > 0.2) renderer.triggerShake((isLarge ? 0.42 : 0.22) * scale);
      }
    // 同軸機銃は効果がなかったため廃止（歩兵戦流用向けに保持）
    // } else if (evt.type === 'mgShot' && evt.tankId === watchedTankId) {
    //   audio.playMg();
    } else if (evt.type === 'smoke' && evt.tankId === watchedTankId) {
      audio.playSmoke();
    } else if (evt.type === 'ricochet') {
      if (evt.tankId === watchedTankId) {
        lastHitFeedback = { zone: evt.zone || 'front', outcome: 'ricochet', timer: 1.3 };
        renderer.triggerShake(0.22);
        pushDamageIndicator(evt.attackerId, 'ricochet', evt.pos);
      }
      if (evt.attackerId === watchedTankId) {
        hitMarker = { outcome: 'ricochet', damage: 0, timer: 0.55 };
      }
      if (evt.tankId === watchedTankId || evt.attackerId === watchedTankId) {
        audio.playRicochet();
        showToast(evt.attackerId === watchedTankId ? `跳弾! (${evt.angleDeg}°)` : '弾いた！', '#ffd24d', 1.4);
      }
      if (evt.pos) renderer.spawnRicochetSparks(evt.pos);
    } else if (evt.type === 'penetration') {
      if (evt.tankId === watchedTankId) {
        lastHitFeedback = { zone: evt.zone || 'front', outcome: 'pen', timer: 1.4 };
        renderer.triggerShake(0.65);
        pushDamageIndicator(evt.attackerId, 'pen', evt.pos);
      }
      if (evt.attackerId === watchedTankId) {
        hitMarker = { outcome: 'pen', damage: evt.damage || 0, timer: 0.6 };
      }
      if (evt.tankId === watchedTankId || evt.attackerId === watchedTankId) {
        audio.playHit(evt.tankId === watchedTankId);
        if (evt.attackerId === watchedTankId) showToast(`貫通！ -${evt.damage}`, '#4dff91', 1.2);
      }
      if (evt.pos) renderer.spawnPenetrationSparks(evt.pos);
    } else if (evt.type === 'trackBroken' && evt.tankId === watchedTankId) {
      audio.playTrackBreak();
      showToast('履帯破損！15秒で自動修復', '#ff8e82', 2.4);
    } else if (evt.type === 'moduleDamaged' && evt.tankId === watchedTankId) {
      showToast(evt.module === 'turret' ? '砲塔リング損傷！帰還修理が必要' : 'エンジン損傷！帰還修理が必要', '#ff8e82', 2.8);
    } else if (evt.type === 'commanderInjured' && evt.tankId === watchedTankId) {
      injuryFlash = 1.1;
      viewMode = 'gunner';
      showToast('車長負傷！帰還するまで砲手視点のみ', '#ff5b4d', 3.0);
    } else if (evt.type === 'repaired' && evt.tankId === watchedTankId) {
      audio.playRepair();
      showToast('帰還修理・補給完了！', '#4dff91', 2.2);
    } else if (evt.type === 'kill') {
      const distScale = computeEventDistScale(evt.pos);
      const expScale = evt.tankId === watchedTankId || evt.attackerId === watchedTankId
        ? 1.0
        : Math.max(0.35, distScale);
      audio.playExplosion(expScale);
      renderer.spawnKillExplosion(evt.pos, evt.tankId);
      if (expScale > 0.25) renderer.triggerShake(0.55 * expScale);
      if (evt.attackerId === watchedTankId) {
        hitMarker = { outcome: 'kill', damage: 0, timer: 0.85 };
        showToast('撃破！', '#4dff91', 1.8);
      }
      const victim = latestSnap?.tanks?.find((t) => t.id === evt.tankId);
      const killer = latestSnap?.tanks?.find((t) => t.id === evt.attackerId);
      killFeed.push({
        killer: killer?.name || '???',
        victim: victim?.name || `#${evt.tankId}`,
        isPlayerKill: evt.attackerId === watchedTankId,
        isPlayerDeath: evt.tankId === watchedTankId,
        timer: 6.0,
      });
      if (killFeed.length > 4) killFeed.shift();
    }
  }
}

function getSmokeClouds(snapshot) {
  return (snapshot?.smokeClouds || []).map((s) => ({
    x: s.x,
    y: s.y,
    z: s.z,
    radius: s.r,
    life: s.a,
  }));
}

function computePenPreview(snapshot, self) {
  if (!snapshot?.rules?.showPenMarker || !self?.alive) return null;
  const spec = getTankSpec(self.tankType);
  const muzzleVel = self.ammoType === 'he' ? spec.heMuzzleVel : spec.apMuzzleVel;
  if (!muzzleVel || muzzleVel <= 0) return null;

  const dir = getGunDir(self.turretYaw, self.gunPitch);
  const muzzleDist = spec.size.barrelL + 0.6;
  const startY = self.pos[1] + spec.size.h + spec.size.turretH * 0.48;
  const originX = self.pos[0] + dir.x * muzzleDist;
  const originY = startY + dir.y * muzzleDist;
  const originZ = self.pos[2] + dir.z * muzzleDist;
  const isTeamMode = snapshot.mode?.isTeamMode !== false;

  const candidates = [];
  for (const t of snapshot.tanks) {
    if (t.id === self.id || !t.alive) continue;
    if (isTeamMode && t.team === self.team) continue;
    candidates.push(t);
  }
  if (candidates.length === 0) return null;

  const smokeClouds = getSmokeClouds(snapshot);
  const vp = { x: self.pos[0], y: self.pos[1] + (self.hatchOpen ? 3.4 : 2.6), z: self.pos[2] };

  // 14-step ballistic ray trace matching TankWorld.fireMainGun() & _stepProjectiles()
  const steps = 14;
  const maxTime = Math.min(1.5, 750 / muzzleVel);
  const stepDt = maxTime / steps;
  let px = originX;
  let py = originY;
  let pz = originZ;
  let vx = dir.x * muzzleVel;
  let vy = dir.y * muzzleVel;
  let vz = dir.z * muzzleVel;

  for (let s = 0; s < steps; s++) {
    const p0 = { x: px, y: py, z: pz };
    vy -= GRAVITY * stepDt;
    px += vx * stepDt;
    py += vy * stepDt;
    pz += vz * stepDt;
    const p1 = { x: px, y: py, z: pz };

    let bestHit = null;
    let bestTarget = null;
    for (const t of candidates) {
      const h = raycastTankHit(p0, p1, t);
      if (h && (!bestHit || h.t < bestHit.t)) {
        bestHit = h;
        bestTarget = t;
      }
    }
    const mapId = snapshot.mapId || rules.mapId;
    if (bestHit && bestTarget && !raycastTankCover(p0, bestHit.impactPos, snapshot.buildingStates, mapId)) {
      const tp = { x: bestTarget.pos[0], y: bestTarget.pos[1] + 2.2, z: bestTarget.pos[2] };
      if (!hasTankLineOfSight(vp, bestHit.impactPos, smokeClouds, snapshot.buildingStates, mapId) && !hasTankLineOfSight(vp, tp, smokeClouds, snapshot.buildingStates, mapId)) {
        return null;
      }
      const distM = Math.hypot(bestHit.impactPos.x - originX, bestHit.impactPos.z - originZ);
      const evalRes = evaluateArmorHit({
        attackerSpec: spec,
        ammoType: self.ammoType,
        target: bestTarget,
        impactPos: bestHit.impactPos,
        incomingDir: { x: vx, y: vy, z: vz },
        distM,
        hitFace: bestHit.face,
        hitIsTurret: bestHit.isTurret,
      });
      return { ...evalRes, target: bestTarget };
    }
    if (py < getTankTerrainHeight(px, pz, mapId) || raycastTankCover(p0, p1, snapshot.buildingStates, mapId)) {
      return null;
    }
  }
  return null;
}

function computeTargetInfo(snapshot, self, penPreview, renderer, viewW, viewH) {
  if (!snapshot || !self?.alive) return null;
  const isTeamMode = snapshot.mode?.isTeamMode !== false;
  const clouds = getSmokeClouds(snapshot);
  const vp = { x: self.pos[0], y: self.pos[1] + (self.hatchOpen ? 3.4 : 2.6), z: self.pos[2] };
  const aimedId = penPreview?.target?.alive ? penPreview.target.id : null;
  const visible = [];

  for (const t of snapshot.tanks || []) {
    if (t.id === self.id || !t.alive) continue;
    if (isTeamMode && t.team === self.team) continue;

    const isAimed = t.id === aimedId;
    if (!isAimed) {
      const sp = renderer.projectToScreen([t.pos[0], t.pos[1] + 2.2, t.pos[2]]);
      if (!sp?.inFront || sp.x < 0 || sp.x > viewW || sp.y < 0 || sp.y > viewH) continue;
      const tp = { x: t.pos[0], y: t.pos[1] + 2.2, z: t.pos[2] };
      if (!hasTankLineOfSight(vp, tp, clouds, snapshot.buildingStates, snapshot.mapId || rules.mapId)) continue;
    }

    const distM = isAimed && penPreview?.distM != null
      ? penPreview.distM
      : Math.round(Math.hypot(t.pos[0] - self.pos[0], t.pos[2] - self.pos[2]));
    visible.push({ tank: t, distM, aimed: isAimed });
  }

  if (visible.length === 0) return null;
  visible.sort((a, b) => (b.aimed ? 1 : 0) - (a.aimed ? 1 : 0) || a.distM - b.distM);
  return {
    contacts: visible.slice(0, 3),
    marker: penPreview?.marker || null,
  };
}

function computeRangefinder(snapshot, self, opts = {}) {
  if (!snapshot || !self?.alive) return null;
  const {
    viewMode = 'external',
    desiredAimYaw,
    desiredAimPitch,
    commanderLookYaw,
    commanderLookPitch,
    isAiWatch = false,
  } = opts;
  const spec = getTankSpec(self.tankType);
  const sz = spec.size;
  const mapId = snapshot.mapId || rules.mapId;
  const turretBaseY = self.pos[1] + sz.h * 0.96;

  let yaw;
  let pitch;
  let originY;
  if (viewMode === 'commander') {
    yaw = isAiWatch ? self.turretYaw : (commanderLookYaw ?? desiredAimYaw ?? self.turretYaw);
    pitch = isAiWatch ? self.gunPitch : (commanderLookPitch ?? desiredAimPitch ?? self.gunPitch);
    const open = Boolean(self.hatchOpen && !self.commanderInjured);
    originY = turretBaseY + sz.turretH + (open ? 1.05 : 0.55);
  } else {
    yaw = isAiWatch ? self.turretYaw : (desiredAimYaw ?? self.turretYaw);
    pitch = isAiWatch ? self.gunPitch : (desiredAimPitch ?? self.gunPitch);
    originY = turretBaseY + sz.turretH * 0.56;
  }

  const dir = getGunDir(yaw, pitch);
  const p0 = {
    x: self.pos[0] + dir.x * 1.2,
    y: originY + dir.y * 1.2,
    z: self.pos[2] + dir.z * 1.2,
  };
  const maxDist = 1000;
  const p1 = {
    x: p0.x + dir.x * maxDist,
    y: p0.y + dir.y * maxDist,
    z: p0.z + dir.z * maxDist,
  };

  let bestT = Infinity;
  let hitKind = null;
  for (const t of snapshot.tanks || []) {
    if (t.id === self.id || !t.alive) continue;
    const h = raycastTankHit(p0, p1, t);
    if (h && h.t < bestT) {
      bestT = h.t;
      hitKind = 'tank';
    }
  }

  const cover = raycastTankCover(p0, p1, snapshot.buildingStates, mapId);
  if (cover && cover.t < bestT) {
    let ct = cover.t;
    if (cover.kind === 'terrain') {
      let lo = Math.max(0, ct - 1 / 48);
      let hi = ct;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) * 0.5;
        const mx = p0.x + (p1.x - p0.x) * mid;
        const my = p0.y + (p1.y - p0.y) * mid;
        const mz = p0.z + (p1.z - p0.z) * mid;
        if (my < getTankTerrainHeight(mx, mz, mapId) + 0.15) hi = mid;
        else lo = mid;
      }
      ct = hi;
    }
    if (ct < bestT) {
      bestT = ct;
      hitKind = cover.kind;
    }
  }

  return bestT < Infinity ? { distM: Math.max(1, Math.round(bestT * maxDist)), kind: hitKind } : null;
}

function renderResult(match) {
  if (!resultOverlay) return;
  if (!match?.ended || !match?.result) {
    resultOverlay.classList.add('hidden');
    return;
  }
  const r = match.result;
  const sig = JSON.stringify([r.winner, r.elapsedSec, r.players]);
  resultOverlay.classList.remove('hidden');
  if (sig === lastResultSig) return;
  lastResultSig = sig;
  resultWinnerEl.textContent = r.winner === 'blue' ? 'BLUE TEAM WIN!' : r.winner === 'red' ? 'RED TEAM WIN!' : r.winner === 'DRAW' ? 'DRAW' : `WINNER: ${r.winner}`;
  resultWinnerEl.className = `result-title ${r.winner === 'blue' ? 'blue' : r.winner === 'red' ? 'red' : 'draw'}`;
  resultSubtitleEl.textContent = `${r.modeName} | BLUE ${r.teams.blue} - ${r.teams.red} RED`;
  resultTbodyEl.innerHTML = '';
  r.players.forEach((p, idx) => {
    const tr = document.createElement('tr');
    [
      idx + 1,
      `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}`,
      p.team.toUpperCase(),
      p.tankType.toUpperCase(),
      p.kills,
      p.deaths,
      p.captures,
      p.damageDealt,
      p.score,
    ].forEach((val) => {
      const td = document.createElement('td');
      td.textContent = String(val);
      tr.appendChild(td);
    });
    resultTbodyEl.appendChild(tr);
  });
}

if (isOnline) {
  const connectTankWs = () => {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    tankWs = new WebSocket(`${proto}//${location.host}`);
    tankWs.addEventListener('open', () => {
      tankWs.send(JSON.stringify({
        type: 'tankHello',
        role: isAiWatch ? 'spectator' : 'player',
        slotId: isAiWatch ? null : onlineSlotId,
        name: pilotName,
      }));
    });
    tankWs.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'tankState') {
        latestSnap = msg;
        handleEvents(msg.events);
      } else if (msg.type === 'tankKicked') {
        showToast('管理者により退席しました', '#ff7a6b', 4.0);
        setTimeout(() => { location.href = './tank.html'; }, 1600);
      }
    });
    tankWs.addEventListener('close', () => setTimeout(connectTankWs, 1200));
  };
  connectTankWs();
} else {
  transport.onSnapshot((snap) => {
    latestSnap = snap;
    handleEvents(snap.events);
  });
  transport.start();
}

function resize() {
  renderer.resize(window.innerWidth, window.innerHeight);
  hud.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

let lastMs = performance.now();
let lastRenderMs = 0;
let renderDtAcc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;
  if (toast && toast.timer > 0) toast.timer = Math.max(0, toast.timer - dt);
  if (injuryFlash > 0) injuryFlash = Math.max(0, injuryFlash - dt * 1.1);
  if (lastHitFeedback && lastHitFeedback.timer > 0) {
    lastHitFeedback.timer = Math.max(0, lastHitFeedback.timer - dt);
    if (lastHitFeedback.timer <= 0) lastHitFeedback = null;
  }
  if (hitMarker && hitMarker.timer > 0) {
    hitMarker.timer = Math.max(0, hitMarker.timer - dt);
    if (hitMarker.timer <= 0) hitMarker = null;
  }
  for (let i = damageIndicators.length - 1; i >= 0; i--) {
    damageIndicators[i].timer -= dt;
    if (damageIndicators[i].timer <= 0) damageIndicators.splice(i, 1);
  }
  for (let i = killFeed.length - 1; i >= 0; i--) {
    killFeed[i].timer -= dt;
    if (killFeed[i].timer <= 0) killFeed.splice(i, 1);
  }

  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId) || latestSnap?.tanks?.[0] || null;
  if (self && tabTankLabel && isAiWatch) {
    tabTankLabel.textContent = `#${self.id} ${self.name}`;
  }
  if (self?.commanderInjured && viewMode === 'commander') viewMode = 'gunner';
  if (!self?.alive) {
    padLtGunnerActive = false;
    padBinoToggle = false;
  } else if (!self.hatchOpen || self.commanderInjured) {
    padBinoToggle = false;
  }

  // Gamepad polling
  const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
  const dead = (v, dz = 0.1) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
  let padThrottle = 0, padSteer = 0, padTurretYaw = 0, padGunPitch = 0, padFire = false, padLbHeld = false, padRbHeld = false;
  if (pad) {
    padSteer = dead(pad.axes[0] || 0);
    padThrottle = -dead(pad.axes[1] || 0);
    padTurretYaw = dead(pad.axes[2] || 0);
    padGunPitch = -dead(pad.axes[3] || 0);
    padFire = (pad.buttons[7]?.value || 0) > 0.25;
    padLbHeld = Boolean(pad.buttons[4]?.pressed);
    padRbHeld = Boolean(pad.buttons[5]?.pressed);
    // 左ボタン (buttons[2], Xbox X / Switch Y) は将来拡張（同軸機銃・歩兵戦等）用に空き予約
    // padMg = Boolean(pad.buttons[2]?.pressed);
    const edge = (k, cur) => { const fire = cur && !prevPad[k]; prevPad[k] = cur; return fire; };
    if (edge('start', Boolean(pad.buttons[9]?.pressed))) togglePause();
    if (edge('lt', (pad.buttons[6]?.value || 0) > 0.30) && !pauseOpen) {
      triggerOpticsCycle(self);
    }
    if (edge('y', Boolean(pad.buttons[3]?.pressed))) applyGearStep(1, self);
    if (edge('a', Boolean(pad.buttons[0]?.pressed))) applyGearStep(-1, self);
    if (edge('b', Boolean(pad.buttons[1]?.pressed))) edges.deploySmoke = true;
    if (edge('l3', Boolean(pad.buttons[10]?.pressed))) triggerNeutralBrake();
    if (edge('r3', Boolean(pad.buttons[11]?.pressed))) cycleView();
    if (edge('up', Boolean(pad.buttons[12]?.pressed))) toggleFollowDrive();
    if (edge('down', Boolean(pad.buttons[13]?.pressed))) edges.toggleHatch = true;
    if (edge('left', Boolean(pad.buttons[14]?.pressed))) cycleView();
    if (edge('right', Boolean(pad.buttons[15]?.pressed))) edges.toggleAmmo = true;
  }

  const kbThrottle = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const kbSteer = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const holdZoom = !pauseOpen && (mouseZoom || touchZoom || keys.has('ShiftLeft') || keys.has('ShiftRight'));
  // In casual external view, LT press or holdZoom peeks into optical gunner scope
  let effectiveView = viewMode;
  if (debugZoomMode === 'binoculars') effectiveView = 'commander';
  else if (viewMode === 'external' && (holdZoom || padLtGunnerActive) && rules.allowExternalView) effectiveView = 'gunner';
  const selfSpec = getTankSpec(self?.tankType);
  const currentScopeMag = getActiveScopeMag(selfSpec, viewMode === 'gunner' && holdZoom);
  const gunnerOpticsActive = effectiveView === 'gunner';
  const binoActive = effectiveView === 'commander' && Boolean(self?.hatchOpen && !self?.commanderInjured) && (debugZoomMode === 'binoculars' || holdZoom || padBinoToggle);
  const zoomActive = !pauseOpen && (binoActive || gunnerOpticsActive);
  updateDebugBarUi(effectiveView, zoomActive, self);
  updateTouchUi(self, effectiveView, zoomActive, currentScopeMag);

  lastZoomActive = zoomActive;
  const sens = gunnerOpticsActive ? Math.max(0.22, 0.72 / currentScopeMag) : (zoomActive ? 0.36 : 1.0);
  const yawStep = (padTurretYaw * 1.65 * dt + mouseYawDelta * 0.0028 + touchAimYawDelta * 0.0042) * sens;
  const pitchStep = (padGunPitch * 1.15 * dt - mousePitchDelta * 0.0020 - touchAimPitchDelta * 0.0032) * sens;
  mouseYawDelta = 0; mousePitchDelta = 0; touchAimYawDelta = 0; touchAimPitchDelta = 0;

  if (self) {
    if (desiredAimYaw == null || self.id !== prevWatchedId || isAiWatch || (!wasSelfAlive && self.alive)) {
      desiredAimYaw = self.turretYaw;
      desiredAimPitch = self.gunPitch;
    } else if (!pauseOpen) {
      desiredAimYaw = wrapAngle(desiredAimYaw - yawStep);
      desiredAimPitch = Math.max(-0.36, Math.min(0.52, desiredAimPitch + pitchStep));
      if (effectiveView === 'gunner' && selfSpec?.casemateYawLimitDeg > 0) {
        const lim = (selfSpec.casemateYawLimitDeg * Math.PI) / 180;
        const rel = wrapAngle(desiredAimYaw - self.hullYaw);
        if (Math.abs(rel) > lim) desiredAimYaw = wrapAngle(self.hullYaw + Math.sign(rel) * lim);
      }
    }
    wasSelfAlive = Boolean(self.alive);
  }

  if (viewMode === 'commander' && !zoomActive && self) {
    commanderLookYaw = desiredAimYaw ?? self.turretYaw;
    commanderLookPitch = Math.max(-0.4, Math.min(0.65, desiredAimPitch));
  }

  if (emergencyBrakeTimer > 0) {
    emergencyBrakeTimer = Math.max(0, emergencyBrakeTimer - dt);
    if (!self || !self.alive || Math.abs(self.speed) < 0.25) emergencyBrakeTimer = 0;
  }
  const rawX = Math.max(-1, Math.min(1, kbSteer + padSteer + touchSteer));
  const rawY = Math.max(-1, Math.min(1, kbThrottle + padThrottle + touchThrottle));
  const driveOut = computeTankDriveInput({
    rawX,
    rawY,
    followDrive,
    camYaw: desiredAimYaw ?? (self ? self.turretYaw : 0),
    hullYaw: self ? self.hullYaw : 0,
    speed: self ? self.speed : 0,
    gearNotch: self ? (self.gearNotch || 0) : 0,
    lbHeld: padLbHeld,
    rbHeld: padRbHeld,
  });
  if (!isAiWatch && !pauseOpen) {
    if (driveOut.gearNeutral) edges.gearNeutral = true;
    if (driveOut.brake && !(padLbHeld && padRbHeld)) {
      emergencyBrakeTimer = Math.max(emergencyBrakeTimer, 0.65);
    }
    if (edges.gearStepUp || edges.gearStepDown) emergencyBrakeTimer = 0;
  }
  const brakeActive = Boolean(driveOut.brake || emergencyBrakeTimer > 0);

  if (!isAiWatch) {
    const nextIn = pauseOpen ? {} : {
      throttle: brakeActive ? 0 : driveOut.throttle,
      steer: driveOut.steer,
      brake: brakeActive,
      aimYaw: desiredAimYaw ?? (self ? self.turretYaw : 0),
      aimPitch: desiredAimPitch,
      fireMain: mouseFire || padFire || touchFire || keys.has('Space'),
      // 同軸機銃は効果がなかったため廃止（歩兵戦流用向けに保持）
      fireMg: false,
      isGunnerZoomed: gunnerOpticsActive,
      isBinoculars: binoActive,
      toggleHatch: edges.toggleHatch,
      toggleAmmo: edges.toggleAmmo,
      deploySmoke: edges.deploySmoke,
      respawn: edges.respawn,
      gearStepUp: edges.gearStepUp,
      gearStepDown: edges.gearStepDown,
      gearNeutral: edges.gearNeutral,
    };
    if (isOnline) {
      if (tankWs?.readyState === 1 && (now - lastWsInputMs >= 16 || edges.toggleHatch || edges.toggleAmmo || edges.deploySmoke || edges.respawn || edges.gearStepUp || edges.gearStepDown || edges.gearNeutral)) {
        lastWsInputMs = now;
        tankWs.send(JSON.stringify({ type: 'tankInput', slotId: onlineSlotId, ...nextIn }));
      }
    } else {
      transport?.setPlayerInput(nextIn);
    }
  }
  edges.toggleHatch = false;
  edges.toggleAmmo = false;
  edges.deploySmoke = false;
  edges.respawn = false;
  edges.gearStepUp = false;
  edges.gearStepDown = false;
  edges.gearNeutral = false;

  const matchEnded = Boolean(latestSnap?.match?.ended);
  if (matchEnded) {
    if (!wasEnded) { wasEnded = true; finishElapsed = 0; }
    else finishElapsed += dt;
  }

  // Option B: Uniform 30fps render cap when >= 10 tanks (sim/inputs remain 60Hz!)
  renderDtAcc += dt;
  const tankCount = latestSnap?.tanks?.length || 0;
  const cap30 = tankCount >= 10;
  if (cap30 && lastRenderMs > 0 && (now - lastRenderMs) < 32.5) {
    renderResult(matchEnded && finishElapsed >= 1.8 ? latestSnap.match : null);
    requestAnimationFrame(frame);
    return;
  }
  const renderDt = Math.min(0.08, renderDtAcc);
  renderDtAcc = 0;
  lastRenderMs = now;

  const rendered = renderer.render(latestSnap, {
    playerId: watchedTankId,
    viewMode: effectiveView,
    zoomActive,
    scopeMag: currentScopeMag,
    desiredAimYaw: isAiWatch ? undefined : (desiredAimYaw ?? undefined),
    desiredAimPitch: isAiWatch ? undefined : desiredAimPitch,
    commanderLookYaw,
    commanderLookPitch,
    cinematicOrbit: finishElapsed,
  }, renderDt);

  if (self) {
    const spec = getTankSpec(self.tankType);
    const speedRatio = Math.abs(self.speed) / Math.max(1, spec.maxSpeedFwd);
    if (self.id !== prevWatchedId) {
      prevWatchedId = self.id;
      prevTurretYaw = self.turretYaw;
      prevShifting = Boolean(self.shifting);
      prevReloadTimer = self.reloadTimer || 0;
      prevReloadMax = self.reloadMax || 0;
    }
    const turretYawSpeed = prevTurretYaw == null ? 0 : Math.abs(wrapAngle(self.turretYaw - prevTurretYaw)) / Math.max(0.008, dt);
    const turretMoving = self.alive && turretYawSpeed > 0.07;
    if (self.alive && self.shifting && !prevShifting) {
      audio.playShift();
    }
    if (!self.alive) {
      prevReloadTimer = self.reloadTimer || 0;
      prevReloadMax = self.reloadMax || 0;
    } else if (prevReloadTimer > 0 && (self.reloadTimer || 0) <= 0 && prevReloadMax > 0.5) {
      audio.playReloadReady();
    }
    const throttleLoad = Math.min(1, Math.abs(driveOut.throttle) + Math.abs(driveOut.steer) * 0.35 + Math.abs(self.gearNotch || 0) * 0.25);
    audio.updateMotion({
      speedRatio,
      throttleLoad,
      alive: self.alive,
      pivotTurning: Boolean(self.pivotTurning),
      turretMoving,
      engineDamaged: Boolean(self.engineDamaged),
      turretDamaged: Boolean(self.turretDamaged),
    });
    prevTurretYaw = self.turretYaw;
    prevShifting = Boolean(self.shifting);
    prevReloadTimer = self.reloadTimer || 0;
    prevReloadMax = self.reloadMax || 0;
    const disp = (gunnerOpticsActive ? 0.0022 : 0.011) + speedRatio * 0.028 * (1 - spec.stabilizer);
    const penPreview = computePenPreview(latestSnap, self);
    const targetInfo = computeTargetInfo(latestSnap, self, penPreview, renderer, hud.width, hud.height);
    const rangefinder = computeRangefinder(latestSnap, self, {
      viewMode: effectiveView,
      desiredAimYaw,
      desiredAimPitch,
      commanderLookYaw,
      commanderLookPitch,
      isAiWatch,
    });
    let topLeftOffsetY = 14;
    if (isTouch) {
      topLeftOffsetY = 0;
    } else {
      if (showDebugBar && tankDebugBar) {
        topLeftOffsetY = Math.max(topLeftOffsetY, Math.ceil(tankDebugBar.getBoundingClientRect().bottom) + 8);
      }
      if (isAiWatch && tankAiBar) {
        topLeftOffsetY = Math.max(topLeftOffsetY, Math.ceil(tankAiBar.getBoundingClientRect().bottom) + 8);
      }
    }
    hud.draw({
      snapshot: latestSnap,
      self,
      aimScreen: rendered.aimScreen,
      targetScreen: rendered.targetScreen,
      yawLag: rendered.yawLag,
      projectedEnemies: rendered.projectedEnemies,
      projectedCaps: rendered.projectedCaps,
      viewMode: effectiveView,
      zoomActive,
      scopeMag: currentScopeMag,
      dispersionRad: disp,
      penPreview,
      targetInfo,
      rangefinder,
      lastHit: lastHitFeedback,
      hitMarker,
      damageIndicators,
      killFeed,
      isTouch,
      topLeftOffsetY,
      toast,
      injuryFlash,
      finishOverlay: matchEnded ? { progress: Math.min(1, finishElapsed / 1.8) } : null,
    });
  }

  renderResult(matchEnded && finishElapsed >= 1.8 ? latestSnap.match : null);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

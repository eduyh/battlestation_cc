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
import { attachViewportSync } from '../viewportSync.js';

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
const splitParam = params.get('split');
const splitIds = (!isTouch && !isOnline && splitParam)
  ? splitParam.split(',').map((v) => Number.parseInt(v.trim(), 10)).filter((n) => Number.isFinite(n) && n >= 1).slice(0, 4)
  : [];
const spectateParam = (params.get('spectate') || '').trim().toLowerCase();
const isSpectateParam = spectateParam === '1' || spectateParam === 'single' || spectateParam === 'split2' || spectateParam === 'split4';
const isLocalSplit = splitIds.length >= 2;
const isOnlineSpectator = isOnline && isSpectateParam;
const isAiWatch = isSpectateParam || (!isLocalSplit && !isOnline && Array.isArray(customSlots) && customSlots[0]?.controller === 'ai');
const isServerPlayer = isOnline && !isAiWatch;
const isSplit = isLocalSplit || isOnlineSpectator;
const showDebugBar = params.get('debug') === 'force' || (!isTouch && !isLocalSplit && !isOnlineSpectator && !isServerPlayer && params.get('debug') === '1');
const isExternalAllowed = () => Boolean(latestSnap?.rules ? latestSnap.rules.allowExternalView : rules.allowExternalView);
let spectatorLayout = spectateParam === 'split4' ? 'split4' : (spectateParam === 'split2' ? 'split2' : 'single');
let spectatorPage = 0;
function getSpectatorPaneCount() {
  return spectatorLayout === 'split4' ? 4 : (spectatorLayout === 'split2' ? 2 : 1);
}

const gameContainer = document.getElementById('game-container');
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
const tabTankTitle = document.getElementById('tab-tank-title');
const tabSpecLayouts = document.getElementById('tab-spec-layouts');
const tabSpecLayoutBtns = Array.from(document.querySelectorAll('[data-spec-layout]'));
const tabTankLabel = document.getElementById('tab-tank-label');
const tabTankAutoBtn = document.getElementById('tab-tank-auto');
const tabTankEndBtn = document.getElementById('tab-tank-end');
const pauseOverlay = document.getElementById('pause-menu-overlay');
const resultOverlay = document.getElementById('result-overlay');
const resultWinnerEl = document.getElementById('result-winner');
const resultSubtitleEl = document.getElementById('result-subtitle');
const resultTbodyEl = document.getElementById('result-tbody');
const btnRematch = document.getElementById('btn-rematch');
const btnReturnLobbyAll = document.getElementById('btn-return-lobby-all');
const resultHostWaitEl = document.getElementById('result-host-wait');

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

function createPaneState(tankId, idx = 0) {
  return {
    idx,
    tankId,
    viewMode: isAiWatch ? 'external' : (rules.allowExternalView ? 'external' : 'commander'),
    debugZoomMode: null,
    scopeMagIdx: 0,
    followDrive: params.has('follow') ? params.get('follow') !== '0' : (presetKey === 'casual' || presetKey === 'mobile'),
    padLtGunnerActive: false,
    padBinoToggle: false,
    emergencyBrakeTimer: 0,
    commanderLookYaw: null,
    commanderLookPitch: 0,
    desiredAimYaw: null,
    desiredAimPitch: 0,
    gunnerUsedPadAim: false,
    gunnerMouseCatchup: false,
    prevHullYaw: null,
    wasSelfAlive: false,
    lastZoomActive: false,
    prevTankId: null,
    prevTurretYaw: null,
    prevShifting: false,
    prevReloadTimer: 0,
    prevReloadMax: 0,
    edges: {
      toggleHatch: false,
      toggleAmmo: false,
      deploySmoke: false,
      respawn: false,
      toggleView: false,
      gearStepUp: false,
      gearStepDown: false,
      gearNeutral: false,
    },
    prevPad: {},
    toast: null,
    injuryFlash: 0,
    lastHit: null,
    hitMarker: null,
    damageIndicators: [],
    manualViewOverride: false,
  };
}

let panes = (isLocalSplit
  ? splitIds
  : isOnlineSpectator
    ? Array.from({ length: getSpectatorPaneCount() }, (_, i) => i + 1)
    : [isOnline && !isAiWatch ? onlineSlotId : 1]
).map((id, idx) => createPaneState(id, idx));
let primaryPane = panes[0];
const isSplitView = () => panes.length >= 2;
function applySpectatorQuality() {
  if (panes.length >= 3) renderer.setMaxPixelRatio(1.25);
  else if (isTouch && !isAiWatch) renderer.setMaxPixelRatio(1.0);
  else renderer.setMaxPixelRatio(2);
}
applySpectatorQuality();

const transport = isOnline ? null : new TankLocalTransport({ rules, presetKey, customSlots });
let tankWs = null;
let lastWsInputMs = 0;
let latestSnap = null;
let watchedTankId = primaryPane.tankId;
let viewMode = primaryPane.viewMode;
let debugZoomMode = null; // null | 'binoculars'
let scopeMagIdx = 0;
let followDrive = primaryPane.followDrive;
let padLtGunnerActive = false;
let padBinoToggle = false;
let emergencyBrakeTimer = 0;

function syncPrimaryToGlobals() {
  primaryPane.tankId = watchedTankId;
  primaryPane.viewMode = viewMode;
  primaryPane.debugZoomMode = debugZoomMode;
  primaryPane.scopeMagIdx = scopeMagIdx;
  primaryPane.followDrive = followDrive;
  primaryPane.padLtGunnerActive = padLtGunnerActive;
  primaryPane.padBinoToggle = padBinoToggle;
  primaryPane.emergencyBrakeTimer = emergencyBrakeTimer;
  primaryPane.commanderLookYaw = commanderLookYaw;
  primaryPane.commanderLookPitch = commanderLookPitch;
}

function getTankMags(spec) {
  return Array.isArray(spec?.scopeMags) && spec.scopeMags.length > 0 ? spec.scopeMags : [2.5, 5.0];
}

function getActiveScopeMag(spec, holdHigh = false, magIdx = scopeMagIdx) {
  const mags = getTankMags(spec);
  if (mags.length === 1) return mags[0];
  return holdHigh ? mags[mags.length - 1] : mags[magIdx % mags.length];
}

function toggleScopeMag(step = 1, pane = primaryPane) {
  const self = latestSnap?.tanks?.find((t) => t.id === pane.tankId) || null;
  const spec = getTankSpec(self?.tankType);
  const mags = getTankMags(spec);
  if (mags.length <= 1) return;
  pane.scopeMagIdx = ((pane.scopeMagIdx + step) % mags.length + mags.length) % mags.length;
  if (pane === primaryPane) scopeMagIdx = pane.scopeMagIdx;
}

function updateAiAutoBtn() {
  if (!tabTankAutoBtn) return;
  const autoOn = !primaryPane.manualViewOverride;
  tabTankAutoBtn.textContent = autoOn ? '自動視点:ON' : '自動視点:OFF';
  tabTankAutoBtn.classList.toggle('btn-accent', autoOn);
}
updateAiAutoBtn();

function computePaneViewports(totalW, totalH, count) {
  if (count <= 1) return [{ x: 0, y: 0, w: totalW, h: totalH }];
  if (count === 2) {
    const h1 = Math.floor(totalH * 0.5);
    return [
      { x: 0, y: 0, w: totalW, h: h1 },
      { x: 0, y: h1, w: totalW, h: totalH - h1 },
    ];
  }
  const w1 = Math.floor(totalW * 0.5);
  const h1 = Math.floor(totalH * 0.5);
  return [
    { x: 0, y: 0, w: w1, h: h1 },
    { x: w1, y: 0, w: totalW - w1, h: h1 },
    { x: 0, y: h1, w: w1, h: totalH - h1 },
    { x: w1, y: h1, w: totalW - w1, h: totalH - h1 },
  ];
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

function showToast(text, color = '#ffe082', timer = 1.6, pane = primaryPane) {
  pane.toast = { text, color, timer };
  if (pane === primaryPane) toast = pane.toast;
}

function toggleFollowDrive(pane = primaryPane) {
  pane.followDrive = !pane.followDrive;
  if (pane === primaryPane) followDrive = pane.followDrive;
  showToast(
    pane.followDrive ? '追従走行 ON（カメラ基準）' : '追従走行 OFF（戦車操縦）',
    pane.followDrive ? '#7ec0ff' : '#ffd580',
    1.6,
    pane,
  );
}

function applyGearStep(dir, self, pane = primaryPane) {
  const action = resolveGearStepAction({
    dir,
    followDrive: pane.followDrive,
    speed: self?.speed || 0,
    gearNotch: self?.gearNotch || 0,
  });
  if (action === 'emergency_brake') {
    pane.edges.gearNeutral = true;
    pane.emergencyBrakeTimer = 0.7;
    showToast('急ブレーキ (N)', '#ff9e80', 0.9, pane);
  } else if (action === 'step_up') {
    pane.emergencyBrakeTimer = 0;
    pane.edges.gearStepUp = true;
  } else {
    pane.emergencyBrakeTimer = 0;
    pane.edges.gearStepDown = true;
  }
  if (pane === primaryPane) {
    emergencyBrakeTimer = pane.emergencyBrakeTimer;
    edges.gearNeutral = pane.edges.gearNeutral;
    edges.gearStepUp = pane.edges.gearStepUp;
    edges.gearStepDown = pane.edges.gearStepDown;
  }
}

function triggerNeutralBrake(pane = primaryPane) {
  pane.edges.gearNeutral = true;
  pane.emergencyBrakeTimer = 0.7;
  if (pane === primaryPane) {
    edges.gearNeutral = true;
    emergencyBrakeTimer = 0.7;
  }
  showToast('ニュートラル / 急ブレーキ', '#ff9e80', 0.9, pane);
}

function triggerOpticsCycle(self, pane = primaryPane) {
  const nextOptics = stepPadLtPress({
    viewMode: pane.viewMode,
    allowExternalView: isExternalAllowed(),
    hatchOpen: Boolean(self?.hatchOpen),
    commanderInjured: Boolean(self?.commanderInjured),
    mags: getTankMags(getTankSpec(self?.tankType)),
    padLtGunnerActive: pane.padLtGunnerActive,
    padBinoToggle: pane.padBinoToggle,
    scopeMagIdx: pane.scopeMagIdx,
  });
  pane.padLtGunnerActive = nextOptics.padLtGunnerActive;
  pane.padBinoToggle = nextOptics.padBinoToggle;
  pane.scopeMagIdx = nextOptics.scopeMagIdx;
  if (pane === primaryPane) {
    padLtGunnerActive = pane.padLtGunnerActive;
    padBinoToggle = pane.padBinoToggle;
    scopeMagIdx = pane.scopeMagIdx;
  }
  if (nextOptics.toast) showToast(nextOptics.toast, '#ffd580', 1.4, pane);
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

function getOrderedSpectatorTanks(list) {
  if (!Array.isArray(list)) return [];
  return list.slice().sort((a, b) => {
    const ah = a.controller === 'ai' ? 1 : 0;
    const bh = b.controller === 'ai' ? 1 : 0;
    return ah - bh || a.id - b.id;
  });
}

function syncSpectatorPaneTargets(list) {
  if (!isOnlineSpectator || !Array.isArray(list) || list.length === 0) return;
  const ordered = getOrderedSpectatorTanks(list);
  const count = panes.length;
  if (count <= 1) {
    if (!ordered.some((t) => t.id === watchedTankId)) {
      watchedTankId = ordered[0].id;
      primaryPane.tankId = watchedTankId;
    }
    return;
  }
  const pageCount = Math.max(1, Math.ceil(ordered.length / count));
  spectatorPage = ((spectatorPage % pageCount) + pageCount) % pageCount;
  const startIdx = spectatorPage * count;
  const tags = [];
  for (let i = 0; i < count; i++) {
    const tk = ordered[(startIdx + i) % ordered.length];
    panes[i].tankId = tk.id;
    tags.push(`#${tk.id}`);
  }
  watchedTankId = panes[0].tankId;
  if (tabTankLabel) {
    const pageTxt = pageCount > 1 ? ` (${spectatorPage + 1}/${pageCount})` : '';
    tabTankLabel.textContent = `${tags.join(' ')}${pageTxt}`;
  }
}

function syncSpecLayoutButtons() {
  for (const btn of tabSpecLayoutBtns) {
    btn.classList.toggle('btn-accent', btn.dataset.specLayout === spectatorLayout);
  }
}

function setSpectatorLayout(layout) {
  if (!isOnlineSpectator) return;
  const next = layout === 'split4' ? 'split4' : (layout === 'split2' ? 'split2' : 'single');
  if (next === spectatorLayout && panes.length === getSpectatorPaneCount()) return;
  const prevManual = Boolean(primaryPane?.manualViewOverride);
  const prevView = primaryPane?.viewMode || 'external';
  spectatorLayout = next;
  spectatorPage = 0;
  const count = getSpectatorPaneCount();
  panes = Array.from({ length: count }, (_, idx) => {
    const st = createPaneState(idx + 1, idx);
    st.manualViewOverride = prevManual;
    st.viewMode = prevView;
    return st;
  });
  primaryPane = panes[0];
  watchedTankId = primaryPane.tankId;
  applySpectatorQuality();
  syncSpecLayoutButtons();
  updateAiAutoBtn();
  if (latestSnap?.tanks) syncSpectatorPaneTargets(latestSnap.tanks);
}

function cycleWatchedTank(delta = 1) {
  const list = latestSnap?.tanks;
  if (!Array.isArray(list) || list.length === 0) return;
  if (isOnlineSpectator && isSplitView()) {
    const ordered = getOrderedSpectatorTanks(list);
    const pageCount = Math.max(1, Math.ceil(ordered.length / panes.length));
    spectatorPage = ((spectatorPage + delta) % pageCount + pageCount) % pageCount;
    syncSpectatorPaneTargets(list);
    return;
  }
  const idx = Math.max(0, list.findIndex((t) => t.id === watchedTankId));
  watchedTankId = list[((idx + delta) % list.length + list.length) % list.length].id;
  primaryPane.tankId = watchedTankId;
}

function getAllowedViews() {
  const self = latestSnap?.tanks?.find((t) => t.id === watchedTankId);
  const extOk = isAiWatch || isExternalAllowed();
  if (self?.commanderInjured) return extOk ? ['external', 'gunner'] : ['gunner'];
  return extOk ? ['external', 'commander', 'gunner'] : ['commander', 'gunner'];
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
  primaryPane.manualViewOverride = true;
  updateAiAutoBtn();
  padLtGunnerActive = false;
  padBinoToggle = false;
  if (mode === 'external' && (isAiWatch || isExternalAllowed())) {
    viewMode = 'external';
    debugZoomMode = null;
  } else if (mode === 'commander_open' || mode === 'external') {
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
  syncPrimaryToGlobals();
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

function getAllowedViewsForTank(tank) {
  const extOk = isAiWatch || isExternalAllowed();
  if (tank?.commanderInjured) return extOk ? ['external', 'gunner'] : ['gunner'];
  return extOk ? ['external', 'commander', 'gunner'] : ['commander', 'gunner'];
}

function cycleView(pane = primaryPane) {
  if (pane === primaryPane && isAiWatch) {
    pane.manualViewOverride = true;
    updateAiAutoBtn();
  }
  pane.debugZoomMode = null;
  pane.padLtGunnerActive = false;
  pane.padBinoToggle = false;
  const self = latestSnap?.tanks?.find((t) => t.id === pane.tankId);
  const allowed = getAllowedViewsForTank(self);
  const idx = allowed.indexOf(pane.viewMode);
  pane.viewMode = allowed[(idx + 1) % allowed.length];
  if (pane.viewMode === 'commander') {
    pane.commanderLookYaw = self ? self.turretYaw : 0;
    pane.commanderLookPitch = 0;
  }
  if (pane === primaryPane) {
    debugZoomMode = pane.debugZoomMode;
    padLtGunnerActive = pane.padLtGunnerActive;
    padBinoToggle = pane.padBinoToggle;
    viewMode = pane.viewMode;
    commanderLookYaw = pane.commanderLookYaw;
    commanderLookPitch = pane.commanderLookPitch;
  }
}

document.getElementById('tab-tank-prev')?.addEventListener('click', () => cycleWatchedTank(-1));
document.getElementById('tab-tank-next')?.addEventListener('click', () => cycleWatchedTank(1));
document.getElementById('tab-tank-view')?.addEventListener('click', () => {
  if (isOnlineSpectator && isSplitView()) {
    for (const p of panes) cycleView(p);
    for (const p of panes) p.manualViewOverride = true;
    updateAiAutoBtn();
    return;
  }
  cycleView(primaryPane);
});
tabTankAutoBtn?.addEventListener('click', () => {
  const nextManual = !primaryPane.manualViewOverride;
  if (isOnlineSpectator) {
    for (const p of panes) p.manualViewOverride = nextManual;
  } else {
    primaryPane.manualViewOverride = nextManual;
  }
  updateAiAutoBtn();
});
if (isOnlineSpectator) {
  if (tabTankTitle) tabTankTitle.textContent = 'ホスト観戦';
  if (tabSpecLayouts) tabSpecLayouts.classList.remove('hidden');
  syncSpecLayoutButtons();
  for (const btn of tabSpecLayoutBtns) {
    btn.addEventListener('click', () => setSpectatorLayout(btn.dataset.specLayout));
  }
}
if (tabTankEndBtn && isOnline && isAiWatch) {
  tabTankEndBtn.classList.remove('hidden');
  tabTankEndBtn.addEventListener('click', () => {
    if (tankWs?.readyState === 1) tankWs.send(JSON.stringify({ type: 'tankEndMatch' }));
  });
}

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
if (isServerPlayer) {
  if (btnRematch) btnRematch.style.display = 'none';
  btnReturnLobbyAll?.classList.add('hidden');
  resultHostWaitEl?.classList.remove('hidden');
} else if (isOnline && isAiWatch) {
  if (btnRematch) {
    btnRematch.style.display = '';
    btnRematch.textContent = 'もう一戦（継続）';
  }
  btnReturnLobbyAll?.classList.remove('hidden');
  resultHostWaitEl?.classList.add('hidden');
}
btnRematch?.addEventListener('click', () => {
  if (isServerPlayer) return;
  if (isOnline && tankWs?.readyState === 1) {
    tankWs.send(JSON.stringify({ type: isAiWatch ? 'tankLaunchMatch' : 'tankResetMatch', spectatorMode: isOnlineSpectator ? spectatorLayout : 'single' }));
  } else {
    transport?.resetMatch();
  }
  resultOverlay?.classList.add('hidden');
  wasEnded = false;
  finishElapsed = 0;
  lastResultSig = '';
});
btnReturnLobbyAll?.addEventListener('click', () => {
  if (isOnline && tankWs?.readyState === 1) {
    tankWs.send(JSON.stringify({ type: 'tankReturnToLobby' }));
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
  if (e.code === 'KeyZ' && !pauseOpen) {
    const self = latestSnap?.tanks?.find((t) => t.id === primaryPane.tankId) || null;
    if (!isAiWatch && self?.alive) triggerOpticsCycle(self, primaryPane);
    else toggleScopeMag(1);
  }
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
  if (document.pointerLockElement === glCanvas || isDragging || (e.buttons & 2) || padLtGunnerActive || padBinoToggle || keys.has('ShiftLeft') || keys.has('ShiftRight')) {
    mouseYawDelta += e.movementX;
    mousePitchDelta += e.movementY;
  }
});
window.addEventListener('wheel', (e) => {
  if (viewMode === 'gunner' || mouseZoom || padLtGunnerActive) {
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
    const inStickCorner = t.clientX < 175 && t.clientY > (renderer.height || window.innerHeight) - 175;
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

function pushDamageIndicator(attackerId, outcome, fallbackPos = null, pane = primaryPane) {
  const self = latestSnap?.tanks?.find((t) => t.id === pane.tankId);
  const att = latestSnap?.tanks?.find((t) => t.id === attackerId);
  const srcPos = att?.pos || fallbackPos;
  if (!self || !srcPos) return;
  const dx = srcPos[0] - self.pos[0];
  const dz = srcPos[2] - self.pos[2];
  const attYaw = Math.atan2(-dx, -dz);
  const refYaw = pane.desiredAimYaw ?? self.turretYaw;
  const relAngle = -wrapAngle(attYaw - refYaw);
  pane.damageIndicators.push({ relAngle, worldYaw: attYaw, outcome, timer: 2.6, maxTimer: 2.6 });
  if (pane.damageIndicators.length > 6) pane.damageIndicators.shift();
}

function getAudioRefTank() {
  const tanks = latestSnap?.tanks || [];
  for (const p of panes) {
    const t = tanks.find((x) => x.id === p.tankId);
    if (t && !isAiWatch && t.controller !== 'ai') return t;
  }
  return tanks.find((x) => x.id === primaryPane.tankId) || tanks[0] || null;
}

function computeEventDistScale(evtPos) {
  if (!evtPos || !latestSnap?.tanks?.length) return 0;
  const self = getAudioRefTank();
  if (!self) return 0;
  const d = Math.hypot(evtPos[0] - self.pos[0], evtPos[2] - self.pos[2]);
  if (d > 360) return 0;
  return Math.max(0.18, 1.0 - (d / 360) * 0.82);
}

function handleEvents(events) {
  const audioRef = getAudioRefTank();
  const audioRefId = audioRef?.id ?? primaryPane.tankId;
  for (const evt of events || []) {
    if (evt.type === 'shot') {
      renderer.triggerMuzzleFlash(evt.tankId);
      if (evt.pos) renderer.spawnMuzzleSmoke(evt.pos, evt.dir);
      const isAuto = Boolean(evt.isAutocannon);
      let anyHit = false;
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          anyHit = true;
          renderer.triggerShake(isAuto ? 0.08 : (p.lastZoomActive ? 0.14 : 0.38), p.idx);
        }
      }
      if (evt.tankId === audioRefId) {
        audio.playCannon(evt.ammoType, 1.0, isAuto);
      } else if (evt.pos) {
        const scale = computeEventDistScale(evt.pos);
        if (scale > 0.16) audio.playCannon(evt.ammoType, scale * 0.65, isAuto);
      } else if (anyHit) {
        audio.playCannon(evt.ammoType, 0.8, isAuto);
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
    } else if (evt.type === 'smoke' && evt.tankId === audioRefId) {
      audio.playSmoke();
    } else if (evt.type === 'ricochet') {
      let playRic = false;
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          p.lastHit = { zone: evt.zone || 'front', outcome: 'ricochet', timer: 1.3 };
          renderer.triggerShake(0.22, p.idx);
          pushDamageIndicator(evt.attackerId, 'ricochet', evt.pos, p);
          showToast('弾いた！', '#ffd24d', 1.4, p);
          playRic = true;
        }
        if (evt.attackerId === p.tankId) {
          p.hitMarker = { outcome: 'ricochet', damage: 0, timer: 0.55 };
          showToast(`跳弾! (${evt.angleDeg}°)`, '#ffd24d', 1.4, p);
          playRic = true;
        }
      }
      if (playRic) audio.playRicochet();
      if (evt.pos) renderer.spawnRicochetSparks(evt.pos);
    } else if (evt.type === 'penetration') {
      let playHit = false;
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          p.lastHit = { zone: evt.zone || 'front', outcome: 'pen', timer: 1.4 };
          renderer.triggerShake(0.65, p.idx);
          pushDamageIndicator(evt.attackerId, 'pen', evt.pos, p);
          playHit = true;
        }
        if (evt.attackerId === p.tankId) {
          p.hitMarker = { outcome: 'pen', damage: evt.damage || 0, timer: 0.6 };
          showToast(`貫通！ -${evt.damage}`, '#4dff91', 1.2, p);
          playHit = true;
        }
      }
      if (playHit) audio.playHit(evt.tankId === audioRefId);
      if (evt.pos) renderer.spawnPenetrationSparks(evt.pos);
    } else if (evt.type === 'trackBroken') {
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          if (evt.tankId === audioRefId) audio.playTrackBreak();
          showToast('履帯破損！15秒で自動修復', '#ff8e82', 2.4, p);
        }
      }
    } else if (evt.type === 'moduleDamaged') {
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          showToast(evt.module === 'turret' ? '砲塔リング損傷！帰還修理が必要' : 'エンジン損傷！帰還修理が必要', '#ff8e82', 2.8, p);
        }
      }
    } else if (evt.type === 'commanderInjured') {
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          p.injuryFlash = 1.1;
          p.viewMode = 'gunner';
          if (p === primaryPane) viewMode = 'gunner';
          showToast('車長負傷！帰還するまで砲手視点のみ', '#ff5b4d', 3.0, p);
        }
      }
    } else if (evt.type === 'repaired') {
      for (const p of panes) {
        if (evt.tankId === p.tankId) {
          if (evt.tankId === audioRefId) audio.playRepair();
          showToast('帰還修理・補給完了！', '#4dff91', 2.2, p);
        }
      }
    } else if (evt.type === 'kill') {
      const distScale = computeEventDistScale(evt.pos);
      const anySelf = panes.some((p) => evt.tankId === p.tankId || evt.attackerId === p.tankId);
      const expScale = anySelf ? 1.0 : Math.max(0.35, distScale);
      audio.playExplosion(expScale);
      renderer.spawnKillExplosion(evt.pos, evt.tankId);
      if (expScale > 0.25) renderer.triggerShake(0.55 * expScale);
      for (const p of panes) {
        if (evt.attackerId === p.tankId) {
          p.hitMarker = { outcome: 'kill', damage: 0, timer: 0.85 };
          showToast('撃破！', '#4dff91', 1.8, p);
        }
      }
      const victim = latestSnap?.tanks?.find((t) => t.id === evt.tankId);
      const killer = latestSnap?.tanks?.find((t) => t.id === evt.attackerId);
      killFeed.push({
        killer: killer?.name || '???',
        victim: victim?.name || `#${evt.tankId}`,
        isPlayerKill: evt.attackerId === audioRefId,
        isPlayerDeath: evt.tankId === audioRefId,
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

function computeTargetInfo(snapshot, self, penPreview, renderer, viewW, viewH, projectedById = null) {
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
      const sp = projectedById ? projectedById.get(t.id) : renderer.projectToScreen([t.pos[0], t.pos[1] + 2.2, t.pos[2]], viewW, viewH);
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
  const sig = JSON.stringify([r.winner, r.endReason, r.elapsedSec, r.players]);
  resultOverlay.classList.remove('hidden');
  if (sig === lastResultSig) return;
  lastResultSig = sig;
  const reasonMap = {
    conquest_limit: '拠点占領完了',
    kill_limit: '目標撃破数到達',
    time: 'タイムアップ',
    host_ended: 'ホストにより終了',
  };
  const reasonLabel = reasonMap[r.endReason] || '試合終了';
  resultWinnerEl.textContent = r.winner === 'blue' ? 'BLUE TEAM WIN!' : r.winner === 'red' ? 'RED TEAM WIN!' : r.winner === 'DRAW' ? 'DRAW' : `WINNER: ${r.winner}`;
  resultWinnerEl.className = `result-title ${r.winner === 'blue' ? 'blue' : r.winner === 'red' ? 'red' : 'draw'}`;
  resultSubtitleEl.textContent = `${r.modeName}  |  ${reasonLabel}  |  BLUE ${r.teams.blue} - ${r.teams.red} RED`;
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
      } else if (msg.type === 'tankReturnToLobby') {
        if (!isAiWatch) {
          showToast('ホストによりロビーへ戻ります', '#ffd580', 2.0);
          setTimeout(() => { location.href = './tank.html?connect=1'; }, 350);
        }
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

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => {
    renderer.resize(w, h);
    hud.resize(w, h);
  },
});

let lastMs = performance.now();
let lastRenderMs = 0;
let renderDtAcc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;

  const splitActive = isSplitView();

  // Keep primaryPane synced with legacy single-screen globals
  if (!splitActive) syncPrimaryToGlobals();

  for (const p of panes) {
    if (p.toast && p.toast.timer > 0) p.toast.timer = Math.max(0, p.toast.timer - dt);
    if (p.injuryFlash > 0) p.injuryFlash = Math.max(0, p.injuryFlash - dt * 1.1);
    if (p.lastHit && p.lastHit.timer > 0) {
      p.lastHit.timer = Math.max(0, p.lastHit.timer - dt);
      if (p.lastHit.timer <= 0) p.lastHit = null;
    }
    if (p.hitMarker && p.hitMarker.timer > 0) {
      p.hitMarker.timer = Math.max(0, p.hitMarker.timer - dt);
      if (p.hitMarker.timer <= 0) p.hitMarker = null;
    }
    for (let i = p.damageIndicators.length - 1; i >= 0; i--) {
      p.damageIndicators[i].timer -= dt;
      if (p.damageIndicators[i].timer <= 0) p.damageIndicators.splice(i, 1);
    }
  }
  for (let i = killFeed.length - 1; i >= 0; i--) {
    killFeed[i].timer -= dt;
    if (killFeed[i].timer <= 0) killFeed.splice(i, 1);
  }

  // Merge single-screen keyboard/touch edge latches onto primaryPane
  if (!splitActive) {
    for (const k of Object.keys(edges)) {
      if (edges[k]) { primaryPane.edges[k] = true; edges[k] = false; }
    }
  }

  const tanksList = latestSnap?.tanks || [];
  if (isOnlineSpectator && tanksList.length > 0) syncSpectatorPaneTargets(tanksList);
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
  const humanPanes = panes.filter((p) => {
    if (isAiWatch) return false;
    const tk = tanksList.find((t) => t.id === p.tankId);
    return tk && tk.controller !== 'ai';
  });

  // Pad assignment: if pads >= humanPanes -> 1:1; else KB+Mouse owns humanPanes[0] and pads fill remaining
  const padForPane = new Map();
  let kbOwnerPane = humanPanes[0] || null;
  if (pads.length >= humanPanes.length) {
    humanPanes.forEach((p, i) => padForPane.set(p, pads[i]));
  } else if (humanPanes.length >= 2) {
    kbOwnerPane = humanPanes[0];
    for (let i = 0; i < pads.length && i + 1 < humanPanes.length; i++) {
      padForPane.set(humanPanes[i + 1], pads[i]);
    }
  } else if (humanPanes.length === 1 && pads.length >= 1) {
    padForPane.set(humanPanes[0], pads[0]);
  }

  const kbThrottle = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const kbSteer = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const kbHoldZoom = !pauseOpen && (mouseZoom || touchZoom || keys.has('ShiftLeft') || keys.has('ShiftRight'));
  const kbYawDelta = mouseYawDelta;
  const kbPitchDelta = mousePitchDelta;
  const tYawDelta = touchAimYawDelta;
  const tPitchDelta = touchAimPitchDelta;
  mouseYawDelta = 0; mousePitchDelta = 0; touchAimYawDelta = 0; touchAimPitchDelta = 0;

  const dead = (v, dz = 0.1) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
  const viewports = computePaneViewports(renderer.width, renderer.height, panes.length);
  const renderConfigs = [];
  const paneRuntime = [];

  let audioDriveThrottle = 0;
  let audioDriveSteer = 0;
  let audioSelf = null;
  let audioPane = primaryPane;

  for (let i = 0; i < panes.length; i++) {
    const p = panes[i];
    const vp = viewports[i];
    const self = tanksList.find((t) => t.id === p.tankId) || (i === 0 ? tanksList[0] : null);
    const isAiControlled = Boolean(isAiWatch || !self || self.controller === 'ai');

    if (p === primaryPane && self && tabTankLabel && isAiWatch && !splitActive) {
      tabTankLabel.textContent = `#${self.id} ${self.name}`;
    }
    if (self?.commanderInjured && p.viewMode === 'commander') p.viewMode = 'gunner';
    if (!self?.alive) {
      p.padLtGunnerActive = false;
      p.padBinoToggle = false;
    } else if (!self.hatchOpen || self.commanderInjured) {
      p.padBinoToggle = false;
    }

    const useKb = !isAiControlled && p === kbOwnerPane;
    const pad = padForPane.get(p) || null;
    let padThrottle = 0, padSteer = 0, padTurretYaw = 0, padGunPitch = 0, padFire = false, padLbHeld = false, padRbHeld = false;
    if (pad) {
      padSteer = dead(pad.axes[0] || 0);
      padThrottle = -dead(pad.axes[1] || 0);
      padTurretYaw = dead(pad.axes[2] || 0);
      padGunPitch = -dead(pad.axes[3] || 0);
      padFire = (pad.buttons[7]?.value || 0) > 0.25;
      padLbHeld = Boolean(pad.buttons[4]?.pressed);
      padRbHeld = Boolean(pad.buttons[5]?.pressed);
      const edge = (k, cur) => { const fire = cur && !p.prevPad[k]; p.prevPad[k] = cur; return fire; };
      if (edge('start', Boolean(pad.buttons[9]?.pressed))) togglePause();
      if (edge('lt', (pad.buttons[6]?.value || 0) > 0.30) && !pauseOpen) triggerOpticsCycle(self, p);
      if (edge('y', Boolean(pad.buttons[3]?.pressed))) applyGearStep(1, self, p);
      if (edge('a', Boolean(pad.buttons[0]?.pressed))) applyGearStep(-1, self, p);
      if (edge('b', Boolean(pad.buttons[1]?.pressed))) p.edges.deploySmoke = true;
      if (edge('l3', Boolean(pad.buttons[10]?.pressed))) triggerNeutralBrake(p);
      const viewBack = edge('back', Boolean(pad.buttons[8]?.pressed));
      const viewR3 = edge('r3', Boolean(pad.buttons[11]?.pressed));
      if (viewBack || viewR3) cycleView(p);
      if (edge('up', Boolean(pad.buttons[12]?.pressed))) toggleFollowDrive(p);
      if (edge('down', Boolean(pad.buttons[13]?.pressed))) p.edges.toggleHatch = true;
      if (edge('left', Boolean(pad.buttons[14]?.pressed))) cycleView(p);
      if (edge('right', Boolean(pad.buttons[15]?.pressed))) p.edges.toggleAmmo = true;
    }

    const selfSpec = getTankSpec(self?.tankType);
    const mags = getTankMags(selfSpec);
    const holdZoom = useKb ? kbHoldZoom : false;
    let effectiveView = p.viewMode;
    let gunnerOpticsActive = false;
    let binoActive = false;
    let zoomActive = false;
    let currentScopeMag = getActiveScopeMag(selfSpec, holdZoom && p.viewMode === 'gunner', p.scopeMagIdx);

    if (!isAiControlled && !isExternalAllowed() && p.viewMode === 'external') {
      p.viewMode = self?.commanderInjured ? 'gunner' : 'commander';
      p.padLtGunnerActive = false;
      if (p === primaryPane) {
        viewMode = p.viewMode;
        padLtGunnerActive = false;
      }
    }
    if (isAiControlled && !p.manualViewOverride && self) {
      // Drive AI view & gaze straight from TankAi state!
      const aiView = self.aiViewMode || (isExternalAllowed() ? 'external' : 'commander');
      effectiveView = (self.commanderInjured && aiView === 'commander') ? 'gunner' : aiView;
      gunnerOpticsActive = effectiveView === 'gunner';
      binoActive = effectiveView === 'commander' && Boolean(self.hatchOpen && !self.commanderInjured && self.aiViewZoom);
      zoomActive = gunnerOpticsActive || binoActive;
      currentScopeMag = (gunnerOpticsActive && self.aiViewZoom && mags.length > 1) ? mags[mags.length - 1] : mags[0];
      p.commanderLookYaw = typeof self.aiLookYaw === 'number' ? self.aiLookYaw : self.turretYaw;
      p.commanderLookPitch = typeof self.aiLookPitch === 'number' ? self.aiLookPitch : 0;
      p.desiredAimYaw = self.turretYaw;
      p.desiredAimPitch = self.gunPitch;
    } else {
      if (p.debugZoomMode === 'binoculars') effectiveView = 'commander';
      else if (p.viewMode === 'external' && (holdZoom || p.padLtGunnerActive) && isExternalAllowed()) effectiveView = 'gunner';
      gunnerOpticsActive = effectiveView === 'gunner';
      binoActive = effectiveView === 'commander' && Boolean(self?.hatchOpen && !self?.commanderInjured) && (p.debugZoomMode === 'binoculars' || holdZoom || p.padBinoToggle);
      zoomActive = !pauseOpen && (binoActive || gunnerOpticsActive);
      currentScopeMag = getActiveScopeMag(selfSpec, p.viewMode === 'gunner' && holdZoom, p.scopeMagIdx);
    }

    p.lastZoomActive = zoomActive;
    if (p === primaryPane && !splitActive) {
      viewMode = p.viewMode;
      debugZoomMode = p.debugZoomMode;
      scopeMagIdx = p.scopeMagIdx;
      followDrive = p.followDrive;
      padLtGunnerActive = p.padLtGunnerActive;
      padBinoToggle = p.padBinoToggle;
      emergencyBrakeTimer = p.emergencyBrakeTimer;
      updateDebugBarUi(effectiveView, zoomActive, self);
      updateTouchUi(self, effectiveView, zoomActive, currentScopeMag);
    }

    if (!isAiControlled && self) {
      const sens = gunnerOpticsActive ? Math.max(0.22, 0.72 / currentScopeMag) : (zoomActive ? 0.36 : 1.0);
      const mtYawStep = (useKb ? (kbYawDelta * 0.0028 + tYawDelta * 0.0042) : 0) * sens;
      const mtPitchStep = -(useKb ? (kbPitchDelta * 0.0020 + tPitchDelta * 0.0032) : 0) * sens;
      const yawStep = padTurretYaw * 1.65 * dt * sens + mtYawStep;
      const pitchStep = padGunPitch * 1.15 * dt * sens + mtPitchStep;
      const turretMult = self.turretDamaged ? 0.4 : 1.0;
      const gunnerHullCoupled = effectiveView === 'gunner' && (!p.followDrive || padLbHeld || padRbHeld);
      const hullDelta = (p.prevHullYaw != null && self.id === p.prevTankId) ? wrapAngle(self.hullYaw - p.prevHullYaw) : 0;
      let gunnerYawRate = 0;

      if (p.desiredAimYaw == null || self.id !== p.prevTankId || (!p.wasSelfAlive && self.alive)) {
        p.desiredAimYaw = self.turretYaw;
        p.desiredAimPitch = self.gunPitch;
        p.gunnerUsedPadAim = false;
        p.gunnerMouseCatchup = false;
      } else if (!pauseOpen) {
        if (effectiveView === 'gunner') {
          const minPitch = ((selfSpec?.gunDepDeg ?? -8) * Math.PI) / 180;
          const maxPitch = ((selfSpec?.gunElevDeg ?? 20) * Math.PI) / 180;
          if (gunnerHullCoupled) {
            p.desiredAimYaw = wrapAngle(p.desiredAimYaw + hullDelta);
            if (Math.abs(padTurretYaw) > 0 || Math.abs(padGunPitch) > 0) {
              p.gunnerUsedPadAim = true;
              p.gunnerMouseCatchup = false;
              gunnerYawRate = padTurretYaw;
              p.desiredAimYaw = self.turretYaw;
              const stepDt = Math.max(dt * 2.2, 0.04);
              p.desiredAimPitch = Math.max(minPitch, Math.min(maxPitch, self.gunPitch + padGunPitch * (selfSpec?.gunTurnRate || 0.25) * stepDt));
            } else {
              if (p.gunnerUsedPadAim) {
                p.desiredAimYaw = self.turretYaw;
                p.desiredAimPitch = self.gunPitch;
                p.gunnerUsedPadAim = false;
              }
              if (Math.abs(mtYawStep) > 0 || Math.abs(mtPitchStep) > 0) {
                p.gunnerMouseCatchup = true;
                const nextYaw = wrapAngle(p.desiredAimYaw - mtYawStep);
                const yawLead = Math.max(-0.08, Math.min(0.08, wrapAngle(nextYaw - self.turretYaw)));
                p.desiredAimYaw = wrapAngle(self.turretYaw + yawLead);
                const nextPitch = Math.max(minPitch, Math.min(maxPitch, p.desiredAimPitch + mtPitchStep));
                const pitchLead = Math.max(-0.06, Math.min(0.06, nextPitch - self.gunPitch));
                p.desiredAimPitch = Math.max(minPitch, Math.min(maxPitch, self.gunPitch + pitchLead));
              }
              if (p.gunnerMouseCatchup) {
                const rem = wrapAngle(p.desiredAimYaw - self.turretYaw);
                if (Math.abs(rem) <= 0.002) {
                  p.gunnerMouseCatchup = false;
                  p.desiredAimYaw = self.turretYaw;
                  gunnerYawRate = 0;
                } else {
                  const maxStep = Math.max(0.001, (selfSpec?.turretTurnRate || 0.25) * turretMult * Math.max(dt, 1 / 60));
                  gunnerYawRate = Math.max(-1, Math.min(1, -rem / maxStep));
                }
              } else {
                p.desiredAimYaw = self.turretYaw;
                gunnerYawRate = 0;
              }
            }
          } else {
            p.gunnerMouseCatchup = false;
            if (Math.abs(padTurretYaw) > 0 || Math.abs(padGunPitch) > 0) {
              p.gunnerUsedPadAim = true;
              const stepDt = Math.max(dt * 2.2, 0.04);
              p.desiredAimYaw = wrapAngle(self.turretYaw - padTurretYaw * (selfSpec?.turretTurnRate || 0.25) * turretMult * stepDt);
              p.desiredAimPitch = Math.max(minPitch, Math.min(maxPitch, self.gunPitch + padGunPitch * (selfSpec?.gunTurnRate || 0.25) * stepDt));
            } else if (p.gunnerUsedPadAim) {
              p.desiredAimYaw = self.turretYaw;
              p.desiredAimPitch = self.gunPitch;
              p.gunnerUsedPadAim = false;
            }
            if (Math.abs(mtYawStep) > 0 || Math.abs(mtPitchStep) > 0) {
              const nextYaw = wrapAngle(p.desiredAimYaw - mtYawStep);
              const yawLead = Math.max(-0.08, Math.min(0.08, wrapAngle(nextYaw - self.turretYaw)));
              p.desiredAimYaw = wrapAngle(self.turretYaw + yawLead);
              const nextPitch = Math.max(minPitch, Math.min(maxPitch, p.desiredAimPitch + mtPitchStep));
              const pitchLead = Math.max(-0.06, Math.min(0.06, nextPitch - self.gunPitch));
              p.desiredAimPitch = Math.max(minPitch, Math.min(maxPitch, self.gunPitch + pitchLead));
            }
          }
        } else {
          p.gunnerUsedPadAim = false;
          p.gunnerMouseCatchup = false;
          p.desiredAimYaw = wrapAngle(p.desiredAimYaw - yawStep);
          p.desiredAimPitch = Math.max(-0.36, Math.min(0.52, p.desiredAimPitch + pitchStep));
        }
        if (effectiveView === 'gunner' && selfSpec?.casemateYawLimitDeg > 0) {
          const lim = (selfSpec.casemateYawLimitDeg * Math.PI) / 180;
          const rel = wrapAngle(p.desiredAimYaw - self.hullYaw);
          if (Math.abs(rel) > lim) p.desiredAimYaw = wrapAngle(self.hullYaw + Math.sign(rel) * lim);
        }
      }
      p.wasSelfAlive = Boolean(self.alive);
      p.prevHullYaw = self.hullYaw;

      if (p.viewMode === 'commander' && !zoomActive) {
        p.commanderLookYaw = p.desiredAimYaw ?? self.turretYaw;
        p.commanderLookPitch = Math.max(-0.4, Math.min(0.65, p.desiredAimPitch));
      }

      if (p.emergencyBrakeTimer > 0) {
        p.emergencyBrakeTimer = Math.max(0, p.emergencyBrakeTimer - dt);
        if (!self.alive || Math.abs(self.speed) < 0.25) p.emergencyBrakeTimer = 0;
      }
      const rawX = Math.max(-1, Math.min(1, (useKb ? (kbSteer + touchSteer) : 0) + padSteer));
      const rawY = Math.max(-1, Math.min(1, (useKb ? (kbThrottle + touchThrottle) : 0) + padThrottle));
      const gunnerMaxSteer = (effectiveView === 'gunner' && p.followDrive && !(selfSpec?.casemateYawLimitDeg > 0))
        ? Math.min(1, ((selfSpec?.turretTurnRate || 0.2) * turretMult * 0.90) / Math.max(0.05, selfSpec?.hullTurnRate || 0.5))
        : 1;
      const driveOut = computeTankDriveInput({
        rawX,
        rawY,
        followDrive: p.followDrive,
        camYaw: effectiveView === 'gunner' ? self.turretYaw : (p.desiredAimYaw ?? self.turretYaw),
        hullYaw: self.hullYaw,
        speed: self.speed,
        gearNotch: self.gearNotch || 0,
        lbHeld: padLbHeld,
        rbHeld: padRbHeld,
        maxSteer: gunnerMaxSteer,
      });
      if (!pauseOpen) {
        if (driveOut.gearNeutral) p.edges.gearNeutral = true;
        if (driveOut.brake && !(padLbHeld && padRbHeld)) {
          p.emergencyBrakeTimer = Math.max(p.emergencyBrakeTimer, 0.65);
        }
        if (p.edges.gearStepUp || p.edges.gearStepDown) p.emergencyBrakeTimer = 0;
      }
      const brakeActive = Boolean(driveOut.brake || p.emergencyBrakeTimer > 0);
      const nextIn = pauseOpen ? {} : {
        throttle: brakeActive ? 0 : driveOut.throttle,
        steer: driveOut.steer,
        brake: brakeActive,
        aimYaw: gunnerHullCoupled ? null : (p.desiredAimYaw ?? self.turretYaw),
        turretYawRate: gunnerHullCoupled ? gunnerYawRate : 0,
        aimPitch: p.desiredAimPitch,
        fireMain: (useKb && (mouseFire || touchFire || keys.has('Space'))) || padFire,
        fireMg: false,
        isGunnerZoomed: gunnerOpticsActive,
        isBinoculars: binoActive,
        toggleHatch: p.edges.toggleHatch,
        toggleAmmo: p.edges.toggleAmmo,
        deploySmoke: p.edges.deploySmoke,
        respawn: p.edges.respawn,
        gearStepUp: p.edges.gearStepUp,
        gearStepDown: p.edges.gearStepDown,
        gearNeutral: p.edges.gearNeutral,
      };
      if (isOnline) {
        const hasEdge = p.edges.toggleHatch || p.edges.toggleAmmo || p.edges.deploySmoke || p.edges.respawn || p.edges.gearStepUp || p.edges.gearStepDown || p.edges.gearNeutral;
        if (tankWs?.readyState === 1 && (now - lastWsInputMs >= 16 || hasEdge)) {
          lastWsInputMs = now;
          tankWs.send(JSON.stringify({ type: 'tankInput', slotId: onlineSlotId, ...nextIn }));
        }
      } else {
        transport?.setPlayerInput(nextIn, p.tankId);
      }
      if (!audioSelf) {
        audioSelf = self;
        audioPane = p;
        audioDriveThrottle = driveOut.throttle;
        audioDriveSteer = driveOut.steer;
      }
    } else if (self) {
      p.wasSelfAlive = Boolean(self.alive);
      if (p.manualViewOverride) {
        p.desiredAimYaw = self.turretYaw;
        p.desiredAimPitch = self.gunPitch;
      }
    }

    p.edges.toggleHatch = false;
    p.edges.toggleAmmo = false;
    p.edges.deploySmoke = false;
    p.edges.respawn = false;
    p.edges.gearStepUp = false;
    p.edges.gearStepDown = false;
    p.edges.gearNeutral = false;

    renderConfigs.push({
      vp,
      viewOpts: {
        playerId: p.tankId,
        viewMode: effectiveView,
        zoomActive,
        scopeMag: currentScopeMag,
        desiredAimYaw: isAiControlled ? undefined : (p.desiredAimYaw ?? undefined),
        desiredAimPitch: isAiControlled ? undefined : p.desiredAimPitch,
        commanderLookYaw: p.commanderLookYaw,
        commanderLookPitch: p.commanderLookPitch,
        cinematicOrbit: finishElapsed,
      },
    });
    paneRuntime.push({ p, vp, self, selfSpec, effectiveView, zoomActive, gunnerOpticsActive, binoActive, currentScopeMag, isAiControlled });
  }

  const matchEnded = Boolean(latestSnap?.match?.ended);
  if (matchEnded) {
    if (!wasEnded) { wasEnded = true; finishElapsed = 0; }
    else finishElapsed += dt;
  } else if (wasEnded) {
    wasEnded = false;
    finishElapsed = 0;
    lastResultSig = '';
  }

  // Option B: Uniform 30fps render cap when >= 10 tanks (sim/inputs remain 60Hz!)
  renderDtAcc += dt;
  const tankCount = tanksList.length;
  const cap30 = tankCount >= 10 || (isOnlineSpectator && panes.length >= 4);
  if (cap30 && lastRenderMs > 0 && (now - lastRenderMs) < 32.5) {
    renderResult(matchEnded && finishElapsed >= 1.8 ? latestSnap.match : null);
    requestAnimationFrame(frame);
    return;
  }
  const renderDt = Math.min(0.08, renderDtAcc);
  renderDtAcc = 0;
  lastRenderMs = now;

  const renderedList = renderer.renderViewports(latestSnap, renderConfigs, renderDt);

  // Audio follows first human pane (or primary pane in AI watch / all-AI split)
  const aSelf = audioSelf || paneRuntime[0]?.self || null;
  const aPane = audioSelf ? audioPane : primaryPane;
  if (aSelf) {
    const aSpec = getTankSpec(aSelf.tankType);
    const speedRatio = Math.abs(aSelf.speed) / Math.max(1, aSpec.maxSpeedFwd);
    if (aSelf.id !== aPane.prevTankId) {
      aPane.prevTankId = aSelf.id;
      aPane.prevTurretYaw = aSelf.turretYaw;
      aPane.prevShifting = Boolean(aSelf.shifting);
      aPane.prevReloadTimer = aSelf.reloadTimer || 0;
      aPane.prevReloadMax = aSelf.reloadMax || 0;
    }
    const turretYawSpeed = aPane.prevTurretYaw == null ? 0 : Math.abs(wrapAngle(aSelf.turretYaw - aPane.prevTurretYaw)) / Math.max(0.008, dt);
    const turretMoving = aSelf.alive && turretYawSpeed > 0.07;
    if (aSelf.alive && aSelf.shifting && !aPane.prevShifting) {
      audio.playShift();
    }
    if (!aSelf.alive) {
      aPane.prevReloadTimer = aSelf.reloadTimer || 0;
      aPane.prevReloadMax = aSelf.reloadMax || 0;
    } else if (aPane.prevReloadTimer > 0 && (aSelf.reloadTimer || 0) <= 0 && aPane.prevReloadMax > 0.5) {
      audio.playReloadReady();
    }
    const throttleLoad = Math.min(1, Math.abs(audioDriveThrottle) + Math.abs(audioDriveSteer) * 0.35 + Math.abs(aSelf.gearNotch || 0) * 0.25);
    audio.updateMotion({
      speedRatio,
      throttleLoad,
      alive: aSelf.alive,
      pivotTurning: Boolean(aSelf.pivotTurning),
      turretMoving,
      engineDamaged: Boolean(aSelf.engineDamaged),
      turretDamaged: Boolean(aSelf.turretDamaged),
    });
    aPane.prevTurretYaw = aSelf.turretYaw;
    aPane.prevShifting = Boolean(aSelf.shifting);
    aPane.prevReloadTimer = aSelf.reloadTimer || 0;
    aPane.prevReloadMax = aSelf.reloadMax || 0;
  }

  // Draw HUD for every pane
  for (let i = 0; i < paneRuntime.length; i++) {
    const rt = paneRuntime[i];
    const rendered = renderedList[i];
    if (!rt.self || !rendered) continue;
    rt.p.prevTankId = rt.self.id;
    const spec = rt.selfSpec;
    const speedRatio = Math.abs(rt.self.speed) / Math.max(1, spec.maxSpeedFwd);
    const disp = (rt.gunnerOpticsActive ? 0.0022 : 0.011) + speedRatio * 0.028 * (1 - spec.stabilizer);
    const penPreview = computePenPreview(latestSnap, rt.self);
    const targetInfo = computeTargetInfo(latestSnap, rt.self, penPreview, renderer, rt.vp.w, rt.vp.h, rendered.projectedById);
    const rangefinder = computeRangefinder(latestSnap, rt.self, {
      viewMode: rt.effectiveView,
      desiredAimYaw: rt.effectiveView === 'gunner' ? rt.self.turretYaw : rt.p.desiredAimYaw,
      desiredAimPitch: rt.effectiveView === 'gunner' ? rt.self.gunPitch : rt.p.desiredAimPitch,
      commanderLookYaw: rt.p.commanderLookYaw,
      commanderLookPitch: rt.p.commanderLookPitch,
      isAiWatch: rt.isAiControlled,
    });

    let topLeftOffsetY = 14;
    if (isTouch) {
      topLeftOffsetY = 0;
    } else if (!splitActive || i === 0) {
      if (showDebugBar && tankDebugBar) {
        topLeftOffsetY = Math.max(topLeftOffsetY, Math.ceil(tankDebugBar.getBoundingClientRect().bottom) + 8);
      }
      if (isAiWatch && tankAiBar) {
        topLeftOffsetY = Math.max(topLeftOffsetY, Math.ceil(tankAiBar.getBoundingClientRect().bottom) + 8);
      }
    }

    let paneTag = null;
    if (splitActive) {
      const vTxt = rt.effectiveView === 'gunner' ? '砲手' : rt.binoActive ? '双眼鏡' : rt.effectiveView === 'commander' ? '車長' : '車外';
      const roleTxt = rt.isAiControlled ? (isOnlineSpectator && rt.self.controller !== 'ai' ? `P${rt.self.id}` : 'AI') : `P${rt.self.id}`;
      const teamCol = rt.self.team === 'blue' ? '#5eb0ff' : '#ff6b5c';
      paneTag = { text: `${roleTxt} · ${spec.shortName} [${vTxt}]`, color: teamCol };
    }

    hud.draw({
      snapshot: latestSnap,
      self: rt.self,
      aimScreen: rendered.aimScreen,
      targetScreen: rendered.targetScreen,
      yawLag: rendered.yawLag,
      projectedEnemies: rendered.projectedEnemies,
      projectedCaps: rendered.projectedCaps,
      viewMode: rt.effectiveView,
      zoomActive: rt.zoomActive,
      scopeMag: rt.currentScopeMag,
      dispersionRad: disp,
      penPreview,
      targetInfo,
      rangefinder,
      lastHit: rt.p.lastHit,
      hitMarker: rt.p.hitMarker,
      damageIndicators: rt.p.damageIndicators,
      killFeed: (!splitActive || i === 0) ? killFeed : [],
      isTouch: splitActive ? false : isTouch,
      topLeftOffsetY,
      toast: rt.p.toast,
      injuryFlash: rt.p.injuryFlash,
      finishOverlay: matchEnded ? { progress: Math.min(1, finishElapsed / 1.8) } : null,
      viewport: splitActive ? rt.vp : null,
      clearCanvas: i === 0,
      paneTag,
      showTeamStatus: !splitActive || i === 0,
    });
  }

  if (splitActive) hud.drawSplitBorders(viewports);

  renderResult(matchEnded && finishElapsed >= 1.8 ? latestSnap.match : null);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

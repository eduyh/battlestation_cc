// Client loop & input controller for BATTLE STATION : ARTY (2.0km Combined-Arms)
// Supports 3 instant roles:
//   - AI観戦 (watch)
//   - 砲兵: 青第1砲 (arty)
//   - 戦車: 青1号車 (tank) — authentic TANK HUD, TankAudio, 3-view optics, cruise gear, follow-drive, touch/gamepad!
import {
  ARTY_AMMO_TYPES,
  ARTY_BUILDINGS,
  ARTY_CAP_ZONES,
  ARTY_FORMATION_SPECS,
  ARTY_MAP,
  ARTY_MAP_HALF,
  ARTY_MAX_GUN_RANGE,
  ARTY_NOTCH_METERS,
  ARTY_POWER_LEVELS,
  ARTY_REPAIR_BASES,
  ARTY_SIM_DT,
  ArtyWorld,
  computeArtyAiInput,
  computeGunRelativeAim,
  computeSpotterCorrection,
  computeTankUnitAiInput,
  getArtyTerrainHeight,
  gridToWorld,
  solveWindlessAimPoint,
  worldToGrid,
  wrapAzDeg,
} from '../../games/arty/ArtyWorld.js';
import { computeTankDriveInput, resolveGearStepAction, stepPadLtPress } from '../../games/tank/tankDriveControl.js';
import { TANK_MAP_HALF, hasTankLineOfSight, raycastTankCover } from '../../games/tank/tankTerrain.js';
import { getTankSpec } from '../../games/tank/tankTypes.js';
import { GRAVITY as TANK_GRAVITY, evaluateArmorHit, getGunDir, raycastTankHit, wrapAngle } from '../../games/tank/TankWorld.js';
import { TankAudio } from '../tank/tankAudio.js';
import { TankHud } from '../tank/tankHud.js';
import { attachViewportSync } from '../viewportSync.js';
import { ArtyAudio } from './artyAudio.js';
import { ArtyHud } from './artyHud.js';
import { ArtyMapModal } from './artyMapModal.js';
import { ArtyRenderer } from './artyRenderer.js';

// Scaled map adapter so TankHud._drawMinimap() draws the full 2km ARTY battlefield accurately inside TANK's circular radar
const HUD_SCALE = TANK_MAP_HALF / ARTY_MAP_HALF; // 0.52
const ARTY_MAP_FOR_TANK_HUD = {
  id: 'arty_combined',
  buildings: ARTY_BUILDINGS.map((b) => ({
    ...b,
    x: b.x * HUD_SCALE,
    z: b.z * HUD_SCALE,
    w: b.w * HUD_SCALE,
    d: b.d * HUD_SCALE,
  })),
  repairBases: ARTY_REPAIR_BASES.map((rb) => ({
    ...rb,
    x: rb.x * HUD_SCALE,
    z: rb.z * HUD_SCALE,
    radius: rb.radius * HUD_SCALE,
  })),
  bridges: [],
  river: null,
  capZones: ARTY_CAP_ZONES.map((c) => ({ ...c, x: c.x * HUD_SCALE, z: c.z * HUD_SCALE })),
};

const params = new URLSearchParams(window.location.search);
const isTouchDevice = params.get('touch') === '1' || (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const audioBanner = document.getElementById('audio-banner');

const btnRoleWatch = document.getElementById('btn-role-watch');
const btnRoleArty = document.getElementById('btn-role-arty');
const btnRoleTank = document.getElementById('btn-role-tank');
const selGrade = document.getElementById('sel-grade');
const btnMap = document.getElementById('btn-map');
const btnSpeed = document.getElementById('btn-speed');
const btnFog = document.getElementById('btn-fog');
const btnView = document.getElementById('btn-view');
const btnBino = document.getElementById('btn-bino');
const btnShellCam = document.getElementById('btn-shellcam');
const btnGuide = document.getElementById('btn-guide');
const btnDebug = document.getElementById('btn-debug');
const btnHelp = document.getElementById('btn-help');
const btnHelpClose = document.getElementById('btn-help-close');
const helpOverlay = document.getElementById('arty-help-overlay');
const btnRestart = document.getElementById('btn-restart');

const artyConsole = document.getElementById('arty-console');
const obsHud = document.getElementById('arty-obs-hud');
const reqListEl = document.getElementById('arty-req-list');
const corrListEl = document.getElementById('arty-corr-list');
const revealBadge = document.getElementById('arty-reveal-badge');
const consoleRevealBadge = document.getElementById('arty-console-reveal');
const squadStatusEl = document.getElementById('arty-squad-status');
const btnSquadOrder = document.getElementById('btn-squad-order');
const btnSquadForm = document.getElementById('btn-squad-form');
const btnApplyCorr = document.getElementById('btn-apply-corr');
const recText = document.getElementById('arty-rec-text');
const moveLabel = document.getElementById('arty-move-label');
const valAz = document.getElementById('val-az');
const valEl = document.getElementById('val-el');
const valRange = document.getElementById('val-range');
const valRight = document.getElementById('val-right');
const aimBadgeEl = document.getElementById('arty-aim-badge');
const aimStatusEl = document.getElementById('arty-aim-status');
const breechStatusEl = document.getElementById('arty-breech-status');
const panelAim = document.getElementById('arty-panel-aim');
const panelLoad = document.getElementById('arty-panel-load');
const panelAction = document.getElementById('arty-panel-action');
const aimPad = document.getElementById('arty-aim-pad');
const drivePad = document.getElementById('arty-drive-pad');
const btnConsoleMap = document.getElementById('btn-console-map');
const btnLoad = document.getElementById('btn-arty-load');
const loadLabel = document.getElementById('arty-load-label');
const loadFill = document.getElementById('arty-load-fill');
const btnFire = document.getElementById('btn-arty-fire');
const fireLabel = document.getElementById('arty-fire-label');
const fireSub = document.getElementById('arty-fire-sub');
const reloadFill = document.getElementById('arty-reload-fill');
const btnDeploy = document.getElementById('btn-deploy');
const ammoBtns = Array.from(document.querySelectorAll('[data-ammo]'));
const powerBtns = Array.from(document.querySelectorAll('[data-power]'));
const clickBtns = Array.from(document.querySelectorAll('[data-right-c], [data-range-c]'));
const driveBtns = Array.from(document.querySelectorAll('[data-drive]'));

// Authentic TANK bar & touch controls
const artyTankBar = document.getElementById('arty-tank-bar');
const tdbgViewBtns = Array.from(document.querySelectorAll('[data-tdbg-view]'));
const tdbgZoomBtn = document.getElementById('tdbg-zoom-btn');
const tdbgHatchBtn = document.getElementById('tdbg-hatch');
const tdbgDriveBtn = document.getElementById('tdbg-drive');
const tdbgAmmoBtn = document.getElementById('tdbg-ammo');
const tdbgSmokeBtn = document.getElementById('tdbg-smoke');
const tdbgMgBtn = document.getElementById('tdbg-mg');

const tankTouchLayer = document.getElementById('tank-touch-layer');
const ttFollow = document.getElementById('tt-follow');
const tankStickZone = document.getElementById('tank-stick-zone');
const tankStickKnob = document.getElementById('tank-stick-knob');
const ttStickMode = document.getElementById('tt-stick-mode');
const ttGearUp = document.getElementById('tt-gear-up');
const ttGearN = document.getElementById('tt-gear-n');
const ttGearDown = document.getElementById('tt-gear-down');
const ttAmmo = document.getElementById('tt-ammo');
const ttSmoke = document.getElementById('tt-smoke');
const ttView = document.getElementById('tt-view');
const ttHatch = document.getElementById('tt-hatch');
const ttMg = document.getElementById('tt-mg');
const ttScope = document.getElementById('tt-scope');
const ttFire = document.getElementById('tt-fire');
const ttFireLabel = document.getElementById('tt-fire-label');
const ttFireRingFg = document.getElementById('tt-fire-ring-fg');

const mapOverlay = document.getElementById('arty-map-overlay');
const mapCanvas = document.getElementById('arty-map-canvas');
const btnMapModeAim = document.getElementById('btn-map-mode-aim');
const btnMapModeSquad = document.getElementById('btn-map-mode-squad');
const btnMapSquadForm = document.getElementById('btn-map-squad-form');
const btnMapClose = document.getElementById('btn-map-close');
const mapWindEl = document.getElementById('arty-map-wind');
const mapReadoutEl = document.getElementById('arty-map-readout');
const mapAmmoBtns = Array.from(document.querySelectorAll('[data-map-ammo]'));
const mapPowerBtns = Array.from(document.querySelectorAll('[data-map-power]'));
const btnMapLoad = document.getElementById('btn-map-load');
const btnMapFire = document.getElementById('btn-map-fire');

const resultOverlay = document.getElementById('arty-result-overlay');
const resultTitle = document.getElementById('arty-result-title');
const resultSub = document.getElementById('arty-result-sub');
const resultTbody = document.getElementById('arty-result-tbody');
const btnResRematch = document.getElementById('btn-res-rematch');

const world = new ArtyWorld();
const renderer = new ArtyRenderer(glCanvas);
const artyHud = new ArtyHud(hudCanvas);
const tankHud = new TankHud(hudCanvas);
const artyAudio = new ArtyAudio();
const tankAudio = new TankAudio();

let controlRole = 'watch'; // 'watch' | 'arty' | 'tank'
let grade = 'mobile';
let debugMode = params.get('debug') === '1';
let simSpeed = 1;
let fogPerspective = 'all';
let baseView = 'overview'; // 'overview' | 'gunner' | 'tank'
let mapOpen = false;
let zoomOn = false;
let shellCamEnabled = false;
let guideOn = false;

let followShellId = null;
let lastImpactHold = null;
let lastCorrection = null;
let lastPlayerImpact = null;
let aimPin = null;
let aimBaseGrid = null;
let aimRangeClicks = 0;
let aimRightClicks = 0;
const OBS_REQ_MAX = 4;
const OBS_CORR_MAX = 2;
let reqFeed = [];
let corrFeed = [];
let obsFeedDirty = true;
const seenReqKey = new Map();
let killFeed = [];
let tankKillFeed = [];
let toasts = [];
let popups = [];

const b1Init = world.getBattery('blue_1');
let playerAz = b1Init.azimuthDeg;
let playerEl = b1Init.elevationDeg;
let playerCharge = b1Init.charge;
let playerAmmo = b1Init.ammoId;
let playerPower = b1Init.powerLevel;
let playerDirectMode = false;
let pendingLoad = false;
let pendingFire = false;
let pendingToggleDeploy = false;
let heldDriveX = 0;
let heldDriveZ = 0;
let prevPlayerRevealed = false;
let prevSlewing = false;

// Authentic TANK player control state
const tankCtrl = {
  viewMode: 'external', // 'external' | 'commander' | 'gunner'
  debugZoomMode: null, // null | 'binoculars'
  scopeMagIdx: 0,
  followDrive: true,
  padLtGunnerActive: false,
  padBinoToggle: false,
  emergencyBrakeTimer: 0,
  desiredAimYaw: null,
  desiredAimPitch: 0,
  commanderLookYaw: null,
  commanderLookPitch: 0,
  prevHullYaw: null,
  wasAlive: false,
  prevTurretYaw: null,
  prevShifting: false,
  prevReloadTimer: 0,
  prevReloadMax: 0,
  edges: { toggleHatch: false, toggleAmmo: false, deploySmoke: false, gearStepUp: false, gearStepDown: false, gearNeutral: false },
  prevPad: {},
  mouseFire: false,
  mouseZoom: false,
  mouseMg: false,
  mouseYawDelta: 0,
  mousePitchDelta: 0,
  touchThrottle: 0,
  touchSteer: 0,
  touchFire: false,
  touchMg: false,
  touchZoom: false,
  touchAimYawDelta: 0,
  touchAimPitchDelta: 0,
  lastHit: null,
  hitMarker: null,
  damageIndicators: [],
  toast: null,
  injuryFlash: 0,
};

const keys = new Set();
let accumulator = 0;
let lastMs = performance.now();

const AMMO_SHORT = { airburst: '曳火', he: '着発', ap: '徹甲', smoke: '発煙' };
const POWER_SHORT = { 1: '弱', 2: '中', 3: '強' };
const fmtOrdnance = (a, p) => `${AMMO_SHORT[a] || '着発'}・${POWER_SHORT[p] || '中'}`;
const fmtClicks = (n) => (Math.abs(n) < 0.01 ? '0' : (n > 0 ? `+${n}` : `${n}`));
const isMarkerGrade = () => grade === 'mobile' || grade === 'casual';
const canUseOverview = () => controlRole === 'watch' || debugMode;
const fmtMatchClock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const getTankMags = (spec) => (Array.isArray(spec?.scopeMags) && spec.scopeMags.length > 0 ? spec.scopeMags : [2.5, 5.0]);
const getActiveScopeMag = (spec, holdHigh = false) => {
  const mags = getTankMags(spec);
  if (mags.length === 1) return mags[0];
  return holdHigh ? mags[mags.length - 1] : mags[tankCtrl.scopeMagIdx % mags.length];
};

function addToast(text, color = '#eaf6ff', dur = 2.8) {
  toasts.unshift({ text, color, timer: dur });
  if (toasts.length > 3) toasts.pop();
  tankCtrl.toast = { text, color, timer: dur };
}

function setRole(nextRole) {
  if (!['watch', 'arty', 'tank'].includes(nextRole)) return;
  controlRole = nextRole;
  pendingLoad = false;
  pendingFire = false;
  pendingToggleDeploy = false;
  zoomOn = false;
  tankCtrl.mouseFire = false;
  tankCtrl.mouseZoom = false;
  tankCtrl.mouseMg = false;
  tankCtrl.touchFire = false;
  tankCtrl.touchMg = false;
  tankCtrl.touchZoom = false;
  tankCtrl.padLtGunnerActive = false;
  tankCtrl.padBinoToggle = false;
  tankCtrl.debugZoomMode = null;

  if (nextRole === 'arty') {
    world.setBatteryManualBreech('blue_1', true);
    const b1 = world.getBattery('blue_1');
    playerAz = b1.targetAzimuthDeg ?? b1.azimuthDeg;
    playerEl = b1.targetElevationDeg ?? b1.elevationDeg;
    playerCharge = b1.charge;
    playerAmmo = b1.ammoId;
    playerPower = b1.powerLevel;
    baseView = debugMode ? baseView : 'gunner';
    fogPerspective = debugMode ? fogPerspective : 'blue';
    simSpeed = debugMode ? simSpeed : 1;
    addToast('砲兵参戦：地図(M)で歩兵指示 → ①指向 → ②装填(R) → ③発射(Space)', '#7dffb2', 3.2);
  } else if (nextRole === 'tank') {
    world.setBatteryManualBreech('blue_1', false);
    const pt = world.getTank('blue_t1');
    if (pt) {
      tankCtrl.desiredAimYaw = pt.turretYaw;
      tankCtrl.desiredAimPitch = pt.gunPitch;
      tankCtrl.commanderLookYaw = pt.turretYaw;
      tankCtrl.commanderLookPitch = 0;
      tankCtrl.prevHullYaw = pt.hullYaw;
      tankCtrl.prevTurretYaw = pt.turretYaw;
    }
    tankCtrl.viewMode = 'external';
    baseView = 'tank';
    fogPerspective = debugMode ? fogPerspective : 'blue';
    simSpeed = debugMode ? simSpeed : 1;
    addToast('戦車参戦（本家TANK UI）：WASD/R/Q/X/F/V/Z/H/C/E/Shift', '#ffe082', 3.4);
  } else {
    world.setBatteryManualBreech('blue_1', false);
    baseView = 'overview';
    fogPerspective = 'all';
    addToast('AI観戦モード — 2km 諸兵科連合バトル', '#ffe875', 2.4);
  }
  syncNavUi();
  syncDialUi();
}

function syncNavUi() {
  const allowOv = canUseOverview();
  btnRoleWatch?.classList.toggle('role-on', controlRole === 'watch');
  btnRoleArty?.classList.toggle('role-on', controlRole === 'arty');
  btnRoleTank?.classList.toggle('role-on', controlRole === 'tank');

  artyConsole?.classList.toggle('hidden', controlRole === 'tank');
  artyConsole?.classList.toggle('watching', controlRole === 'watch');
  artyTankBar?.classList.toggle('hidden', controlRole !== 'tank' || isTouchDevice);
  tankTouchLayer?.classList.toggle('hidden', !(controlRole === 'tank' && isTouchDevice));
  obsHud?.classList.toggle('hidden', controlRole === 'tank' || isMarkerGrade());
  mapModal.setReadOnlyAim(grade === 'hard');

  for (const el of [btnSpeed, btnFog, btnView, btnShellCam, btnGuide]) {
    el?.classList.toggle('hidden', !allowOv);
  }
  if (btnSpeed) btnSpeed.textContent = `速度: ${simSpeed}x`;
  if (btnFog) btnFog.textContent = `視界: ${fogPerspective === 'all' ? '全開' : (fogPerspective === 'blue' ? '青軍霧' : '赤軍霧')}`;
  if (btnView) btnView.textContent = `視点: ${baseView === 'overview' ? '俯瞰' : (baseView === 'tank' ? '戦車' : '砲手')} (V)`;
  if (btnBino) btnBino.textContent = zoomOn ? '光学: ON (Z)' : '光学 (Z)';
  if (btnShellCam) btnShellCam.textContent = `弾道: ${shellCamEnabled ? 'ON' : 'OFF'}`;
  if (btnGuide) btnGuide.textContent = `ガイド: ${guideOn ? 'ON' : 'OFF'}`;
  if (btnDebug) btnDebug.textContent = `デバッグ: ${debugMode ? 'ON' : 'OFF'}`;
  if (btnMap) btnMap.classList.toggle('active', mapOpen);
}

function syncDialUi() {
  if (valRight) valRight.textContent = `横 ${fmtClicks(aimRightClicks)}`;
  if (valRange) valRange.textContent = `射程 ${fmtClicks(aimRangeClicks)}`;
  for (const b of ammoBtns) b.classList.toggle('active', b.dataset.ammo === playerAmmo);
  for (const b of mapAmmoBtns) b.classList.toggle('active', b.dataset.mapAmmo === playerAmmo);
  for (const b of powerBtns) b.classList.toggle('active', Number(b.dataset.power) === playerPower);
  for (const b of mapPowerBtns) b.classList.toggle('active', Number(b.dataset.mapPower) === playerPower);
}

function cycleTankView() {
  const self = world.getTank('blue_t1');
  const allowed = self?.commanderInjured ? ['external', 'gunner'] : ['external', 'commander', 'gunner'];
  tankCtrl.debugZoomMode = null;
  tankCtrl.padLtGunnerActive = false;
  tankCtrl.padBinoToggle = false;
  const idx = allowed.indexOf(tankCtrl.viewMode);
  tankCtrl.viewMode = allowed[(idx + 1) % allowed.length];
  if (tankCtrl.viewMode === 'commander' && self) {
    tankCtrl.commanderLookYaw = self.turretYaw;
    tankCtrl.commanderLookPitch = 0;
  }
}

function triggerTankOpticsCycle() {
  const self = world.getTank('blue_t1');
  const nextOpt = stepPadLtPress({
    viewMode: tankCtrl.viewMode,
    allowExternalView: true,
    hatchOpen: Boolean(self?.hatchOpen),
    commanderInjured: Boolean(self?.commanderInjured),
    mags: getTankMags(getTankSpec(self?.tankType)),
    padLtGunnerActive: tankCtrl.padLtGunnerActive,
    padBinoToggle: tankCtrl.padBinoToggle,
    scopeMagIdx: tankCtrl.scopeMagIdx,
  });
  tankCtrl.padLtGunnerActive = nextOpt.padLtGunnerActive;
  tankCtrl.padBinoToggle = nextOpt.padBinoToggle;
  tankCtrl.scopeMagIdx = nextOpt.scopeMagIdx;
  if (nextOpt.toast) addToast(nextOpt.toast, '#ffd580', 1.4);
}

function applyTankGearStep(dir) {
  const self = world.getTank('blue_t1');
  const action = resolveGearStepAction({
    dir,
    followDrive: tankCtrl.followDrive,
    speed: self?.speed || 0,
    gearNotch: self?.gearNotch || 0,
  });
  if (action === 'emergency_brake') {
    tankCtrl.edges.gearNeutral = true;
    tankCtrl.emergencyBrakeTimer = 0.7;
    addToast('急ブレーキ (N)', '#ff9e80', 0.9);
  } else if (action === 'step_up') {
    tankCtrl.emergencyBrakeTimer = 0;
    tankCtrl.edges.gearStepUp = true;
  } else {
    tankCtrl.emergencyBrakeTimer = 0;
    tankCtrl.edges.gearStepDown = true;
  }
}

function setAmmo(ammoId) {
  if (!ARTY_AMMO_TYPES[ammoId]) return;
  playerAmmo = ammoId;
  if (aimBaseGrid) recomputeGunAim(true);
  artyAudio.playDialClick();
  syncDialUi();
}
function setPower(lvl) {
  if (!ARTY_POWER_LEVELS[lvl]) return;
  playerPower = lvl;
  artyAudio.playDialClick();
  syncDialUi();
}

function recomputeGunAim(silent = false) {
  if (!aimBaseGrid) return false;
  const bat = world.getBattery('blue_1');
  const sol = computeGunRelativeAim(bat, aimBaseGrid, aimRangeClicks, aimRightClicks, playerAmmo);
  if (!sol || sol.outOfRange) {
    if (!silent) addToast(`射程外（最大${ARTY_MAX_GUN_RANGE}m）`, '#ff9b80', 2.4);
    return false;
  }
  playerAz = wrapAzDeg(sol.azimuthDeg);
  playerEl = Math.max(-4, Math.min(72, Number(sol.elevationDeg.toFixed(2))));
  playerDirectMode = Boolean(sol.directMode);
  if (!playerDirectMode && sol.charge > 0) playerCharge = sol.charge;
  aimPin = { x: sol.x, y: sol.y, z: sol.z, grid: sol.gridLabel };
  syncDialUi();
  return true;
}

function applyGridCenterAim(col, row) {
  if (controlRole === 'watch') setRole('arty');
  const center = gridToWorld(col, row);
  aimBaseGrid = center;
  aimRangeClicks = 0;
  aimRightClicks = 0;
  if (!recomputeGunAim(false)) return;
  lastCorrection = null;
  artyAudio.playDialClick();
  addToast(`照準設定 [${center.label}]${playerDirectMode ? ' (低伸直射)' : ''}`, '#9cefd0', 2.2);
}

function stepAimClicks(dr, dRight) {
  if (controlRole === 'watch') setRole('arty');
  const bat = world.getBattery('blue_1');
  if (!aimBaseGrid) {
    const azRad = ((playerAz || 0) * Math.PI) / 180;
    const g = worldToGrid(bat.x + Math.sin(azRad) * 700, bat.z - Math.cos(azRad) * 700);
    aimBaseGrid = gridToWorld(g.col, g.row);
  }
  aimRangeClicks += dr;
  aimRightClicks += dRight;
  if (!recomputeGunAim(false)) { aimRangeClicks -= dr; aimRightClicks -= dRight; return; }
  artyAudio.playDialClick();
}

function toggleSquadFormation() {
  if (controlRole === 'watch') setRole('arty');
  const sq = world.getSquad('blue_1');
  if (!sq) return;
  const next = sq.formation === 'dispersed' ? 'compact' : 'dispersed';
  world.setSquadFormation('blue_1', next);
  artyAudio.playDialClick();
  addToast(`観測班の隊形 → ${ARTY_FORMATION_SPECS[next].label}（視界 ${ARTY_FORMATION_SPECS[next].sight}m）`, '#7dffb2', 2.2);
}

function triggerLoad() {
  if (controlRole === 'watch') setRole('arty');
  const bat = world.getBattery('blue_1');
  if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0) return;
  if (bat.breechState === 'loaded' && bat.loadedAmmoId === playerAmmo && bat.loadedPowerLevel === playerPower) return;
  pendingLoad = true;
}

function triggerFire() {
  if (controlRole === 'watch') { setRole('arty'); return; }
  if (controlRole === 'tank') { tankCtrl.mouseFire = true; return; }
  if (followShellId || lastImpactHold) { followShellId = null; lastImpactHold = null; return; }
  const bat = world.getBattery('blue_1');
  if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0) return;
  if (bat.manualBreech && bat.breechState !== 'loaded') {
    addToast(bat.breechState === 'loading' ? '装填中です' : '未装填です — 「装填 (R)」を押してください', '#ffd166', 2.0);
    return;
  }
  if (bat.slewing) { addToast('旋回中です', '#ffd166', 1.8); return; }
  pendingFire = true;
}

function setMapOpen(open, mode = null) {
  mapOpen = Boolean(open);
  mapOverlay?.classList.toggle('hidden', !mapOpen);
  if (mapOpen) {
    zoomOn = false;
    mapModal.setMode(mode || 'aim');
    syncMapModeUi();
  }
  syncNavUi();
}
function syncMapModeUi() {
  btnMapModeAim?.classList.toggle('active', mapModal.mode === 'aim');
  btnMapModeSquad?.classList.toggle('active', mapModal.mode === 'squad');
}

const mapModal = new ArtyMapModal(mapCanvas, {
  onAimPoint: (_wx, _wz, grid) => applyGridCenterAim(grid.col, grid.row),
  onSquadOrder: (wx, wz) => {
    if (controlRole === 'watch') setRole('arty');
    if (world.orderSquad('blue_1', wx, wz)) {
      artyAudio.playDialClick();
      addToast(`観測班に移動指示 → [${worldToGrid(wx, wz).label}]`, '#7dffb2', 2.4);
    }
  },
  onReadOnlyNotice: () => addToast('ハードでは地図タップ照準は無効です', '#ffd166', 2.2),
});

function renderObsFeed() {
  if (!obsFeedDirty) return;
  obsFeedDirty = false;
  const fill = (el, items, empty) => {
    if (!el) return;
    el.innerHTML = '';
    if (!items.length) {
      const d = document.createElement('div'); d.className = 'arty-obs-empty'; d.textContent = empty; el.appendChild(d); return;
    }
    for (const it of items) {
      const d = document.createElement('div');
      d.className = `arty-obs-item ${it.kind || ''}`;
      d.innerHTML = `<div class="arty-obs-top"><span>${it.title}</span><span>${it.timeStr}</span></div><div>${it.detail}</div>`;
      el.appendChild(d);
    }
  };
  fill(reqListEl, reqFeed, '観測班からの敵報告を待機中…');
  fill(corrListEl, corrFeed, '着弾点・露見警告がここに表示されます');
}

function resetMatch() {
  world.resetMatch({ randomizeWind: true });
  world.setBatteryManualBreech('blue_1', controlRole === 'arty');
  aimPin = null; aimBaseGrid = null; aimRangeClicks = 0; aimRightClicks = 0;
  lastCorrection = null; lastPlayerImpact = null;
  reqFeed = []; corrFeed = []; seenReqKey.clear(); obsFeedDirty = true;
  killFeed = []; tankKillFeed = [];
  resultOverlay?.classList.add('hidden');
  renderObsFeed();
  syncNavUi();
  syncDialUi();
  addToast(`再戦開始 — 風: ${world.wind.label}`, '#ffbc80', 2.8);
}

// Compute authentic TANK penetration preview / target info / laser rangefinder against unscaled ARTY_MAP!
function toTankArrayForm(t) {
  return { ...t, pos: [t.pos.x, t.pos.y, t.pos.z] };
}
function getUnscaledSmoke(snap) {
  return (snap.smokeClouds || []).map((s) => ({ x: s.x, y: s.y, z: s.z, radius: s.radius, life: s.timer }));
}
function computePenPreview(snap, self) {
  if (!self?.alive) return null;
  const spec = getTankSpec(self.tankType);
  const muzzleVel = self.ammoType === 'he' ? spec.heMuzzleVel : spec.apMuzzleVel;
  if (!muzzleVel) return null;
  const dir = getGunDir(self.turretYaw, self.gunPitch);
  const muzzleDist = spec.size.barrelL + 0.6;
  const ox = self.pos.x + dir.x * muzzleDist;
  const oy = self.pos.y + spec.size.h + spec.size.turretH * 0.48 + dir.y * muzzleDist;
  const oz = self.pos.z + dir.z * muzzleDist;
  const candidates = snap.tanks.filter((t) => t.id !== self.id && t.alive && t.team !== self.team).map(toTankArrayForm);
  if (!candidates.length) return null;
  const clouds = getUnscaledSmoke(snap);
  const vp = { x: self.pos.x, y: self.pos.y + (self.hatchOpen ? 3.4 : 2.6), z: self.pos.z };
  const steps = 14;
  const stepDt = Math.min(1.5, 750 / muzzleVel) / steps;
  let px = ox; let py = oy; let pz = oz;
  const vx = dir.x * muzzleVel; let vy = dir.y * muzzleVel; const vz = dir.z * muzzleVel;
  for (let s = 0; s < steps; s++) {
    const p0 = { x: px, y: py, z: pz };
    vy -= TANK_GRAVITY * stepDt;
    px += vx * stepDt; py += vy * stepDt; pz += vz * stepDt;
    const p1 = { x: px, y: py, z: pz };
    let bestHit = null; let bestTarget = null;
    for (const t of candidates) {
      const h = raycastTankHit(p0, p1, t);
      if (h && (!bestHit || h.t < bestHit.t)) { bestHit = h; bestTarget = t; }
    }
    if (bestHit && bestTarget && !raycastTankCover(p0, bestHit.impactPos, snap.buildingStates, ARTY_MAP)) {
      const tp = { x: bestTarget.pos[0], y: bestTarget.pos[1] + 2.2, z: bestTarget.pos[2] };
      if (!hasTankLineOfSight(vp, bestHit.impactPos, clouds, snap.buildingStates, ARTY_MAP) && !hasTankLineOfSight(vp, tp, clouds, snap.buildingStates, ARTY_MAP)) return null;
      const distM = Math.hypot(bestHit.impactPos.x - ox, bestHit.impactPos.z - oz);
      return {
        ...evaluateArmorHit({ attackerSpec: spec, ammoType: self.ammoType, target: bestTarget, impactPos: bestHit.impactPos, incomingDir: { x: vx, y: vy, z: vz }, distM, hitFace: bestHit.face, hitIsTurret: bestHit.isTurret }),
        target: bestTarget,
      };
    }
    if (py < getArtyTerrainHeight(px, pz) || raycastTankCover(p0, p1, snap.buildingStates, ARTY_MAP)) return null;
  }
  return null;
}

function computeTargetInfo(snap, self, penPreview, projectedById) {
  if (!self?.alive) return null;
  const clouds = getUnscaledSmoke(snap);
  const vp = { x: self.pos.x, y: self.pos.y + (self.hatchOpen ? 3.4 : 2.6), z: self.pos.z };
  const aimedId = penPreview?.target?.alive ? penPreview.target.id : null;
  const visible = [];
  for (const t of snap.tanks || []) {
    if (t.id === self.id || !t.alive || t.team === self.team) continue;
    const isAimed = t.id === aimedId;
    if (!isAimed) {
      const sp = projectedById?.get(t.id);
      if (!sp?.inFront || sp.x < 0 || sp.x > renderer.width || sp.y < 0 || sp.y > renderer.height) continue;
      if (!hasTankLineOfSight(vp, { x: t.pos.x, y: t.pos.y + 2.2, z: t.pos.z }, clouds, snap.buildingStates, ARTY_MAP)) continue;
    }
    const distM = isAimed && penPreview?.distM != null ? penPreview.distM : Math.round(Math.hypot(t.pos.x - self.pos.x, t.pos.z - self.pos.z));
    visible.push({ tank: toTankArrayForm(t), distM, aimed: isAimed });
  }
  if (!visible.length) return null;
  visible.sort((a, b) => (b.aimed ? 1 : 0) - (a.aimed ? 1 : 0) || a.distM - b.distM);
  return { contacts: visible.slice(0, 3), marker: penPreview?.marker || null };
}

function computeRangefinder(snap, self, effectiveView) {
  if (!self?.alive) return null;
  const spec = getTankSpec(self.tankType);
  const yaw = effectiveView === 'commander' ? (tankCtrl.commanderLookYaw ?? self.turretYaw) : (effectiveView === 'gunner' ? self.turretYaw : (tankCtrl.desiredAimYaw ?? self.turretYaw));
  const pitch = effectiveView === 'commander' ? (tankCtrl.commanderLookPitch ?? 0) : (effectiveView === 'gunner' ? self.gunPitch : (tankCtrl.desiredAimPitch ?? 0));
  const originY = self.pos.y + spec.size.h + (effectiveView === 'commander' ? spec.size.turretH + 0.9 : spec.size.turretH * 0.52);
  const dir = getGunDir(yaw, pitch);
  const p0 = { x: self.pos.x + dir.x * 1.2, y: originY + dir.y * 1.2, z: self.pos.z + dir.z * 1.2 };
  const maxDist = 1000;
  const p1 = { x: p0.x + dir.x * maxDist, y: p0.y + dir.y * maxDist, z: p0.z + dir.z * maxDist };
  let bestT = Infinity; let kind = null;
  for (const t of snap.tanks || []) {
    if (t.id === self.id || !t.alive) continue;
    const h = raycastTankHit(p0, p1, toTankArrayForm(t));
    if (h && h.t < bestT) { bestT = h.t; kind = 'tank'; }
  }
  const cov = raycastTankCover(p0, p1, snap.buildingStates, ARTY_MAP);
  if (cov && cov.t < bestT) { bestT = cov.t; kind = cov.kind; }
  return bestT < Infinity ? { distM: Math.max(1, Math.round(bestT * maxDist)), kind } : null;
}

function buildTankHudSnapshot(snap) {
  return {
    mapId: ARTY_MAP_FOR_TANK_HUD,
    rules: { showPenMarker: true, allowExternalView: true, alwaysSpotEnemies: true },
    mode: { isTeamMode: true, hasCapZones: true },
    match: { remainingSec: Math.ceil(snap.remaining), ended: snap.ended },
    teams: { blueScore: snap.teamScore.blue, redScore: snap.teamScore.red },
    capZones: (snap.capZones || []).map((cz) => ({ ...cz, x: cz.x * HUD_SCALE, z: cz.z * HUD_SCALE, progress: Math.round((cz.progress || 0) * 100), contested: false })),
    buildingStates: snap.buildingStates,
    tanks: (snap.tanks || []).map((t) => ({ ...t, pos: [t.pos.x * HUD_SCALE, t.pos.y, t.pos.z * HUD_SCALE] })),
    smokeClouds: (snap.smokeClouds || []).map((s) => ({ x: s.x, y: s.y, z: s.z, r: s.radius, a: s.timer })),
    spottedByTeam: { blue: (snap.tanks || []).map((t) => t.id), red: (snap.tanks || []).map((t) => t.id) },
  };
}

const FIRE_RING_CIRC = 219.91;
function updateTankBarAndTouchUi(self, effectiveView, zoomActive, curMag) {
  if (!self) return;
  const spec = getTankSpec(self.tankType);
  if (!isTouchDevice && controlRole === 'tank') {
    const open = Boolean(self.hatchOpen && !self.commanderInjured);
    const activeKey = tankCtrl.debugZoomMode === 'binoculars' || (effectiveView === 'commander' && zoomActive && open)
      ? 'binoculars' : (effectiveView === 'commander' ? (open ? 'commander_open' : 'commander_closed') : effectiveView);
    tdbgViewBtns.forEach((b) => b.classList.toggle('btn-accent', b.dataset.tdbgView === activeKey));
    if (tdbgZoomBtn) tdbgZoomBtn.textContent = `倍率 ${curMag.toFixed(1)}x`;
    if (tdbgHatchBtn) tdbgHatchBtn.textContent = self.commanderInjured ? 'ハッチ:負傷' : (open ? 'ハッチ:開 (H)' : 'ハッチ:閉 (H)');
    if (tdbgDriveBtn) { tdbgDriveBtn.textContent = tankCtrl.followDrive ? '追従:ON (F)' : '追従:OFF (F)'; tdbgDriveBtn.classList.toggle('btn-accent', tankCtrl.followDrive); }
    if (tdbgAmmoBtn) tdbgAmmoBtn.textContent = self.ammoType === 'ap' ? `AP:${self.ammoAp} (C)` : `HE:${self.ammoHe} (C)`;
    if (tdbgSmokeBtn) tdbgSmokeBtn.textContent = `煙幕:${self.smokeCharges} (E)`;
  }
  if (isTouchDevice && controlRole === 'tank') {
    const ready = self.reloadTimer <= 0;
    const pct = ready ? 1 : Math.max(0, Math.min(1, 1 - self.reloadTimer / Math.max(0.1, self.reloadMax || spec.reloadSec)));
    ttFire?.classList.toggle('is-ready', ready);
    ttFire?.classList.toggle('is-reloading', !ready);
    if (ttFireLabel) ttFireLabel.textContent = ready ? 'FIRE' : `${self.reloadTimer.toFixed(1)}s`;
    if (ttFireRingFg) ttFireRingFg.style.strokeDashoffset = (FIRE_RING_CIRC * (1 - pct)).toFixed(1);
    if (ttScope) ttScope.textContent = effectiveView === 'gunner' ? `${curMag.toFixed(1)}x` : (effectiveView === 'commander' && zoomActive ? '双眼鏡' : '覗く');
    if (ttAmmo) ttAmmo.textContent = self.ammoType === 'ap' ? `AP ${self.ammoAp}` : `HE ${self.ammoHe}`;
    if (ttSmoke) ttSmoke.textContent = `煙幕 ${self.smokeCharges}`;
    if (ttView) ttView.textContent = tankCtrl.viewMode === 'gunner' ? '砲手' : (tankCtrl.viewMode === 'commander' ? '車長' : '車外');
    if (ttHatch) ttHatch.textContent = self.commanderInjured ? '負傷' : (self.hatchOpen ? 'ハッチ開' : 'ハッチ閉');
    if (ttFollow) ttFollow.textContent = tankCtrl.followDrive ? '追従:ON' : '追従:OFF';
    if (ttStickMode) ttStickMode.textContent = tankCtrl.followDrive ? '追従' : '戦車';
    const ag = self.activeGear ?? self.gearNotch ?? 0;
    if (ttGearN) ttGearN.textContent = ag > 0 ? String(ag) : (ag < 0 ? `R${Math.abs(ag)}` : 'N');
  }
}

// UI event bindings
btnRoleWatch?.addEventListener('click', () => setRole('watch'));
btnRoleArty?.addEventListener('click', () => setRole('arty'));
btnRoleTank?.addEventListener('click', () => setRole('tank'));
selGrade?.addEventListener('change', () => { grade = selGrade.value; obsFeedDirty = true; renderObsFeed(); syncNavUi(); });
btnMap?.addEventListener('click', () => setMapOpen(!mapOpen));
btnConsoleMap?.addEventListener('click', () => setMapOpen(!mapOpen, 'aim'));
btnSquadOrder?.addEventListener('click', () => setMapOpen(true, 'squad'));
btnSquadForm?.addEventListener('click', toggleSquadFormation);
btnMapSquadForm?.addEventListener('click', toggleSquadFormation);
btnMapClose?.addEventListener('click', () => setMapOpen(false));
mapOverlay?.addEventListener('click', (e) => { if (e.target === mapOverlay) setMapOpen(false); });
btnMapModeAim?.addEventListener('click', () => { mapModal.setMode('aim'); syncMapModeUi(); });
btnMapModeSquad?.addEventListener('click', () => { mapModal.setMode('squad'); syncMapModeUi(); });
for (const b of mapAmmoBtns) b.addEventListener('click', () => setAmmo(b.dataset.mapAmmo));
for (const b of mapPowerBtns) b.addEventListener('click', () => setPower(Number(b.dataset.mapPower)));
btnMapLoad?.addEventListener('click', triggerLoad);
btnMapFire?.addEventListener('click', () => { triggerFire(); setMapOpen(false); });

btnSpeed?.addEventListener('click', () => { simSpeed = simSpeed === 1 ? 2 : (simSpeed === 2 ? 4 : 1); syncNavUi(); });
btnFog?.addEventListener('click', () => { fogPerspective = fogPerspective === 'all' ? 'blue' : (fogPerspective === 'blue' ? 'red' : 'all'); syncNavUi(); });
btnView?.addEventListener('click', () => {
  if (!canUseOverview()) return;
  baseView = baseView === 'overview' ? 'gunner' : (baseView === 'gunner' ? 'tank' : 'overview');
  syncNavUi();
});
btnBino?.addEventListener('click', () => { if (controlRole === 'tank') triggerTankOpticsCycle(); else zoomOn = !zoomOn; syncNavUi(); });
btnShellCam?.addEventListener('click', () => { shellCamEnabled = !shellCamEnabled; syncNavUi(); });
btnGuide?.addEventListener('click', () => { guideOn = !guideOn; syncNavUi(); });
btnDebug?.addEventListener('click', () => { debugMode = !debugMode; syncNavUi(); });
btnHelp?.addEventListener('click', () => helpOverlay?.classList.remove('hidden'));
btnHelpClose?.addEventListener('click', () => helpOverlay?.classList.add('hidden'));
helpOverlay?.addEventListener('click', (e) => { if (e.target === helpOverlay) helpOverlay.classList.add('hidden'); });
btnRestart?.addEventListener('click', resetMatch);
btnResRematch?.addEventListener('click', resetMatch);

btnLoad?.addEventListener('click', triggerLoad);
btnFire?.addEventListener('click', triggerFire);
btnDeploy?.addEventListener('click', () => { if (controlRole === 'watch') setRole('arty'); pendingToggleDeploy = true; artyAudio.playDialClick(); });
for (const b of ammoBtns) b.addEventListener('click', () => setAmmo(b.dataset.ammo));
for (const b of powerBtns) b.addEventListener('click', () => setPower(Number(b.dataset.power)));
for (const b of clickBtns) b.addEventListener('click', () => stepAimClicks(b.dataset.rangeC ? parseFloat(b.dataset.rangeC) : 0, b.dataset.rightC ? parseFloat(b.dataset.rightC) : 0));
for (const b of driveBtns) {
  const [dx, dz] = b.dataset.drive.split(',').map(Number);
  const start = (e) => { e.preventDefault(); if (controlRole === 'watch') setRole('arty'); heldDriveX = dx; heldDriveZ = dz; };
  const stop = () => { if (heldDriveX === dx && heldDriveZ === dz) { heldDriveX = 0; heldDriveZ = 0; } };
  b.addEventListener('pointerdown', start); b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop); b.addEventListener('pointercancel', stop);
}
btnApplyCorr?.addEventListener('click', () => { if (grade === 'mobile' && lastCorrection) { stepAimClicks(lastCorrection.corrRangeClicks, lastCorrection.corrRightClicks); lastCorrection = null; } });

// Tank quick bar buttons
tdbgViewBtns.forEach((btn) => btn.addEventListener('click', () => {
  const m = btn.dataset.tdbgView;
  tankCtrl.debugZoomMode = null; tankCtrl.padLtGunnerActive = false; tankCtrl.padBinoToggle = false;
  if (m === 'external') tankCtrl.viewMode = 'external';
  else if (m === 'gunner') tankCtrl.viewMode = 'gunner';
  else if (m === 'commander_open') { tankCtrl.viewMode = 'commander'; const pt = world.getTank('blue_t1'); if (pt && !pt.hatchOpen) tankCtrl.edges.toggleHatch = true; }
  else if (m === 'commander_closed') { tankCtrl.viewMode = 'commander'; const pt = world.getTank('blue_t1'); if (pt?.hatchOpen) tankCtrl.edges.toggleHatch = true; }
  else if (m === 'binoculars') { tankCtrl.viewMode = 'commander'; tankCtrl.debugZoomMode = 'binoculars'; const pt = world.getTank('blue_t1'); if (pt && !pt.hatchOpen) tankCtrl.edges.toggleHatch = true; }
}));
tdbgZoomBtn?.addEventListener('click', () => { tankCtrl.viewMode = 'gunner'; tankCtrl.scopeMagIdx = (tankCtrl.scopeMagIdx + 1) % getTankMags(getTankSpec(world.getTank('blue_t1')?.tankType)).length; });
tdbgHatchBtn?.addEventListener('click', () => { tankCtrl.edges.toggleHatch = true; });
tdbgDriveBtn?.addEventListener('click', () => { tankCtrl.followDrive = !tankCtrl.followDrive; });
tdbgAmmoBtn?.addEventListener('click', () => { tankCtrl.edges.toggleAmmo = true; });
tdbgSmokeBtn?.addEventListener('click', () => { tankCtrl.edges.deploySmoke = true; });
tdbgMgBtn?.addEventListener('pointerdown', () => { tankCtrl.mouseMg = true; });
tdbgMgBtn?.addEventListener('pointerup', () => { tankCtrl.mouseMg = false; });
tdbgMgBtn?.addEventListener('pointerleave', () => { tankCtrl.mouseMg = false; });

// Tank touch controls wiring
ttFollow?.addEventListener('click', () => { tankCtrl.followDrive = !tankCtrl.followDrive; });
ttGearUp?.addEventListener('click', () => applyTankGearStep(1));
ttGearDown?.addEventListener('click', () => applyTankGearStep(-1));
ttGearN?.addEventListener('click', () => { tankCtrl.edges.gearNeutral = true; tankCtrl.emergencyBrakeTimer = 0.7; });
ttAmmo?.addEventListener('click', () => { tankCtrl.edges.toggleAmmo = true; });
ttSmoke?.addEventListener('click', () => { tankCtrl.edges.deploySmoke = true; });
ttView?.addEventListener('click', cycleTankView);
ttHatch?.addEventListener('click', () => { tankCtrl.edges.toggleHatch = true; });
ttScope?.addEventListener('click', triggerTankOpticsCycle);
ttFire?.addEventListener('pointerdown', (e) => { e.preventDefault(); tankCtrl.touchFire = true; });
ttFire?.addEventListener('pointerup', () => { tankCtrl.touchFire = false; });
ttFire?.addEventListener('pointercancel', () => { tankCtrl.touchFire = false; });
ttMg?.addEventListener('pointerdown', (e) => { e.preventDefault(); tankCtrl.touchMg = true; });
ttMg?.addEventListener('pointerup', () => { tankCtrl.touchMg = false; });
ttMg?.addEventListener('pointercancel', () => { tankCtrl.touchMg = false; });
if (tankStickZone && tankStickKnob) {
  let stickId = null;
  const updateStick = (clientX, clientY) => {
    const rect = tankStickZone.getBoundingClientRect();
    const maxR = Math.max(24, rect.width * 0.4);
    const dx = clientX - (rect.left + rect.width * 0.5);
    const dy = clientY - (rect.top + rect.height * 0.5);
    const dist = Math.hypot(dx, dy);
    const cl = Math.min(dist, maxR);
    const nx = dist > 0 ? dx / dist : 0;
    const ny = dist > 0 ? dy / dist : 0;
    tankStickKnob.style.transform = `translate(${nx * cl}px, ${ny * cl}px)`;
    tankCtrl.touchSteer = (nx * cl) / maxR;
    tankCtrl.touchThrottle = -(ny * cl) / maxR;
  };
  tankStickZone.addEventListener('pointerdown', (e) => { e.preventDefault(); stickId = e.pointerId; tankStickZone.setPointerCapture?.(e.pointerId); updateStick(e.clientX, e.clientY); });
  tankStickZone.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) updateStick(e.clientX, e.clientY); });
  const endStick = (e) => { if (e.pointerId === stickId) { stickId = null; tankStickKnob.style.transform = 'translate(0,0)'; tankCtrl.touchSteer = 0; tankCtrl.touchThrottle = 0; } };
  tankStickZone.addEventListener('pointerup', endStick);
  tankStickZone.addEventListener('pointercancel', endStick);
}

// Canvas pointer aiming & firing
let touchLookId = null;
let touchLookX = 0; let touchLookY = 0;
glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
glCanvas.addEventListener('pointerdown', (e) => {
  const rect = glCanvas.getBoundingClientRect();
  const lx = e.clientX - rect.left;
  const ly = e.clientY - rect.top;
  if (controlRole !== 'tank' && artyHud.hitTestRadar(lx, ly)) { setMapOpen(true); return; }
  if (controlRole === 'tank') {
    if (e.pointerType === 'touch') {
      touchLookId = e.pointerId; touchLookX = e.clientX; touchLookY = e.clientY;
    } else if (e.button === 2) tankCtrl.mouseZoom = true;
    else if (e.button === 0) tankCtrl.mouseFire = true;
    return;
  }
  if (isMarkerGrade()) {
    const fm = artyHud.hitTestFieldMarker(lx, ly);
    if (fm && Number.isInteger(fm.col)) { applyGridCenterAim(fm.col, fm.row); return; }
  }
  if (baseView === 'overview' && controlRole === 'arty') {
    const pt = renderer.raycastGround((lx / rect.width) * 2 - 1, -(ly / rect.height) * 2 + 1);
    if (pt) { const g = worldToGrid(pt.x, pt.z); applyGridCenterAim(g.col, g.row); }
  }
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerId === touchLookId) touchLookId = null;
  if (e.button === 2) tankCtrl.mouseZoom = false;
  else if (e.button === 0) tankCtrl.mouseFire = false;
});
window.addEventListener('pointermove', (e) => {
  if (controlRole !== 'tank' || mapOpen) return;
  if (e.pointerId === touchLookId) {
    tankCtrl.touchAimYawDelta += (e.clientX - touchLookX);
    tankCtrl.touchAimPitchDelta += (e.clientY - touchLookY);
    touchLookX = e.clientX; touchLookY = e.clientY;
  } else if (Math.abs(e.movementX) > 0 || Math.abs(e.movementY) > 0) {
    tankCtrl.mouseYawDelta += e.movementX;
    tankCtrl.mousePitchDelta += e.movementY;
  }
});
glCanvas.addEventListener('wheel', (e) => {
  if (controlRole === 'tank' && tankCtrl.viewMode === 'gunner') {
    e.preventDefault();
    const mags = getTankMags(getTankSpec(world.getTank('blue_t1')?.tankType));
    tankCtrl.scopeMagIdx = (tankCtrl.scopeMagIdx + (e.deltaY > 0 ? 1 : mags.length - 1)) % mags.length;
  }
}, { passive: false });

const unlockAudio = async () => {
  const [aOk, tOk] = await Promise.all([artyAudio.unlock(), tankAudio.unlock()]);
  if (aOk || tOk) audioBanner?.classList.add('hidden');
};
audioBanner?.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', () => { if (!artyAudio.unlocked && !tankAudio.ctx) unlockAudio(); }, { once: true });

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyM') { e.preventDefault(); setMapOpen(!mapOpen); return; }
  if (e.code === 'Escape' && mapOpen) { e.preventDefault(); setMapOpen(false); return; }

  if (controlRole === 'tank') {
    if (e.code === 'KeyV') cycleTankView();
    else if (e.code === 'KeyZ') triggerTankOpticsCycle();
    else if (e.code === 'KeyH') tankCtrl.edges.toggleHatch = true;
    else if (e.code === 'KeyF') { tankCtrl.followDrive = !tankCtrl.followDrive; addToast(tankCtrl.followDrive ? '追従走行 ON' : '追従走行 OFF', '#7ec0ff', 1.4); }
    else if (e.code === 'KeyC') tankCtrl.edges.toggleAmmo = true;
    else if (e.code === 'Digit1') { const t = world.getTank('blue_t1'); if (t && t.ammoType !== 'ap') tankCtrl.edges.toggleAmmo = true; }
    else if (e.code === 'Digit2') { const t = world.getTank('blue_t1'); if (t && t.ammoType !== 'he') tankCtrl.edges.toggleAmmo = true; }
    else if (e.code === 'KeyE') tankCtrl.edges.deploySmoke = true;
    else if (e.code === 'KeyR') applyTankGearStep(1);
    else if (e.code === 'KeyQ') applyTankGearStep(-1);
    else if (e.code === 'KeyX') { tankCtrl.edges.gearNeutral = true; tankCtrl.emergencyBrakeTimer = 0.7; }
    else if (e.code === 'Space') { e.preventDefault(); tankCtrl.mouseFire = true; }
    return;
  }

  if (e.code === 'KeyZ') { zoomOn = !zoomOn; syncNavUi(); return; }
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (mapOpen) setMapOpen(false); triggerFire(); }
  else if (e.code === 'KeyR' || e.code === 'KeyL') { e.preventDefault(); triggerLoad(); }
  else if (e.code === 'KeyT') { e.preventDefault(); if (controlRole === 'watch') setRole('arty'); pendingToggleDeploy = true; artyAudio.playDialClick(); }
  else if (e.code === 'KeyF') { e.preventDefault(); toggleSquadFormation(); }
  else if (e.code === 'Digit1') setAmmo('airburst');
  else if (e.code === 'Digit2') setAmmo('he');
  else if (e.code === 'Digit3') setAmmo('ap');
  else if (e.code === 'Digit4') setAmmo('smoke');
  else if (e.code === 'KeyQ') setPower(Math.max(1, playerPower - 1));
  else if (e.code === 'KeyE') setPower(Math.min(3, playerPower + 1));
  else if (e.code === 'KeyV' && canUseOverview()) {
    baseView = baseView === 'overview' ? 'gunner' : (baseView === 'gunner' ? 'tank' : 'overview');
    syncNavUi();
  } else if (controlRole === 'arty' && !world.getBattery('blue_1')?.stowed) {
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') { e.preventDefault(); stepAimClicks(0, -1); }
    else if (e.code === 'KeyD' || e.code === 'ArrowRight') { e.preventDefault(); stepAimClicks(0, 1); }
    else if (e.code === 'KeyW' || e.code === 'ArrowUp') { e.preventDefault(); stepAimClicks(1, 0); }
    else if (e.code === 'KeyS' || e.code === 'ArrowDown') { e.preventDefault(); stepAimClicks(-1, 0); }
  }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space' && controlRole === 'tank') tankCtrl.mouseFire = false;
});

attachViewportSync({ container: gameContainer, onResize: (w, h) => { renderer.resize(w, h); artyHud.resize(w, h); tankHud.resize(w, h); } });

function handleEvents(events) {
  const b1 = world.getBattery('blue_1');
  const pTank = world.getTank('blue_t1');
  for (const ev of events) {
    if (ev.type === 'fire') {
      if (ev.isPlayer || controlRole !== 'watch') artyAudio.playGunFire(ev.direct);
      if (ev.isPlayer && controlRole === 'arty' && shellCamEnabled && !followShellId) { followShellId = ev.shellId; lastImpactHold = null; }
    } else if (ev.type === 'tankFire') {
      const dist = pTank ? Math.hypot(ev.x - pTank.pos.x, ev.z - pTank.pos.z) : 500;
      const scale = ev.tankId === 'blue_t1' ? 1.0 : Math.max(0.18, 1 - dist / 450);
      if (controlRole === 'tank' || dist < 420) tankAudio.playCannon(ev.ammoType, scale);
    } else if (ev.type === 'tankHit') {
      if (ev.targetId === 'blue_t1') {
        if (ev.outcome === 'ricochet') tankAudio.playRicochet();
        else tankAudio.playHit(true);
        tankCtrl.lastHit = { zone: ev.zone, outcome: ev.outcome, timer: 1.4 };
        if (ev.attackerPos && pTank) {
          tankCtrl.damageIndicators.push({ worldYaw: Math.atan2(-(ev.attackerPos[0] - pTank.pos.x), -(ev.attackerPos[2] - pTank.pos.z)), outcome: ev.outcome, timer: 1.3 });
        }
      } else if (ev.attackerId === 'blue_t1') {
        if (ev.outcome === 'ricochet') tankAudio.playRicochet();
        else tankAudio.playHit(false);
        tankCtrl.hitMarker = { outcome: ev.outcome, damage: ev.damage, timer: 0.75 };
      }
    } else if (ev.type === 'tankSmoke') {
      tankAudio.playSmoke();
    } else if (ev.type === 'tankRepair' && ev.tankId === 'blue_t1') {
      tankAudio.playRepair();
      addToast('帰還修理・補給完了！', '#4dff91', 2.0);
    } else if (ev.type === 'buildingCollapsed') {
      if (controlRole === 'tank') tankAudio.playBuildingCollapse(0.75, true);
    } else if (ev.type === 'tankKill') {
      if (controlRole === 'tank' && (ev.tankId === 'blue_t1' || ev.attackerId === 'blue_t1')) {
        tankAudio.playExplosion(1.0);
        if (ev.attackerId === 'blue_t1') tankCtrl.hitMarker = { outcome: 'kill', damage: 0, timer: 0.9 };
      }
      const victim = world.getTank(ev.tankId);
      const killer = ev.attackerId ? world.getTank(ev.attackerId) : null;
      tankKillFeed.push({ killer: killer?.name || '砲兵支援', victim: victim?.name || ev.tankId, isPlayerKill: ev.attackerId === 'blue_t1', isPlayerDeath: ev.tankId === 'blue_t1', timer: 6.0 });
      if (tankKillFeed.length > 4) tankKillFeed.shift();
    } else if (ev.type === 'impact') {
      const dist = Math.hypot(ev.x - b1.x, ev.z - b1.z);
      if (ev.isPlayer || dist < 900) artyAudio.playImpact(ev.ammoId, dist * 0.45);
      if (ev.shellId === followShellId) { followShellId = null; lastImpactHold = { x: ev.x, y: ev.y, z: ev.z, timer: 0.9 }; }
      if (ev.isPlayer && controlRole === 'arty') {
        lastPlayerImpact = { x: ev.x, y: ev.y, z: ev.z, grid: ev.grid, timer: 10.0 };
        if (isMarkerGrade() && aimBaseGrid) {
          const corr = computeSpotterCorrection(b1, ev, aimBaseGrid, ARTY_NOTCH_METERS, playerAmmo, playerCharge);
          if (corr) {
            lastCorrection = corr;
            corrFeed.unshift({ kind: 'spot', timeStr: fmtMatchClock(world.elapsed), title: `着弾 [${corr.grid}]`, detail: corr.summaryText });
            while (corrFeed.length > OBS_CORR_MAX) corrFeed.pop();
            obsFeedDirty = true;
          }
        }
      }
    } else if (ev.type === 'batteryLoadStart' && ev.batteryId === 'blue_1' && controlRole === 'arty') {
      artyAudio.playLoadStart();
    } else if (ev.type === 'batteryLoaded' && ev.batteryId === 'blue_1' && controlRole === 'arty') {
      artyAudio.playBreechReady();
    } else if (ev.type === 'squadWiped') {
      killFeed.unshift({ killerTeam: ev.killerTeam, killerName: ev.killerName, weaponLabel: ev.weaponLabel, victimName: `${ev.team === 'blue' ? '青' : '赤'}観測班`, timer: 9 });
      if (ev.batteryId === 'blue_1') addToast(`⚠ 観測班全滅！${ev.respawnSec}s後に自砲から補充`, '#ff7b6b', 4.0);
    } else if (ev.type === 'squadRespawned' && ev.batteryId === 'blue_1') {
      addToast(`観測班が自砲 [${ev.grid}] から補充リスポン！`, '#7dffb2', 3.0);
    } else if (ev.type === 'unitDestroyed' || ev.type === 'batteryDestroyed') {
      killFeed.unshift({ killerTeam: ev.team, killerName: ev.killerName, weaponLabel: ev.weaponLabel, victimName: ev.unitName || ev.victimName, timer: 9 });
    }
    if (killFeed.length > 8) killFeed.pop();
  }
}

syncNavUi();
syncDialUi();
addToast('2.0km 諸兵科連合 ARTY — 「砲兵」または本家UIの「戦車」で参戦！', '#ffe875', 4.0);

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;

  // Player battery tow drive
  let driveX = 0; let driveZ = 0;
  const b1 = world.getBattery('blue_1');
  if (controlRole === 'arty' && b1?.stowed) {
    if (keys.has('KeyA') || keys.has('ArrowLeft')) driveX -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) driveX += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) driveZ -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) driveZ += 1;
    if (driveX === 0 && driveZ === 0) { driveX = heldDriveX; driveZ = heldDriveZ; }
  }

  // Authentic TANK player input pipeline (KB + Mouse + Touch + Gamepad!)
  let pTankInp = null;
  let effectiveTankView = tankCtrl.viewMode;
  let tankZoomActive = false;
  let curScopeMag = 2.5;
  let audioDriveThrottle = 0;
  let audioDriveSteer = 0;
  const ptLive = world.getTank('blue_t1');
  if (controlRole === 'tank' && ptLive) {
    if (tankCtrl.toast && tankCtrl.toast.timer > 0) tankCtrl.toast.timer = Math.max(0, tankCtrl.toast.timer - dt);
    if (tankCtrl.lastHit && tankCtrl.lastHit.timer > 0) { tankCtrl.lastHit.timer = Math.max(0, tankCtrl.lastHit.timer - dt); if (tankCtrl.lastHit.timer <= 0) tankCtrl.lastHit = null; }
    if (tankCtrl.hitMarker && tankCtrl.hitMarker.timer > 0) { tankCtrl.hitMarker.timer = Math.max(0, tankCtrl.hitMarker.timer - dt); if (tankCtrl.hitMarker.timer <= 0) tankCtrl.hitMarker = null; }
    for (let i = tankCtrl.damageIndicators.length - 1; i >= 0; i--) { tankCtrl.damageIndicators[i].timer -= dt; if (tankCtrl.damageIndicators[i].timer <= 0) tankCtrl.damageIndicators.splice(i, 1); }
    for (let i = tankKillFeed.length - 1; i >= 0; i--) { tankKillFeed[i].timer -= dt; if (tankKillFeed[i].timer <= 0) tankKillFeed.splice(i, 1); }

    if (ptLive.commanderInjured && tankCtrl.viewMode === 'commander') tankCtrl.viewMode = 'gunner';
    if (!ptLive.alive) { tankCtrl.padLtGunnerActive = false; tankCtrl.padBinoToggle = false; }

    const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
    const dead = (v, dz = 0.1) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
    const edge = (k, cur) => { const f = cur && !tankCtrl.prevPad[k]; tankCtrl.prevPad[k] = cur; return f; };
    let padSteer = 0; let padThr = 0; let padYaw = 0; let padPitch = 0; let padFire = false; let padMg = false; let padLb = false; let padRb = false;
    if (pad) {
      padSteer = dead(pad.axes[0] || 0); padThr = -dead(pad.axes[1] || 0);
      padYaw = dead(pad.axes[2] || 0); padPitch = -dead(pad.axes[3] || 0);
      padFire = (pad.buttons[7]?.value || 0) > 0.25;
      padLb = Boolean(pad.buttons[4]?.pressed); padRb = Boolean(pad.buttons[5]?.pressed);
      padMg = Boolean(pad.buttons[2]?.pressed); // X button fires coax MG!
      if (edge('lt', (pad.buttons[6]?.value || 0) > 0.30)) triggerTankOpticsCycle();
      if (edge('y', Boolean(pad.buttons[3]?.pressed))) applyTankGearStep(1);
      if (edge('a', Boolean(pad.buttons[0]?.pressed))) applyTankGearStep(-1);
      if (edge('b', Boolean(pad.buttons[1]?.pressed))) tankCtrl.edges.deploySmoke = true;
      if (edge('l3', Boolean(pad.buttons[10]?.pressed))) { tankCtrl.edges.gearNeutral = true; tankCtrl.emergencyBrakeTimer = 0.7; }
      if (edge('back', Boolean(pad.buttons[8]?.pressed)) || edge('r3', Boolean(pad.buttons[11]?.pressed)) || edge('left', Boolean(pad.buttons[14]?.pressed))) cycleTankView();
      if (edge('up', Boolean(pad.buttons[12]?.pressed))) tankCtrl.followDrive = !tankCtrl.followDrive;
      if (edge('down', Boolean(pad.buttons[13]?.pressed))) tankCtrl.edges.toggleHatch = true;
      if (edge('right', Boolean(pad.buttons[15]?.pressed))) tankCtrl.edges.toggleAmmo = true;
    }

    const spec = getTankSpec(ptLive.tankType);
    const holdZoom = tankCtrl.mouseZoom || tankCtrl.touchZoom;
    if (tankCtrl.debugZoomMode === 'binoculars') effectiveTankView = 'commander';
    else if (tankCtrl.viewMode === 'external' && (holdZoom || tankCtrl.padLtGunnerActive)) effectiveTankView = 'gunner';
    const gunnerOpticsActive = effectiveTankView === 'gunner';
    const binoActive = effectiveTankView === 'commander' && Boolean(ptLive.hatchOpen && !ptLive.commanderInjured) && (tankCtrl.debugZoomMode === 'binoculars' || holdZoom || tankCtrl.padBinoToggle);
    tankZoomActive = gunnerOpticsActive || binoActive;
    curScopeMag = getActiveScopeMag(spec, tankCtrl.viewMode === 'gunner' && holdZoom);

    const sens = gunnerOpticsActive ? Math.max(0.22, 0.72 / curScopeMag) : (tankZoomActive ? 0.36 : 1.0);
    const yawDelta = (tankCtrl.mouseYawDelta * 0.0028 + tankCtrl.touchAimYawDelta * 0.0042) * sens + padYaw * 1.65 * dt * sens;
    const pitchDelta = -(tankCtrl.mousePitchDelta * 0.0020 + tankCtrl.touchAimPitchDelta * 0.0032) * sens + padPitch * 1.15 * dt * sens;
    tankCtrl.mouseYawDelta = 0; tankCtrl.mousePitchDelta = 0; tankCtrl.touchAimYawDelta = 0; tankCtrl.touchAimPitchDelta = 0;

    if (tankCtrl.desiredAimYaw == null || (!tankCtrl.wasAlive && ptLive.alive)) {
      tankCtrl.desiredAimYaw = ptLive.turretYaw;
      tankCtrl.desiredAimPitch = ptLive.gunPitch;
    } else {
      tankCtrl.desiredAimYaw = wrapAngle(tankCtrl.desiredAimYaw - yawDelta);
      tankCtrl.desiredAimPitch = Math.max(-0.22, Math.min(0.45, tankCtrl.desiredAimPitch + pitchDelta));
    }
    tankCtrl.wasAlive = ptLive.alive;
    if (tankCtrl.viewMode === 'commander' && !tankZoomActive) {
      tankCtrl.commanderLookYaw = tankCtrl.desiredAimYaw;
      tankCtrl.commanderLookPitch = Math.max(-0.4, Math.min(0.65, tankCtrl.desiredAimPitch));
    }

    if (tankCtrl.emergencyBrakeTimer > 0) tankCtrl.emergencyBrakeTimer = Math.max(0, tankCtrl.emergencyBrakeTimer - dt);
    const kbThr = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const kbStr = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const rawX = Math.max(-1, Math.min(1, kbStr + tankCtrl.touchSteer + padSteer));
    const rawY = Math.max(-1, Math.min(1, kbThr + tankCtrl.touchThrottle + padThr));
    const driveOut = computeTankDriveInput({
      rawX, rawY,
      followDrive: tankCtrl.followDrive,
      camYaw: effectiveTankView === 'gunner' ? ptLive.turretYaw : tankCtrl.desiredAimYaw,
      hullYaw: ptLive.hullYaw,
      speed: ptLive.speed,
      gearNotch: ptLive.gearNotch || 0,
      lbHeld: padLb, rbHeld: padRb,
    });
    if (driveOut.gearNeutral) tankCtrl.edges.gearNeutral = true;
    const brake = Boolean(driveOut.brake || tankCtrl.emergencyBrakeTimer > 0);
    audioDriveThrottle = driveOut.throttle; audioDriveSteer = driveOut.steer;

    pTankInp = {
      throttle: brake ? 0 : driveOut.throttle,
      steer: driveOut.steer,
      brake,
      aimYaw: tankCtrl.desiredAimYaw,
      aimPitch: tankCtrl.desiredAimPitch,
      fireMain: tankCtrl.mouseFire || tankCtrl.touchFire || padFire,
      fireMg: tankCtrl.mouseMg || tankCtrl.touchMg || padMg || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyG'),
      toggleHatch: tankCtrl.edges.toggleHatch,
      toggleAmmo: tankCtrl.edges.toggleAmmo,
      deploySmoke: tankCtrl.edges.deploySmoke,
      gearStepUp: tankCtrl.edges.gearStepUp,
      gearStepDown: tankCtrl.edges.gearStepDown,
      gearNeutral: tankCtrl.edges.gearNeutral,
    };
    Object.keys(tankCtrl.edges).forEach((k) => { tankCtrl.edges[k] = false; });
    updateTankBarAndTouchUi(ptLive, effectiveTankView, tankZoomActive, curScopeMag);
  }

  accumulator = Math.min(accumulator + dt * simSpeed, ARTY_SIM_DT * 16);
  while (accumulator >= ARTY_SIM_DT) {
    const inputs = {
      blue_1: controlRole === 'arty'
        ? { ammoId: playerAmmo, powerLevel: playerPower, charge: playerCharge, directMode: playerDirectMode, azimuthDeg: playerAz, elevationDeg: playerEl, load: pendingLoad, fire: pendingFire, toggleDeploy: pendingToggleDeploy, driveX, driveZ }
        : computeArtyAiInput('blue_1', world, ARTY_SIM_DT),
      blue_2: computeArtyAiInput('blue_2', world, ARTY_SIM_DT),
      red_1: computeArtyAiInput('red_1', world, ARTY_SIM_DT),
      red_2: computeArtyAiInput('red_2', world, ARTY_SIM_DT),
    };
    const tankInputs = {};
    for (const t of world.tanks) {
      tankInputs[t.id] = (t.id === 'blue_t1' && controlRole === 'tank' && pTankInp) ? pTankInp : computeTankUnitAiInput(t.id, world);
    }
    world.step(inputs, ARTY_SIM_DT, tankInputs);
    pendingLoad = false; pendingFire = false; pendingToggleDeploy = false;
    accumulator -= ARTY_SIM_DT;
  }

  const snap = world.getSnapshot();
  handleEvents(snap.events);

  if (lastImpactHold) { lastImpactHold.timer -= dt; if (lastImpactHold.timer <= 0) lastImpactHold = null; }
  if (lastPlayerImpact) { lastPlayerImpact.timer -= dt; if (lastPlayerImpact.timer <= 0) lastPlayerImpact = null; }
  if (followShellId && !snap.shells.some((s) => s.id === followShellId) && !lastImpactHold) followShellId = null;
  for (let i = toasts.length - 1; i >= 0; i--) { toasts[i].timer -= dt; if (toasts[i].timer <= 0) toasts.splice(i, 1); }
  for (let i = killFeed.length - 1; i >= 0; i--) { killFeed[i].timer -= dt; if (killFeed[i].timer <= 0) killFeed.splice(i, 1); }

  // Feed radio reports into obs HUD (normal/hard)
  for (const r of (snap.supportRequests || []).filter((x) => x.team === 'blue')) {
    const prev = seenReqKey.get(r.id);
    if (prev === undefined || snap.elapsed - prev >= 12) {
      seenReqKey.set(r.id, snap.elapsed);
      reqFeed.unshift({ kind: 'req', timeStr: fmtMatchClock(snap.elapsed), title: `報告 [${r.grid}]`, detail: r.radioText });
      while (reqFeed.length > OBS_REQ_MAX) reqFeed.pop();
      obsFeedDirty = true;
    }
  }
  renderObsFeed();

  // Sync Battery & Squad UI
  const bat = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];
  const sq = snap.squads.find((s) => s.batteryId === 'blue_1');
  let mapLoadDisabled = true; let mapFireDisabled = true; let mapLoadText = '装填 (R)';
  if (sq && squadStatusEl) {
    const stateLabels = { moving: '移動中', observing: '観測中', taking_cover: '遮蔽中(観測)', fighting_infantry: '交戦中', respawning: '全滅補充' };
    const formLbl = ARTY_FORMATION_SPECS[sq.formation]?.label || '密集';
    squadStatusEl.className = 'arty-squad-pill' + (sq.aliveCount <= 0 ? ' dead' : (sq.state === 'taking_cover' || sq.state === 'fighting_infantry' ? ' warn' : ''));
    squadStatusEl.textContent = sq.aliveCount <= 0 ? `観測班 0/5 [自砲から補充 ${Math.ceil(sq.respawnTimer)}s]` : `観測班 ${sq.aliveCount}/5 [${formLbl}・${stateLabels[sq.state] || sq.state}]`;
    if (btnSquadForm) btnSquadForm.textContent = `隊形: ${formLbl} (F)`;
    if (btnMapSquadForm) btnMapSquadForm.textContent = `隊形: ${formLbl}`;
  }
  if (bat) {
    const isManual = Boolean(bat.manualBreech);
    const isLoaded = isManual ? (bat.breechState === 'loaded') : (bat.reloadTimer <= 0);
    const isLoading = isManual ? (bat.breechState === 'loading') : (bat.reloadTimer > 0);
    const canOp = bat.alive && !bat.stowed && bat.deployTimer <= 0;
    const matchLoaded = isLoaded && bat.loadedAmmoId === playerAmmo && bat.loadedPowerLevel === playerPower;
    const matchLoading = isLoading && bat.loadingAmmoId === playerAmmo && bat.loadingPowerLevel === playerPower;
    const fireReady = canOp && isLoaded && !bat.slewing;
    const lt = isManual ? (bat.loadTimer || 0) : (bat.reloadTimer || 0);
    const lTot = isManual ? Math.max(0.1, bat.loadTotal || 1) : Math.max(0.1, bat.reloadMax || 1);
    const lFrac = isLoading ? Math.max(0, Math.min(1, 1 - lt / lTot)) : (isLoaded ? 1 : 0);
    mapLoadDisabled = controlRole !== 'arty' || !canOp || matchLoaded || matchLoading;
    mapFireDisabled = controlRole !== 'arty' || !fireReady;
    mapLoadText = isLoading ? `装填中 ${lt.toFixed(1)}s` : (matchLoaded ? '装填済' : '装填 (R)');
    const rev = controlRole === 'arty' && bat.alive && bat.revealTimer > 0;
    if (rev && !prevPlayerRevealed) { corrFeed.unshift({ kind: 'alert', timeStr: fmtMatchClock(snap.elapsed), title: '⚠ 露見中', detail: '格納(T)→WASDで120m移動して回避！' }); while (corrFeed.length > OBS_CORR_MAX) corrFeed.pop(); obsFeedDirty = true; }
    prevPlayerRevealed = rev;
    if (revealBadge) { revealBadge.classList.toggle('hidden', !rev); revealBadge.textContent = `⚠ 露見 ${Math.ceil(bat.revealTimer)}s`; }
    if (consoleRevealBadge) { consoleRevealBadge.classList.toggle('hidden', !rev); consoleRevealBadge.textContent = `⚠ 露見 ${Math.ceil(bat.revealTimer)}s`; }
    if (btnApplyCorr) btnApplyCorr.classList.toggle('hidden', !(controlRole === 'arty' && grade === 'mobile' && lastCorrection));
    if (moveLabel) moveLabel.textContent = bat.alive ? (bat.stowed ? `牽引 ${bat.grid}` : bat.grid) : '再展開待';
    if (valAz) valAz.textContent = `${bat.azimuthDeg.toFixed(1)}°`;
    if (valEl) valEl.textContent = `${bat.elevationDeg.toFixed(1)}°`;
    if (aimBadgeEl) aimBadgeEl.textContent = bat.stowed ? '牽引移動(WASD)' : '① 指向';
    if (aimStatusEl) aimStatusEl.textContent = bat.stowed ? 'WASD移動可' : (bat.slewing ? `旋回 ${bat.slewRemainSec.toFixed(1)}s` : (aimPin ? `完了 [${aimPin.grid}]` : '目標未設定'));
    if (breechStatusEl) breechStatusEl.textContent = !canOp ? '格納中' : (isLoading ? `装填中 ${lt.toFixed(1)}s` : (isLoaded ? `装填済 [${fmtOrdnance(bat.loadedAmmoId || bat.ammoId, bat.loadedPowerLevel || bat.powerLevel)}]` : '未装填'));
    if (btnLoad) { btnLoad.disabled = mapLoadDisabled; btnLoad.classList.toggle('needs-load', controlRole === 'arty' && canOp && !isLoaded && !isLoading); btnLoad.classList.toggle('swap-load', controlRole === 'arty' && canOp && isLoaded && !matchLoaded); btnLoad.classList.toggle('loading', isLoading); btnLoad.classList.toggle('loaded', canOp && matchLoaded); }
    if (loadLabel) loadLabel.textContent = !canOp ? '格納中' : (matchLoading ? `装填中 ${lt.toFixed(1)}s` : (matchLoaded ? `装填済 [${fmtOrdnance(bat.loadedAmmoId || bat.ammoId, bat.loadedPowerLevel || bat.powerLevel)}]` : (isLoaded ? `入替装填 [${fmtOrdnance(playerAmmo, playerPower)}] (R)` : `装填 [${fmtOrdnance(playerAmmo, playerPower)}] (R)`)));
    if (loadFill) loadFill.style.width = `${Math.round(lFrac * 100)}%`;
    if (btnFire) btnFire.disabled = controlRole !== 'arty' || (!fireReady && !followShellId && !lastImpactHold);
    if (fireLabel) fireLabel.textContent = !bat.alive ? `再展開 ${Math.ceil(bat.respawnTimer)}s` : (bat.deployTimer > 0 ? `${bat.stowed ? '格納中' : '展開中'} ${bat.deployTimer.toFixed(1)}s` : (bat.stowed ? '格納中' : (!isLoaded && isLoading ? `装填 ${lt.toFixed(1)}s` : (!isLoaded ? '未装填' : (bat.slewing ? `旋回 ${bat.slewRemainSec.toFixed(1)}s` : '発射')))));
    if (fireSub) fireSub.textContent = fireReady ? `${fmtOrdnance(bat.loadedAmmoId || playerAmmo, bat.loadedPowerLevel || playerPower)} / Space` : (bat.stowed ? '展開で射撃可' : (!isLoaded ? '② 装填(R)を押す' : '待機'));
    if (reloadFill) reloadFill.style.width = `${Math.round((fireReady ? 1 : lFrac) * 100)}%`;
    if (btnDeploy) { btnDeploy.textContent = bat.deployTimer > 0 ? `${bat.stowed ? '格納中' : '展開中'} ${bat.deployTimer.toFixed(1)}s` : (bat.stowed ? '展開 (T)' : '格納 (T)'); btnDeploy.classList.toggle('active', Boolean(bat.stowed)); btnDeploy.disabled = controlRole !== 'arty' || !bat.alive || bat.deployTimer > 0; }
    panelAim?.classList.toggle('step-current', controlRole === 'arty' && (bat.stowed || !aimPin || bat.slewing));
    panelLoad?.classList.toggle('step-current', controlRole === 'arty' && canOp && (!isLoaded || !matchLoaded));
    panelLoad?.classList.toggle('step-ready', controlRole === 'arty' && canOp && matchLoaded);
    panelAction?.classList.toggle('step-ready', controlRole === 'arty' && fireReady);
    aimPad?.classList.toggle('hidden', Boolean(bat.stowed));
    drivePad?.classList.toggle('hidden', !bat.stowed);
    if (recText) recText.textContent = controlRole === 'watch' ? `AI観戦中 — 青戦車:${snap.tanks.filter((t) => t.team === 'blue' && t.alive).length} 赤戦車:${snap.tanks.filter((t) => t.team === 'red' && t.alive).length}` : (bat.stowed ? `格納移動中 [${bat.grid}]：WASDで移動 → Tで展開` : (aimPin ? `照準 [${aimPin.grid}] 横${fmtClicks(aimRightClicks)} 射程${fmtClicks(aimRangeClicks)}` : '地図(M)や3Dマーカーで照準・歩兵指示'));
    prevSlewing = Boolean(bat.slewing);
  }

  // Render 3D scene
  const activeView = controlRole === 'tank' ? 'tank' : ((followShellId || lastImpactHold) ? 'shell' : baseView);
  const rendered = renderer.render(snap, {
    viewMode: activeView,
    tankViewMode: effectiveTankView,
    scopeMag: curScopeMag,
    zoomOn: controlRole === 'tank' ? tankZoomActive : zoomOn,
    desiredAimYaw: tankCtrl.desiredAimYaw,
    desiredAimPitch: tankCtrl.desiredAimPitch,
    commanderLookYaw: tankCtrl.commanderLookYaw,
    commanderLookPitch: tankCtrl.commanderLookPitch,
    guideOn, fogPerspective, followShellId, lastImpactHold, aimPin,
    showFieldMarkers: isMarkerGrade() && controlRole !== 'tank',
    lastPlayerImpact,
  }, dt);

  // Route HUD & Audio cleanly between authentic TankHud/TankAudio and ArtyHud/ArtyAudio!
  const pTank = snap.tanks.find((t) => t.id === 'blue_t1');
  if (controlRole === 'tank' && pTank) {
    const spec = getTankSpec(pTank.tankType);
    if (pTank.alive && pTank.shifting && !tankCtrl.prevShifting) tankAudio.playShift();
    if (pTank.alive && tankCtrl.prevReloadTimer > 0 && pTank.reloadTimer <= 0 && tankCtrl.prevReloadMax > 0.5) tankAudio.playReloadReady();
    const turretYawSpeed = tankCtrl.prevTurretYaw == null ? 0 : Math.abs(wrapAngle(pTank.turretYaw - tankCtrl.prevTurretYaw)) / Math.max(0.008, dt);
    tankAudio.updateMotion({
      speedRatio: Math.abs(pTank.speed) / Math.max(1, spec.maxSpeedFwd),
      throttleLoad: Math.min(1, Math.abs(audioDriveThrottle) + Math.abs(audioDriveSteer) * 0.35 + Math.abs(pTank.gearNotch || 0) * 0.25),
      alive: pTank.alive,
      pivotTurning: Boolean(pTank.pivotTurning),
      turretMoving: pTank.alive && turretYawSpeed > 0.07,
      engineDamaged: Boolean(pTank.engineDamaged),
      turretDamaged: Boolean(pTank.turretDamaged),
    });
    tankCtrl.prevTurretYaw = pTank.turretYaw;
    tankCtrl.prevShifting = Boolean(pTank.shifting);
    tankCtrl.prevReloadTimer = pTank.reloadTimer || 0;
    tankCtrl.prevReloadMax = pTank.reloadMax || 0;

    const penPreview = computePenPreview(snap, pTank);
    const targetInfo = computeTargetInfo(snap, pTank, penPreview, rendered.projectedById);
    const rangefinder = computeRangefinder(snap, pTank, effectiveTankView);
    const hudSnap = buildTankHudSnapshot(snap);
    const selfHud = hudSnap.tanks.find((t) => t.id === pTank.id);
    const speedRatio = Math.abs(pTank.speed) / Math.max(1, spec.maxSpeedFwd);
    const disp = (effectiveTankView === 'gunner' ? 0.0022 : 0.011) + speedRatio * 0.028 * (1 - spec.stabilizer);
    tankHud.draw({
      snapshot: hudSnap,
      self: selfHud,
      aimScreen: rendered.aimScreen,
      targetScreen: rendered.targetScreen,
      yawLag: rendered.yawLag,
      projectedEnemies: rendered.projectedEnemies,
      projectedCaps: rendered.projectedCaps,
      viewMode: effectiveTankView,
      zoomActive: tankZoomActive,
      scopeMag: curScopeMag,
      dispersionRad: disp,
      penPreview,
      targetInfo,
      rangefinder,
      lastHit: tankCtrl.lastHit,
      hitMarker: tankCtrl.hitMarker,
      damageIndicators: tankCtrl.damageIndicators,
      killFeed: tankKillFeed,
      isTouch: isTouchDevice,
      topLeftOffsetY: isTouchDevice ? 0 : 78,
      toast: tankCtrl.toast,
      injuryFlash: tankCtrl.injuryFlash,
      finishOverlay: snap.ended ? { progress: 0.7 } : null,
    });
  } else {
    tankAudio.updateMotion({ alive: false, speedRatio: 0, throttleLoad: 0, pivotTurning: false, turretMoving: false });
    artyHud.draw({
      snap, rendered, controlRole, viewMode: activeView, zoomOn, fogPerspective,
      popups, toasts, killFeed, grade, showFieldMarkers: isMarkerGrade(), lastCorrection, lastPlayerImpact,
    });
  }

  if (mapOpen) {
    mapModal.draw(snap, { aimPin, fogPerspective });
    if (mapWindEl) mapWindEl.textContent = `風: ${snap.wind?.label || ''}`;
    if (mapReadoutEl) mapReadoutEl.textContent = mapModal.mode === 'squad' ? 'マップをタップして観測歩兵班へ移動指示（右クリックも可）' : (aimPin ? `照準 [${aimPin.grid}] — 観測班の視界内のみ敵表示` : 'マップをタップして照準ピン／右クリックで歩兵指示');
    if (btnMapLoad) { btnMapLoad.disabled = mapLoadDisabled; btnMapLoad.textContent = mapLoadText; }
    if (btnMapFire) btnMapFire.disabled = mapFireDisabled;
  }

  if (snap.ended && resultOverlay?.classList.contains('hidden')) {
    if (resultTitle) resultTitle.textContent = snap.winnerTeam === 'blue' ? 'VICTORY（青軍 勝利）' : 'DEFEAT（赤軍 勝利）';
    if (resultSub) resultSub.textContent = `${snap.endReason} ｜ 青 ${snap.teamScore.blue} vs 赤 ${snap.teamScore.red}`;
    if (resultTbody) {
      resultTbody.innerHTML = '';
      for (const b of snap.batteries) {
        const tr = document.createElement('tr');
        [b.team === 'blue' ? '青軍' : '赤軍', b.name, `${b.score} pt`, `${b.kills}`, `${b.shots} / ${b.hits}`].forEach((v) => {
          const td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
        });
        resultTbody.appendChild(tr);
      }
    }
    resultOverlay.classList.remove('hidden');
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

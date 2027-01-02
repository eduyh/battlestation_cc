// Main client loop for BATTLE STATION : ARMY (Allies vs Axis infantry gunfight)
import { createAutoAimState, resetAutoAimState, stepArmyAutoAim } from '../../games/army/armyAimAssist.js';
import { ARMY_CLASSES, ARMY_CLASS_ORDER, getArmyWeaponSpec, normalizeArmyClass } from '../../games/army/armyClasses.js';
import { getArmyMap, normalizeArmyMapId, raycastArmyMortarTarget } from '../../games/army/armyTerrain.js';
import { getAimDir, getSoldierAdsOrigin, wrapAngle } from '../../games/army/ArmyWorld.js';
import { attachViewportSync } from '../viewportSync.js';
import { ArmyAudio } from './armyAudio.js';
import { ArmyHud } from './armyHud.js';
import { ArmyLocalTransport } from './armyLocalTransport.js';
import { ArmyRenderer } from './armyRenderer.js';

const params = new URLSearchParams(window.location.search);
const isTouchModeInit = params.get('touch') === '1' || (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 560);
const isOnline = params.get('online') === '1' && !location.hostname.endsWith('.github.io') && location.protocol !== 'file:';
const onlineSlotId = Number.parseInt(params.get('slot') || '1', 10) || 1;
const pilotName = params.get('name') || '';
const initClassParam = params.get('class') || '';
const initTeamParam = params.get('team') === 'red' ? 'red' : 'blue';
const initClass = normalizeArmyClass(initClassParam);
const spectateParam = (params.get('spectate') || '').trim().toLowerCase();
const isOnlineSpectator = isOnline && ['1', 'overview', 'tps', 'fps'].includes(spectateParam);
const isServerPlayer = isOnline && !isOnlineSpectator;
const rawSizeParam = Number(params.get('size'));
const initialPerTeam = [6, 8, 12, 16].includes(rawSizeParam) ? rawSizeParam : 12;
const initialMapId = normalizeArmyMapId(params.get('map') || 'ramelle_bridge');
const initialSpectate = isOnlineSpectator || params.get('spectate') === '1' || params.get('ai') === '1';
const autoAimParam = params.get('autoaim');
const initialAutoAim = autoAimParam !== '0';
const initialShowMarkers = params.get('markers') !== '0';
const initialAllowTps = params.get('tps') !== '0';
const initialExplosiveFf = params.get('eff') === '1';
const initialAirsoft = params.get('airsoft') === '1';
const rawSkillParam = params.get('skill');
const initialAiSkill = ['rookie', 'normal', 'veteran'].includes(rawSkillParam)
  ? rawSkillParam
  : (isTouchModeInit ? 'rookie' : 'normal');

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const atmoBlurLayer = document.getElementById('atmo-blur-layer');
const hudCanvas = document.getElementById('hud-canvas');
const btnView = document.getElementById('btn-view-toggle');
const btnTouch = document.getElementById('btn-touch-toggle');
const btnAutoAim = document.getElementById('btn-autoaim-toggle');
const btnMarkers = document.getElementById('btn-markers-toggle');
const btnDebug = document.getElementById('btn-debug-toggle');
const debugBar = document.getElementById('army-debug-bar');
const dbgStatsEl = document.getElementById('dbg-stats');
const dbgAdsHoldBtn = document.getElementById('dbg-ads-hold');
const dbgInstantClassBtn = document.getElementById('dbg-instant-class');
const dbgCrouchBtn = document.getElementById('dbg-crouch');
const dbgAiSkillBtn = document.getElementById('dbg-ai-skill');
const dbgExplosiveFfBtn = document.getElementById('dbg-explosive-ff');
const dbgMortarReadyBtn = document.getElementById('dbg-mortar-ready');
const dbgResetBtn = document.getElementById('dbg-reset');
const btnSpectate = document.getElementById('btn-spectate-toggle');
const btnAtmo = document.getElementById('btn-atmo-toggle');
const mapSelect = document.getElementById('army-map-select');
const sizeSelect = document.getElementById('army-size-select');
const spectateBar = document.getElementById('army-spectate-bar');
const specInfoEl = document.getElementById('spec-info');
const specCamBtns = Array.from(document.querySelectorAll('[data-spec-cam]'));
const btnSpecPrev = document.getElementById('btn-spec-prev');
const btnSpecNext = document.getElementById('btn-spec-next');
const btnSpecAuto = document.getElementById('btn-spec-auto');
const btnSpecSpeed = document.getElementById('btn-spec-speed');
const btnSpecRestart = document.getElementById('btn-spec-restart');
const btnSpecEndMatch = document.getElementById('btn-spec-end-match');
const btnArmyRematch = document.getElementById('btn-army-rematch');
const btnArmyReturnLobby = document.getElementById('btn-army-return-lobby');
const armyHostWaitEl = document.getElementById('army-host-wait');
const armyBackLink = document.getElementById('army-back-link');
const armyResultBackLink = document.getElementById('army-result-back-link');
const classBtns = Array.from(document.querySelectorAll('[data-army-class]'));
const touchLayer = document.getElementById('army-touch');
const stickZone = document.getElementById('at-stick');
const stickKnob = document.getElementById('at-knob');
const atStickModeEl = document.getElementById('at-stick-mode');
const atViewBtn = document.getElementById('at-view');
const touchMenuBtn = document.getElementById('army-touch-menu');
const mobileMenuOverlay = document.getElementById('army-mobile-menu');
const amAutoAimBtn = document.getElementById('am-autoaim');
const amMarkersBtn = document.getElementById('am-markers');
const amAtmoBtn = document.getElementById('am-atmo');
const amFsBtn = document.getElementById('am-fs');
const amRestartBtn = document.getElementById('am-restart');
const amCloseBtn = document.getElementById('am-close');
const dismissPortraitBtn = document.getElementById('btn-army-dismiss-portrait');
const fpsHint = document.getElementById('fps-hint');
const deathCaptionEl = document.getElementById('army-death-caption');
const respawnOverlay = document.getElementById('army-respawn-overlay');
const respawnTimerEl = document.getElementById('army-respawn-timer');
const resultOverlay = document.getElementById('army-result-overlay');
const resultTitleEl = document.getElementById('army-result-title');
const resultSubEl = document.getElementById('army-result-sub');
const resultTbodyEl = document.getElementById('army-result-tbody');
const audioBanner = document.getElementById('audio-banner');

const transport = isOnline ? null : new ArmyLocalTransport({
  mapId: initialMapId,
  perTeam: initialPerTeam,
  humanBlue: initialSpectate ? 0 : (initTeamParam === 'blue' ? 1 : 0),
  humanRed: initialSpectate ? 0 : (initTeamParam === 'red' ? 1 : 0),
  aiFill: true,
  rules: { explosiveFriendlyFire: initialExplosiveFf, aiSkill: initialAiSkill, airsoftMode: initialAirsoft },
});
let mySlotId = isOnline
  ? onlineSlotId
  : (transport?.world?.soldiers?.find((s) => s.controller === 'human')?.id || 1);
if (!isOnline && !initialSpectate) {
  transport.setSoldierClass(mySlotId, initClass, true, { yieldAi: true });
}
let armyWs = null;
let lastWsInputMs = 0;
let prevFireSent = false;
let hasSyncedInitialYaw = false;
let serverRules = { allowAutoAim: true, showMarkers: true, allowTps: true, airsoftMode: false };
const isAirsoftActive = () => Boolean(latestSnap?.rules?.airsoftMode ?? (isOnline ? serverRules.airsoftMode : initialAirsoft));
if (mapSelect) mapSelect.value = initialMapId;
if (sizeSelect) sizeSelect.value = String(initialPerTeam);
if (isOnline) {
  if (armyBackLink) armyBackLink.href = './army.html';
  if (armyResultBackLink) {
    armyResultBackLink.href = './army.html';
    armyResultBackLink.textContent = 'ロビーへ戻る';
  }
  mapSelect?.classList.add('hidden');
  sizeSelect?.classList.add('hidden');
  btnSpectate?.classList.add('hidden');
  btnDebug?.classList.add('hidden');
  debugBar?.classList.add('hidden');
  if (isOnlineSpectator) {
    btnSpecSpeed?.classList.add('hidden');
    btnSpecEndMatch?.classList.remove('hidden');
    btnArmyReturnLobby?.classList.remove('hidden');
    if (btnArmyRematch) btnArmyRematch.textContent = '再戦（全員開始）';
  } else {
    btnArmyRematch?.classList.add('hidden');
    armyHostWaitEl?.classList.remove('hidden');
  }
}
const renderer = new ArmyRenderer(glCanvas);
const hud = new ArmyHud(hudCanvas);
const audio = new ArmyAudio();

let latestSnap = null;
let playerYaw = -Math.PI / 2; // facing east across the stone bridge (synced from spawn yaw in online mode)
let playerPitch = 0;
let tpsMode = initialAllowTps; // over-the-shoulder TPS by default; ADS snaps into crisp FPS sights!
const isTpsLockedOff = () => (isOnline ? serverRules.allowTps === false : !initialAllowTps);
if (!isOnline && !initialAllowTps && btnView) {
  btnView.disabled = true;
  btnView.textContent = '視点: FPS (のみ)';
}
let isTouch = isTouchModeInit;
let autoAimOn = initialAutoAim;
let showMarkersOn = initialShowMarkers;
const autoAimState = createAutoAimState();
let frameLookDelta = 0;
let debugOpen = !isOnline && params.get('debug') === '1';
let dbgAdsHold = false;
let dbgInstantClass = true;
let dbgAiSkill = initialAiSkill;
let dbgExplosiveFf = initialExplosiveFf;
const AI_SKILL_LABELS = { rookie: 'ルーキー', normal: 'ノーマル', veteran: 'ベテラン' };
let fpsAvg = 60;
let dbgUpdateTimer = 0;
let spectateMode = initialSpectate;
let spectateCam = ['overview', 'tps', 'fps'].includes(spectateParam) ? spectateParam : 'overview';
let atmoQuality = isTouchModeInit ? 'low' : 'high';
let watchId = 1;
let specAutoSwitch = true;
let specSpeed = 1;
let watchedDeadTimer = 0;
const overview = { yaw: 0.45, pitch: 0.58, dist: 72, targetX: 0, targetZ: 0, autoOrbit: true };
let crouchToggle = false;
let adsToggle = false;
let padAdsToggle = false;
let padClassCursor = null;
let binoActive = false;
let pendingCallMortar = false;
let pendingDigTrench = false;
let pendingPlaceSandbag = false;
let pendingThrowSmoke = false;
let digNotice = null;
let suppressFireUntilRelease = false;
let prevWantFire = false;
let hitMarker = null;
let damageArcs = [];
let killFeed = [];
let lastResultSig = '';
const deathState = {
  active: false,
  elapsed: 0,
  killerName: '',
  killerTeam: '',
  weaponName: '',
  headshot: false,
  friendlyFire: false,
  dist: null,
  killerPos: null,
};

function clearDeathAftermath() {
  deathState.active = false;
  deathState.elapsed = 0;
  deathState.killerName = '';
  deathState.killerTeam = '';
  deathState.weaponName = '';
  deathState.headshot = false;
  deathState.friendlyFire = false;
  deathState.dist = null;
  deathState.killerPos = null;
  gameContainer?.classList.remove('player-dead');
  if (deathCaptionEl) {
    deathCaptionEl.classList.remove('visible');
    deathCaptionEl.classList.add('hidden');
    deathCaptionEl.textContent = '';
  }
  if (respawnOverlay) {
    respawnOverlay.classList.remove('visible');
    respawnOverlay.classList.add('hidden');
  }
  audio.setDeathMuffle(false);
}

function formatDeathCaption(ds) {
  if (!ds?.killerName) return '戦死';
  const parts = [];
  if (ds.weaponName) parts.push(ds.weaponName);
  if (Number.isFinite(ds.dist)) parts.push(`${ds.dist}m`);
  if (ds.headshot) parts.push('ヘッドショット');
  if (ds.friendlyFire && !String(ds.weaponName || '').includes('FF')) parts.push('味方誤爆');
  return parts.length > 0 ? `${ds.killerName}（${parts.join('・')}）により戦死` : `${ds.killerName}により戦死`;
}
let prevAlive = true;

function syncSpectateUI() {
  if (btnSpectate) {
    btnSpectate.textContent = spectateMode ? 'AI観戦: ON' : 'AI観戦: OFF';
    btnSpectate.classList.toggle('active', spectateMode);
  }
  spectateBar?.classList.toggle('hidden', !spectateMode);
  for (const b of specCamBtns) {
    b.classList.toggle('active', b.dataset.specCam === spectateCam);
  }
  if (btnSpecAuto) {
    btnSpecAuto.textContent = specAutoSwitch ? '自動切替: ON' : '自動切替: OFF';
    btnSpecAuto.classList.toggle('active', specAutoSwitch);
  }
  if (btnSpecSpeed) {
    btnSpecSpeed.textContent = `速度: ${specSpeed}x`;
    btnSpecSpeed.classList.toggle('active', specSpeed > 1);
  }
  touchLayer?.classList.toggle('on', isTouch && !spectateMode);
  gameContainer?.classList.toggle('touch-mode', isTouch && !spectateMode);
  if (!isTouch || spectateMode) mobileMenuOverlay?.classList.add('hidden');
  if (fpsHint) {
    if (spectateMode) {
      fpsHint.style.display = spectateCam === 'overview' ? '' : 'none';
      fpsHint.textContent = '俯瞰観戦：ドラッグ回転・ホイール拡大縮小・WASD移動 ／ V視点切替（俯瞰/TPS/FPS） ／ Tab・[ ] 兵士切替';
    } else {
      fpsHint.style.display = isTouch ? 'none' : '';
      fpsHint.textContent = '画面クリックで照準ロック（Esc解除） ／ WASD移動・Shift走・C/Ctrlしゃがみ・Q/E左右リーン・R装填 ／ 左射撃・右クリック/ZでADS(遮蔽自動覗き) ／ F特殊(双眼鏡/土嚢/塹壕/煙幕) ／ V視点 ／ 1〜4兵科';
    }
  }
  if (spectateMode) {
    clearDeathAftermath();
  }
}

function setSpectateMode(on) {
  if (isOnline) return;
  spectateMode = Boolean(on);
  if (spectateMode) {
    if (document.pointerLockElement === glCanvas) document.exitPointerLock?.();
    mouseFire = false;
    mouseAds = false;
    transport?.setSoldierController(mySlotId, 'ai');
    spectateCam = 'overview';
    overview.autoOrbit = true;
    watchedDeadTimer = 0;
  } else {
    transport?.setSoldierController(mySlotId, 'human');
    transport?.setTimeScale(1);
    specSpeed = 1;
    watchId = mySlotId;
    watchedDeadTimer = 0;
  }
  syncSpectateUI();
}

function cycleWatchedSoldier(dir = 1, preferCombat = false) {
  const list = latestSnap?.soldiers || [];
  if (!list.length) return;
  if (preferCombat) {
    const alive = list.filter((s) => s.alive && s.id !== watchId);
    if (alive.length > 0) {
      // Prefer active shooters near contested flags
      const contested = (latestSnap?.flags || []).filter((f) => f.contested);
      alive.sort((a, b) => {
        const aScore = (a.spotTimer > 0 ? 10 : 0) + (contested.some((f) => Math.hypot(a.pos[0] - f.x, a.pos[2] - f.z) < 28) ? 8 : 0);
        const bScore = (b.spotTimer > 0 ? 10 : 0) + (contested.some((f) => Math.hypot(b.pos[0] - f.x, b.pos[2] - f.z) < 28) ? 8 : 0);
        return bScore - aScore || ((a.id * 17) % 13) - ((b.id * 17) % 13);
      });
      watchId = alive[0].id;
      watchedDeadTimer = 0;
      return;
    }
  }
  const aliveList = list.filter((s) => s.alive);
  const pool = aliveList.length > 0 ? aliveList : list;
  const curIdx = pool.findIndex((s) => s.id === watchId);
  const nextIdx = (curIdx + dir + pool.length) % pool.length;
  watchId = pool[nextIdx].id;
  watchedDeadTimer = 0;
}

function syncAtmoUI() {
  renderer.setAtmosphereQuality(atmoQuality);
  if (btnAtmo) {
    btnAtmo.textContent = atmoQuality === 'high' ? '雰囲気: 高' : '雰囲気: 軽';
    btnAtmo.classList.toggle('active', atmoQuality === 'high');
  }
  if (amAtmoBtn) {
    amAtmoBtn.textContent = atmoQuality === 'high' ? '雰囲気: 高' : '雰囲気: 軽';
    amAtmoBtn.classList.toggle('btn-accent', atmoQuality === 'high');
  }
  if (atmoBlurLayer) {
    atmoBlurLayer.classList.toggle('atmo-low', atmoQuality !== 'high');
    if (atmoQuality !== 'high') {
      atmoBlurLayer.classList.remove('blur-overview');
    }
  }
}

function syncMobileMenuUI() {
  if (amAutoAimBtn) {
    amAutoAimBtn.textContent = autoAimOn ? 'Auto照準: ON' : 'Auto照準: OFF';
    amAutoAimBtn.classList.toggle('btn-accent', autoAimOn);
    amAutoAimBtn.disabled = Boolean(isOnline && serverRules.allowAutoAim === false);
  }
  if (amMarkersBtn) {
    amMarkersBtn.textContent = showMarkersOn ? 'マーカー: ON' : 'マーカー: OFF';
    amMarkersBtn.classList.toggle('btn-accent', showMarkersOn);
    amMarkersBtn.disabled = Boolean(isOnline && serverRules.showMarkers === false);
  }
  if (amAtmoBtn) {
    amAtmoBtn.textContent = atmoQuality === 'high' ? '雰囲気: 高' : '雰囲気: 軽';
    amAtmoBtn.classList.toggle('btn-accent', atmoQuality === 'high');
  }
  if (amRestartBtn) {
    amRestartBtn.style.display = isOnline ? 'none' : '';
  }
}

function applyTouchMode(on) {
  isTouch = Boolean(on);
  touchLayer?.classList.toggle('on', isTouch && !spectateMode);
  gameContainer?.classList.toggle('touch-mode', isTouch && !spectateMode);
  if (!isTouch) mobileMenuOverlay?.classList.add('hidden');
  renderer.setMaxPixelRatio(isTouch ? 1.25 : 2);
  if (btnTouch) btnTouch.textContent = isTouch ? 'Touch: ON' : 'Touch';
  if (btnAutoAim) {
    btnAutoAim.textContent = autoAimOn ? 'Auto照準: ON' : 'Auto照準: OFF';
    btnAutoAim.classList.toggle('active', autoAimOn);
  }
  if (btnMarkers) {
    btnMarkers.textContent = showMarkersOn ? 'マーカー: ON' : 'マーカー: OFF';
    btnMarkers.classList.toggle('active', showMarkersOn);
  }
  syncMobileMenuUI();
  syncSpectateUI();
  syncClassButtons(latestSnap?.soldiers?.find((s) => s.id === mySlotId));
}
function syncDebugUI() {
  debugBar?.classList.toggle('hidden', !debugOpen);
  if (btnDebug) {
    btnDebug.classList.toggle('active', debugOpen);
    btnDebug.textContent = debugOpen ? 'Debug: ON' : 'Debug';
  }
  if (dbgAdsHoldBtn) {
    dbgAdsHoldBtn.textContent = dbgAdsHold ? 'ADS固定: ON' : 'ADS固定: OFF';
    dbgAdsHoldBtn.classList.toggle('active', dbgAdsHold);
  }
  if (dbgInstantClassBtn) {
    dbgInstantClassBtn.textContent = dbgInstantClass ? '即時兵科: ON' : '即時兵科: OFF';
    dbgInstantClassBtn.classList.toggle('active', dbgInstantClass);
  }
  if (dbgCrouchBtn) {
    dbgCrouchBtn.textContent = crouchToggle ? 'しゃがみ: ON' : 'しゃがみ: OFF';
    dbgCrouchBtn.classList.toggle('active', crouchToggle);
  }
  if (dbgAiSkillBtn) {
    dbgAiSkillBtn.textContent = `AI: ${AI_SKILL_LABELS[dbgAiSkill] || dbgAiSkill}`;
  }
  if (dbgExplosiveFfBtn) {
    dbgExplosiveFfBtn.textContent = dbgExplosiveFf ? '爆風FF: ON' : '爆風FF: OFF';
    dbgExplosiveFfBtn.classList.toggle('active', dbgExplosiveFf);
  }
}
syncAtmoUI();
syncDebugUI();
applyTouchMode(isTouch);

function syncClassButtons(self) {
  const active = self?.nextClassId || self?.classId || 'rifleman';
  const teamUsage = self ? latestSnap?.classUsage?.[self.team] : null;
  for (const b of classBtns) {
    const cid = b.dataset.armyClass;
    if (!b.dataset.baseLabel) b.dataset.baseLabel = b.textContent.trim();
    const u = teamUsage?.[cid];
    const hasCap = u && typeof u.cap === 'number';
    const label = (isTouch && b.dataset.shortLabel) ? b.dataset.shortLabel : b.dataset.baseLabel;
    b.textContent = hasCap ? `${label} (${u.count}/${u.cap})` : label;
    b.classList.toggle('active', cid === active);
    const isFull = Boolean(hasCap && u.humans >= u.cap && self?.classId !== cid && self?.nextClassId !== cid);
    b.classList.toggle('full', isFull);
    b.classList.toggle('pad-focus', Boolean(b.closest('.army-class-pick') && self && !self.alive && padClassCursor === cid));
  }
}

function toggleBinoculars() {
  if (spectateMode || isAirsoftActive()) return;
  const self = latestSnap?.soldiers?.find((s) => s.id === mySlotId);
  if (!self || !self.alive || self.classId !== 'officer' || self.reloadTimer > 0) {
    binoActive = false;
    syncMobileToggles();
    return;
  }
  binoActive = !binoActive;
  audio.playBinoToggle(binoActive);
  if (binoActive) {
    adsToggle = false;
    mouseAds = false;
  }
  syncMobileToggles();
}

function triggerClassSkill() {
  if (spectateMode) return;
  if (isAirsoftActive()) {
    digNotice = { text: 'サバゲモード中はガジェットOFFです', timer: 1.4 };
    return;
  }
  const self = latestSnap?.soldiers?.find((s) => s.id === mySlotId);
  if (!self || !self.alive) return;
  if (self.classId === 'officer') {
    toggleBinoculars();
  } else if (self.classId === 'rifleman') {
    if ((self.sandbagCooldown || 0) > 0) {
      digNotice = { text: `土嚢リチャージ中 (${Math.ceil(self.sandbagCooldown)}s)`, timer: 1.4 };
    } else if (self.reloadTimer > 0) {
      digNotice = { text: '装填中は設置できません', timer: 1.2 };
    } else {
      pendingPlaceSandbag = true;
    }
  } else if (self.classId === 'sniper') {
    if ((self.trenchCooldown || 0) > 0) {
      digNotice = { text: `タコツボ準備中 (${Math.ceil(self.trenchCooldown)}s)`, timer: 1.4 };
    } else if (self.reloadTimer > 0) {
      digNotice = { text: '装填中は掘れません', timer: 1.2 };
    } else {
      pendingDigTrench = true;
    }
  } else if (self.classId === 'gunner') {
    if ((self.smokeCooldown || 0) > 0) {
      digNotice = { text: `スモーク準備中 (${Math.ceil(self.smokeCooldown)}s)`, timer: 1.4 };
    } else if (self.reloadTimer > 0) {
      digNotice = { text: '装填中は投げられません', timer: 1.2 };
    } else {
      pendingThrowSmoke = true;
    }
  }
}

function chooseClass(classId, immediate = false) {
  const applyNow = !isOnline && Boolean(immediate || (debugOpen && dbgInstantClass));
  if (isOnline) {
    if (armyWs?.readyState === 1) {
      armyWs.send(JSON.stringify({ type: 'armySetClass', slotId: mySlotId, classId, immediate: false }));
    }
  } else {
    const ok = transport?.setSoldierClass(mySlotId, classId, applyNow, applyNow ? { yieldAi: true } : undefined);
    if (ok === false) return;
  }
  const self = latestSnap?.soldiers?.find((s) => s.id === mySlotId);
  if (self) {
    self.nextClassId = classId;
    if (applyNow) {
      self.classId = classId;
      if (classId !== 'officer') binoActive = false;
    }
  }
  syncClassButtons(self);
  syncMobileToggles();
}

for (const b of classBtns) {
  b.addEventListener('click', () => {
    chooseClass(b.dataset.armyClass, false);
    if (b.closest('#army-mobile-menu')) setMobileMenuOpen(false);
  });
}
btnView?.addEventListener('click', () => {
  if (isTpsLockedOff()) return;
  tpsMode = !tpsMode;
  btnView.textContent = tpsMode ? '視点: TPS (V)' : '視点: FPS (V)';
});
btnTouch?.addEventListener('click', () => applyTouchMode(!isTouch));
btnAutoAim?.addEventListener('click', () => {
  if (isOnline && serverRules.allowAutoAim === false) return;
  autoAimOn = !autoAimOn;
  if (!autoAimOn) resetAutoAimState(autoAimState);
  applyTouchMode(isTouch);
});
btnMarkers?.addEventListener('click', () => {
  if (isOnline && serverRules.showMarkers === false) return;
  showMarkersOn = !showMarkersOn;
  applyTouchMode(isTouch);
});
btnDebug?.addEventListener('click', () => {
  debugOpen = !debugOpen;
  syncDebugUI();
});
dbgAdsHoldBtn?.addEventListener('click', () => {
  dbgAdsHold = !dbgAdsHold;
  syncDebugUI();
});
dbgInstantClassBtn?.addEventListener('click', () => {
  dbgInstantClass = !dbgInstantClass;
  syncDebugUI();
});
dbgCrouchBtn?.addEventListener('click', () => {
  crouchToggle = !crouchToggle;
  syncMobileToggles();
  syncDebugUI();
});
dbgAiSkillBtn?.addEventListener('click', () => {
  if (isOnline) return;
  const order = ['rookie', 'normal', 'veteran'];
  dbgAiSkill = order[(order.indexOf(dbgAiSkill) + 1) % order.length];
  transport?.setRules({ aiSkill: dbgAiSkill });
  syncDebugUI();
});
dbgExplosiveFfBtn?.addEventListener('click', () => {
  if (isOnline) return;
  dbgExplosiveFf = !dbgExplosiveFf;
  transport?.setRules({ explosiveFriendlyFire: dbgExplosiveFf });
  syncDebugUI();
});
dbgMortarReadyBtn?.addEventListener('click', () => {
  if (isOnline) return;
  transport?.resetMortarCooldown(mySlotId);
});
dbgResetBtn?.addEventListener('click', () => {
  if (isOnline) return;
  transport?.resetMatch();
  hitMarker = null;
  damageArcs = [];
  killFeed = [];
  lastResultSig = '';
  resultOverlay?.classList.add('hidden');
});
btnSpectate?.addEventListener('click', () => {
  setSpectateMode(!spectateMode);
});
btnAtmo?.addEventListener('click', () => {
  atmoQuality = atmoQuality === 'high' ? 'low' : 'high';
  syncAtmoUI();
});
for (const b of specCamBtns) {
  b.addEventListener('click', () => {
    spectateCam = b.dataset.specCam || 'overview';
    if (spectateCam !== 'overview' && !latestSnap?.soldiers?.some((s) => s.id === watchId && s.alive)) {
      cycleWatchedSoldier(1, true);
    }
    syncSpectateUI();
  });
}
btnSpecPrev?.addEventListener('click', () => {
  if (spectateCam === 'overview') spectateCam = 'tps';
  cycleWatchedSoldier(-1, false);
  syncSpectateUI();
});
btnSpecNext?.addEventListener('click', () => {
  if (spectateCam === 'overview') spectateCam = 'tps';
  cycleWatchedSoldier(1, false);
  syncSpectateUI();
});
btnSpecAuto?.addEventListener('click', () => {
  specAutoSwitch = !specAutoSwitch;
  syncSpectateUI();
});
btnSpecSpeed?.addEventListener('click', () => {
  if (isOnline) return;
  specSpeed = specSpeed === 1 ? 2 : 1;
  transport?.setTimeScale(specSpeed);
  syncSpectateUI();
});
btnSpecRestart?.addEventListener('click', () => {
  if (isOnline) {
    if (isOnlineSpectator && armyWs?.readyState === 1) {
      armyWs.send(JSON.stringify({ type: 'armyLaunchMatch', spectatorMode: spectateCam }));
    }
  } else {
    transport?.resetMatch();
  }
  hitMarker = null;
  damageArcs = [];
  killFeed = [];
  lastResultSig = '';
  watchedDeadTimer = 0;
  resultOverlay?.classList.add('hidden');
});
btnSpecEndMatch?.addEventListener('click', () => {
  if (isOnlineSpectator && armyWs?.readyState === 1) {
    armyWs.send(JSON.stringify({ type: 'armyEndMatch' }));
  }
});
btnArmyReturnLobby?.addEventListener('click', () => {
  if (isOnlineSpectator && armyWs?.readyState === 1) {
    armyWs.send(JSON.stringify({ type: 'armyReturnToLobby' }));
    setTimeout(() => { location.href = './army.html?tab=server'; }, 250);
  }
});
mapSelect?.addEventListener('change', () => {
  if (isOnline) return;
  const nextMap = normalizeArmyMapId(mapSelect.value);
  const freshSnap = transport?.setMap(nextMap);
  const selfFresh = freshSnap?.soldiers?.find((s) => s.id === mySlotId);
  if (selfFresh) {
    playerYaw = selfFresh.yaw;
    playerPitch = 0;
    hasSyncedInitialYaw = true;
  }
  binoActive = false;
  prevAlive = true;
  hitMarker = null;
  damageArcs = [];
  killFeed = [];
  lastResultSig = '';
  resultOverlay?.classList.add('hidden');
});
sizeSelect?.addEventListener('change', () => {
  if (isOnline) return;
  const nextSize = Number(sizeSelect.value);
  if (![6, 8, 12, 16].includes(nextSize)) return;
  const curClass = latestSnap?.soldiers?.find((s) => s.id === mySlotId)?.nextClassId || initClass;
  const freshSnap = transport?.setBattleSize(nextSize, { allAi: spectateMode, team: initTeamParam, classId: curClass });
  mySlotId = freshSnap?.soldiers?.find((s) => s.controller === 'human')?.id || 1;
  const selfFresh = freshSnap?.soldiers?.find((s) => s.id === mySlotId);
  if (selfFresh) {
    playerYaw = selfFresh.yaw;
    playerPitch = 0;
    hasSyncedInitialYaw = true;
  }
  watchId = mySlotId;
  watchedDeadTimer = 0;
  prevAlive = true;
  hitMarker = null;
  damageArcs = [];
  killFeed = [];
  lastResultSig = '';
  resultOverlay?.classList.add('hidden');
});

const unlockAudio = async () => {
  if (await audio.unlock()) {
    audioBanner?.classList.add('hidden');
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('touchend', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  }
};
audioBanner?.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('touchend', unlockAudio);
window.addEventListener('keydown', unlockAudio);

// Keyboard & Pointer Lock mouse
const keys = new Set();
let mouseFire = false;
let mouseAds = false;
let pendingReload = false;

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (spectateMode) {
    if (e.code === 'KeyV') {
      const order = ['overview', 'tps', 'fps'];
      spectateCam = order[(order.indexOf(spectateCam) + 1) % order.length];
      syncSpectateUI();
    } else if (e.code === 'Tab' || e.code === 'BracketRight') {
      e.preventDefault();
      if (spectateCam === 'overview') spectateCam = 'tps';
      cycleWatchedSoldier(1, false);
      syncSpectateUI();
    } else if (e.code === 'BracketLeft') {
      e.preventDefault();
      if (spectateCam === 'overview') spectateCam = 'tps';
      cycleWatchedSoldier(-1, false);
      syncSpectateUI();
    }
    return;
  }
  if (e.code === 'F3') {
    if (isOnline) return;
    e.preventDefault();
    debugOpen = !debugOpen;
    syncDebugUI();
    return;
  }
  if (e.code === 'KeyV') {
    if (isTpsLockedOff()) return;
    tpsMode = !tpsMode;
    if (btnView) btnView.textContent = tpsMode ? '視点: TPS (V)' : '視点: FPS (V)';
  }
  if (e.code === 'KeyR') pendingReload = true;
  if (e.code === 'KeyZ' && !binoActive) {
    const self = latestSnap?.soldiers?.find((s) => s.id === mySlotId);
    if (self?.alive) {
      adsToggle = !adsToggle;
      syncMobileToggles();
    }
  }
  if (e.code === 'KeyF' || e.code === 'KeyB') triggerClassSkill();
  if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight') { crouchToggle = !crouchToggle; syncMobileToggles(); syncDebugUI(); }
  if (e.code === 'Digit1') chooseClass('officer', false);
  if (e.code === 'Digit2') chooseClass('rifleman', false);
  if (e.code === 'Digit3') chooseClass('sniper', false);
  if (e.code === 'Digit4') chooseClass('gunner', false);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

let overviewDragging = false;
let overviewLastX = 0;
let overviewLastY = 0;

glCanvas.addEventListener('mousedown', (e) => {
  if (spectateMode && spectateCam === 'overview') {
    overviewDragging = true;
    overviewLastX = e.clientX;
    overviewLastY = e.clientY;
    overview.autoOrbit = false;
    return;
  }
  if (isTouch || spectateMode) return;
  if (document.pointerLockElement !== glCanvas && !latestSnap?.match?.ended) {
    glCanvas.requestPointerLock?.();
  }
  if (e.button === 0) mouseFire = true;
  if (e.button === 2) mouseAds = true;
});
window.addEventListener('mouseup', (e) => {
  overviewDragging = false;
  if (e.button === 0) mouseFire = false;
  if (e.button === 2) mouseAds = false;
});
glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
glCanvas.addEventListener('wheel', (e) => {
  if (!spectateMode || spectateCam !== 'overview') return;
  e.preventDefault();
  overview.dist = Math.max(22, Math.min(118, overview.dist * (e.deltaY > 0 ? 1.12 : 0.89)));
}, { passive: false });
window.addEventListener('mousemove', (e) => {
  if (spectateMode && spectateCam === 'overview') {
    if (!overviewDragging) return;
    overview.yaw -= (e.clientX - overviewLastX) * 0.007;
    overview.pitch = Math.max(0.18, Math.min(1.32, overview.pitch + (e.clientY - overviewLastY) * 0.006));
    overviewLastX = e.clientX;
    overviewLastY = e.clientY;
    return;
  }
  if (isTouch || spectateMode || document.pointerLockElement !== glCanvas) return;
  const self = latestSnap?.soldiers?.find((s) => s.id === mySlotId);
  const wp = self ? getArmyWeaponSpec(self.team, self.classId) : null;
  const sens = binoActive ? 0.00105 : ((mouseAds || adsToggle || dbgAdsHold) ? (wp?.scope ? 0.00085 : 0.0014) : 0.0023);
  const dyaw = -e.movementX * sens;
  const dpitch = -e.movementY * sens;
  playerYaw = wrapAngle(playerYaw + dyaw);
  playerPitch = Math.max(-1.2, Math.min(1.2, playerPitch + dpitch));
  frameLookDelta += Math.hypot(dyaw, dpitch);
});

// Mobile Touch Controls
let touchMoveX = 0;
let touchMoveY = 0;
let stickTouchId = null;
let lookTouchId = null;
let lookLastX = 0;
let lookLastY = 0;
let touchFire = false;

if (stickZone && stickKnob) {
  const updateStick = (t) => {
    const r = stickZone.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    const maxR = r.width * 0.36;
    let dx = t.clientX - cx;
    let dy = t.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    touchMoveX = dx / maxR;
    touchMoveY = -dy / maxR;
    stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  stickZone.addEventListener('touchstart', (e) => {
    if (stickTouchId !== null) return;
    e.preventDefault();
    const t = e.changedTouches[0];
    stickTouchId = t.identifier;
    stickZone.classList.add('dragging');
    updateStick(t);
  }, { passive: false });
  stickZone.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickTouchId) {
        e.preventDefault();
        updateStick(t);
        break;
      }
    }
  }, { passive: false });
  const endStick = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickTouchId) {
        stickTouchId = null;
        touchMoveX = 0;
        touchMoveY = 0;
        stickZone.classList.remove('dragging');
        stickKnob.style.transform = '';
      }
    }
  };
  stickZone.addEventListener('touchend', endStick);
  stickZone.addEventListener('touchcancel', endStick);
}

let ovPinchDist = null;
glCanvas.addEventListener('touchstart', (e) => {
  if (spectateMode && spectateCam === 'overview') {
    if (e.touches.length === 2) {
      ovPinchDist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
    } else if (e.changedTouches.length > 0) {
      overviewDragging = true;
      overview.autoOrbit = false;
      overviewLastX = e.changedTouches[0].clientX;
      overviewLastY = e.changedTouches[0].clientY;
    }
    return;
  }
  if (!isTouch || spectateMode || lookTouchId !== null) return;
  const stickDeadX = Math.max(155, Math.min(220, window.innerWidth * 0.30));
  for (const t of e.changedTouches) {
    if (t.clientX > stickDeadX) {
      lookTouchId = t.identifier;
      lookLastX = t.clientX;
      lookLastY = t.clientY;
      break;
    }
  }
}, { passive: false });
glCanvas.addEventListener('touchmove', (e) => {
  if (spectateMode && spectateCam === 'overview') {
    e.preventDefault();
    if (e.touches.length === 2) {
      const d = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
      if (ovPinchDist != null && d > 10) {
        overview.dist = Math.max(22, Math.min(118, overview.dist * (ovPinchDist / d)));
      }
      ovPinchDist = d;
    } else if (overviewDragging && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      overview.yaw -= (t.clientX - overviewLastX) * 0.008;
      overview.pitch = Math.max(0.18, Math.min(1.32, overview.pitch + (t.clientY - overviewLastY) * 0.006));
      overviewLastX = t.clientX;
      overviewLastY = t.clientY;
    }
    return;
  }
  if (!isTouch || spectateMode || lookTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === lookTouchId) {
      e.preventDefault();
      const sens = adsToggle ? 0.0028 : 0.0046;
      const dyaw = -(t.clientX - lookLastX) * sens;
      const dpitch = -(t.clientY - lookLastY) * sens;
      playerYaw = wrapAngle(playerYaw + dyaw);
      playerPitch = Math.max(-1.15, Math.min(1.15, playerPitch + dpitch));
      frameLookDelta += Math.hypot(dyaw, dpitch);
      lookLastX = t.clientX;
      lookLastY = t.clientY;
      break;
    }
  }
}, { passive: false });
const endLook = (e) => {
  if (e.touches?.length < 2) ovPinchDist = null;
  if (e.touches?.length === 0) overviewDragging = false;
  for (const t of e.changedTouches) {
    if (t.identifier === lookTouchId) lookTouchId = null;
  }
};
glCanvas.addEventListener('touchend', endLook);
glCanvas.addEventListener('touchcancel', endLook);

const bindTap = (id, fn) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(); }, { passive: false });
  el.addEventListener('click', (e) => { if (e.detail === 0 || !isTouch) fn(); });
};
const fireBtn = document.getElementById('at-fire');
function resetTouchInput() {
  touchFire = false;
  touchMoveX = 0;
  touchMoveY = 0;
  stickTouchId = null;
  lookTouchId = null;
  fireBtn?.classList.remove('pressed');
  stickZone?.classList.remove('dragging');
  if (stickKnob) stickKnob.style.transform = '';
}
function setMobileMenuOpen(open) {
  if (!mobileMenuOverlay) return;
  const show = Boolean(open);
  mobileMenuOverlay.classList.toggle('hidden', !show);
  if (show) {
    resetTouchInput();
    syncMobileMenuUI();
    syncClassButtons(latestSnap?.soldiers?.find((s) => s.id === mySlotId));
  }
}
if (fireBtn) {
  const pressFire = (e) => { if (e.cancelable) e.preventDefault(); touchFire = true; fireBtn.classList.add('pressed'); };
  const releaseFire = () => { touchFire = false; fireBtn.classList.remove('pressed'); };
  fireBtn.addEventListener('touchstart', pressFire, { passive: false });
  fireBtn.addEventListener('touchend', releaseFire);
  fireBtn.addEventListener('touchcancel', releaseFire);
  fireBtn.addEventListener('mousedown', pressFire);
  window.addEventListener('mouseup', releaseFire);
}
const atAdsBtn = document.getElementById('at-ads');
const atCrouchBtn = document.getElementById('at-crouch');
const atBinoBtn = document.getElementById('at-bino');
const atDigBtn = document.getElementById('at-dig');
function syncMobileToggles() {
  atAdsBtn?.classList.toggle('active', adsToggle);
  atCrouchBtn?.classList.toggle('active', crouchToggle);
  if (atViewBtn) {
    const tpsLockedOff = isTpsLockedOff();
    atViewBtn.textContent = tpsMode ? 'TPS' : 'FPS';
    atViewBtn.classList.toggle('active', !tpsMode);
    atViewBtn.style.opacity = tpsLockedOff ? '0.42' : '';
  }
  if (fireBtn) {
    fireBtn.textContent = binoActive ? '要請' : '射撃';
    fireBtn.classList.toggle('bino-fire', binoActive);
  }
  if (atStickModeEl) {
    atStickModeEl.textContent = crouchToggle
      ? 'しゃがみ'
      : ((touchMoveY > 0.85 && !adsToggle && !binoActive) ? 'ダッシュ' : '移動');
  }
  const self = latestSnap?.soldiers?.find((s) => s.id === mySlotId);
  if (atBinoBtn) {
    const showBino = !spectateMode && self?.classId === 'officer';
    atBinoBtn.style.display = showBino ? '' : 'none';
    const cd = Math.ceil(self?.mortarCooldown || 0);
    atBinoBtn.textContent = binoActive ? '戻る' : (cd > 0 ? `双${cd}` : '双眼鏡');
    atBinoBtn.classList.toggle('active', binoActive);
  }
  if (atDigBtn) {
    const showDig = !spectateMode && (self?.classId === 'rifleman' || self?.classId === 'sniper' || self?.classId === 'gunner');
    atDigBtn.style.display = showDig ? '' : 'none';
    if (self?.classId === 'sniper') {
      const cd = Math.ceil(self?.trenchCooldown || 0);
      atDigBtn.textContent = (self?.digTimer || 0) > 0 ? '掘削中' : (cd > 0 ? `壕${cd}` : '塹壕');
      atDigBtn.classList.toggle('active', (self?.digTimer || 0) > 0);
    } else if (self?.classId === 'gunner') {
      const cd = Math.ceil(self?.smokeCooldown || 0);
      atDigBtn.textContent = cd > 0 ? `煙${cd}` : '煙幕';
      atDigBtn.classList.remove('active');
    } else {
      const cd = Math.ceil(self?.sandbagCooldown || 0);
      atDigBtn.textContent = (self?.buildTimer || 0) > 0 ? '設置中' : (cd > 0 ? `嚢${cd}` : '土嚢');
      atDigBtn.classList.toggle('active', (self?.buildTimer || 0) > 0);
    }
  }
}
bindTap('at-ads', () => { adsToggle = !adsToggle; syncMobileToggles(); });
bindTap('at-crouch', () => { crouchToggle = !crouchToggle; syncMobileToggles(); });
bindTap('at-reload', () => { pendingReload = true; });
bindTap('at-bino', () => toggleBinoculars());
bindTap('at-dig', () => triggerClassSkill());
bindTap('at-view', () => { if (!isTpsLockedOff()) { tpsMode = !tpsMode; if (btnView) btnView.textContent = tpsMode ? '視点: TPS (V)' : '視点: FPS (V)'; syncMobileToggles(); } });
touchMenuBtn?.addEventListener('click', () => setMobileMenuOpen(true));
amCloseBtn?.addEventListener('click', () => setMobileMenuOpen(false));
mobileMenuOverlay?.addEventListener('click', (e) => { if (e.target === mobileMenuOverlay) setMobileMenuOpen(false); });
amAutoAimBtn?.addEventListener('click', () => {
  if (isOnline && serverRules.allowAutoAim === false) return;
  autoAimOn = !autoAimOn;
  if (!autoAimOn) resetAutoAimState(autoAimState);
  applyTouchMode(isTouch);
});
amMarkersBtn?.addEventListener('click', () => {
  if (isOnline && serverRules.showMarkers === false) return;
  showMarkersOn = !showMarkersOn;
  applyTouchMode(isTouch);
});
amAtmoBtn?.addEventListener('click', () => {
  atmoQuality = atmoQuality === 'high' ? 'low' : 'high';
  syncAtmoUI();
});
amFsBtn?.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});
amRestartBtn?.addEventListener('click', () => {
  if (isOnline) return;
  transport?.resetMatch();
  resetTouchInput();
  clearDeathAftermath();
  hitMarker = null;
  damageArcs = [];
  killFeed = [];
  lastResultSig = '';
  resultOverlay?.classList.add('hidden');
  setMobileMenuOpen(false);
});
dismissPortraitBtn?.addEventListener('click', () => {
  touchLayer?.classList.add('portrait-dismissed');
});

btnArmyRematch?.addEventListener('click', () => {
  if (isOnline) {
    if (isOnlineSpectator && armyWs?.readyState === 1) {
      armyWs.send(JSON.stringify({ type: 'armyLaunchMatch', spectatorMode: spectateCam }));
    }
    return;
  }
  transport?.resetMatch();
  resetTouchInput();
  clearDeathAftermath();
  hitMarker = null;
  damageArcs = [];
  killFeed = [];
  lastResultSig = '';
  resultOverlay?.classList.add('hidden');
});

function handleEvents(events) {
  if (!Array.isArray(events) || !events.length) return;
  const activeId = spectateMode ? watchId : mySlotId;
  const self = latestSnap?.soldiers?.find((s) => s.id === activeId);
  const refX = (spectateMode && spectateCam === 'overview') ? overview.targetX : (self ? self.pos[0] : 0);
  const refZ = (spectateMode && spectateCam === 'overview') ? overview.targetZ : (self ? self.pos[2] : 0);
  for (const ev of events) {
    if (ev.type === 'shot') {
      const dist = Math.hypot(ev.p0[0] - refX, ev.p0[2] - refZ);
      if (ev.airsoft) {
        audio.playAirsoftShot(ev.weaponId, dist);
      } else {
        renderer.addTracer(ev.p0, ev.p1, ev.team, ev.hitKind);
        audio.playShot(ev.weaponId, dist);
      }
      if (!spectateMode && ev.shooterId === mySlotId) {
        const wp = getArmyWeaponSpec(ev.team, self?.classId || 'rifleman');
        renderer.kickRecoil(wp.recoilPitch, wp.boltAction ? 0.14 : 0.08, {
          yaw: wp.recoilYaw || 0.008,
          boltAction: Boolean(wp.boltAction),
          airsoft: Boolean(ev.airsoft),
          crouching: Boolean(self?.crouching),
          bipodMult: wp.bipodCrouchMult ?? 0.72,
          ads: Boolean(self?.ads || (!binoActive && (mouseAds || adsToggle || padAdsToggle || dbgAdsHold))),
        });
        renderer.triggerFpShotFx({
          airsoft: Boolean(ev.airsoft),
          boltAction: Boolean(ev.boltAction),
          weaponId: ev.weaponId,
        });
      }
    } else if (ev.type === 'hit') {
      if (!spectateMode && ev.attackerId === mySlotId) {
        hitMarker = { timer: ev.airsoft ? 0.42 : 0.24, headshot: Boolean(ev.headshot), killed: Boolean(ev.killed), airsoft: Boolean(ev.airsoft) };
        audio.playHit(Boolean(ev.headshot), Boolean(ev.killed));
      }
      if (!spectateMode && ev.targetId === mySlotId && self) {
        const ang = Math.atan2(-(ev.attackerPos[0] - self.pos[0]), -(ev.attackerPos[2] - self.pos[2]));
        damageArcs.push({ angle: wrapAngle(ang - playerYaw), timer: 0.85 });
        renderer.addHitFlinch(0.04);
        audio.playHitSelf();
      }
    } else if (ev.type === 'reload' && !spectateMode && ev.soldierId === mySlotId) {
      audio.playReload(Boolean(ev.ping), ev.weaponId);
    } else if (ev.type === 'coverBreak') {
      renderer.addCoverBreakBurst(ev.pos);
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playCoverBreak(dist);
    } else if (ev.type === 'trenchDigStart') {
      renderer.addDigDust(ev.pos);
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playTrenchDig(dist, false);
    } else if (ev.type === 'trenchBuilt') {
      renderer.addDigDust(ev.pos);
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playTrenchDig(dist, true);
    } else if (ev.type === 'trenchDigBlocked' && !spectateMode && ev.soldierId === mySlotId) {
      const msgMap = {
        bridge: '橋の上では掘れません',
        water: '水辺に近すぎて掘れません',
        overlap: 'すぐ近くに既存の塹壕があります',
        hq: '本陣内では掘れません',
        bounds: '戦域外では掘れません',
      };
      digNotice = { text: msgMap[ev.reason] || '障害物があり掘れません', timer: 1.8 };
    } else if (ev.type === 'sandbagStart') {
      renderer.addDigDust(ev.pos);
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playSandbagPlace(dist, false);
    } else if (ev.type === 'sandbagBuilt') {
      renderer.addDigDust(ev.pos);
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playSandbagPlace(dist, true);
    } else if (ev.type === 'sandbagBlocked' && !spectateMode && ev.soldierId === mySlotId) {
      const msgMap = {
        water: '水辺には置けません',
        bridge_edge: '橋の欄干に近すぎます',
        overlap: 'すぐ近くに別の土嚢があります',
        hq: '本陣内には置けません',
        bounds: '戦域外には置けません',
      };
      digNotice = { text: msgMap[ev.reason] || '障害物があり置けません', timer: 1.8 };
    } else if (ev.type === 'smokeThrow') {
      renderer.addSmokeThrow(ev.from, ev.to);
    } else if (ev.type === 'smokePop') {
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playSmokePop(dist);
    } else if (ev.type === 'mortarCall') {
      if (!spectateMode && ev.callerId === mySlotId) {
        audio.playMortarCall();
      }
    } else if (ev.type === 'mortarWhistle') {
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      if (dist < 140) audio.playMortarWhistle(dist);
    } else if (ev.type === 'mortarImpact') {
      renderer.addMortarExplosion(ev.pos, ev.radius);
      const dist = Math.hypot(ev.pos[0] - refX, ev.pos[2] - refZ);
      audio.playMortarExplosion(dist);
      if (!spectateMode && dist < 24) {
        renderer.addHitFlinch(Math.max(0.02, 0.08 * (1 - dist / 24)));
      }
    } else if (ev.type === 'flagCapture') {
      audio.playFlagCapture(ev.team === 'blue');
    } else if (ev.type === 'kill') {
      killFeed.unshift({ ...ev, timer: 6.0 });
      if (killFeed.length > 5) killFeed.pop();
      if (!spectateMode && ev.victimId === mySlotId) {
        deathState.killerName = ev.killerName || '';
        deathState.killerTeam = ev.killerTeam || '';
        deathState.weaponName = ev.weaponName || '';
        deathState.headshot = Boolean(ev.headshot);
        deathState.friendlyFire = Boolean(ev.friendlyFire);
        deathState.dist = Number.isFinite(ev.dist) ? ev.dist : null;
        deathState.killerPos = Array.isArray(ev.killerPos) && ev.killerPos.length === 3 ? ev.killerPos : null;
      }
    }
  }
}

function applyServerRules(rules) {
  if (!isOnline || !rules) return;
  serverRules = {
    allowAutoAim: rules.allowAutoAim !== false,
    showMarkers: rules.showMarkers !== false,
    allowTps: rules.allowTps !== false,
    airsoftMode: Boolean(rules.airsoftMode),
  };
  if (!serverRules.allowAutoAim && autoAimOn) {
    autoAimOn = false;
    resetAutoAimState(autoAimState);
  }
  if (!serverRules.showMarkers && showMarkersOn) {
    showMarkersOn = false;
  }
  if (!serverRules.allowTps && tpsMode) {
    tpsMode = false;
    if (btnView) btnView.textContent = '視点: FPS (固定)';
  }
  if (btnAutoAim) {
    btnAutoAim.disabled = !serverRules.allowAutoAim;
    btnAutoAim.textContent = autoAimOn ? 'Auto照準: ON' : 'Auto照準: OFF';
    btnAutoAim.classList.toggle('active', autoAimOn);
  }
  if (btnMarkers) {
    btnMarkers.disabled = !serverRules.showMarkers;
    btnMarkers.textContent = showMarkersOn ? 'マーカー: ON' : 'マーカー: OFF';
    btnMarkers.classList.toggle('active', showMarkersOn);
  }
  if (btnView) btnView.disabled = !serverRules.allowTps;
  syncMobileMenuUI();
  syncMobileToggles();
}

function onIncomingSnapshot(snap) {
  latestSnap = snap;
  if (snap?.rules) applyServerRules(snap.rules);
  if (!hasSyncedInitialYaw && !spectateMode && Array.isArray(snap?.soldiers)) {
    const me = snap.soldiers.find((s) => s.id === mySlotId);
    if (me) {
      playerYaw = me.yaw;
      playerPitch = 0;
      hasSyncedInitialYaw = true;
    }
  }
  handleEvents(snap.events);
}

if (isOnline) {
  const connectArmyWs = () => {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    armyWs = new WebSocket(`${proto}//${location.host}`);
    armyWs.addEventListener('open', () => {
      armyWs.send(JSON.stringify({
        type: 'armyHello',
        role: isOnlineSpectator ? 'spectator' : 'player',
        slotId: isOnlineSpectator ? null : mySlotId,
        name: pilotName,
      }));
      if (!isOnlineSpectator && initClassParam) {
        armyWs.send(JSON.stringify({ type: 'armySetClass', slotId: mySlotId, classId: normalizeArmyClass(initClassParam), immediate: false }));
      }
    });
    armyWs.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'armyState') {
        onIncomingSnapshot(msg);
      } else if (msg.type === 'armyMatchStarted') {
        resetTouchInput();
        clearDeathAftermath();
        hitMarker = null;
        damageArcs = [];
        killFeed = [];
        lastResultSig = '';
        watchedDeadTimer = 0;
        hasSyncedInitialYaw = false;
        resultOverlay?.classList.add('hidden');
      } else if (msg.type === 'armyKicked') {
        location.href = './army.html';
      } else if (msg.type === 'armyReturnToLobby' && !isOnlineSpectator) {
        location.href = './army.html?connect=1';
      }
    });
    armyWs.addEventListener('close', () => setTimeout(connectArmyWs, 1200));
  };
  connectArmyWs();
} else {
  transport.onSnapshot(onIncomingSnapshot);
  transport.start();
}

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => {
    renderer.resize(w, h);
    hud.resize(w, h);
  },
});

function renderResult(match) {
  if (!resultOverlay) return;
  if (!match?.ended || !match?.result) {
    resultOverlay.classList.add('hidden');
    return;
  }
  const r = match.result;
  const sig = `${r.winner}:${r.endReason}:${r.elapsedSec}:${r.tickets.blue}:${r.tickets.red}`;
  resultOverlay.classList.remove('hidden');
  mouseFire = false;
  mouseAds = false;
  touchFire = false;
  binoActive = false;
  adsToggle = false;
  if (document.pointerLockElement === glCanvas) document.exitPointerLock?.();
  if (sig === lastResultSig) return;
  lastResultSig = sig;
  resultTitleEl.textContent = r.winner === 'blue' ? 'ALLIES VICTORY!' : (r.winner === 'red' ? 'AXIS VICTORY!' : 'DRAW');
  resultTitleEl.className = `result-title ${r.winner === 'blue' ? 'blue' : (r.winner === 'red' ? 'red' : 'draw')}`;
  resultSubEl.textContent = `チケット ALLIES ${r.tickets.blue} - ${r.tickets.red} AXIS  |  試合時間 ${Math.floor(r.elapsedSec / 60)}:${String(r.elapsedSec % 60).padStart(2, '0')}`;
  resultTbodyEl.innerHTML = '';
  r.players.forEach((p, idx) => {
    const tr = document.createElement('tr');
    [idx + 1, p.name, p.team === 'blue' ? 'Allies' : 'Axis', ARMY_CLASSES[p.classId]?.name || p.classId, p.kills, p.deaths, p.headshots, p.captures, p.score].forEach((v) => {
      const td = document.createElement('td');
      td.textContent = String(v);
      tr.appendChild(td);
    });
    resultTbodyEl.appendChild(tr);
  });
}

let prevPad = {};
let lastMs = performance.now();
let lastRenderMs = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;

  if (hitMarker) {
    hitMarker.timer -= dt;
    if (hitMarker.timer <= 0) hitMarker = null;
  }
  if (digNotice) {
    digNotice.timer -= dt;
    if (digNotice.timer <= 0) digNotice = null;
  }
  for (let i = damageArcs.length - 1; i >= 0; i--) {
    damageArcs[i].timer -= dt;
    if (damageArcs[i].timer <= 0) damageArcs.splice(i, 1);
  }
  for (let i = killFeed.length - 1; i >= 0; i--) {
    killFeed[i].timer -= dt;
    if (killFeed[i].timer <= 0) killFeed.splice(i, 1);
  }

  const activeId = spectateMode ? watchId : mySlotId;
  const self = latestSnap?.soldiers?.find((s) => s.id === activeId) || latestSnap?.soldiers?.[0] || null;
  if (spectateMode) {
    clearDeathAftermath();
    if (spectateCam === 'overview') {
      if (overview.autoOrbit) overview.yaw += dt * 0.08;
      const panSpd = Math.max(18, overview.dist * 0.52) * dt;
      const panF = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const panR = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      if (panF !== 0 || panR !== 0) {
        const fx = -Math.sin(overview.yaw);
        const fz = -Math.cos(overview.yaw);
        const rx = Math.cos(overview.yaw);
        const rz = -Math.sin(overview.yaw);
        overview.targetX = Math.max(-90, Math.min(90, overview.targetX + (fx * panF + rx * panR) * panSpd));
        overview.targetZ = Math.max(-90, Math.min(90, overview.targetZ + (fz * panF + rz * panR) * panSpd));
      }
    } else if (specAutoSwitch && self && !self.alive) {
      watchedDeadTimer += dt;
      if (watchedDeadTimer >= 1.6) {
        cycleWatchedSoldier(1, true);
      }
    } else {
      watchedDeadTimer = 0;
    }
    if (specInfoEl && latestSnap) {
      if (spectateCam === 'overview') {
        const usAlive = latestSnap.soldiers.filter((s) => s.team === 'blue' && s.alive).length;
        const gerAlive = latestSnap.soldiers.filter((s) => s.team === 'red' && s.alive).length;
        const usKills = latestSnap.soldiers.filter((s) => s.team === 'blue').reduce((a, b) => a + b.kills, 0);
        const gerKills = latestSnap.soldiers.filter((s) => s.team === 'red').reduce((a, b) => a + b.kills, 0);
        specInfoEl.textContent = `俯瞰観戦 (${latestSnap.soldiers.length}人) ｜ Allies ${usAlive}生存 (K:${usKills}) vs Axis ${gerAlive}生存 (K:${gerKills})`;
      } else if (self) {
        const clsName = ARMY_CLASSES[self.classId]?.name || self.classId;
        const teamTag = self.team === 'blue' ? 'Allies' : 'Axis';
        specInfoEl.textContent = `${self.name} [${teamTag} / ${clsName}] HP ${self.alive ? self.hp : '戦死'} ｜ K:${self.kills} D:${self.deaths} HS:${self.headshots}`;
      }
    }
  } else if (self) {
    if (!prevAlive && self.alive) {
      clearDeathAftermath();
      playerYaw = self.yaw;
      playerPitch = 0;
      adsToggle = false;
      padAdsToggle = false;
      padClassCursor = null;
    } else if (prevAlive && !self.alive) {
      deathState.active = true;
      deathState.elapsed = 0;
      adsToggle = false;
      padAdsToggle = false;
      padClassCursor = self.nextClassId || self.classId || 'rifleman';
      resetTouchInput();
    }
    prevAlive = Boolean(self.alive);
    touchLayer?.classList.toggle('dead-hide', !self?.alive || Boolean(latestSnap?.match?.ended));
    syncClassButtons(self);
    if (!self.alive && !latestSnap?.match?.ended) {
      deathState.active = true;
      deathState.elapsed += dt;
      gameContainer?.classList.add('player-dead');
      audio.setDeathMuffle(true);
      if (deathCaptionEl) {
        if (deathState.elapsed >= 0.45) {
          deathCaptionEl.textContent = formatDeathCaption(deathState);
          deathCaptionEl.classList.remove('hidden');
        }
        deathCaptionEl.classList.toggle('visible', deathState.elapsed >= 0.48);
      }
      if (respawnOverlay) {
        if (deathState.elapsed >= 1.72) {
          respawnOverlay.classList.remove('hidden');
        }
        respawnOverlay.classList.toggle('visible', deathState.elapsed >= 1.75);
        if (respawnTimerEl) {
          respawnTimerEl.textContent = `${self.respawnTimer.toFixed(1)}s`;
        }
      }
    } else if (latestSnap?.match?.ended) {
      resetTouchInput();
      clearDeathAftermath();
    }
  }

  // Optional gamepad support (Xbox / PS / Switch Pro)
  const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
  const dead = (v, dz = 0.14) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
  const respawnPickOpen = Boolean(!spectateMode && self && !self.alive && !latestSnap?.match?.ended && deathState.elapsed >= 1.75);
  let padFwd = 0, padRight = 0, padLean = 0, padFire = false, padAds = false, padSprint = false;
  if (pad) {
    padRight = dead(pad.axes[0] || 0);
    padFwd = -dead(pad.axes[1] || 0);
    const lookX = dead(pad.axes[2] || 0);
    const lookY = dead(pad.axes[3] || 0);
    const wp = self ? getArmyWeaponSpec(self.team, self.classId) : null;
    const padLb = Boolean(pad.buttons[4]?.pressed);
    const padRb = Boolean(pad.buttons[5]?.pressed);
    const padAdsHold = (pad.buttons[6]?.value || 0) > 0.25; // LT: ADS hold
    padFire = (pad.buttons[7]?.value || 0) > 0.25; // RT: fire & mortar call
    padLean = (padRb ? 1 : 0) - (padLb ? 1 : 0); // LB / RB: lean (both held => 0)
    padSprint = Boolean(!respawnPickOpen && pad.buttons[0]?.pressed); // A (alive): sprint hold
    if (padSprint) padAdsToggle = false;
    const edge = (k, cur) => { const fire = cur && !prevPad[k]; prevPad[k] = cur; return fire; };
    if (edge('b', Boolean(pad.buttons[1]?.pressed))) { padAdsToggle = false; triggerClassSkill(); } // B: class skill
    if (edge('x', Boolean(pad.buttons[2]?.pressed))) { padAdsToggle = false; pendingReload = true; } // X: reload
    if (edge('y', Boolean(pad.buttons[3]?.pressed)) && !binoActive && self?.alive) { padAdsToggle = !padAdsToggle; } // Y: ADS toggle
    const crouchL3 = edge('l3', Boolean(pad.buttons[10]?.pressed));
    const crouchLbRb = edge('lbrb', padLb && padRb);
    if (crouchL3 || crouchLbRb) { crouchToggle = !crouchToggle; syncMobileToggles(); syncDebugUI(); } // L3 / LB+RB: crouch toggle
    padAds = padAdsHold || padAdsToggle;
    const sens = padAds ? (wp?.scope ? 1.15 : 1.75) : 2.8;
    const dyaw = -lookX * sens * dt;
    const dpitch = -lookY * sens * 0.72 * dt;
    playerYaw = wrapAngle(playerYaw + dyaw);
    playerPitch = Math.max(-1.2, Math.min(1.2, playerPitch + dpitch));
    frameLookDelta += Math.hypot(dyaw, dpitch);
    const viewBack = edge('back', Boolean(pad.buttons[8]?.pressed));
    const viewR3 = edge('r3', Boolean(pad.buttons[11]?.pressed));
    if (viewBack || viewR3) { // BACK / R3: view toggle (FPS <-> TPS)
      if (!isTpsLockedOff()) {
        tpsMode = !tpsMode;
        if (btnView) btnView.textContent = tpsMode ? '視点: TPS (V)' : '視点: FPS (V)';
      }
    }
    const padLeftSel = Boolean(pad.buttons[14]?.pressed) || padRight < -0.55;
    const padRightSel = Boolean(pad.buttons[15]?.pressed) || padRight > 0.55;
    if (edge('pickL', padLeftSel) && respawnPickOpen) {
      const idx = Math.max(0, ARMY_CLASS_ORDER.indexOf(padClassCursor || self?.nextClassId || 'rifleman'));
      padClassCursor = ARMY_CLASS_ORDER[(idx - 1 + ARMY_CLASS_ORDER.length) % ARMY_CLASS_ORDER.length];
      syncClassButtons(self);
    }
    if (edge('pickR', padRightSel) && respawnPickOpen) {
      const idx = Math.max(0, ARMY_CLASS_ORDER.indexOf(padClassCursor || self?.nextClassId || 'rifleman'));
      padClassCursor = ARMY_CLASS_ORDER[(idx + 1) % ARMY_CLASS_ORDER.length];
      syncClassButtons(self);
    }
    if (edge('a', Boolean(pad.buttons[0]?.pressed)) && respawnPickOpen) {
      chooseClass(padClassCursor || self?.nextClassId || 'rifleman', false);
    }
  }

  let adsActive = false;
  let binoTarget = null;
  if (!spectateMode) {
    if (binoActive && (!self?.alive || self.classId !== 'officer' || self.reloadTimer > 0)) {
      binoActive = false;
    }
    const kbFwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const kbRight = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const kbLean = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
    const kbSprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const totalFwd = Math.max(-1, Math.min(1, kbFwd + touchMoveY + padFwd));
    const totalRight = Math.max(-1, Math.min(1, kbRight + touchMoveX + padRight));
    const rawFire = Boolean(mouseFire || touchFire || padFire || keys.has('Space'));
    if ((kbSprint || padSprint) && totalFwd > 0.35 && binoActive) binoActive = false;
    if (kbSprint && totalFwd > 0.35 && adsToggle) adsToggle = false;
    if (binoActive && self?.alive) {
      binoTarget = raycastArmyMortarTarget(getSoldierAdsOrigin(self), getAimDir(playerYaw, playerPitch), latestSnap?.coverStates, latestSnap?.trenches, latestSnap?.sandbags, latestSnap?.mapId);
    }
    adsActive = !binoActive && Boolean(mouseAds || adsToggle || padAds || dbgAdsHold);
    const weaponBusy = (self?.boltTimer || 0) > 0 || (self?.reloadTimer || 0) > 0;
    const followThrough = (self?.boltDelayTimer || 0) > 0;
    if (autoAimOn && adsActive && !binoActive && !weaponBusy && !followThrough && self?.alive && latestSnap) {
      const assisted = stepArmyAutoAim({
        self,
        soldiers: latestSnap.soldiers,
        coverStates: latestSnap.coverStates,
        trenches: latestSnap.trenches,
        sandbags: latestSnap.sandbags,
        smokeClouds: latestSnap.smokeClouds,
        mapId: latestSnap.mapId,
        aimYaw: playerYaw,
        aimPitch: playerPitch,
        ads: adsActive,
        dt,
        state: autoAimState,
        manualLookDelta: frameLookDelta,
      });
      playerYaw = assisted.yaw;
      playerPitch = assisted.pitch;
    } else {
      resetAutoAimState(autoAimState);
    }

    let wantFire = rawFire;
    if (suppressFireUntilRelease) {
      if (!rawFire) suppressFireUntilRelease = false;
      wantFire = false;
    } else if (binoActive) {
      const fireEdge = rawFire && !prevWantFire;
      if (fireEdge && self?.alive && binoTarget?.valid && (self.mortarCooldown || 0) <= 0) {
        pendingCallMortar = true;
        binoActive = false;
        suppressFireUntilRelease = true;
      }
      wantFire = false;
    }
    prevWantFire = rawFire;
    if (crouchToggle && (kbSprint || padSprint) && totalFwd > 0.35 && !binoActive && !adsActive && !wantFire && (self?.reloadTimer || 0) <= 0) {
      crouchToggle = false;
      syncDebugUI();
    }
    syncMobileToggles();

    const airsoftOff = isAirsoftActive();
    const nextInput = {
      moveFwd: totalFwd,
      moveRight: totalRight,
      aimYaw: playerYaw,
      aimPitch: playerPitch,
      sprint: !binoActive && (kbSprint || padSprint || (isTouch && touchMoveY > 0.85 && !adsActive && !crouchToggle)),
      crouch: crouchToggle,
      ads: adsActive,
      lean: Math.max(-1, Math.min(1, kbLean + padLean)),
      fire: wantFire,
      reload: pendingReload,
      callMortar: airsoftOff ? false : pendingCallMortar,
      digTrench: airsoftOff ? false : pendingDigTrench,
      placeSandbag: airsoftOff ? false : pendingPlaceSandbag,
      throwSmoke: airsoftOff ? false : pendingThrowSmoke,
    };
    if (isOnline) {
      const hasEdge = Boolean(pendingReload || (!airsoftOff && (pendingCallMortar || pendingDigTrench || pendingPlaceSandbag || pendingThrowSmoke)) || wantFire !== prevFireSent);
      if (armyWs?.readyState === 1 && (now - lastWsInputMs >= 16 || hasEdge)) {
        lastWsInputMs = now;
        prevFireSent = wantFire;
        armyWs.send(JSON.stringify({ type: 'armyInput', slotId: mySlotId, ...nextInput }));
      }
    } else {
      transport.setPlayerInput(nextInput, mySlotId);
    }
  } else {
    binoActive = false;
    resetAutoAimState(autoAimState);
  }
  frameLookDelta = 0;
  pendingReload = false;
  pendingCallMortar = false;
  pendingDigTrench = false;
  pendingPlaceSandbag = false;
  pendingThrowSmoke = false;

  // Throttle rendering to ~30fps on mobile devices when >24 soldiers are active
  const soldierCount = latestSnap?.soldiers?.length || 0;
  const cap30 = isTouch && soldierCount > 24;
  if (!cap30 || (now - lastRenderMs) >= 32) {
    const renderDt = lastRenderMs > 0 ? Math.min(0.08, (now - lastRenderMs) / 1000) : dt;
    lastRenderMs = now;
    const rendered = renderer.render(latestSnap, {
      selfId: activeId,
      aimYaw: playerYaw,
      aimPitch: playerPitch,
      adsActive,
      binocularsActive: binoActive,
      binoTarget,
      tps: tpsMode,
      spectateMode,
      spectateCam,
      overview,
      deathInfo: (!spectateMode && self && !self.alive) ? deathState : null,
    }, renderDt);

    const weaponBusy = (self?.boltTimer || 0) > 0 || (self?.reloadTimer || 0) > 0;
    const effectiveAds = !weaponBusy && (spectateMode
      ? (spectateCam === 'fps' && Boolean(self?.alive && self?.ads))
      : Boolean(adsActive && self?.alive));

    if (atmoBlurLayer) {
      const wantOverviewBlur = atmoQuality === 'high' && spectateMode && spectateCam === 'overview';
      const wantBinoBlur = !wantOverviewBlur && Boolean(binoActive && self?.alive);
      const wantScopeBlur = !wantOverviewBlur && !wantBinoBlur && Boolean(rendered.useScope && self?.alive);
      const wantAdsBlur = !wantOverviewBlur && !wantBinoBlur && !wantScopeBlur && effectiveAds;
      atmoBlurLayer.classList.toggle('blur-overview', wantOverviewBlur);
      atmoBlurLayer.classList.toggle('blur-bino', wantBinoBlur);
      atmoBlurLayer.classList.toggle('blur-scope', wantScopeBlur);
      atmoBlurLayer.classList.toggle('blur-ads', wantAdsBlur);
      atmoBlurLayer.classList.toggle('atmo-low', atmoQuality !== 'high');
    }

    hud.draw({
      snapshot: latestSnap,
      self,
      projectedFlags: rendered.projectedFlags,
      projectedSoldiers: rendered.projectedSoldiers,
      useScope: rendered.useScope,
      hitMarker,
      damageArcs,
      killFeed,
      isTouch,
      autoAimOn,
      autoAimState,
      showMarkers: showMarkersOn,
      spectateMode,
      spectateCam,
      adsActive: effectiveAds,
      binocularsActive: binoActive,
      binoTarget,
      digNotice,
      sunGlare: rendered.sunGlare,
      atmoQuality,
      inSmokeDensity: rendered.inSmokeDensity || 0,
      scopeKickY: rendered.scopeKickY || 0,
    });
  }

  // Smoothed FPS & lightweight ~6Hz debug telemetry readout
  if (dt > 0.001) {
    fpsAvg += ((1 / dt) - fpsAvg) * 0.08;
  }
  dbgUpdateTimer += dt;
  if (debugOpen && dbgStatsEl && dbgUpdateTimer >= 0.16) {
    dbgUpdateTimer = 0;
    const stats = renderer.getRenderStats();
    const sfx = audio.getSampleProgress();
    const sfxStr = `${sfx.loaded}/${sfx.total}${sfx.unlocked ? '' : '(未解除)'}`;
    const viewLabel = spectateMode
      ? `観戦:${spectateCam.toUpperCase()}`
      : (binoActive ? '双眼鏡(3.2x)' : (adsActive ? (tpsMode ? 'TPS→ADS' : 'FPS+ADS') : (tpsMode ? 'TPS' : 'FPS')));
    const aimLabel = !autoAimOn
      ? 'OFF'
      : (autoAimState.mode === 'off' ? '待機' : `${autoAimState.mode.toUpperCase()}/${autoAimState.stage.toUpperCase()} ${Math.round(autoAimState.headProgress * 100)}%`);
    const blurLabel = atmoBlurLayer?.classList.contains('blur-bino')
      ? 'BINO'
      : (atmoBlurLayer?.classList.contains('blur-scope')
        ? 'SCOPE'
        : (atmoBlurLayer?.classList.contains('blur-ads')
          ? 'ADS'
          : (atmoBlurLayer?.classList.contains('blur-overview') ? 'TILT' : 'OFF')));
    const posStr = self ? `(${self.pos[0].toFixed(1)}, ${self.pos[1].toFixed(1)}, ${self.pos[2].toFixed(1)})` : '-';
    const aiSkillCur = latestSnap?.rules?.aiSkill || dbgAiSkill;
    const effCur = typeof latestSnap?.rules?.explosiveFriendlyFire === 'boolean'
      ? latestSnap.rules.explosiveFriendlyFire
      : dbgExplosiveFf;
    if (!isOnline && (dbgAiSkill !== aiSkillCur || dbgExplosiveFf !== effCur)) {
      dbgAiSkill = aiSkillCur;
      dbgExplosiveFf = effCur;
      syncDebugUI();
    }
    const clsName = self ? (ARMY_CLASSES[self.classId]?.name || self.classId) : '-';
    const wpSelf = self ? getArmyWeaponSpec(self.team, self.classId) : null;
    const ammoStr = !self || !wpSelf
      ? '-'
      : (self.reloadTimer > 0
        ? `RLD ${self.reloadTimer.toFixed(1)}s`
        : (self.boltTimer > 0 ? `BOLT ${self.boltTimer.toFixed(1)}s` : `${self.ammo}/${wpSelf.magSize}`));
    const mortarCdStr = self?.classId === 'officer'
      ? ((self.mortarCooldown || 0) <= 0 ? 'READY' : `CD ${Math.ceil(self.mortarCooldown)}s`)
      : '-';
    const activeMortars = Array.isArray(latestSnap?.mortars) ? latestSnap.mortars.length : 0;
    const activeSandbags = Array.isArray(latestSnap?.sandbags) ? latestSnap.sandbags.length : 0;
    const activeTrenches = Array.isArray(latestSnap?.trenches) ? latestSnap.trenches.length : 0;
    const activeSmokes = Array.isArray(latestSnap?.smokeClouds) ? latestSnap.smokeClouds.length : 0;
    const skillStr = self?.classId === 'officer'
      ? `迫撃砲 ${mortarCdStr} / 飛来 ${activeMortars}発`
      : (self?.classId === 'rifleman'
        ? `土嚢 ${(self.buildTimer || 0) > 0 ? '設置中' : ((self.sandbagCooldown || 0) <= 0 ? 'READY' : `CD ${Math.ceil(self.sandbagCooldown)}s`)} / 嚢 ${activeSandbags}/48`
        : (self?.classId === 'sniper'
          ? `塹壕 ${(self.digTimer || 0) > 0 ? '掘削中' : ((self.trenchCooldown || 0) <= 0 ? 'READY' : `CD ${Math.ceil(self.trenchCooldown)}s`)} / 壕 ${activeTrenches}/6`
          : (self?.classId === 'gunner'
            ? `煙幕 ${(self.smokeCooldown || 0) <= 0 ? 'READY' : `CD ${Math.ceil(self.smokeCooldown)}s`} / 煙 ${activeSmokes}/6`
            : `飛来 ${activeMortars}発 / 嚢 ${activeSandbags}/48`)));
    const cu = self ? latestSnap?.classUsage?.[self.team] : null;
    const slotStr = cu
      ? `O:${cu.officer?.count ?? 0}/${cu.officer?.cap ?? '-'} S:${cu.sniper?.count ?? 0}/${cu.sniper?.cap ?? '-'} G:${cu.gunner?.count ?? 0}/${cu.gunner?.cap ?? '-'}`
      : '-';
    const mapLabel = getArmyMap(latestSnap?.mapId || initialMapId).shortName;
    dbgStatsEl.textContent =
      `FPS ${Math.round(fpsAvg)}${cap30 ? '(30CAP)' : ''} | Draws ${stats.calls} | Tris ${Math.round(stats.triangles / 1000)}k | 兵 ${soldierCount} | SFX ${sfxStr}\n` +
      `マップ ${mapLabel} | 視点 ${viewLabel} | 姿勢 ${self?.crouching ? 'しゃがみ' : (self?.sprinting ? 'ダッシュ' : '立射')} | Auto照準 ${aimLabel} | Blur ${blurLabel}\n` +
      `兵科 ${clsName}${wpSelf ? `(${wpSelf.name})` : ''} ${ammoStr} | ${skillStr}\n` +
      `AI ${AI_SKILL_LABELS[aiSkillCur] || aiSkillCur} | 爆風FF ${effCur ? 'ON' : 'OFF'} | 枠 ${slotStr} | 雰囲気 ${atmoQuality === 'high' ? '高' : '軽'} | 座標 ${posStr}`;
  }

  renderResult(latestSnap?.match);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

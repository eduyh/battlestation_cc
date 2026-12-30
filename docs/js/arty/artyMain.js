// Client loop & input controller for BATTLE STATION : ARTY (10km 3vs3 Combined-Arms Artillery)
import {
  ARTY_AMMO_ORDER,
  ARTY_AMMO_TYPES,
  ARTY_MAX_GUN_RANGE,
  ARTY_NOTCH_PRESETS,
  ARTY_POWER_LEVELS,
  ARTY_SIM_DT,
  ArtyWorld,
  computeArtyAiInput,
  computeSpotterCorrection,
  getArtyTerrainHeight,
  solveWindlessAimPoint,
  wrapAzDeg,
} from '../../games/arty/ArtyWorld.js';
import { attachViewportSync } from '../viewportSync.js';
import { ArtyAudio } from './artyAudio.js';
import { ArtyHud } from './artyHud.js';
import { ArtyMapModal } from './artyMapModal.js';
import { ArtyRenderer } from './artyRenderer.js';

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const audioBanner = document.getElementById('audio-banner');
const artyConsole = document.getElementById('arty-console');
const btnAiWatch = document.getElementById('btn-aiwatch');
const btnTakeControl = document.getElementById('btn-take-control');
const btnSpeed = document.getElementById('btn-speed');
const btnFog = document.getElementById('btn-fog');
const btnMap = document.getElementById('btn-map');
const btnView = document.getElementById('btn-view');
const btnBino = document.getElementById('btn-bino');
const btnShellCam = document.getElementById('btn-shellcam');
const btnNotch = document.getElementById('btn-notch');
const btnGuide = document.getElementById('btn-guide');
const btnHelp = document.getElementById('btn-help');
const btnHelpClose = document.getElementById('btn-help-close');
const helpOverlay = document.getElementById('arty-help-overlay');
const btnRestart = document.getElementById('btn-restart');

const mapOverlay = document.getElementById('arty-map-overlay');
const mapCanvas = document.getElementById('arty-map-canvas');
const btnMapModeAim = document.getElementById('btn-map-mode-aim');
const btnMapModeMove = document.getElementById('btn-map-mode-move');
const btnMapModeScout = document.getElementById('btn-map-mode-scout');
const btnMapClose = document.getElementById('btn-map-close');
const mapWindEl = document.getElementById('arty-map-wind');
const mapReadoutEl = document.getElementById('arty-map-readout');
const mapAmmoBtns = Array.from(document.querySelectorAll('[data-map-ammo]'));
const mapPowerBtns = Array.from(document.querySelectorAll('[data-map-power]'));
const btnMapFire = document.getElementById('btn-map-fire');

const btnFire = document.getElementById('btn-arty-fire');
const fireLabel = document.getElementById('arty-fire-label');
const reloadFill = document.getElementById('arty-reload-fill');
const recText = document.getElementById('arty-rec-text');
const moveLabel = document.getElementById('arty-move-label');
const btnDeploy = document.getElementById('btn-deploy');
const rangeAz = document.getElementById('range-az');
const rangeEl = document.getElementById('range-el');
const valAz = document.getElementById('val-az');
const valEl = document.getElementById('val-el');
const chargeGroup = document.getElementById('charge-group');
const ammoBtns = Array.from(document.querySelectorAll('[data-ammo]'));
const powerBtns = Array.from(document.querySelectorAll('[data-power]'));
const chargeBtns = Array.from(document.querySelectorAll('[data-charge]'));
const stepBtns = Array.from(document.querySelectorAll('[data-az-n], [data-el-n]'));
const driveBtns = Array.from(document.querySelectorAll('[data-drive]'));
const resultOverlay = document.getElementById('arty-result-overlay');
const resultTitle = document.getElementById('arty-result-title');
const resultSub = document.getElementById('arty-result-sub');
const resultTbody = document.getElementById('arty-result-tbody');
const btnResRematch = document.getElementById('btn-res-rematch');

const world = new ArtyWorld();
const renderer = new ArtyRenderer(glCanvas);
const hud = new ArtyHud(hudCanvas);
const audio = new ArtyAudio();

// Launches straight into live 3vs3 AI Watch mode!
let aiWatch = true;
let simSpeed = 1; // 1 | 2 | 4
let fogPerspective = 'all'; // 'all' | 'blue' | 'red'
let baseView = 'overview'; // 'overview' | 'gunner'
let mapOpen = false;
let zoomOn = false;
let shellCamEnabled = false;
let guideOn = false;
let notchIdx = 1;

let followShellId = null;
let lastImpactHold = null;
let lastCorrection = null;
let aimPin = null;
let selectedUnitId = null;

const pBat0 = world.getBattery('blue_1');
let playerAz = pBat0.azimuthDeg;
let playerEl = pBat0.elevationDeg;
let playerCharge = pBat0.charge;
let playerAmmo = pBat0.ammoId;
let playerPower = pBat0.powerLevel;
let playerDirectMode = false;
let pendingFire = false;
let pendingMove = null;
let pendingToggleDeploy = false;
let heldDriveX = 0;
let heldDriveZ = 0;
let prevReloadReady = true;

let accumulator = 0;
let lastMs = performance.now();
let toasts = [];
let popups = [];
let prevPad = {};
const keys = new Set();

function getNotchStep() {
  return ARTY_NOTCH_PRESETS[notchIdx]?.stepDeg ?? 1.0;
}

function addToast(text, color = '#eaf6ff', dur = 3.0) {
  toasts.unshift({ text, color, timer: dur });
  if (toasts.length > 3) toasts.pop();
}

function addPopup(x, y, z, text, color = '#ffe875', dur = 1.9) {
  popups.push({ x, y, z, text, color, timer: dur, maxTimer: dur });
  if (popups.length > 14) popups.shift();
}

function clampEl(v) {
  return Math.max(-4, Math.min(72, Number(v.toFixed(2))));
}

function syncNavUi() {
  const np = ARTY_NOTCH_PRESETS[notchIdx] || ARTY_NOTCH_PRESETS[1];
  if (btnAiWatch) {
    btnAiWatch.textContent = aiWatch ? 'AI観戦: ON' : '参戦中 (青#1)';
    btnAiWatch.classList.toggle('ai-on', aiWatch);
  }
  if (btnTakeControl) {
    btnTakeControl.textContent = aiWatch ? '青第1砲隊に参戦' : 'AI観戦に戻す';
  }
  if (artyConsole) artyConsole.classList.toggle('watching', aiWatch);
  if (btnSpeed) {
    btnSpeed.textContent = `速度: ${simSpeed}x`;
    btnSpeed.classList.toggle('active', simSpeed > 1);
  }
  if (btnFog) {
    const fogLabel = fogPerspective === 'all' ? '全開' : (fogPerspective === 'blue' ? '青軍霧' : '赤軍霧');
    btnFog.textContent = `視界: ${fogLabel}`;
    btnFog.classList.toggle('active', fogPerspective !== 'all');
  }
  if (btnMap) btnMap.classList.toggle('active', mapOpen);
  if (btnView) btnView.textContent = baseView === 'gunner' ? '視点: 砲座 (V)' : '視点: 俯瞰 (V)';
  if (btnBino) {
    btnBino.textContent = zoomOn ? '双眼鏡: ON (Z)' : '双眼鏡 (Z)';
    btnBino.classList.toggle('active', zoomOn);
  }
  if (btnShellCam) {
    btnShellCam.textContent = shellCamEnabled ? '弾道カメラ: ON' : '弾道カメラ: OFF';
    btnShellCam.classList.toggle('active', shellCamEnabled);
  }
  if (btnNotch) btnNotch.textContent = `刻み: ${np.label}`;
  if (btnGuide) {
    btnGuide.textContent = guideOn ? '練習ガイド: ON' : '練習ガイド: OFF';
    btnGuide.classList.toggle('active', guideOn);
  }
}

function syncDialUi() {
  if (rangeAz) rangeAz.value = String(playerAz);
  if (valAz) valAz.textContent = `${playerAz >= 0 ? '+' : ''}${playerAz.toFixed(1)}°`;
  if (rangeEl) rangeEl.value = String(playerEl);
  if (valEl) valEl.textContent = `${playerEl.toFixed(1)}°`;
  for (const b of ammoBtns) b.classList.toggle('active', b.dataset.ammo === playerAmmo);
  for (const b of mapAmmoBtns) b.classList.toggle('active', b.dataset.mapAmmo === playerAmmo);
  for (const b of powerBtns) b.classList.toggle('active', Number(b.dataset.power) === playerPower);
  for (const b of mapPowerBtns) b.classList.toggle('active', Number(b.dataset.mapPower) === playerPower);
  if (chargeGroup) {
    chargeGroup.style.opacity = playerDirectMode ? '0.45' : '1';
    chargeGroup.style.pointerEvents = playerDirectMode ? 'none' : '';
  }
  for (const b of chargeBtns) b.classList.toggle('active', Number(b.dataset.charge) === playerCharge);
}

function toggleAiWatch(forceState = null) {
  aiWatch = forceState !== null ? Boolean(forceState) : !aiWatch;
  if (!aiWatch) {
    const b1 = world.getBattery('blue_1');
    playerAz = b1.azimuthDeg;
    playerEl = b1.elevationDeg;
    playerCharge = b1.charge;
    playerAmmo = b1.ammoId;
    playerPower = b1.powerLevel;
    addToast('青第1砲隊の直接操作に切り替えました', '#7dffb2', 2.8);
  } else {
    addToast('AI観戦モードに戻りました（3vs3 全AI戦闘）', '#ffe875', 2.6);
  }
  syncNavUi();
  syncDialUi();
}

function setAmmo(ammoId) {
  if (!ARTY_AMMO_TYPES[ammoId]) return;
  playerAmmo = ammoId;
  playerDirectMode = false;
  audio.playDialClick();
  syncDialUi();
}

function setPower(lvl) {
  if (!ARTY_POWER_LEVELS[lvl]) return;
  playerPower = lvl;
  audio.playDialClick();
  syncDialUi();
}

function applyBasicAimPoint(wx, wz) {
  if (aiWatch) toggleAiWatch(false);
  const bat = world.getBattery('blue_1');
  const sol = solveWindlessAimPoint(bat, wx, wz, playerAmmo);
  if (!sol || sol.outOfRange) {
    addToast(`射程外（最大${(ARTY_MAX_GUN_RANGE / 1000).toFixed(0)}km / 現在${((sol?.dist || 0) / 1000).toFixed(1)}km）— 砲を前進させてください`, '#ff9b80', 3.0);
    return;
  }
  playerAz = wrapAzDeg(sol.azimuthDeg);
  playerEl = clampEl(sol.elevationDeg);
  playerDirectMode = Boolean(sol.directMode);
  if (!playerDirectMode && sol.charge > 0) playerCharge = sol.charge;
  aimPin = { x: wx, y: getArtyTerrainHeight(wx, wz), z: wz, grid: sol.gridLabel };

  let best = null;
  let bestD = 320;
  for (const u of world.units) {
    if (!u.alive || u.team === 'blue') continue;
    const d = Math.hypot(u.x - wx, u.z - wz);
    if (d < bestD) { bestD = d; best = u; }
  }
  selectedUnitId = best?.id || null;
  lastCorrection = null;
  audio.playDialClick();
  syncDialUi();
  const modeNote = playerDirectMode ? ' [自動低伸直射]' : '';
  addToast(`基本照準 [${sol.gridLabel}] (${(sol.dist / 1000).toFixed(1)}km)${modeNote}`, '#9cefd0', 2.4);
}

function skipShellCam() {
  if (followShellId || lastImpactHold) {
    followShellId = null;
    lastImpactHold = null;
    return true;
  }
  return false;
}

function triggerFire() {
  if (aiWatch) toggleAiWatch(false);
  if (skipShellCam()) return;
  const bat = world.getBattery('blue_1');
  if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0 || bat.reloadTimer > 0 || bat.moveTimer > 0) return;
  pendingFire = true;
}

function resetMatch() {
  world.resetMatch({ randomizeWind: true });
  followShellId = null;
  lastImpactHold = null;
  lastCorrection = null;
  aimPin = null;
  selectedUnitId = null;
  pendingFire = false;
  pendingMove = null;
  popups = [];
  toasts = [];
  zoomOn = false;
  const b1 = world.getBattery('blue_1');
  playerAz = b1.azimuthDeg;
  playerEl = b1.elevationDeg;
  playerCharge = b1.charge;
  playerAmmo = b1.ammoId;
  playerPower = b1.powerLevel;
  resultOverlay?.classList.add('hidden');
  syncNavUi();
  syncDialUi();
  addToast(`再戦開始 — 風向: ${world.wind.label}`, '#ffbc80', 3.2);
}

function setMapOpen(open) {
  mapOpen = Boolean(open);
  mapOverlay?.classList.toggle('hidden', !mapOpen);
  if (mapOpen) {
    zoomOn = false;
    mapModal.setMode('aim');
    syncMapModeUi();
  }
  syncNavUi();
}

function syncMapModeUi() {
  btnMapModeAim?.classList.toggle('active', mapModal.mode === 'aim');
  btnMapModeMove?.classList.toggle('active', mapModal.mode === 'move');
  btnMapModeScout?.classList.toggle('active', mapModal.mode === 'scout');
}

const mapModal = new ArtyMapModal(mapCanvas, {
  onAimPoint: (wx, wz) => applyBasicAimPoint(wx, wz),
  onMoveStep: (dc, dr) => {
    if (aiWatch) toggleAiWatch(false);
    pendingMove = { col: dc, row: dr };
    audio.playDialClick();
    syncMapModeUi();
  },
  onScoutOrder: (wx, wz) => {
    const s = world.orderScout('blue', wx, wz);
    if (s) {
      audio.playDialClick();
      addToast(`斥候車に移動指示 → [${s.orderTarget ? `${Math.round(wx)}/${Math.round(wz)}` : s.grid}]`, '#7dffb2', 2.4);
    } else {
      addToast('生存している青軍斥候車がいません', '#ff9b80', 2.2);
    }
    syncMapModeUi();
  },
});

btnAiWatch?.addEventListener('click', () => toggleAiWatch());
btnTakeControl?.addEventListener('click', () => toggleAiWatch());
btnSpeed?.addEventListener('click', () => {
  simSpeed = simSpeed === 1 ? 2 : (simSpeed === 2 ? 4 : 1);
  syncNavUi();
});
btnFog?.addEventListener('click', () => {
  fogPerspective = fogPerspective === 'all' ? 'blue' : (fogPerspective === 'blue' ? 'red' : 'all');
  syncNavUi();
});
btnMap?.addEventListener('click', () => setMapOpen(!mapOpen));
btnMapClose?.addEventListener('click', () => setMapOpen(false));
mapOverlay?.addEventListener('click', (e) => { if (e.target === mapOverlay) setMapOpen(false); });
btnMapModeAim?.addEventListener('click', () => { mapModal.setMode('aim'); syncMapModeUi(); });
btnMapModeMove?.addEventListener('click', () => { mapModal.setMode('move'); syncMapModeUi(); });
btnMapModeScout?.addEventListener('click', () => { mapModal.setMode('scout'); syncMapModeUi(); });
for (const b of mapAmmoBtns) b.addEventListener('click', () => {
  setAmmo(b.dataset.mapAmmo);
  if (aimPin) applyBasicAimPoint(aimPin.x, aimPin.z);
});
for (const b of mapPowerBtns) b.addEventListener('click', () => setPower(Number(b.dataset.mapPower)));
btnMapFire?.addEventListener('click', () => {
  triggerFire();
  setMapOpen(false);
});

btnView?.addEventListener('click', () => {
  baseView = baseView === 'gunner' ? 'overview' : 'gunner';
  if (baseView !== 'gunner') zoomOn = false;
  skipShellCam();
  syncNavUi();
});
btnBino?.addEventListener('click', () => {
  if (baseView !== 'gunner') baseView = 'gunner';
  zoomOn = !zoomOn;
  skipShellCam();
  syncNavUi();
});
btnShellCam?.addEventListener('click', () => {
  shellCamEnabled = !shellCamEnabled;
  if (!shellCamEnabled) skipShellCam();
  syncNavUi();
});
btnNotch?.addEventListener('click', () => {
  notchIdx = (notchIdx + 1) % ARTY_NOTCH_PRESETS.length;
  audio.playDialClick();
  syncNavUi();
  addToast(`ノッチ刻み → ${ARTY_NOTCH_PRESETS[notchIdx].label}`, '#ffe082', 2.0);
});
btnGuide?.addEventListener('click', () => { guideOn = !guideOn; syncNavUi(); });
btnHelp?.addEventListener('click', () => helpOverlay?.classList.remove('hidden'));
btnHelpClose?.addEventListener('click', () => helpOverlay?.classList.add('hidden'));
helpOverlay?.addEventListener('click', (e) => { if (e.target === helpOverlay) helpOverlay.classList.add('hidden'); });
btnRestart?.addEventListener('click', resetMatch);
btnResRematch?.addEventListener('click', resetMatch);
btnFire?.addEventListener('click', triggerFire);

rangeAz?.addEventListener('input', () => { playerAz = wrapAzDeg(parseFloat(rangeAz.value) || 0); syncDialUi(); });
rangeEl?.addEventListener('input', () => { playerEl = clampEl(parseFloat(rangeEl.value) || 0); syncDialUi(); });
for (const b of ammoBtns) b.addEventListener('click', () => setAmmo(b.dataset.ammo));
for (const b of powerBtns) b.addEventListener('click', () => setPower(Number(b.dataset.power)));
for (const b of chargeBtns) {
  b.addEventListener('click', () => {
    playerCharge = Number(b.dataset.charge) || 3;
    playerDirectMode = false;
    audio.playDialClick();
    syncDialUi();
  });
}
for (const b of stepBtns) {
  b.addEventListener('click', () => {
    const step = getNotchStep();
    if (b.dataset.azN) playerAz = wrapAzDeg(playerAz + parseFloat(b.dataset.azN) * step);
    if (b.dataset.elN) playerEl = clampEl(playerEl + parseFloat(b.dataset.elN) * step);
    audio.playDialClick();
    syncDialUi();
  });
}
btnDeploy?.addEventListener('click', () => {
  if (aiWatch) toggleAiWatch(false);
  pendingToggleDeploy = true;
  audio.playDialClick();
});
for (const b of driveBtns) {
  const [dx, dz] = b.dataset.drive.split(',').map(Number);
  const start = (e) => {
    e.preventDefault();
    if (aiWatch) toggleAiWatch(false);
    const bat = world.getBattery('blue_1');
    if (bat && !bat.stowed && bat.deployTimer <= 0) pendingToggleDeploy = true;
    heldDriveX = dx;
    heldDriveZ = dz;
  };
  const stop = () => {
    if (heldDriveX === dx && heldDriveZ === dz) {
      heldDriveX = 0;
      heldDriveZ = 0;
    }
  };
  b.addEventListener('pointerdown', start);
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointerleave', stop);
  b.addEventListener('pointercancel', stop);
}

glCanvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return;
  if (skipShellCam()) return;
  const rect = glCanvas.getBoundingClientRect();
  const lx = e.clientX - rect.left;
  const ly = e.clientY - rect.top;
  if (hud.hitTestRadar(lx, ly)) {
    setMapOpen(true);
    return;
  }
  const ndcX = (lx / rect.width) * 2 - 1;
  const ndcY = -(ly / rect.height) * 2 + 1;
  const pt = renderer.raycastGround(ndcX, ndcY);
  if (!pt) return;
  if (baseView === 'overview' && !aiWatch) {
    applyBasicAimPoint(pt.x, pt.z);
  }
});

const unlockAudio = async () => {
  const ok = await audio.unlock();
  if (ok) audioBanner?.classList.add('hidden');
};
audioBanner?.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', () => { if (!audio.unlocked) unlockAudio(); }, { once: true });

window.addEventListener('keydown', (e) => {
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (mapOpen) setMapOpen(false);
    if (!aiWatch) triggerFire();
  } else if (e.code === 'KeyM') { e.preventDefault(); setMapOpen(!mapOpen); }
  else if (e.code === 'KeyT') {
    e.preventDefault();
    if (aiWatch) toggleAiWatch(false);
    pendingToggleDeploy = true;
    audio.playDialClick();
  }
  else if (e.code === 'Escape' && mapOpen) { e.preventDefault(); setMapOpen(false); }
  else if (e.code === 'KeyZ') {
    if (baseView !== 'gunner') baseView = 'gunner';
    zoomOn = !zoomOn;
    skipShellCam();
    syncNavUi();
  } else if (e.code === 'Digit1') setAmmo('airburst');
  else if (e.code === 'Digit2') setAmmo('he');
  else if (e.code === 'Digit3') setAmmo('ap');
  else if (e.code === 'Digit4') setAmmo('smoke');
  else if (e.code === 'KeyQ') { playerPower = Math.max(1, playerPower - 1); audio.playDialClick(); syncDialUi(); }
  else if (e.code === 'KeyE') { playerPower = Math.min(3, playerPower + 1); audio.playDialClick(); syncDialUi(); }
  else if (e.code === 'KeyV') {
    baseView = baseView === 'gunner' ? 'overview' : 'gunner';
    if (baseView !== 'gunner') zoomOn = false;
    skipShellCam();
    syncNavUi();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => {
    renderer.resize(w, h);
    hud.resize(w, h);
  },
});

function handleEvents(events) {
  const b1 = world.getBattery('blue_1');
  for (const ev of events) {
    if (ev.type === 'fire') {
      if (ev.isPlayer || !aiWatch) audio.playGunFire(ev.direct);
      if (ev.isPlayer && !aiWatch && shellCamEnabled && !followShellId) {
        followShellId = ev.shellId;
        lastImpactHold = null;
      }
    } else if (ev.type === 'impact') {
      const dist = Math.hypot(ev.x - b1.x, ev.z - b1.z);
      if (ev.isPlayer || !aiWatch || dist < 3500) audio.playImpact(ev.ammoId, dist * 0.25);
      if (ev.shellId === followShellId) {
        followShellId = null;
        lastImpactHold = { x: ev.x, y: ev.y, z: ev.z, timer: 0.9 };
      }
      if (ev.isPlayer && !aiWatch && selectedUnitId) {
        const tgt = world.units.find((u) => u.id === selectedUnitId && u.alive);
        if (tgt) {
          const corr = computeSpotterCorrection(b1, { x: ev.x, y: ev.y, z: ev.z }, tgt, getNotchStep(), playerAmmo, playerCharge);
          if (corr) {
            lastCorrection = corr;
            addToast(`観測: ${corr.summaryText}`, '#ffe082', 4.2);
          }
        }
      }
    } else if (ev.type === 'unitDestroyed') {
      const col = ev.team === 'blue' ? '#7dffb2' : '#ff9b80';
      addPopup(ev.x, ev.y + 18, ev.z, `${ev.unitName} 撃破`, col, 2.2);
      if (ev.unitKind === 'hq' || ev.unitKind === 'bunker') {
        addToast(`${ev.team === 'blue' ? '青軍' : '赤軍'}が ${ev.unitName} を撃破！ (+${ev.score})`, col, 3.8);
      }
    } else if (ev.type === 'batteryDestroyed') {
      addToast(`${ev.victimName} 撃破！${Math.round(ev.respawnSec)}秒後にHQから再展開`, '#ffd166', 3.4);
    } else if (ev.type === 'batteryRespawned') {
      addToast(`${ev.batteryName} がHQ [${ev.grid}] から再展開！`, ev.team === 'blue' ? '#7dffb2' : '#ff9b80', 3.0);
    } else if (ev.type === 'batteryRevealed' && ev.batteryId === 'blue_1' && !aiWatch) {
      addToast(`⚠ 発砲で位置が露見しました！牽引(T)→WASDで移動して回避！`, '#ff7b6b', 4.5);
    } else if (ev.type === 'batteryDeployChange' && ev.batteryId === 'blue_1' && !aiWatch) {
      addToast(ev.stowed ? '牽引開始（3秒後WASDで移動可）' : '陣地展開中（3秒後射撃可）', '#8ad8ff', 2.4);
    } else if (ev.type === 'scoutOrdered') {
      addToast(`青軍斥候車 → [${ev.grid}] へ前進`, '#7dffb2', 2.6);
    }
  }
}

syncNavUi();
syncDialUi();
addToast(`10km 3vs3 AI観戦中 — 風向: ${world.wind.label}（右上地図M・速度2x/4x・視界切替をお試しください）`, '#ffe875', 4.8);

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;

  let driveX = 0;
  let driveZ = 0;
  const curB1 = world.getBattery('blue_1');
  if (!aiWatch) {
    if (curB1?.stowed) {
      if (keys.has('KeyA') || keys.has('ArrowLeft')) driveX -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) driveX += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) driveZ -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) driveZ += 1;
      if (driveX === 0 && driveZ === 0) {
        driveX = heldDriveX;
        driveZ = heldDriveZ;
      }
    } else {
      const fine = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const kbRate = fine ? 2.4 : 12.0;
      let aimChanged = false;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) { playerAz = wrapAzDeg(playerAz - kbRate * dt); aimChanged = true; }
      if (keys.has('KeyD') || keys.has('ArrowRight')) { playerAz = wrapAzDeg(playerAz + kbRate * dt); aimChanged = true; }
      if (keys.has('KeyW') || keys.has('ArrowUp')) { playerEl = clampEl(playerEl + kbRate * dt); aimChanged = true; }
      if (keys.has('KeyS') || keys.has('ArrowDown')) { playerEl = clampEl(playerEl - kbRate * dt); aimChanged = true; }

      const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
      const dead = (v, dz = 0.14) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
      const edge = (k, cur) => { const fire = cur && !prevPad[k]; prevPad[k] = cur; return fire; };
      if (pad) {
        const gx = dead(pad.axes[0] || 0);
        const gy = -dead(pad.axes[1] || 0);
        const padFine = (pad.buttons[6]?.value || 0) > 0.25;
        const pRate = padFine ? 2.6 : 12.5;
        if (gx !== 0) { playerAz = wrapAzDeg(playerAz + gx * pRate * dt); aimChanged = true; }
        if (gy !== 0) { playerEl = clampEl(playerEl + gy * pRate * dt); aimChanged = true; }
        if (edge('y', Boolean(pad.buttons[3]?.pressed))) setPower(Math.min(3, playerPower + 1));
        if (edge('a', Boolean(pad.buttons[0]?.pressed))) setPower(Math.max(1, playerPower - 1));
        if (edge('x', Boolean(pad.buttons[2]?.pressed))) {
          const idx = ARTY_AMMO_ORDER.indexOf(playerAmmo);
          setAmmo(ARTY_AMMO_ORDER[(idx + 1) % ARTY_AMMO_ORDER.length]);
        }
        if (edge('rt', (pad.buttons[7]?.value || 0) > 0.25)) triggerFire();
        if (edge('back', Boolean(pad.buttons[8]?.pressed)) || edge('r3', Boolean(pad.buttons[11]?.pressed))) {
          baseView = baseView === 'gunner' ? 'overview' : 'gunner';
          if (baseView !== 'gunner') zoomOn = false;
          skipShellCam();
          syncNavUi();
        }
      }
      if (aimChanged) syncDialUi();
    }
  }

  accumulator = Math.min(accumulator + dt * simSpeed, ARTY_SIM_DT * 16);
  while (accumulator >= ARTY_SIM_DT) {
    const inputs = {
      blue_1: aiWatch
        ? computeArtyAiInput('blue_1', world, ARTY_SIM_DT)
        : {
          ammoId: playerAmmo,
          powerLevel: playerPower,
          charge: playerCharge,
          directMode: playerDirectMode,
          azimuthDeg: playerAz,
          elevationDeg: playerEl,
          fire: pendingFire,
          toggleDeploy: pendingToggleDeploy,
          driveX,
          driveZ,
          moveCol: pendingMove?.col || 0,
          moveRow: pendingMove?.row || 0,
        },
      blue_2: computeArtyAiInput('blue_2', world, ARTY_SIM_DT),
      blue_3: computeArtyAiInput('blue_3', world, ARTY_SIM_DT),
      red_1: computeArtyAiInput('red_1', world, ARTY_SIM_DT),
      red_2: computeArtyAiInput('red_2', world, ARTY_SIM_DT),
      red_3: computeArtyAiInput('red_3', world, ARTY_SIM_DT),
    };
    world.step(inputs, ARTY_SIM_DT);
    pendingFire = false;
    pendingMove = null;
    pendingToggleDeploy = false;
    accumulator -= ARTY_SIM_DT;
  }

  const snap = world.getSnapshot();
  handleEvents(snap.events);

  if (lastImpactHold) {
    lastImpactHold.timer -= dt;
    if (lastImpactHold.timer <= 0) lastImpactHold = null;
  }
  if (followShellId && !snap.shells.some((s) => s.id === followShellId) && !lastImpactHold) {
    followShellId = null;
  }

  for (let i = toasts.length - 1; i >= 0; i--) {
    toasts[i].timer -= dt;
    if (toasts[i].timer <= 0) toasts.splice(i, 1);
  }
  for (let i = popups.length - 1; i >= 0; i--) {
    popups[i].timer -= dt;
    if (popups[i].timer <= 0) popups.splice(i, 1);
  }

  const bat = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];
  if (bat) {
    const busy = !bat.alive || bat.stowed || bat.deployTimer > 0 || bat.reloadTimer > 0 || bat.moveTimer > 0;
    const ready = !busy;
    if (!aiWatch && ready && !prevReloadReady) audio.playBreechReady();
    prevReloadReady = ready;

    if (btnFire) btnFire.disabled = aiWatch || (!ready && !followShellId && !lastImpactHold);
    if (fireLabel) {
      fireLabel.textContent = (followShellId || lastImpactHold) ? 'スキップ'
        : (!bat.alive ? `再展開 ${Math.ceil(bat.respawnTimer)}s`
          : (bat.deployTimer > 0 ? `展開中 ${bat.deployTimer.toFixed(1)}s`
            : (bat.stowed ? '牽引中'
              : (bat.moveTimer > 0 ? `移動${bat.moveTimer.toFixed(0)}s`
                : (bat.reloadTimer > 0 ? `${bat.reloadTimer.toFixed(1)}s` : '発射')))));
    }
    if (btnDeploy) {
      btnDeploy.textContent = bat.stowed ? '展開 (T)' : '牽引 (T)';
      btnDeploy.classList.toggle('active', Boolean(bat.stowed));
      btnDeploy.disabled = aiWatch || !bat.alive || bat.deployTimer > 0 || bat.moveTimer > 0;
    }
    if (reloadFill) {
      const frac = ready ? 1 : Math.max(0, Math.min(1, 1 - bat.reloadTimer / Math.max(0.1, bat.reloadMax)));
      reloadFill.style.width = `${Math.round(frac * 100)}%`;
    }
    if (moveLabel) moveLabel.textContent = !bat.alive ? `HQ待ち` : (bat.stowed ? `牽引 ${bat.grid}` : (bat.moveTimer > 0 ? `移動${bat.moveTimer.toFixed(0)}s` : bat.grid));
    for (const mb of driveBtns) mb.disabled = aiWatch || !bat.alive || bat.moveTimer > 0;
  }

  if (recText) {
    if (aiWatch) {
      recText.textContent = `AI観戦中（3vs3 自動砲戦・地上軍膠着戦）｜ 青砲:${snap.batteries.filter((b) => b.team === 'blue' && b.alive).length} vs 赤砲:${snap.batteries.filter((b) => b.team === 'red' && b.alive).length}`;
    } else if (bat?.stowed) {
      recText.textContent = `牽引中 [${bat.grid}]：WASD / 矢印キーで移動 → 「展開 (T)」で射撃態勢`;
    } else if (lastCorrection) {
      recText.textContent = `観測 [${lastCorrection.grid}] ${lastCorrection.summaryText}`;
    } else {
      recText.textContent = `青#1 [${bat?.grid}] 露見:${Math.round(bat?.exposure || 0)}% ｜ 地図(M)／地面タップで基本照準（強1発/中2発/弱3発で露見）`;
    }
  }

  const activeView = (followShellId || lastImpactHold) ? 'shell' : baseView;
  const rendered = renderer.render(snap, {
    viewMode: activeView,
    zoomOn,
    guideOn,
    fogPerspective,
    followShellId,
    lastImpactHold,
    selectedUnitId,
    aimPin,
  }, dt);

  hud.draw({
    snap,
    rendered,
    viewMode: activeView,
    zoomOn,
    guideOn,
    fogPerspective,
    aiWatch,
    simSpeed,
    selectedUnitId,
    aimPin,
    popups,
    toasts,
    shellCamActive: Boolean(followShellId || lastImpactHold),
    notchStepDeg: getNotchStep(),
  });

  if (mapOpen) {
    mapModal.draw(snap, { aimPin, selectedUnitId, guideOn, fogPerspective });
    if (mapWindEl) mapWindEl.textContent = `風: ${snap.wind?.label || ''}`;
    if (mapReadoutEl) {
      if (aimPin && bat) {
        const distKm = (Math.hypot(aimPin.x - bat.x, aimPin.z - bat.z) / 1000).toFixed(1);
        mapReadoutEl.textContent = `[${aimPin.grid}] ${distKm}km ｜ 方${playerAz >= 0 ? '+' : ''}${playerAz.toFixed(1)}° 仰${playerEl.toFixed(1)}°`;
      } else {
        mapReadoutEl.textContent = mapModal.mode === 'move' ? '緑マスをタップして青#1を移動' : (mapModal.mode === 'scout' ? '目的地をタップして青軍斥候車に前進指示' : 'マップをタップして照準ピンを置いてください');
      }
    }
    const busy = bat ? (!bat.alive || bat.stowed || bat.deployTimer > 0 || bat.reloadTimer > 0 || bat.moveTimer > 0) : true;
    if (btnMapFire) btnMapFire.disabled = busy;
  }

  if (snap.ended && resultOverlay?.classList.contains('hidden')) {
    const won = snap.winnerTeam === 'blue';
    if (resultTitle) resultTitle.textContent = won ? 'VICTORY（青軍 勝利）' : 'DEFEAT（赤軍 勝利）';
    if (resultSub) resultSub.textContent = `${snap.endReason} ｜ 経過 ${Math.floor(snap.elapsed)}秒 ｜ 青 ${snap.teamScore.blue} vs 赤 ${snap.teamScore.red}`;
    if (resultTbody) {
      resultTbody.innerHTML = '';
      for (const b of snap.batteries) {
        const tr = document.createElement('tr');
        [b.team === 'blue' ? '青軍' : '赤軍', b.name, `${b.score} pt`, `${b.kills}`, `${b.shots} / ${b.hits}`].forEach((val) => {
          const td = document.createElement('td');
          td.textContent = val;
          tr.appendChild(td);
        });
        resultTbody.appendChild(tr);
      }
    }
    resultOverlay.classList.remove('hidden');
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Client loop & input controller for BATTLE STATION : NAVY (WW2 First-Person Prototype)
import {
  NAVY_DEPTH_LAYERS,
  NAVY_SIM_DT,
  NavyWorld,
  computeNavyAiInput,
  wrapNavyAngle,
} from '../../games/navy/NavyWorld.js';
import { attachViewportSync } from '../viewportSync.js';
import { NavyAudio } from './navyAudio.js';
import { NavyHud } from './navyHud.js';
import { NavyRenderer } from './navyRenderer.js';

const params = new URLSearchParams(location.search);
let playerRole = params.get('role') === 'dd' ? 'dd' : 'sub';

// Submarine: 'control' | 'periscope' | 'tactical'; Destroyer: 'bridge' | 'tactical'
let viewMode = playerRole === 'sub' ? 'control' : 'bridge';
const VIEW_LABELS = {
  control: '発令所',
  periscope: '潜望鏡',
  bridge: '艦橋',
  tactical: '戦術図',
};

// Two separate yaw coordinate spaces:
// 1. interiorLookYaw: bow-relative (-2.5..+2.5 rad) for 'control' and 'bridge'
// 2. periscopeYaw: world yaw (360° free rotation) for 'periscope'
let interiorLookYaw = 0;
let periscopeYaw = 0;
let lookPitch = 0;
let leadGuideOn = true;
let timeScale = 1; // 1x or 2x solo testing toggle
let prevPeriscopeReady = false;

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const audioBanner = document.getElementById('audio-banner');
const btnRoleSub = document.getElementById('btn-role-sub');
const btnRoleDd = document.getElementById('btn-role-dd');
const btnView = document.getElementById('btn-view');
const btnSpeed = document.getElementById('btn-speed');
const btnGuide = document.getElementById('btn-guide');
const btnHelp = document.getElementById('btn-help');
const btnHelpClose = document.getElementById('btn-help-close');
const helpOverlay = document.getElementById('navy-help-overlay');
const btnRestart = document.getElementById('btn-restart');
const resultOverlay = document.getElementById('navy-result-overlay');
const resultTitle = document.getElementById('navy-result-title');
const resultSub = document.getElementById('navy-result-sub');
const resultStats = document.getElementById('navy-result-stats');
const btnResRematch = document.getElementById('btn-res-rematch');
const btnResSwap = document.getElementById('btn-res-swap');
const touchLayer = document.getElementById('navy-touch');

const isTouch = params.get('touch') === '1' || (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 560);
if (isTouch) touchLayer?.classList.add('on');

const world = new NavyWorld();
const renderer = new NavyRenderer(glCanvas);
const hud = new NavyHud(hudCanvas);
const audio = new NavyAudio();

let accumulator = 0;
let lastMs = performance.now();
let toasts = [];
let prevPad = {};
const keys = new Set();
let mouseFocus = false;
let mouseDragging = false;
let dragLastX = 0;
let dragLastY = 0;
let touchSteer = 0;
let touchFocus = false;
const pending = {
  throttleDelta: 0,
  depthDelta: 0,
  fire: false,
  special: false,
  alt: false,
  emergencyDive: false,
};

function addToast(text, color = '#eaf6ff', dur = 3.2) {
  toasts.unshift({ text, color, timer: dur });
  if (toasts.length > 4) toasts.pop();
}

function clampInteriorYaw(v) {
  return Math.max(-2.5, Math.min(2.5, v));
}

function syncUi() {
  btnRoleSub?.classList.toggle('active', playerRole === 'sub');
  btnRoleDd?.classList.toggle('active', playerRole === 'dd');
  if (btnView) btnView.textContent = `視点: ${VIEW_LABELS[viewMode] || viewMode} (V)`;
  if (btnSpeed) {
    btnSpeed.textContent = `速度: ${timeScale}x`;
    btnSpeed.classList.toggle('fast', timeScale > 1);
  }
  if (btnGuide) {
    btnGuide.textContent = leadGuideOn ? '予測ガイド: ON' : '予測ガイド: OFF';
    btnGuide.classList.toggle('active', leadGuideOn);
  }
  const ntSpec = document.getElementById('nt-spec');
  const ntAlt = document.getElementById('nt-alt');
  const ntFocus = document.getElementById('nt-focus');
  const ntFire = document.getElementById('nt-fire');
  if (ntSpec) ntSpec.textContent = playerRole === 'sub' ? 'デコイ' : 'ソナー';
  if (ntAlt) ntAlt.textContent = playerRole === 'sub' ? '扇幅' : '煙幕';
  if (ntFocus) ntFocus.textContent = playerRole === 'sub' ? 'ズーム' : '双眼鏡';
  if (ntFire) ntFire.textContent = playerRole === 'sub' ? '雷撃' : '爆雷';
}

function resetMatch(newRole = null) {
  if (newRole) playerRole = newRole;
  world.resetMatch();
  viewMode = playerRole === 'sub' ? 'control' : 'bridge';
  interiorLookYaw = 0;
  periscopeYaw = world.sub.yaw;
  lookPitch = 0;
  prevPeriscopeReady = Boolean(world.sub.periscopeReady);
  toasts = [];
  pending.throttleDelta = 0;
  pending.depthDelta = 0;
  pending.fire = false;
  pending.special = false;
  pending.alt = false;
  pending.emergencyDive = false;
  resultOverlay?.classList.add('hidden');
  syncUi();
}

function cycleView() {
  if (playerRole === 'sub') {
    if (viewMode === 'tactical') {
      viewMode = world.sub.periscopeReady ? 'periscope' : 'control';
      if (viewMode === 'periscope') periscopeYaw = world.sub.yaw;
    } else if (viewMode === 'control') {
      if (world.sub.periscopeReady) {
        viewMode = 'periscope';
        periscopeYaw = world.sub.yaw;
      } else {
        viewMode = 'tactical';
      }
    } else {
      // 'periscope' -> 'control' -> next press goes to 'tactical' (or cycle periscope->tactical)
      viewMode = 'tactical';
    }
  } else {
    viewMode = viewMode === 'bridge' ? 'tactical' : 'bridge';
  }
  syncUi();
}

btnRoleSub?.addEventListener('click', () => resetMatch('sub'));
btnRoleDd?.addEventListener('click', () => resetMatch('dd'));
btnView?.addEventListener('click', cycleView);
btnSpeed?.addEventListener('click', () => {
  timeScale = timeScale === 1 ? 2 : 1;
  syncUi();
  addToast(`時間速度 → ${timeScale}x`, '#ffe082', 1.8);
});
btnGuide?.addEventListener('click', () => { leadGuideOn = !leadGuideOn; syncUi(); });
btnHelp?.addEventListener('click', () => helpOverlay?.classList.remove('hidden'));
btnHelpClose?.addEventListener('click', () => helpOverlay?.classList.add('hidden'));
helpOverlay?.addEventListener('click', (e) => { if (e.target === helpOverlay) helpOverlay.classList.add('hidden'); });
btnRestart?.addEventListener('click', () => resetMatch());
btnResRematch?.addEventListener('click', () => resetMatch());
btnResSwap?.addEventListener('click', () => resetMatch(playerRole === 'sub' ? 'dd' : 'sub'));

const unlockAudio = async () => {
  const ok = await audio.unlock();
  if (ok) audioBanner?.classList.add('hidden');
};
audioBanner?.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', () => { if (!audio.unlocked) unlockAudio(); }, { once: true });

// Keyboard & Mouse
window.addEventListener('keydown', (e) => {
  if (e.repeat) {
    keys.add(e.code);
    return;
  }
  keys.add(e.code);
  if (e.code === 'KeyW' || e.code === 'ArrowUp') pending.throttleDelta = 1;
  else if (e.code === 'KeyS' || e.code === 'ArrowDown') pending.throttleDelta = -1;
  else if (e.code === 'KeyQ') pending.depthDelta = playerRole === 'sub' ? 1 : -1;
  else if (e.code === 'KeyE') pending.depthDelta = playerRole === 'sub' ? -1 : 1;
  else if (e.code === 'Space') { e.preventDefault(); pending.fire = true; }
  else if (e.code === 'KeyF') pending.special = true;
  else if (e.code === 'KeyC') pending.alt = true;
  else if (e.code === 'KeyV') cycleView();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
glCanvas.addEventListener('mousedown', (e) => {
  if (e.button === 2) {
    mouseFocus = true;
  } else if (e.button === 0) {
    mouseDragging = true;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 2) mouseFocus = false;
  if (e.button === 0) mouseDragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (!mouseDragging) return;
  const sens = mouseFocus ? 0.0028 : 0.0052;
  const dx = e.clientX - dragLastX;
  const dy = e.clientY - dragLastY;
  if (playerRole === 'sub' && viewMode === 'periscope') {
    periscopeYaw = wrapNavyAngle(periscopeYaw - dx * sens);
  } else {
    interiorLookYaw = clampInteriorYaw(interiorLookYaw - dx * sens);
  }
  lookPitch = Math.max(-0.48, Math.min(0.45, lookPitch - dy * sens));
  dragLastX = e.clientX;
  dragLastY = e.clientY;
});

// Touch controls
const bindTap = (id, fn) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(); }, { passive: false });
  el.addEventListener('click', () => { if (!isTouch) fn(); });
};
bindTap('nt-thr-up', () => { pending.throttleDelta = 1; });
bindTap('nt-thr-dn', () => { pending.throttleDelta = -1; });
bindTap('nt-dep-up', () => { pending.depthDelta = -1; });
bindTap('nt-dep-dn', () => { pending.depthDelta = 1; });
bindTap('nt-spec', () => { pending.special = true; });
bindTap('nt-alt', () => { pending.alt = true; });
bindTap('nt-view', cycleView);
bindTap('nt-fire', () => { pending.fire = true; });
const bindHold = (id, onDown, onUp) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('touchstart', (e) => { e.preventDefault(); onDown(); }, { passive: false });
  el.addEventListener('touchend', onUp);
  el.addEventListener('touchcancel', onUp);
  el.addEventListener('mousedown', onDown);
  window.addEventListener('mouseup', onUp);
};
bindHold('nt-left', () => { touchSteer = -1; }, () => { if (touchSteer < 0) touchSteer = 0; });
bindHold('nt-right', () => { touchSteer = 1; }, () => { if (touchSteer > 0) touchSteer = 0; });
bindHold('nt-focus', () => { touchFocus = true; }, () => { touchFocus = false; });

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => {
    renderer.resize(w, h);
    hud.resize(w, h);
  },
});

function handleEvents(events) {
  const me = playerRole === 'sub' ? world.sub : world.dd;
  for (const ev of events) {
    if (ev.type === 'sonarPing') {
      audio.playSonarPing(false);
      if (playerRole === 'dd') addToast('アクティブソナー送信…', '#6effdc', 2.0);
    } else if (ev.type === 'sonarReturn') {
      audio.playSonarPing(true);
      if (playerRole === 'dd') {
        const layer = NAVY_DEPTH_LAYERS[ev.layer] || NAVY_DEPTH_LAYERS[1];
        addToast(`ソナー反応！ 深度:${layer.short}（${ev.dist}m）`, layer.color, 3.6);
      }
    } else if (ev.type === 'sonarThermocline') {
      if (playerRole === 'sub') addToast('温度躍層でソナー反射を回避！', '#b58cff', 2.8);
    } else if (ev.type === 'torpedoLaunch') {
      audio.playTorpedoLaunch();
      if (playerRole === 'sub') addToast(`魚雷 ${ev.count} 発発射！潜航して離脱せよ`, '#ffe082', 3.0);
    } else if (ev.type === 'torpedoHit') {
      audio.playUnderwaterBlast(Math.hypot(ev.x - me.x, ev.z - me.z), true);
      addToast(`魚雷命中！ → ${ev.target}`, '#ffcf66', 3.4);
    } else if (ev.type === 'depthChargeDrop') {
      audio.playDepthChargeDrop();
    } else if (ev.type === 'chargeBlast') {
      audio.playUnderwaterBlast(Math.hypot(ev.x - me.x, ev.z - me.z), false);
    } else if (ev.type === 'subHit') {
      addToast(`潜水艦に ${ev.dmg} ダメージ（${ev.source}）`, '#ff8877', 2.8);
    } else if (ev.type === 'subDepthChange') {
      if (playerRole === 'sub') {
        audio.playDiveValve();
        addToast(`深度変更 → ${NAVY_DEPTH_LAYERS[ev.layer].label}`, NAVY_DEPTH_LAYERS[ev.layer].color, 2.2);
      }
    } else if (ev.type === 'decoyDrop') {
      audio.playDecoyDrop();
      if (playerRole === 'sub') addToast('音響デコイ投下！', '#7cffc4', 2.4);
    } else if (ev.type === 'smokeDeploy') {
      if (playerRole === 'dd') addToast('煙幕展開！', '#dbe8f5', 2.4);
    } else if (ev.type === 'shipSunk') {
      audio.playHullSink();
      addToast(`${ev.ship} 轟沈！`, '#ff9980', 4.0);
    } else if (ev.type === 'torpedoBlocked' && playerRole === 'sub') {
      addToast(ev.reason, '#ffb899', 2.2);
    } else if (ev.type === 'batteryEmpty' && playerRole === 'sub') {
      addToast('バッテリー切れ！自動浮上', '#ff7755', 3.5);
    }
  }
}

syncUi();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;

  // Gamepad polling (agreed NAVY layout)
  const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
  const dead = (v, dz = 0.14) => (Math.abs(v) < dz ? 0 : Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz)));
  const edge = (k, cur) => { const fire = cur && !prevPad[k]; prevPad[k] = cur; return fire; };
  let padSteer = 0;
  let padFocus = false;
  if (pad) {
    padSteer = dead(pad.axes[0] || 0);
    const lx = dead(pad.axes[2] || 0);
    const ly = dead(pad.axes[3] || 0);
    padFocus = (pad.buttons[6]?.value || 0) > 0.25; // LT: zoom / binoculars
    const lookSens = padFocus ? 0.9 : 1.85;
    if (playerRole === 'sub' && viewMode === 'periscope') {
      periscopeYaw = wrapNavyAngle(periscopeYaw - lx * lookSens * dt);
    } else {
      interiorLookYaw = clampInteriorYaw(interiorLookYaw - lx * lookSens * dt);
    }
    lookPitch = Math.max(-0.48, Math.min(0.45, lookPitch - ly * lookSens * 0.65 * dt));

    if (edge('y', Boolean(pad.buttons[3]?.pressed))) pending.throttleDelta = 1; // Y: throttle up
    if (edge('a', Boolean(pad.buttons[0]?.pressed))) pending.throttleDelta = -1; // A: throttle down
    if (edge('lb', Boolean(pad.buttons[4]?.pressed))) pending.depthDelta = playerRole === 'sub' ? 1 : -1; // LB: dive / shallow
    if (edge('rb', Boolean(pad.buttons[5]?.pressed))) pending.depthDelta = playerRole === 'sub' ? -1 : 1; // RB: surface / deep
    if (edge('rt', (pad.buttons[7]?.value || 0) > 0.25)) pending.fire = true; // RT: torpedo / depth charge
    if (edge('b', Boolean(pad.buttons[1]?.pressed))) pending.special = true; // B: decoy / active sonar
    if (edge('x', Boolean(pad.buttons[2]?.pressed))) pending.alt = true; // X: spread / smoke
    const vBack = edge('back', Boolean(pad.buttons[8]?.pressed));
    const vR3 = edge('r3', Boolean(pad.buttons[11]?.pressed));
    if (vBack || vR3) cycleView(); // BACK / R3: view toggle
  }

  const kbSteer = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const steer = Math.max(-1, Math.min(1, kbSteer + padSteer + touchSteer));
  const aimFocus = Boolean(mouseFocus || padFocus || touchFocus || keys.has('ShiftLeft') || keys.has('ShiftRight'));

  const fireAimYaw = (playerRole === 'sub' && viewMode === 'periscope') ? periscopeYaw : world.sub.yaw;

  const playerInput = playerRole === 'sub'
    ? {
      steer,
      throttleDelta: pending.throttleDelta,
      depthDelta: pending.depthDelta,
      emergencyDive: pending.emergencyDive,
      fire: pending.fire,
      aimYaw: fireAimYaw,
      decoy: pending.special,
      cycleSpread: pending.alt,
    }
    : {
      steer,
      throttleDelta: pending.throttleDelta,
      chargeDepthDelta: pending.depthDelta,
      fire: pending.fire,
      ping: pending.special,
      smoke: pending.alt,
    };

  pending.throttleDelta = 0;
  pending.depthDelta = 0;
  pending.fire = false;
  pending.special = false;
  pending.alt = false;
  pending.emergencyDive = false;

  accumulator += dt * timeScale;
  while (accumulator >= NAVY_SIM_DT) {
    const aiRole = playerRole === 'sub' ? 'dd' : 'sub';
    const aiInput = computeNavyAiInput(aiRole, world, NAVY_SIM_DT);
    world.step(playerRole === 'sub' ? { sub: playerInput, dd: aiInput } : { sub: aiInput, dd: playerInput }, NAVY_SIM_DT);
    playerInput.throttleDelta = 0;
    playerInput.depthDelta = 0;
    playerInput.chargeDepthDelta = 0;
    playerInput.fire = false;
    playerInput.decoy = false;
    playerInput.ping = false;
    playerInput.cycleSpread = false;
    playerInput.smoke = false;
    accumulator -= NAVY_SIM_DT;
  }

  const snap = world.getSnapshot();
  handleEvents(snap.events);

  // Automatic seamless transition between Control Room ('control') and Periscope ('periscope')!
  if (playerRole === 'sub') {
    const nowReady = Boolean(snap.sub.periscopeReady);
    if (!prevPeriscopeReady && nowReady && viewMode === 'control') {
      viewMode = 'periscope';
      periscopeYaw = snap.sub.yaw;
      lookPitch = 0;
      addToast('潜望鏡深度到達 — 潜望鏡展開！', '#7dff9b', 2.8);
      syncUi();
    } else if (prevPeriscopeReady && !nowReady && viewMode === 'periscope') {
      viewMode = 'control';
      interiorLookYaw = 0;
      lookPitch = 0;
      addToast('潜望鏡格納 — 発令所へ帰還', '#5fd4ff', 2.6);
      syncUi();
    }
    prevPeriscopeReady = nowReady;
  }

  for (let i = toasts.length - 1; i >= 0; i--) {
    toasts[i].timer -= dt;
    if (toasts[i].timer <= 0) toasts.splice(i, 1);
  }

  const me = playerRole === 'sub' ? snap.sub : snap.dd;
  audio.updateAmbiance(playerRole === 'sub' && me.depthLayer > 0, me.speed / 14);

  const activeLookYaw = (playerRole === 'sub' && viewMode === 'periscope') ? periscopeYaw : interiorLookYaw;
  const projected = renderer.render(snap, {
    role: playerRole,
    viewMode,
    lookYaw: activeLookYaw,
    lookPitch,
    aimFocus,
  }, dt);
  hud.draw({
    snap,
    projected,
    role: playerRole,
    viewMode,
    aimFocus,
    leadGuideOn,
    lookYaw: activeLookYaw,
    toasts,
  });

  if (snap.ended && resultOverlay?.classList.contains('hidden')) {
    const won = snap.winner === playerRole;
    if (resultTitle) resultTitle.textContent = won ? 'VICTORY（作戦成功）' : 'DEFEAT（作戦失敗）';
    if (resultSub) resultSub.textContent = `${snap.endReason}（経過 ${Math.floor(snap.elapsed)}秒）`;
    if (resultStats) {
      resultStats.textContent = `魚雷発射 ${snap.stats.torpedoesFired} / 命中 ${snap.stats.torpedoesHit} ｜ ソナー送信 ${snap.stats.sonarPings} ｜ 爆雷投下 ${snap.stats.chargesDropped}`;
    }
    resultOverlay.classList.remove('hidden');
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

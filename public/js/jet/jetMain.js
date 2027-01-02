// Client loop & input controller for BATTLE STATION : JET (Modern Supersonic Air Combat)
import { computeJetAiInput } from '../../games/jet/JetAi.js';
import { JET_SIM_DT, JetWorld } from '../../games/jet/JetWorld.js';
import { JET_TYPES } from '../../games/jet/jetTypes.js';
import { attachViewportSync } from '../viewportSync.js';
import { JetAudio } from './jetAudio.js';
import { JetHud } from './jetHud.js';
import { JetRenderer } from './jetRenderer.js';

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const audioBanner = document.getElementById('audio-banner');
const jetBtns = Array.from(document.querySelectorAll('[data-jet]'));
const btnMode = document.getElementById('btn-mode');
const btnAiWatch = document.getElementById('btn-aiwatch');
const btnView = document.getElementById('btn-view');
const btnHelp = document.getElementById('btn-help');
const btnHelpClose = document.getElementById('btn-help-close');
const helpOverlay = document.getElementById('jet-help-overlay');
const btnRestart = document.getElementById('btn-restart');
const resultOverlay = document.getElementById('jet-result-overlay');
const resultTitle = document.getElementById('jet-result-title');
const resultSub = document.getElementById('jet-result-sub');
const resultTbody = document.getElementById('jet-result-tbody');
const btnResRematch = document.getElementById('btn-res-rematch');

const touchLayer = document.getElementById('jet-touch');
const touchStickZone = document.getElementById('jet-stick-zone');
const touchStickKnob = document.getElementById('jet-stick-knob');
const touchThrottleSlider = document.getElementById('jet-throttle-slider');
const tBtnWpn = document.getElementById('t-btn-wpn');
const tBtnLock = document.getElementById('t-btn-lock');
const tBtnFlare = document.getElementById('t-btn-flare');
const tBtnChaff = document.getElementById('t-btn-chaff');
const tBtnView = document.getElementById('t-btn-view');
const tBtnFire = document.getElementById('t-btn-fire');

const world = new JetWorld({ mode: '4v4', playerJetId: 'f15c', targetKills: 10 });
const renderer = new JetRenderer(glCanvas);
const hud = new JetHud(hudCanvas);
const audio = new JetAudio();

let aiWatch = false;
let viewMode = 'tps'; // 'hud' | 'tps' | 'overview'
let weaponMode = 'bvr'; // 'bvr' | 'ir' | 'gun'
let throttle = 0.82;
let zoomToggle = false;
let padlockOn = false;
let mouseDownL = false;
let mouseDownR = false;
let pendingFlare = false;
let pendingChaff = false;
let pendingCycleTarget = false;
let accumulator = 0;
let lastMs = performance.now();
let killFeed = [];
let toasts = [];
let prevPad = {};
const keys = new Set();
const mouseStick = { active: false, roll: 0, pitch: 0 };

const touchState = { stickId: null, ox: 0, oy: 0, roll: 0, pitch: 0, firing: false };
if (('ontouchstart' in window) || navigator.maxTouchPoints > 0) touchLayer?.classList.add('on');

function addToast(text, color = '#52ff88', dur = 2.6) {
  toasts.unshift({ text, color, timer: dur });
  if (toasts.length > 3) toasts.pop();
}

function syncUi() {
  for (const b of jetBtns) b.classList.toggle('active', b.dataset.jet === world.playerJetId);
  if (btnMode) btnMode.textContent = world.mode === '1v1' ? '1v1 決闘' : '4v4 制空戦';
  if (btnAiWatch) {
    btnAiWatch.textContent = aiWatch ? 'AI観戦: ON' : 'AI観戦: OFF';
    btnAiWatch.classList.toggle('active', aiWatch);
  }
  if (btnView) {
    btnView.textContent = viewMode === 'hud' ? '視点: HUD (V)' : (viewMode === 'tps' ? '視点: TPS (V)' : '視点: 俯瞰 (V)');
  }
}

function cycleWeapon() {
  const order = ['bvr', 'ir', 'gun'];
  weaponMode = order[(order.indexOf(weaponMode) + 1) % order.length];
  addToast(`武装切替: ${weaponMode.toUpperCase()}`, '#ffe082', 1.8);
}

function toggleView() {
  if (aiWatch) viewMode = viewMode === 'overview' ? 'tps' : (viewMode === 'tps' ? 'hud' : 'overview');
  else viewMode = viewMode === 'tps' ? 'hud' : 'tps';
  syncUi();
}

function restartMatch(opts = {}) {
  world.resetMatch({ mode: opts.mode || world.mode, playerJetId: opts.playerJetId || world.playerJetId });
  throttle = 0.82;
  weaponMode = 'bvr';
  if (touchThrottleSlider) touchThrottleSlider.value = '0.82';
  killFeed = [];
  resultOverlay?.classList.add('hidden');
  syncUi();
  addToast(`${world.mode.toUpperCase()} 出撃 — ${JET_TYPES[world.playerJetId].name}`, '#7dffb2', 2.8);
}

for (const b of jetBtns) b.addEventListener('click', () => restartMatch({ playerJetId: b.dataset.jet }));
btnMode?.addEventListener('click', () => restartMatch({ mode: world.mode === '4v4' ? '1v1' : '4v4' }));
btnAiWatch?.addEventListener('click', () => {
  aiWatch = !aiWatch;
  viewMode = aiWatch ? 'overview' : 'tps';
  syncUi();
});
btnView?.addEventListener('click', toggleView);
btnHelp?.addEventListener('click', () => helpOverlay?.classList.remove('hidden'));
btnHelpClose?.addEventListener('click', () => helpOverlay?.classList.add('hidden'));
helpOverlay?.addEventListener('click', (e) => { if (e.target === helpOverlay) helpOverlay.classList.add('hidden'); });
btnRestart?.addEventListener('click', () => restartMatch());
btnResRematch?.addEventListener('click', () => restartMatch());

const unlockAudio = async () => {
  const ok = await audio.unlock();
  if (ok) audioBanner?.classList.add('hidden');
};
audioBanner?.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', () => { if (!audio.unlocked) unlockAudio(); }, { once: true });

glCanvas.addEventListener('click', () => {
  if (!aiWatch && !('ontouchstart' in window) && document.pointerLockElement !== glCanvas) {
    glCanvas.requestPointerLock?.();
  }
});
document.addEventListener('pointerlockchange', () => {
  mouseStick.active = document.pointerLockElement === glCanvas;
  if (!mouseStick.active) { mouseStick.roll = 0; mouseStick.pitch = 0; }
});
window.addEventListener('mousemove', (e) => {
  if (!mouseStick.active || aiWatch) return;
  const sens = (zoomToggle || mouseDownR) ? 0.0020 : 0.0034;
  mouseStick.roll = Math.max(-1, Math.min(1, mouseStick.roll + e.movementX * sens));
  mouseStick.pitch = Math.max(-1, Math.min(1, mouseStick.pitch + e.movementY * sens));
});
glCanvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) mouseDownL = true;
  if (e.button === 2) mouseDownR = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDownL = false;
  if (e.button === 2) mouseDownR = false;
});
window.addEventListener('contextmenu', (e) => { if (e.target === glCanvas) e.preventDefault(); });
window.addEventListener('wheel', (e) => {
  if (aiWatch) return;
  throttle = Math.max(0.20, Math.min(1.0, throttle - Math.sign(e.deltaY) * 0.06));
  if (touchThrottleSlider) touchThrottleSlider.value = throttle.toFixed(2);
}, { passive: true });

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Tab') { e.preventDefault(); cycleWeapon(); }
  else if (e.code === 'Digit1') { weaponMode = 'bvr'; addToast('BVR レーダーミサイル', '#70d0ff', 1.6); }
  else if (e.code === 'Digit2') { weaponMode = 'ir'; addToast('IR 赤外線ミサイル', '#ffe066', 1.6); }
  else if (e.code === 'Digit3') { weaponMode = 'gun'; addToast('20/30mm 機関砲', '#52ff88', 1.6); }
  else if (e.code === 'KeyR') pendingCycleTarget = true;
  else if (e.code === 'KeyF') pendingFlare = true;
  else if (e.code === 'KeyC') pendingChaff = true;
  else if (e.code === 'KeyX') { pendingFlare = true; pendingChaff = true; }
  else if (e.code === 'KeyZ') { zoomToggle = !zoomToggle; addToast(zoomToggle ? 'ズーム: ON' : 'ズーム: OFF', '#9cefd0', 1.4); }
  else if (e.code === 'KeyL') { padlockOn = !padlockOn; addToast(padlockOn ? 'パッドロック: ON（目標追尾視界）' : 'パッドロック: OFF', '#ffe082', 1.8); }
  else if (e.code === 'KeyV') toggleView();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// Touch controls
if (touchStickZone && touchStickKnob) {
  touchStickZone.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    if (!t || touchState.stickId !== null) return;
    const rect = touchStickZone.getBoundingClientRect();
    touchState.stickId = t.identifier;
    touchState.ox = rect.left + rect.width * 0.5;
    touchState.oy = rect.top + rect.height * 0.5;
  }, { passive: true });
  touchStickZone.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchState.stickId) continue;
      const dx = t.clientX - touchState.ox;
      const dy = t.clientY - touchState.oy;
      const maxR = 44;
      const d = Math.hypot(dx, dy);
      const s = d > maxR ? maxR / d : 1;
      touchState.roll = (dx * s) / maxR;
      touchState.pitch = (dy * s) / maxR;
      touchStickKnob.style.transform = `translate(${dx * s}px, ${dy * s}px)`;
    }
  }, { passive: true });
  const endStick = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchState.stickId) continue;
      touchState.stickId = null;
      touchState.roll = 0; touchState.pitch = 0;
      touchStickKnob.style.transform = 'translate(0px, 0px)';
    }
  };
  touchStickZone.addEventListener('touchend', endStick, { passive: true });
  touchStickZone.addEventListener('touchcancel', endStick, { passive: true });
}
touchThrottleSlider?.addEventListener('input', () => { throttle = parseFloat(touchThrottleSlider.value) || 0.8; });
tBtnWpn?.addEventListener('touchstart', (e) => { e.preventDefault(); cycleWeapon(); });
tBtnLock?.addEventListener('touchstart', (e) => { e.preventDefault(); pendingCycleTarget = true; });
tBtnFlare?.addEventListener('touchstart', (e) => { e.preventDefault(); pendingFlare = true; });
tBtnChaff?.addEventListener('touchstart', (e) => { e.preventDefault(); pendingChaff = true; });
tBtnView?.addEventListener('touchstart', (e) => { e.preventDefault(); toggleView(); });
tBtnFire?.addEventListener('touchstart', (e) => { e.preventDefault(); touchState.firing = true; });
tBtnFire?.addEventListener('touchend', () => { touchState.firing = false; });

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => { renderer.resize(w, h); hud.resize(w, h); },
});

function handleEvents(events, focusId) {
  for (const ev of events) {
    if (ev.type === 'missileLaunch') {
      if (ev.ownerId === focusId || ev.targetId === focusId) audio.playMissileLaunch();
    } else if (ev.type === 'gunFire' && ev.aircraftId === focusId) {
      audio.playGun();
    } else if (ev.type === 'countermeasure' && ev.aircraftId === focusId) {
      audio.playCountermeasure();
    } else if (ev.type === 'missileSpoofed' && ev.targetId === focusId) {
      addToast(ev.kind === 'flare' ? 'FLARE 欺瞞成功！' : (ev.kind === 'chaff' ? 'CHAFF ノッチ欺瞞成功！' : '山岳マスクでロック解除！'), '#7dffb2', 2.4);
    } else if (ev.type === 'splash') {
      if (ev.killerId === focusId || ev.victimId === focusId) audio.playSplash();
      killFeed.unshift({
        killerName: ev.killerName,
        killerTeam: ev.killerTeam,
        victimName: ev.victimName,
        victimTeam: ev.victimTeam,
        weaponLabel: ev.weaponLabel,
        timer: 7.5,
      });
      if (killFeed.length > 6) killFeed.pop();
    }
  }
}

syncUi();
addToast('BVR / IR ミサイル・RWR・決定論的チャフ/フレア（V: HUD↔TPS）', '#52ff88', 3.6);

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;

  let pitch = 0; let roll = 0; let yaw = 0; let airbrake = false; let fire = false;
  let zoom = Boolean(zoomToggle || mouseDownR);
  if (!aiWatch) {
    if (mouseStick.active) {
      roll = mouseStick.roll;
      pitch = mouseStick.pitch;
      // Gentle spring-centering on virtual flight stick
      mouseStick.roll *= Math.exp(-1.4 * dt);
      mouseStick.pitch *= Math.exp(-1.4 * dt);
    }
    if (keys.has('KeyS') || keys.has('ArrowDown')) pitch += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) pitch -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) roll += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) roll -= 1;
    if (keys.has('KeyQ')) yaw += 1;
    if (keys.has('KeyE')) yaw -= 1;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) throttle = Math.min(1.0, throttle + dt * 0.65);
    if (keys.has('ControlLeft') || keys.has('ControlRight')) throttle = Math.max(0.20, throttle - dt * 0.65);
    if (keys.has('KeyB')) airbrake = true;
    fire = Boolean(mouseDownL || touchState.firing || keys.has('Space'));

    if (Math.abs(touchState.roll) > 0.05 || Math.abs(touchState.pitch) > 0.05) {
      roll = touchState.roll;
      pitch = touchState.pitch;
    }

    const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
    const edge = (k, cur) => { const f = cur && !prevPad[k]; prevPad[k] = cur; return f; };
    if (pad) {
      const dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
      if (Math.abs(dead(pad.axes[0])) > 0) roll = dead(pad.axes[0]);
      if (Math.abs(dead(pad.axes[1])) > 0) pitch = dead(pad.axes[1]);
      if ((pad.buttons[6]?.value || 0) > 0.2) zoom = true;
      if ((pad.buttons[7]?.value || 0) > 0.25) fire = true;
      if (edge('x', Boolean(pad.buttons[2]?.pressed))) cycleWeapon();
      if (edge('b', Boolean(pad.buttons[1]?.pressed))) pendingFlare = true;
      if (edge('y', Boolean(pad.buttons[3]?.pressed))) pendingChaff = true;
      if (edge('lb', Boolean(pad.buttons[4]?.pressed)) || edge('rb', Boolean(pad.buttons[5]?.pressed))) pendingCycleTarget = true;
      if (edge('back', Boolean(pad.buttons[8]?.pressed)) || edge('r3', Boolean(pad.buttons[11]?.pressed))) toggleView();
    }
  }

  accumulator = Math.min(accumulator + dt, JET_SIM_DT * 8);
  while (accumulator >= JET_SIM_DT) {
    const inputs = {};
    for (const ac of world.aircraft) {
      if (ac.isHuman && !aiWatch) {
        inputs[ac.id] = {
          pitch, roll, yaw, throttle, airbrake, fire, weaponMode, zoom,
          deployFlare: pendingFlare,
          deployChaff: pendingChaff,
          cycleTarget: pendingCycleTarget,
        };
        pendingFlare = false;
        pendingChaff = false;
        pendingCycleTarget = false;
      } else {
        inputs[ac.id] = computeJetAiInput(ac.id, world, JET_SIM_DT);
      }
    }
    world.step(inputs, JET_SIM_DT);
    accumulator -= JET_SIM_DT;
  }

  const snap = world.getSnapshot();
  const focus = aiWatch
    ? (snap.aircraft.find((a) => a.alive) || snap.aircraft[0])
    : (snap.aircraft.find((a) => a.isHuman) || snap.aircraft[0]);

  handleEvents(snap.events, focus?.id);
  audio.updateContinuous(focus, dt);

  for (let i = killFeed.length - 1; i >= 0; i--) {
    killFeed[i].timer -= dt;
    if (killFeed[i].timer <= 0) killFeed.splice(i, 1);
  }
  for (let i = toasts.length - 1; i >= 0; i--) {
    toasts[i].timer -= dt;
    if (toasts[i].timer <= 0) toasts.splice(i, 1);
  }

  const rendered = renderer.render(snap, { focusAircraft: focus, viewMode, zoom, padlock: padlockOn }, dt);
  hud.draw({ snap, rendered, focus, viewMode, aiWatch, mouseStick, killFeed, toasts });

  if (snap.ended && resultOverlay?.classList.contains('hidden')) {
    if (resultTitle) resultTitle.textContent = snap.winnerTeam === 'blue' ? 'VICTORY（青軍 勝利）' : 'DEFEAT（赤軍 勝利）';
    if (resultSub) resultSub.textContent = `${snap.endReason} ｜ 青 ${snap.teamKills.blue} - ${snap.teamKills.red} 赤`;
    if (resultTbody) {
      resultTbody.innerHTML = '';
      for (const a of snap.aircraft) {
        const tr = document.createElement('tr');
        [a.team === 'blue' ? '青' : '赤', a.name, `${a.kills}`, `${a.deaths}`, `${a.flaresDropped}/${a.chaffDropped}`].forEach((val) => {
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

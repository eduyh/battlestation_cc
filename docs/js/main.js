import { AIRCRAFT_TYPE_LIST, getAircraftDropdownLabel } from '../shared/aircraftTypes.js';
import { normalizeGameMode } from '../shared/gameModes.js';
import { normalizeStartMode } from '../shared/terrainMath.js';
import { FlightAudio } from './audio.js';
import { FlightHud } from './hud.js';
import { LocalSimTransport } from './localSimTransport.js';
import { FlightRenderer } from './renderer.js';
import { TouchControls, isTouchDevice } from './touchControls.js';

const AIRCRAFT_LIST = AIRCRAFT_TYPE_LIST.map((spec) => [spec.id, getAircraftDropdownLabel(spec)]);

const params = new URLSearchParams(window.location.search);
const splitParam = params.get('split');
const isSpectatorSingle = !splitParam && params.get('spectate') === '1';
const parsedPlayer = Number.parseInt(params.get('player') || '1', 10);
const defaultPlayerId = Number.isInteger(parsedPlayer) && parsedPlayer >= 1 ? parsedPlayer : 1;
const pilotName = params.get('name') || '';
const isRemoteHost = location.hostname !== 'localhost' && location.hostname !== '127.0.0.1';
const isOfflineMode =
  params.get('offline') === '1' ||
  location.hostname.endsWith('.github.io') ||
  location.protocol === 'file:';

const OFFLINE_RULE_PRESETS = {
  mobile: { allowAssist: true, allowLeadMarker: true, enableStickyAim: true, enableBulletMagnetism: true, enableGloc: false, allowSimpleHud: true, allowRadar: true, damageMode: 'smoke', enablePartDamage: false, downedMode: 'parachute', enableLargeHitbox: true, enableLowHp: true, enableInfiniteAmmo: true, matchTimeSec: 600, gameMode: 'dogfight' },
  casual: { allowAssist: true, allowLeadMarker: true, enableStickyAim: true, enableBulletMagnetism: true, enableGloc: false, allowSimpleHud: true, allowRadar: true, damageMode: 'uniform', enablePartDamage: false, downedMode: 'rtb', enableLargeHitbox: true, enableLowHp: true, enableInfiniteAmmo: true, matchTimeSec: 600, gameMode: 'dogfight' },
  standard: { allowAssist: true, allowLeadMarker: true, enableStickyAim: false, enableBulletMagnetism: false, enableGloc: true, allowSimpleHud: true, allowRadar: true, damageMode: 'part', enablePartDamage: true, downedMode: 'rtb', enableLargeHitbox: true, enableLowHp: true, enableInfiniteAmmo: false, matchTimeSec: 600, gameMode: 'dogfight' },
  sim: { allowAssist: false, allowLeadMarker: false, enableStickyAim: false, enableBulletMagnetism: false, enableGloc: true, allowSimpleHud: false, allowRadar: false, damageMode: 'part', enablePartDamage: true, downedMode: 'parachute', enableLargeHitbox: false, enableLowHp: true, enableInfiniteAmmo: false, matchTimeSec: 600, gameMode: 'dogfight' },
};

/**
 * Parse ?split=... into an array of up to 4 pane configs.
 * Supported tokens: '1'..'8' (player slot), 'spec' (auto spectator), 's3' (spectator watching slot 3).
 * Special shorthand: ?split=2 => 2-way side-by-side [1, 2].
 */
function parsePanes() {
  if (!splitParam) {
    return [{
      index: 0,
      role: isSpectatorSingle ? 'spectator' : 'player',
      slotId: isSpectatorSingle ? defaultPlayerId : defaultPlayerId,
      explicitTarget: isSpectatorSingle ? false : true,
      viewMode: 'cockpit', // default cockpit view per user preference
      simpleHud: true,
      lockedTargetId: null,
      hitMarkerTimer: 0,
      paneLabel: isSpectatorSingle ? 'CAM' : `P${defaultPlayerId}`,
      viewport: { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight },
      prevBg: {},
    }];
  }

  let tokens = splitParam.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 1 && tokens[0] === '2') {
    tokens = ['1', '2'];
  } else if (tokens.length === 1 && tokens[0] === '4') {
    tokens = ['1', '2', '3', '4'];
  }
  tokens = tokens.slice(0, 4);
  if (tokens.length === 0) tokens = ['1', '2'];

  let specCounter = 0;
  return tokens.map((tok, index) => {
    if (tok === 'spec' || tok === 'cam') {
      specCounter++;
      return {
        index,
        role: 'spectator',
        slotId: index + 1,
        explicitTarget: false,
        viewMode: 'cockpit',
        simpleHud: true,
        lockedTargetId: null,
        hitMarkerTimer: 0,
        paneLabel: `CAM #${specCounter}`,
        viewport: { x: 0, y: 0, w: 640, h: 360 },
        prevBg: {},
      };
    }
    if (/^s\d+$/.test(tok)) {
      const sid = Math.max(1, Number.parseInt(tok.slice(1), 10));
      specCounter++;
      return {
        index,
        role: 'spectator',
        slotId: sid,
        explicitTarget: true,
        viewMode: 'cockpit',
        simpleHud: true,
        lockedTargetId: null,
        hitMarkerTimer: 0,
        paneLabel: `CAM #${specCounter}`,
        viewport: { x: 0, y: 0, w: 640, h: 360 },
        prevBg: {},
      };
    }
    const sid = Math.max(1, Number.parseInt(tok, 10) || (index + 1));
    return {
      index,
      role: 'player',
      slotId: sid,
      explicitTarget: true,
      viewMode: 'cockpit',
      simpleHud: true,
      lockedTargetId: null,
      hitMarkerTimer: 0,
      paneLabel: `P${sid}`,
      viewport: { x: 0, y: 0, w: 640, h: 360 },
      prevBg: {},
    };
  });
}

const panes = parsePanes();
const isSplit = panes.length > 1;
const playerPanes = panes.filter((p) => p.role === 'player');
const spectatorPanes = panes.filter((p) => p.role === 'spectator');
const primaryPlayerPane = playerPanes[0] || panes[0];

if (isSplit) {
  document.title = `BATTLE STATION : WING - Split (${panes.map((p) => p.paneLabel).join(' | ')})`;
} else if (isSpectatorSingle) {
  document.title = 'BATTLE STATION : WING - Spectator Camera';
} else {
  document.title = `BATTLE STATION : WING - Slot #${primaryPlayerPane.slotId}${pilotName ? ` (${pilotName})` : ''}`;
}

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const paneControlsLayer = document.getElementById('pane-controls-layer');
const miniToolbar = document.getElementById('mini-toolbar');
const btnFullscreen = document.getElementById('btn-fullscreen');
const btnTouchPad = document.getElementById('btn-touch-pad');
const btnView = document.getElementById('btn-view');
const btnSimpleHud = document.getElementById('btn-simple-hud');
const btnDemo = document.getElementById('btn-demo');
const btnStartMode = document.getElementById('btn-start-mode');
const btnNextCam = document.getElementById('btn-next-cam');
const aircraftSelect = document.getElementById('aircraft-select');
const btnRespawn = document.getElementById('btn-respawn');
const audioPanSelect = document.getElementById('audio-pan');
const audioDeviceSelect = document.getElementById('audio-device');
const audioBanner = document.getElementById('audio-banner');
const resultOverlay = document.getElementById('result-overlay');
const resultWinnerEl = document.getElementById('result-winner');
const resultSubtitleEl = document.getElementById('result-subtitle');
const resultTbodyEl = document.getElementById('result-tbody');
const resultTheadRowEl = document.getElementById('result-thead-row');
const btnRematch = document.getElementById('btn-rematch');
const btnBackLobby = document.getElementById('btn-back-lobby');
const pauseMenuOverlay = document.getElementById('pause-menu-overlay');
const pauseMenuTitleEl = document.getElementById('pause-menu-title');
const btnMenuExit = document.getElementById('btn-menu-exit');
const btnMenuRespawn = document.getElementById('btn-menu-respawn');
const btnMenuCancel = document.getElementById('btn-menu-cancel');
const pauseMenuBtns = [btnMenuExit, btnMenuRespawn, btnMenuCancel];
let pauseMenuOpen = false;
let pauseMenuSlotId = primaryPlayerPane.slotId;
let pauseMenuIdx = 1; // 0: exit, 1: respawn, 2: cancel
let pauseMenuBlockFlightUntilRelease = false;
let exitingGame = false;
let lastRenderedResultSig = '';

function updatePauseMenuSelection() {
  pauseMenuBtns.forEach((btn, idx) => {
    btn?.classList.toggle('selected', idx === pauseMenuIdx);
  });
}

function openPauseMenu(slotId = primaryPlayerPane.slotId) {
  if (!pauseMenuOverlay) return;
  pauseMenuOpen = true;
  pauseMenuSlotId = slotId || primaryPlayerPane.slotId;
  pauseMenuIdx = 1;
  if (pauseMenuTitleEl) {
    pauseMenuTitleEl.textContent = isSplit ? `MENU (P${pauseMenuSlotId})` : 'MENU';
  }
  updatePauseMenuSelection();
  pauseMenuOverlay.classList.remove('hidden');
}

function closePauseMenu() {
  pauseMenuOpen = false;
  pauseMenuBlockFlightUntilRelease = true;
  pauseMenuOverlay?.classList.add('hidden');
}

function togglePauseMenu(slotId = primaryPlayerPane.slotId) {
  if (pauseMenuOpen) closePauseMenu();
  else openPauseMenu(slotId);
}

function movePauseMenu(delta) {
  pauseMenuIdx = (pauseMenuIdx + delta + pauseMenuBtns.length) % pauseMenuBtns.length;
  updatePauseMenuSelection();
}

function confirmPauseMenu() {
  if (!pauseMenuOpen) return;
  if (pauseMenuIdx === 0) {
    exitingGame = true;
    closePauseMenu();
    try { ws?.close(); } catch { /* ignore */ }
    try { window.close(); } catch { /* ignore */ }
    location.href = './index.html';
  } else if (pauseMenuIdx === 1) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'respawn', playerId: pauseMenuSlotId }));
    }
    closePauseMenu();
  } else {
    closePauseMenu();
  }
}

btnMenuExit?.addEventListener('click', () => { pauseMenuIdx = 0; confirmPauseMenu(); });
btnMenuRespawn?.addEventListener('click', () => { pauseMenuIdx = 1; confirmPauseMenu(); });
btnMenuCancel?.addEventListener('click', () => { pauseMenuIdx = 2; confirmPauseMenu(); });
pauseMenuOverlay?.addEventListener('click', (e) => {
  if (e.target === pauseMenuOverlay) closePauseMenu();
});
let modeToast = null;
const FINISH_HOLD_SEC = 1.8;
let wasMatchEnded = false;
let finishHoldElapsed = 0;
let wasKicked = false;

if (btnRematch) {
  btnRematch.addEventListener('click', () => {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'rematch' }));
    }
    if (resultOverlay) resultOverlay.classList.add('hidden');
    lastRenderedResultSig = '';
    wasMatchEnded = false;
    finishHoldElapsed = 0;
    const baseScale = panes.length >= 3 ? 0.55 : 1.0;
    for (const a of audioList) a.setEngineScale(baseScale);
  });
}
if (btnBackLobby) {
  btnBackLobby.addEventListener('click', () => {
    location.href = './index.html';
  });
}

function renderMatchResultOverlay(match) {
  if (!resultOverlay) return;
  if (!match?.ended || !match?.result) {
    resultOverlay.classList.add('hidden');
    lastRenderedResultSig = '';
    return;
  }
  const r = match.result;
  const sig = JSON.stringify([r.modeId, r.winner, r.endReason, r.elapsedSec, r.mvpId, r.players]);
  resultOverlay.classList.remove('hidden');
  if (sig === lastRenderedResultSig) return;
  lastRenderedResultSig = sig;

  const isCoopMode = r.winnerType === 'coop';
  const isTeamMode = r.winnerType === 'team';
  if (isCoopMode) {
    if (r.winner === 'win') {
      resultWinnerEl.textContent = 'MISSION CLEAR! — B-29 編隊撃滅！';
      resultWinnerEl.className = 'result-title blue';
    } else {
      resultWinnerEl.textContent = 'MISSION FAILED — 時間切れ';
      resultWinnerEl.className = 'result-title red';
    }
  } else if (!isTeamMode) {
    resultWinnerEl.textContent = r.winner === 'DRAW' ? 'DRAW / 引き分け' : `WINNER: ${r.winner}`;
    resultWinnerEl.className = 'result-title draw';
  } else if (r.winner === 'blue') {
    resultWinnerEl.textContent = 'BLUE TEAM WIN!';
    resultWinnerEl.className = 'result-title blue';
  } else if (r.winner === 'red') {
    resultWinnerEl.textContent = 'RED TEAM WIN!';
    resultWinnerEl.className = 'result-title red';
  } else {
    resultWinnerEl.textContent = 'DRAW / 引き分け';
    resultWinnerEl.className = 'result-title draw';
  }
  const reasonMap = {
    kill_limit: '目標撃墜数到達',
    time: 'タイムアップ',
    balloons_cleared: '全風船撃破',
    boss_defeated: 'B-29 撃墜成功',
    landing_complete: '全レグ着陸完了',
  };
  const reasonLabel = reasonMap[r.endReason] || '試合終了';
  const mm = Math.floor((r.elapsedSec || 0) / 60);
  const ss = String((r.elapsedSec || 0) % 60).padStart(2, '0');
  const modePrefix = r.modeName ? `${r.modeName}  |  ` : '';
  const scoreMid = isTeamMode ? `BLUE ${r.teams?.blue ?? 0} - ${r.teams?.red ?? 0} RED  |  ` : '';
  resultSubtitleEl.textContent = `${modePrefix}${reasonLabel}  |  ${scoreMid}試合時間 ${mm}:${ss}`;

  const isScrambleBalloon = r.modeId === 'balloon' || r.modeId === 'balloon_low';
  const isKingHunt = r.modeId === 'king_hunt';
  const isBossB29 = r.modeId === 'boss_b29';
  const isDeathmatch = r.modeId === 'deathmatch';
  const isCustomMode = r.modeId && r.modeId !== 'dogfight';
  if (resultTheadRowEl) {
    resultTheadRowEl.innerHTML = isScrambleBalloon
      ? '<th>順位</th><th>パイロット</th><th>チーム</th><th>機種</th><th>割った数</th>'
      : isKingHunt
        ? '<th>順位</th><th>パイロット</th><th>機種</th><th>ACE時間</th><th>撃墜</th><th>被撃墜</th>'
        : isBossB29
          ? '<th>順位</th><th>パイロット</th><th>機種</th><th>与ダメージ</th><th>命中率</th><th>被撃墜</th>'
          : isDeathmatch
            ? '<th>順位</th><th>パイロット</th><th>機種</th><th>K</th><th>D</th><th>命中率</th><th>与ダメ</th><th>スコア</th>'
            : isCustomMode
              ? '<th>順位</th><th>パイロット</th><th>チーム</th><th>機種</th><th>成績</th><th>スコア</th>'
              : '<th>順位</th><th>パイロット</th><th>チーム</th><th>機種</th><th>K</th><th>D</th><th>命中率</th><th>与ダメ</th><th>スコア</th>';
  }

  resultTbodyEl.innerHTML = '';
  r.players.forEach((p, idx) => {
    const tr = document.createElement('tr');
    if (p.id === r.mvpId) tr.className = 'mvp-row';
    const isMvp = p.id === r.mvpId;
    const teamColor = p.team === 'blue' ? 'var(--p1)' : 'var(--p2)';
    const cells = isScrambleBalloon
      ? [
          String(idx + 1),
          `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}`,
          p.team.toUpperCase(),
          (p.aircraftType || '').toUpperCase(),
          p.modeStatText || `${p.popped ?? 0}個`,
        ]
      : isKingHunt
        ? [
            String(idx + 1),
            `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}`,
            (p.aircraftType || '').toUpperCase(),
            `${(p.kingTime ?? 0).toFixed(1)}s`,
            String(p.kills),
            String(p.deaths),
          ]
        : isBossB29
          ? [
              String(idx + 1),
              `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}${p.isFinisher ? ' ★撃墜' : ''}`,
              (p.aircraftType || '').toUpperCase(),
              String(p.bossDamage ?? 0),
              `${p.accuracy.toFixed(1)}% (${p.shotsHit}/${p.shotsFired})`,
              String(p.deaths),
            ]
          : isDeathmatch
            ? [
                String(idx + 1),
                `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}`,
                (p.aircraftType || '').toUpperCase(),
                String(p.kills),
                String(p.deaths),
                `${p.accuracy.toFixed(1)}% (${p.shotsHit}/${p.shotsFired})`,
                String(p.damageDealt),
                String(p.score),
              ]
            : isCustomMode
              ? [
                  String(idx + 1),
                  `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}`,
                  p.team.toUpperCase(),
                  (p.aircraftType || '').toUpperCase(),
                  p.modeStatText || '-',
                  String(p.score),
                ]
              : [
                  String(idx + 1),
                  `${p.name}${p.controller === 'ai' ? ' [AI]' : ''}`,
                  p.team.toUpperCase(),
                  (p.aircraftType || '').toUpperCase(),
                  String(p.kills),
                  String(p.deaths),
                  `${p.accuracy.toFixed(1)}% (${p.shotsHit}/${p.shotsFired})`,
                  String(p.damageDealt),
                  String(p.score),
                ];
    const scoreColIdx = isScrambleBalloon ? 4 : (isKingHunt || isBossB29) ? 3 : isDeathmatch ? 7 : isCustomMode ? 5 : 8;
    cells.forEach((text, cIdx) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (cIdx === 1 && isMvp) {
        const badge = document.createElement('span');
        badge.className = 'mvp-badge';
        badge.textContent = 'MVP';
        td.appendChild(badge);
      }
      if (!isKingHunt && !isBossB29 && !isDeathmatch && cIdx === 2) td.style.color = teamColor;
      if (cIdx === scoreColIdx) td.style.fontWeight = '700';
      tr.appendChild(td);
    });
    resultTbodyEl.appendChild(tr);
  });
}

const renderer = new FlightRenderer(glCanvas, primaryPlayerPane.slotId);
const hud = new FlightHud(hudCanvas);
const touchControls = new TouchControls(
  document.getElementById('touch-controls-layer'),
  document.getElementById('rotate-overlay'),
  document.getElementById('btn-dismiss-rotate')
);
let touchEnabled = !isSplit && !isSpectatorSingle && (params.get('touch') === '1' || (params.get('touch') !== '0' && isTouchDevice()));
if (touchEnabled) {
  primaryPlayerPane.simpleHud = true;
  renderer.setMaxPixelRatio(1.0);
  renderer.setMobileQuality(true);
}
touchControls.setEnabled(touchEnabled);
touchControls.setMenuCallback(() => togglePauseMenu(primaryPlayerPane.slotId));
if (btnTouchPad) {
  btnTouchPad.style.display = isSplit || isSpectatorSingle ? 'none' : 'inline-block';
  btnTouchPad.textContent = touchEnabled ? 'Touch: ON' : 'Touch';
  btnTouchPad.addEventListener('click', () => {
    touchEnabled = !touchEnabled;
    touchControls.setEnabled(touchEnabled);
touchControls.setMenuCallback(() => togglePauseMenu(primaryPlayerPane.slotId));
    renderer.setMaxPixelRatio(touchEnabled ? 1.0 : 2);
    renderer.setMobileQuality(touchEnabled);
    if (touchEnabled && serverRules.allowSimpleHud !== false) {
      primaryPlayerPane.simpleHud = true;
    }
    btnTouchPad.textContent = touchEnabled ? 'Touch: ON' : 'Touch';
    updateToolbarLabels();
  });
}

function getVisibleViewport() {
  const vv = window.visualViewport;
  return {
    w: Math.max(1, Math.floor(vv?.width || window.innerWidth)),
    h: Math.max(1, Math.floor(vv?.height || window.innerHeight)),
    offsetTop: Math.floor(vv?.offsetTop || 0),
    offsetLeft: Math.floor(vv?.offsetLeft || 0),
  };
}

// Audio routing: always centered stereo ('both') across single-screen and split-screen modes
const audioList = [];
if (panes.length === 2) {
  const a0 = new FlightAudio(panes[0].slotId);
  const a1 = new FlightAudio(panes[1].slotId);
  a0.setPanMode('both');
  a1.setPanMode('both');
  a0.setEngineScale(0.75);
  a1.setEngineScale(0.75);
  audioList.push(a0, a1);
  audioPanSelect.value = 'both';
} else if (panes.length >= 3) {
  const a0 = new FlightAudio(primaryPlayerPane.slotId);
  a0.setPanMode('both');
  a0.setEngineScale(0.55);
  audioList.push(a0);
  audioPanSelect.value = 'both';
} else {
  const a0 = new FlightAudio(primaryPlayerPane.slotId);
  audioPanSelect.value = 'both';
  a0.setPanMode('both');
  audioList.push(a0);
}

function applyToolbarAudioPan() {
  const nextMode = audioPanSelect.value === 'mute' ? 'mute' : 'both';
  for (const a of audioList) a.setPanMode(nextMode);
}

function computeViewports(w = null, h = null) {
  const vv = getVisibleViewport();
  const W = w || vv.w;
  const H = h || vv.h;
  if (panes.length === 1) {
    panes[0].viewport = { x: 0, y: 0, w: W, h: H };
  } else if (panes.length === 2) {
    // 2-way side-by-side (left | right)
    const leftW = Math.floor(W / 2);
    panes[0].viewport = { x: 0, y: 0, w: leftW, h: H };
    panes[1].viewport = { x: leftW, y: 0, w: W - leftW, h: H };
  } else {
    // 3-4 way 2x2 grid
    const halfW = Math.floor(W / 2);
    const halfH = Math.floor(H / 2);
    const coords = [
      { x: 0, y: 0, w: halfW, h: halfH },
      { x: halfW, y: 0, w: W - halfW, h: halfH },
      { x: 0, y: halfH, w: halfW, h: H - halfH },
      { x: halfW, y: halfH, w: W - halfW, h: H - halfH },
    ];
    for (let i = 0; i < panes.length; i++) {
      panes[i].viewport = coords[i];
    }
  }
  positionPaneBars(W);
}

let aiState = {};
let startMode = 'air';
let serverRules = {
  allowAssist: true,
  allowLeadMarker: true,
  enableStickyAim: false,
  enableGloc: true,
  allowSimpleHud: true,
  allowRadar: true,
  damageMode: 'part',
  enablePartDamage: true,
  downedMode: 'rtb',
  enableLargeHitbox: true,
  enableBulletMagnetism: false,
  enableLowHp: true,
  enableInfiniteAmmo: false,
  enableDebugToolbar: false,
  matchTimeSec: 600,
  gameMode: 'dogfight',
};
let latestSnapshot = null;
let pingMs = -1;
let ws = null;
let lastFrameTime = performance.now();
let lastTargetListSig = '';
let lastCountdownTick = 0;
let spectatorAssigned = false;

const paneBarEls = [];

function createPaneControls() {
  if (!paneControlsLayer) return;
  paneControlsLayer.innerHTML = '';
  paneBarEls.length = 0;
  if (!isSplit) return;

  for (const pane of panes) {
    const bar = document.createElement('div');
    bar.className = 'pane-bar';

    const tag = document.createElement('span');
    tag.className = 'pane-tag';
    tag.textContent = pane.paneLabel;
    bar.appendChild(tag);

    let targetSel = null;
    let typeSel = null;

    if (pane.role === 'spectator') {
      targetSel = document.createElement('select');
      targetSel.title = '観戦対象機体を選択';
      targetSel.addEventListener('change', () => {
        const sid = Number.parseInt(targetSel.value, 10);
        if (Number.isInteger(sid)) {
          pane.slotId = sid;
          pane.explicitTarget = true;
        }
      });
      bar.appendChild(targetSel);
    } else {
      typeSel = document.createElement('select');
      typeSel.title = `${pane.paneLabel} 機種変更`;
      for (const [id, label] of AIRCRAFT_LIST) {
        const o = document.createElement('option');
        o.value = id;
        o.textContent = label;
        typeSel.appendChild(o);
      }
      typeSel.addEventListener('change', () => {
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'setAircraftType', playerId: pane.slotId, aircraftType: typeSel.value }));
        }
      });
      bar.appendChild(typeSel);
    }

    const vBtn = document.createElement('button');
    vBtn.textContent = 'CP';
    vBtn.title = '視点切替 (Cockpit / Chase)';
    vBtn.addEventListener('click', () => {
      pane.viewMode = pane.viewMode === 'cockpit' ? 'chase' : 'cockpit';
      updatePaneBarLabels();
    });
    bar.appendChild(vBtn);

    const sBtn = document.createElement('button');
    sBtn.textContent = 'HUD';
    sBtn.title = 'HUD表示 ON/OFF';
    sBtn.addEventListener('click', () => {
      if (serverRules.allowSimpleHud === false) return;
      pane.simpleHud = !pane.simpleHud;
      updatePaneBarLabels();
    });
    bar.appendChild(sBtn);

    paneControlsLayer.appendChild(bar);
    paneBarEls.push({ pane, bar, targetSel, typeSel, vBtn, sBtn });
  }
  positionPaneBars();
}

function positionPaneBars(totalW = null) {
  const W = totalW || getVisibleViewport().w;
  const debugBarOn = Boolean(serverRules.enableDebugToolbar);
  for (const entry of paneBarEls) {
    const vp = entry.pane.viewport;
    // Top-right corner inside the pane (lower only when the debug mini-toolbar is visible)
    const isTopRight = vp.y === 0 && vp.x + vp.w >= W - 2;
    const topPx = debugBarOn && isTopRight ? 46 : vp.y + 8;
    const rightPx = W - (vp.x + vp.w) + 8;
    entry.bar.style.top = `${topPx}px`;
    entry.bar.style.right = `${rightPx}px`;
  }
}

function updatePaneBarLabels() {
  const simpleAllowed = serverRules.allowSimpleHud !== false;
  for (const entry of paneBarEls) {
    entry.vBtn.textContent = entry.pane.viewMode === 'cockpit' ? 'CP' : 'CH';
    entry.sBtn.textContent = simpleAllowed ? 'HUD' : 'HUD×';
    entry.sBtn.disabled = !simpleAllowed;
    entry.sBtn.style.opacity = !simpleAllowed ? '0.35' : (entry.pane.simpleHud ? '1' : '0.5');
  }
}

function syncPaneSelectors(snapshot) {
  if (!isSplit || !snapshot?.aircraft?.length) return;
  const sig = snapshot.aircraft.map((a) => `${a.id}:${a.name}:${a.team}`).join('|');

  if (!spectatorAssigned && spectatorPanes.length > 0) {
    spectatorAssigned = true;
    const usedIds = new Set(playerPanes.map((p) => p.slotId));
    for (const sp of spectatorPanes) {
      if (sp.explicitTarget) {
        usedIds.add(sp.slotId);
        continue;
      }
      const nextUnused = snapshot.aircraft.find((a) => !usedIds.has(a.id));
      if (nextUnused) {
        sp.slotId = nextUnused.id;
        usedIds.add(nextUnused.id);
      } else {
        sp.slotId = snapshot.aircraft[sp.index % snapshot.aircraft.length].id;
      }
    }
  }

  for (const entry of paneBarEls) {
    if (entry.targetSel && sig !== lastTargetListSig) {
      entry.targetSel.innerHTML = '';
      for (const ac of snapshot.aircraft) {
        const o = document.createElement('option');
        o.value = String(ac.id);
        o.textContent = `#${ac.id} ${ac.name}`;
        if (ac.id === entry.pane.slotId) o.selected = true;
        entry.targetSel.appendChild(o);
      }
    } else if (entry.targetSel && document.activeElement !== entry.targetSel) {
      entry.targetSel.value = String(entry.pane.slotId);
    }
    if (entry.typeSel && document.activeElement !== entry.typeSel) {
      const ac = snapshot.aircraft.find((a) => a.id === entry.pane.slotId);
      if (ac?.aircraftType) entry.typeSel.value = ac.aircraftType;
    }
  }
  lastTargetListSig = sig;
}

if (isSplit) {
  btnView.style.display = 'none';
  btnSimpleHud.style.display = 'none';
  aircraftSelect.style.display = 'none';
  btnRespawn.style.display = 'none';
  btnNextCam.style.display = spectatorPanes.length > 0 ? 'inline-block' : 'none';
} else if (isSpectatorSingle) {
  btnNextCam.style.display = 'inline-block';
  aircraftSelect.style.display = 'none';
  btnRespawn.style.display = 'none';
}

function updateToolbarLabels() {
  if (miniToolbar) {
    miniToolbar.style.display = serverRules.enableDebugToolbar ? 'flex' : 'none';
  }
  const simpleAllowed = serverRules.allowSimpleHud !== false;
  btnView.textContent = primaryPlayerPane.viewMode === 'cockpit' ? 'Cockpit' : 'Chase';
  btnSimpleHud.textContent = simpleAllowed ? `HUD: ${primaryPlayerPane.simpleHud ? 'ON' : 'OFF'}` : 'HUD: 禁止';
  btnSimpleHud.disabled = !simpleAllowed;
  btnSimpleHud.style.opacity = simpleAllowed ? '1' : '0.5';
  const vals = Object.values(aiState);
  const demoOn = vals.length > 0 && vals.every(Boolean);
  btnDemo.textContent = `Demo AI: ${demoOn ? 'ON' : 'OFF'}`;
  btnStartMode.textContent = `Start: ${startMode === 'runway_grid' ? 'GRID' : (startMode === 'runway' ? 'RWY' : 'AIR')}`;
  updatePaneBarLabels();
  positionPaneBars();
}

createPaneControls();
computeViewports();
updateToolbarLabels();

function togglePaneView(pane) {
  pane.viewMode = pane.viewMode === 'cockpit' ? 'chase' : 'cockpit';
  if (!isSplit) renderer.setViewMode(pane.viewMode);
  updateToolbarLabels();
}

function togglePaneSimpleHud(pane) {
  if (serverRules.allowSimpleHud === false) return;
  pane.simpleHud = !pane.simpleHud;
  updateToolbarLabels();
}

function cyclePaneTarget(pane) {
  const list = latestSnapshot?.aircraft;
  if (!pane || !list?.length) return;
  const self = list.find((a) => a.id === pane.slotId);
  if (!self) return;
  const selfTeam = self.team || self.colorScheme || 'blue';
  const isFfa = latestSnapshot?.mode?.id === 'king_hunt' || latestSnapshot?.mode?.id === 'deathmatch';
  const enemies = list
    .filter((ac) => ac.alive && ac.id !== self.id && (isFfa || (ac.team || ac.colorScheme) !== selfTeam))
    .sort((a, b) => a.id - b.id);
  if (enemies.length === 0) {
    pane.lockedTargetId = null;
    return;
  }
  let curIdx = enemies.findIndex((e) => e.id === pane.lockedTargetId);
  if (curIdx === -1) {
    let bestDistSq = Infinity;
    enemies.forEach((e, idx) => {
      const dx = e.pos[0] - self.pos[0];
      const dy = e.pos[1] - self.pos[1];
      const dz = e.pos[2] - self.pos[2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        curIdx = idx;
      }
    });
  }
  pane.lockedTargetId = enemies[(curIdx + 1) % enemies.length].id;
}

function cycleSpectatorTarget(pane = spectatorPanes[0] || primaryPlayerPane) {
  if (!latestSnapshot?.aircraft?.length || !pane) return;
  const list = latestSnapshot.aircraft;
  const idx = list.findIndex((a) => a.id === pane.slotId);
  const next = list[(idx + 1) % list.length];
  if (next) {
    pane.slotId = next.id;
    pane.explicitTarget = true;
    if (!isSplit) renderer.setTargetPlayerId(next.id);
  }
}

btnView.addEventListener('click', () => togglePaneView(primaryPlayerPane));
btnSimpleHud.addEventListener('click', () => togglePaneSimpleHud(primaryPlayerPane));
btnNextCam.addEventListener('click', () => cycleSpectatorTarget(spectatorPanes[0] || primaryPlayerPane));
btnDemo.addEventListener('click', () => {
  if (ws && ws.readyState === 1) {
    const vals = Object.values(aiState);
    const demoOn = vals.length > 0 && vals.every(Boolean);
    ws.send(JSON.stringify({ type: 'setDemo', enabled: !demoOn }));
  }
});
btnStartMode.addEventListener('click', () => {
  if (ws && ws.readyState === 1) {
    const next = startMode === 'air' ? 'runway' : (startMode === 'runway' ? 'runway_grid' : 'air');
    ws.send(JSON.stringify({ type: 'setStartMode', mode: next }));
  }
});
aircraftSelect.addEventListener('change', () => {
  if (ws && ws.readyState === 1 && primaryPlayerPane.role === 'player') {
    ws.send(JSON.stringify({ type: 'setAircraftType', playerId: primaryPlayerPane.slotId, aircraftType: aircraftSelect.value }));
  }
});
btnRespawn.addEventListener('click', () => {
  if (ws && ws.readyState === 1 && primaryPlayerPane.role === 'player') {
    ws.send(JSON.stringify({ type: 'respawn', playerId: primaryPlayerPane.slotId }));
  }
});
btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});
audioPanSelect.addEventListener('change', applyToolbarAudioPan);

async function populateAudioDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const testCtx = audioList[0]?.ctx;
  if (!testCtx || typeof testCtx.setSinkId !== 'function') return;
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const outputs = devs.filter((d) => d.kind === 'audiooutput');
    if (outputs.length > 1) {
      audioDeviceSelect.innerHTML = '';
      for (const d of outputs) {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `Output ${audioDeviceSelect.length + 1}`;
        audioDeviceSelect.appendChild(opt);
      }
      audioDeviceSelect.style.display = 'inline-block';
      audioDeviceSelect.addEventListener('change', () => {
        for (const a of audioList) a.setOutputDevice(audioDeviceSelect.value);
      });
    }
  } catch {
    // ignore
  }
}

let audioUnlockBound = false;
async function unlockAudio() {
  let allRunning = audioList.length > 0;
  for (const a of audioList) {
    const ok = await a.unlock();
    if (!ok) allRunning = false;
  }
  applyToolbarAudioPan();
  if (allRunning) {
    audioBanner.classList.add('hidden');
    populateAudioDevices();
    if (audioUnlockBound) {
      audioUnlockBound = false;
      for (const ev of ['touchstart', 'touchend', 'pointerdown', 'click', 'keydown']) {
        window.removeEventListener(ev, unlockAudio, true);
      }
    }
  }
}
audioBanner.addEventListener('click', unlockAudio);
audioUnlockBound = true;
for (const ev of ['touchstart', 'touchend', 'pointerdown', 'click', 'keydown']) {
  window.addEventListener(ev, unlockAudio, { capture: true });
}

function syncViewportLayout() {
  const { w, h, offsetTop, offsetLeft } = getVisibleViewport();
  if (gameContainer) {
    gameContainer.style.width = `${w}px`;
    gameContainer.style.height = `${h}px`;
    gameContainer.style.transform = (offsetTop || offsetLeft)
      ? `translate(${offsetLeft}px, ${offsetTop}px)`
      : '';
  }
  if (window.scrollY !== 0 || window.scrollX !== 0) {
    window.scrollTo(0, 0);
  }
  renderer.resize(w, h);
  hud.resize(w, h);
  computeViewports(w, h);
  touchControls.updateOrientationGuard(w, h);
}

window.addEventListener('resize', syncViewportLayout);
window.addEventListener('orientationchange', () => {
  syncViewportLayout();
  setTimeout(syncViewportLayout, 250);
});
window.visualViewport?.addEventListener('resize', syncViewportLayout);
window.visualViewport?.addEventListener('scroll', syncViewportLayout);

// Prevent mobile Chrome from turning play touches/drags into page scroll or address-bar reveals
const preventPlayTouch = (e) => {
  if (e.target?.closest?.('#mini-toolbar, #pane-controls-layer, #rotate-overlay, #audio-banner, #pause-menu-overlay, #result-overlay')) {
    return;
  }
  e.preventDefault();
};
gameContainer?.addEventListener('touchstart', preventPlayTouch, { passive: false });
gameContainer?.addEventListener('touchmove', preventPlayTouch, { passive: false });
syncViewportLayout();

// --- Keyboard fallback (first player pane; Tab cycles first spectator pane) ---
const keys = new Set();
const kbEdges = {
  toggleView: false,
  respawn: false,
  toggleGear: false,
  cycleTarget: false,
  throttleStepUp: false,
  throttleStepDown: false,
};

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape') {
    e.preventDefault();
    togglePauseMenu(primaryPlayerPane.slotId);
    return;
  }
  if (pauseMenuOpen) {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowUp' || e.code === 'KeyA' || e.code === 'KeyW') {
      e.preventDefault();
      movePauseMenu(-1);
    } else if (e.code === 'ArrowRight' || e.code === 'ArrowDown' || e.code === 'KeyD' || e.code === 'KeyS') {
      e.preventDefault();
      movePauseMenu(1);
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      confirmPauseMenu();
    }
    return;
  }
  if (e.code === 'Tab' && spectatorPanes.length > 0) {
    e.preventDefault();
    cycleSpectatorTarget(spectatorPanes[0]);
    return;
  }
  keys.add(e.code);
  if (e.code === 'KeyV') kbEdges.toggleView = true;
  if (e.code === 'KeyU') togglePaneSimpleHud(primaryPlayerPane);
  if (e.code === 'KeyR') kbEdges.respawn = true;
  if (e.code === 'KeyG') kbEdges.toggleGear = true;
  if (e.code === 'KeyT') kbEdges.cycleTarget = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') kbEdges.throttleStepUp = true;
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') kbEdges.throttleStepDown = true;
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

function readBrowserGamepadForPane(pane, padIdx, pads) {
  if (pane.role !== 'player') return null;
  const sdlActive = latestSnapshot?.diag?.players?.[pane.slotId]?.source === 'sdl';
  if (sdlActive || !pads.length) return null;

  const pad = !isSplit && (isRemoteHost || pads.length === 1)
    ? pads[0]
    : (pads[padIdx] || null);
  if (!pad) return null;

  const dead = (v, dz = 0.08) => (Math.abs(v) < dz ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - dz) / (1 - dz), 1.85));
  const lb = Boolean(pad.buttons[4]?.pressed);
  const rb = Boolean(pad.buttons[5]?.pressed);
  const brake = lb && rb;

  return {
    type: 'input',
    playerId: pane.slotId,
    source: 'gamepad',
    deviceName: pad.id || 'Browser Gamepad',
    roll: dead(pad.axes[0] || 0),
    pitch: dead(pad.axes[1] || 0),
    lookX: dead(pad.axes[2] || 0, 0.1),
    lookY: -dead(pad.axes[3] || 0, 0.1),
    yaw: brake ? 0 : (rb ? 1 : 0) - (lb ? 1 : 0),
    zoom: (pad.buttons[6]?.value || 0) > 0.25, // LT: aim / zoom
    firePrimary: (pad.buttons[7]?.value || 0) > 0.25, // RT: selected weapon (currently MG)
    fireGun: Boolean(pad.buttons[2]?.pressed), // X: dedicated machine gun
    deployCountermeasure: Boolean(pad.buttons[1]?.pressed), // B: chaff / flare (reserved)
    throttleStepUp: Boolean(pad.buttons[3]?.pressed), // Y: throttle up
    throttleStepDown: Boolean(pad.buttons[0]?.pressed), // A: throttle down
    throttleHoldUp: Boolean(pad.buttons[3]?.pressed),
    throttleHoldDown: Boolean(pad.buttons[0]?.pressed),
    toggleView: Boolean(pad.buttons[11]?.pressed), // R3: view toggle
    toggleMenu: Boolean(pad.buttons[9]?.pressed), // Start (+): open Start menu
    respawn: false,
    toggleGear: Boolean(pad.buttons[13]?.pressed), // D-Pad Down: landing gear
    cycleTarget: Boolean(pad.buttons[14]?.pressed), // D-Pad Left: target cycle
    cycleWeapon: Boolean(pad.buttons[15]?.pressed), // D-Pad Right: weapon cycle (reserved)
    menuLeft: Boolean(pad.buttons[14]?.pressed || pad.buttons[12]?.pressed),
    menuRight: Boolean(pad.buttons[15]?.pressed || pad.buttons[13]?.pressed),
    menuConfirm: Boolean(pad.buttons[0]?.pressed),
    menuCancel: Boolean(pad.buttons[1]?.pressed),
    brake,
    assistEnabled: true,
  };
}

let lastInputSend = 0;

function sendFallbackInput(now) {
  if (playerPanes.length === 0 || !ws || ws.readyState !== 1) return;
  if (now - lastInputSend < 16) return;
  lastInputSend = now;

  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
  if (touchEnabled && primaryPlayerPane.role === 'player' && pads.length === 0 && !pauseMenuOpen) {
    const tIn = touchControls.consumeInput(primaryPlayerPane.slotId);
    if (tIn) {
      tIn.assistEnabled = true;
      ws.send(JSON.stringify(tIn));
    }
  }
  for (let k = 0; k < playerPanes.length; k++) {
    const pane = playerPanes[k];
    const bg = readBrowserGamepadForPane(pane, k, pads);
    if (bg) {
      const p = pane.prevBg;
      const viewEdge = bg.toggleView && !p.toggleView;
      const menuEdge = bg.toggleMenu && !p.toggleMenu;
      const menuLeftEdge = bg.menuLeft && !p.menuLeft;
      const menuRightEdge = bg.menuRight && !p.menuRight;
      const menuConfirmEdge = bg.menuConfirm && !p.menuConfirm;
      const menuCancelEdge = bg.menuCancel && !p.menuCancel;
      const gearEdge = bg.toggleGear && !p.toggleGear;
      const cycleTargetEdge = bg.cycleTarget && !p.cycleTarget;
      const cycleWeaponEdge = bg.cycleWeapon && !p.cycleWeapon;
      const cmEdge = bg.deployCountermeasure && !p.deployCountermeasure;
      const thrUpEdge = bg.throttleStepUp && !p.throttleStepUp;
      const thrDownEdge = bg.throttleStepDown && !p.throttleStepDown;
      pane.prevBg = {
        toggleView: bg.toggleView,
        toggleMenu: bg.toggleMenu,
        menuLeft: bg.menuLeft,
        menuRight: bg.menuRight,
        menuConfirm: bg.menuConfirm,
        menuCancel: bg.menuCancel,
        toggleGear: bg.toggleGear,
        cycleTarget: bg.cycleTarget,
        cycleWeapon: bg.cycleWeapon,
        deployCountermeasure: bg.deployCountermeasure,
        throttleStepUp: bg.throttleStepUp,
        throttleStepDown: bg.throttleStepDown,
      };
      if (menuEdge) {
        togglePauseMenu(pane.slotId);
        continue;
      }
      if (pauseMenuOpen) {
        if (menuLeftEdge) movePauseMenu(-1);
        else if (menuRightEdge) movePauseMenu(1);
        else if (menuConfirmEdge) confirmPauseMenu();
        else if (menuCancelEdge) closePauseMenu();
        continue;
      }
      if (pauseMenuBlockFlightUntilRelease) {
        if (!bg.throttleHoldDown && !bg.deployCountermeasure && !bg.toggleMenu) {
          pauseMenuBlockFlightUntilRelease = false;
        } else {
          continue;
        }
      }
      bg.toggleView = viewEdge;
      bg.toggleMenu = false;
      bg.menuLeft = false;
      bg.menuRight = false;
      bg.menuConfirm = false;
      bg.menuCancel = false;
      bg.toggleGear = gearEdge;
      bg.cycleTarget = cycleTargetEdge;
      bg.cycleWeapon = cycleWeaponEdge;
      bg.deployCountermeasure = cmEdge;
      bg.throttleStepUp = thrUpEdge;
      bg.throttleStepDown = thrDownEdge;
      ws.send(JSON.stringify(bg));
    }
  }

  const kbBothRudder = keys.has('KeyQ') && keys.has('KeyE');
  const kbBrake = keys.has('KeyB') || kbBothRudder;
  const kbHoldUp = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const kbHoldDown = keys.has('ControlLeft') || keys.has('ControlRight');
  const kbActive =
    keys.has('KeyW') || keys.has('KeyS') || keys.has('KeyA') || keys.has('KeyD') ||
    keys.has('KeyQ') || keys.has('KeyE') || keys.has('Space') || keys.has('KeyB') ||
    keys.has('KeyZ') || kbHoldUp || kbHoldDown ||
    kbEdges.toggleView || kbEdges.respawn || kbEdges.toggleGear || kbEdges.cycleTarget ||
    kbEdges.throttleStepUp || kbEdges.throttleStepDown;

  if (kbActive && primaryPlayerPane.role === 'player' && !pauseMenuOpen) {
    ws.send(JSON.stringify({
      type: 'input',
      playerId: primaryPlayerPane.slotId,
      source: 'keyboard',
      deviceName: 'Keyboard',
      pitch: (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0),
      roll: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
      yaw: kbBothRudder ? 0 : (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0),
      firePrimary: keys.has('Space'),
      zoom: keys.has('KeyZ'),
      brake: kbBrake,
      toggleView: kbEdges.toggleView,
      respawn: kbEdges.respawn,
      toggleGear: kbEdges.toggleGear,
      cycleTarget: kbEdges.cycleTarget,
      throttleStepUp: kbEdges.throttleStepUp,
      throttleStepDown: kbEdges.throttleStepDown,
      throttleHoldUp: kbHoldUp,
      throttleHoldDown: kbHoldDown,
      assistEnabled: true,
    }));
    kbEdges.toggleView = false;
    kbEdges.respawn = false;
    kbEdges.toggleGear = false;
    kbEdges.cycleTarget = false;
    kbEdges.throttleStepUp = false;
    kbEdges.throttleStepDown = false;
  }
}

function handleEvents(events) {
  if (!events || events.length === 0) return;
  for (const evt of events) {
    if (evt.type === 'shot') {
      if (audioList.length === 2) {
        if (evt.playerId === panes[0].slotId) audioList[0].playShot(true);
        else if (evt.playerId === panes[1].slotId) audioList[1].playShot(true);
        else audioList[0].playShot(false);
      } else if (audioList[0]) {
        const isWatched = panes.some((p) => p.slotId === evt.playerId);
        audioList[0].playShot(isWatched);
      }
    } else if (evt.type === 'hit') {
      if (evt.pos) renderer.spawnHitSpark(evt.pos);
      for (const pane of panes) {
        if (evt.attackerId === pane.slotId) pane.hitMarkerTimer = 0.14;
      }
      if (audioList.length === 2) {
        if (evt.attackerId === panes[0].slotId) audioList[0].playHit(false);
        else if (evt.targetId === panes[0].slotId) audioList[0].playHit(true);
        if (evt.attackerId === panes[1].slotId) audioList[1].playHit(false);
        else if (evt.targetId === panes[1].slotId) audioList[1].playHit(true);
      } else if (audioList[0]) {
        const hitSelf = panes.some((p) => p.slotId === evt.targetId);
        const hitAttacker = panes.some((p) => p.slotId === evt.attackerId);
        if (hitSelf) audioList[0].playHit(true);
        else if (hitAttacker) audioList[0].playHit(false);
      }
    } else if (evt.type === 'kill') {
      if (evt.mode !== 'rtb') {
        if (evt.pos) renderer.spawnExplosion(evt.pos);
        audioList[0]?.playExplosion();
      }
    } else if (evt.type === 'balloonPop') {
      if (evt.pos) renderer.spawnBalloonPop(evt.pos, evt.team);
      audioList[0]?.playHit(true);
      if (evt.playerId === primaryPlayerPane.slotId) {
        if (evt.popped != null) {
          const text = evt.remaining === 0
            ? 'ALL BALLOONS CLEARED!'
            : evt.remaining != null
              ? `BALLOON POP! (${evt.popped}個 / 残${evt.remaining})`
              : `BALLOON POP! (${evt.popped}個)`;
          modeToast = {
            text,
            color: evt.team === 'low' ? '#ff6b4a' : '#ff9f43',
            timer: 1.6,
          };
        } else {
          const label = evt.team === 'neutral' ? `GOLD BALLOON +${evt.points}` : `BALLOON POP +${evt.points}`;
          modeToast = { text: label, color: evt.team === 'neutral' ? '#ffd24d' : '#ff9f43', timer: 1.8 };
        }
      }
    } else if (evt.type === 'bossHit') {
      if (evt.pos) renderer.spawnHitSpark(evt.pos);
      for (const pane of panes) {
        if (evt.attackerId === pane.slotId) pane.hitMarkerTimer = 0.14;
      }
      if (panes.some((p) => p.slotId === evt.attackerId)) {
        audioList[0]?.playHit(false);
      }
    } else if (evt.type === 'bossDestroyed') {
      if (evt.pos) renderer.spawnBossExplosion(evt.pos);
      audioList[0]?.playExplosion();
      const rem = evt.remaining ?? 0;
      modeToast = rem > 0
        ? { text: `${evt.label || 'B-29'} 撃墜！ 残り ${rem}機（HP・弾+50%補給）`, color: '#ffd24d', timer: 2.8 }
        : { text: 'B-29 編隊全滅！ MISSION CLEAR!', color: '#ffd24d', timer: 3.0 };
    } else if (evt.type === 'kingChanged') {
      audioList[0]?.playHit(true);
      if (evt.kingId == null) {
        modeToast = { text: '👑 ACE 空位（次の撃墜で獲得！）', color: '#ffd24d', timer: 2.2 };
      } else if (evt.kingId === primaryPlayerPane.slotId) {
        modeToast = { text: '👑 あなたが ACE！全快＆弾数無制限！', color: '#ffd24d', timer: 2.6 };
      } else {
        modeToast = { text: `👑 NEW ACE: ${evt.kingName || ''}`, color: '#ffe082', timer: 2.2 };
      }
    } else if (evt.type === 'takeoffGo') {
      audioList[0]?.playHit(true);
    } else if (evt.type === 'goFight') {
      audioList[0]?.playHit(true);
    } else if (evt.type === 'landingGrade') {
      audioList[0]?.playHit(true);
      if (evt.playerId === primaryPlayerPane.slotId) {
        modeToast = { text: `着陸評価 ${evt.grade}  +${evt.points}pt (${evt.baseName})`, color: '#4dff91', timer: 3.0 };
      }
    }
  }
}

function parseQuickLaunchParams() {
  const startParam = normalizeStartMode(params.get('start'), 'runway');
  const ruleKey = params.get('rules') || (touchEnabled ? 'mobile' : 'casual');
  const rules = { ...(OFFLINE_RULE_PRESETS[ruleKey] || OFFLINE_RULE_PRESETS.mobile) };
  if (params.has('assist')) rules.allowAssist = params.get('assist') !== '0';
  if (params.has('lead')) rules.allowLeadMarker = params.get('lead') !== '0';
  if (params.has('sticky')) rules.enableStickyAim = params.get('sticky') !== '0';
  if (params.has('gloc')) rules.enableGloc = params.get('gloc') !== '0';
  if (params.has('shud')) rules.allowSimpleHud = params.get('shud') !== '0';
  if (params.has('radar')) rules.allowRadar = params.get('radar') !== '0';
  if (params.has('dmgmode')) {
    const dm = params.get('dmgmode');
    if (dm === 'part' || dm === 'uniform' || dm === 'smoke') {
      rules.damageMode = dm;
      rules.enablePartDamage = dm === 'part';
    }
  } else if (params.has('partdmg')) {
    rules.enablePartDamage = params.get('partdmg') !== '0';
    rules.damageMode = rules.enablePartDamage ? 'part' : 'smoke';
  }
  if (params.has('hitbox')) rules.enableLargeHitbox = params.get('hitbox') !== '0';
  if (params.has('magnet')) rules.enableBulletMagnetism = params.get('magnet') !== '0';
  if (params.has('lowhp')) rules.enableLowHp = params.get('lowhp') !== '0';
  if (params.has('infammo')) rules.enableInfiniteAmmo = params.get('infammo') !== '0';
  if (params.has('debug')) rules.enableDebugToolbar = params.get('debug') !== '0';
  if (params.has('mtime')) {
    const m = Number.parseInt(params.get('mtime'), 10);
    if (Number.isInteger(m) && m >= 0) rules.matchTimeSec = Math.min(3600, m);
  }
  if (params.has('klimit')) {
    const k = Number.parseInt(params.get('klimit'), 10);
    if (Number.isInteger(k) && k >= 0) rules.killLimit = Math.min(99, k);
  }
  if (params.has('mode')) {
    rules.gameMode = normalizeGameMode(params.get('mode'));
  }
  const downedParam = params.get('downed');
  if (downedParam === 'parachute' || downedParam === 'rtb') {
    rules.downedMode = downedParam;
  } else if (downedParam === 'auto') {
    rules.downedMode = 'rtb';
  }
  let customSlots = null;
  const slotsParam = params.get('slots');
  if (slotsParam) {
    const parsed = slotsParam
      .split(',')
      .map((tok) => tok.trim().split(':'))
      .filter(([acId]) => Boolean(acId) && acId !== 'none')
      .slice(0, 4)
      .map(([aircraftType, ctrl, aiSkill, aiTactic]) => ({
        aircraftType,
        controller: ctrl === 'ai' ? 'ai' : 'human',
        aiSkill: aiSkill || 'normal',
        aiTactic: aiTactic || 'auto',
      }));
    const minSlots = rules.gameMode === 'landing_challenge' ? 1 : 2;
    if (parsed.length >= minSlots) customSlots = parsed;
  }
  return { startParam, rules, customSlots };
}

function connect() {
  const quickLaunch = params.get('quick') === '1' ? parseQuickLaunchParams() : null;
  if (isOfflineMode) {
    const presetParam = params.get('test') === '1' ? 'test' : (params.get('preset') || 'solo');
    const aircraftParam = params.get('aircraft') || 'mustang';
    const { startParam, rules: initRules, customSlots } = parseQuickLaunchParams();
    startMode = startParam;
    serverRules = { ...initRules };
    ws = new LocalSimTransport({
      startMode: startParam,
      preset: presetParam,
      aircraftType: aircraftParam,
      customSlots,
      rules: initRules,
      playerSlotId: primaryPlayerPane.slotId,
    });
  } else {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);
  }

  ws.addEventListener('open', () => {
    if (!isOfflineMode && quickLaunch) {
      ws.send(JSON.stringify({
        type: 'startQuickMatch',
        startMode: quickLaunch.startParam,
        slots: quickLaunch.customSlots,
        rules: quickLaunch.rules,
      }));
      startMode = quickLaunch.startParam;
      serverRules = { ...quickLaunch.rules };
    }
    if (isSplit) {
      ws.send(JSON.stringify({
        type: 'hello',
        role: 'split',
        slotIds: playerPanes.map((p) => p.slotId),
        spectatorPanes: spectatorPanes.length,
        name: pilotName || 'Split Host',
      }));
    } else if (isSpectatorSingle) {
      ws.send(JSON.stringify({ type: 'hello', role: 'spectator', name: pilotName || 'Spectator' }));
    } else {
      ws.send(JSON.stringify({ type: 'hello', role: 'player', slotId: primaryPlayerPane.slotId, name: pilotName }));
      if (params.get('demo') === '1') {
        ws.send(JSON.stringify({ type: 'setDemo', enabled: true }));
      }
    }
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'pong' && typeof msg.t === 'number') {
      pingMs = Math.max(0, Math.round(performance.now() - msg.t));
    } else if (msg.type === 'serverInfo' || msg.type === 'welcome' || msg.type === 'configUpdated') {
      if (msg.rules) serverRules = { ...serverRules, ...msg.rules };
      updateToolbarLabels();
    } else if (msg.type === 'aiState' && msg.ai) {
      aiState = msg.ai;
      updateToolbarLabels();
    } else if (msg.type === 'kicked') {
      wasKicked = true;
      if (resultOverlay) {
        resultOverlay.classList.remove('hidden');
        if (resultWinnerEl) {
          resultWinnerEl.textContent = '退席しました';
          resultWinnerEl.className = 'result-title draw';
        }
        if (resultSubtitleEl) {
          resultSubtitleEl.textContent = 'サーバ管理者により退席されました（トーナメント入れ替え等で再参加可能です）';
        }
        if (resultTheadRowEl) resultTheadRowEl.innerHTML = '';
        if (resultTbodyEl) resultTbodyEl.innerHTML = '';
        if (btnRematch) btnRematch.style.display = 'none';
      }
    } else if (msg.type === 'startMode' && msg.startMode) {
      startMode = msg.startMode;
      updateToolbarLabels();
    } else if (msg.type === 'state') {
      latestSnapshot = msg;
      if (msg.startMode) startMode = msg.startMode;
      if (msg.ai) aiState = msg.ai;
      if (msg.rules) serverRules = { ...serverRules, ...msg.rules };

      if (isSplit) {
        syncPaneSelectors(msg);
      } else {
        const selfData = msg.aircraft?.find((a) => a.id === primaryPlayerPane.slotId) || msg.aircraft?.[0];
        if (selfData) {
          if (!isSpectatorSingle && selfData.id !== primaryPlayerPane.slotId) {
            primaryPlayerPane.slotId = selfData.id;
            renderer.setTargetPlayerId(selfData.id);
          }
          if (selfData.aircraftType && document.activeElement !== aircraftSelect) {
            aircraftSelect.value = selfData.aircraftType;
          }
        }
      }

      handleEvents(msg.events);
      for (const pane of panes) {
        if (pane.role !== 'player') continue;
        const uiAct = msg.uiActions?.[pane.slotId];
        if (!uiAct) continue;
        if (uiAct.toggleMenu) {
          togglePauseMenu(pane.slotId);
        } else if (pauseMenuOpen) {
          if (uiAct.menuLeft) movePauseMenu(-1);
          else if (uiAct.menuRight) movePauseMenu(1);
          else if (uiAct.menuConfirm) confirmPauseMenu();
          else if (uiAct.menuCancel) closePauseMenu();
        } else {
          if (uiAct.toggleView) togglePaneView(pane);
          if (uiAct.cycleTarget) cyclePaneTarget(pane);
        }
      }
      updateToolbarLabels();
    }
  });

  ws.addEventListener('close', () => {
    pingMs = -1;
    if (!isOfflineMode && !wasKicked && !exitingGame) {
      setTimeout(connect, 1000);
    }
  });
}

setInterval(() => {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
  }
}, 1000);

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  const matchEnded = Boolean(latestSnapshot?.match?.ended && latestSnapshot?.match?.result);
  const baseEngineScale = panes.length >= 3 ? 0.55 : (panes.length === 2 ? 0.75 : 1.0);
  let finishOverlay = null;
  let showingResult = false;
  if (matchEnded) {
    if (!wasMatchEnded) {
      wasMatchEnded = true;
      finishHoldElapsed = 0;
    } else {
      finishHoldElapsed = Math.min(FINISH_HOLD_SEC + 10, finishHoldElapsed + dt);
    }
    const finishProgress = Math.min(1, finishHoldElapsed / FINISH_HOLD_SEC);
    showingResult = finishHoldElapsed >= FINISH_HOLD_SEC;
    finishOverlay = {
      progress: finishProgress,
      endReason: latestSnapshot.match.result.endReason,
      showingResult,
    };
    const duckScale = baseEngineScale * (0.35 + 0.65 * (1 - finishProgress));
    for (const a of audioList) a.setEngineScale(duckScale);
  } else {
    if (wasMatchEnded) {
      wasMatchEnded = false;
      finishHoldElapsed = 0;
      for (const a of audioList) a.setEngineScale(baseEngineScale);
    }
    sendFallbackInput(now);
  }

  if (modeToast && modeToast.timer > 0) {
    modeToast.timer = Math.max(0, modeToast.timer - dt);
  }
  const curHoldSec = latestSnapshot?.startSeq?.holdSec || 0;
  const curTick = curHoldSec > 0 && curHoldSec <= 3.0 ? Math.ceil(curHoldSec) : 0;
  if (curTick > 0 && curTick !== lastCountdownTick) {
    audioList[0]?.playHit(false);
  }
  lastCountdownTick = curTick;
  for (const pane of panes) {
    if (pane.hitMarkerTimer > 0) pane.hitMarkerTimer = Math.max(0, pane.hitMarkerTimer - dt);
  }

  const renderConfigs = panes.map((pane) => ({
    targetSlotId: pane.slotId,
    lockedTargetId: pane.lockedTargetId,
    viewMode: matchEnded ? 'chase' : pane.viewMode,
    cinematicOrbit: matchEnded ? finishHoldElapsed : 0,
    lookState: latestSnapshot?.look?.[pane.slotId] || [0, 0, 0, 0],
    viewport: pane.viewport,
  }));

  const results = renderer.renderMulti(latestSnapshot, renderConfigs, dt);

  hud.clear();
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i];
    const info = results[i];
    if (!info?.self) continue;
    const isTopRight = pane.viewport.y === 0 && pane.viewport.x + pane.viewport.w >= renderer.viewportWidth - 2;
    const debugBarOn = Boolean(serverRules.enableDebugToolbar);
    const topToolbarClear = debugBarOn && isTopRight
      ? (renderer.viewportHeight < 460 ? 34 : 76)
      : (isSplit ? 38 : 10);
    hud.drawPane(pane.viewport, {
      self: info.self,
      aircraft: latestSnapshot?.aircraft,
      contacts: info.contacts,
      teams: latestSnapshot?.teams,
      match: latestSnapshot?.match,
      mode: latestSnapshot?.mode,
      objectiveInfo: info.objectiveInfo,
      modeToast: i === 0 ? modeToast : null,
      rules: serverRules,
      viewMode: matchEnded ? 'chase' : pane.viewMode,
      simpleHud: pane.simpleHud,
      gunsightScreen: info.gunsightScreen,
      leadScreen: info.leadScreen,
      primaryEnemyId: info.enemy?.id,
      diag: latestSnapshot?.diag,
      ai: aiState,
      playerId: info.self.id,
      isSpectator: pane.role === 'spectator',
      paneLabel: isSplit ? pane.paneLabel : '',
      isSplit,
      touchLayout: touchEnabled,
      topToolbarClear,
      pingMs: i === 0 ? pingMs : -1,
      hitMarkerTimer: pane.hitMarkerTimer,
      startSeq: latestSnapshot?.startSeq || null,
      finishOverlay,
    });
  }
  if (isSplit) {
    hud.drawSplitDividers(panes.map((p) => p.viewport));
  }
  if (!wasKicked) {
    renderMatchResultOverlay(showingResult ? latestSnapshot?.match : null);
  }

  // Sync touch pad indicator (onGround auto-steering, WEP cap, gear status)
  if (touchEnabled && results[0]?.self) {
    touchControls.syncSelfState(results[0].self);
  }

  // Update audio engines
  if (audioList.length === 2) {
    if (results[0]?.self) audioList[0].update(results[0].self);
    if (results[1]?.self) audioList[1].update(results[1].self);
  } else if (audioList[0]) {
    const targetInfo = results.find((r) => r?.self?.alive) || results[0];
    if (targetInfo?.self) audioList[0].update(targetInfo.self);
  }

  requestAnimationFrame(frame);
}

connect();
requestAnimationFrame(frame);

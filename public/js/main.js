import { AIRCRAFT_TYPE_LIST, getAircraftDropdownLabel } from '../shared/aircraftTypes.js';
import { normalizeGameMode } from '../shared/gameModes.js';
import { normalizeStartMode } from '../shared/terrainMath.js';
import { FlightAudio } from './audio.js';
import { FlightHud } from './hud.js';
import { LocalSimTransport } from './localSimTransport.js';
import { FlightRenderer } from './renderer.js';
import { TouchControls, isTouchDevice } from './touchControls.js';
import { attachViewportSync, measureViewport } from './viewportSync.js';

const AIRCRAFT_LIST = AIRCRAFT_TYPE_LIST.map((spec) => [spec.id, getAircraftDropdownLabel(spec)]);

const params = new URLSearchParams(window.location.search);
const splitParam = params.get('split');
const spectateParam = (params.get('spectate') || '').trim().toLowerCase();
const splitTokensRaw = splitParam ? splitParam.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean) : [];
const isSpecToken = (tok) => tok === 'spec' || tok === 'cam' || /^s\d+$/.test(tok);
const isSplitAllSpectators = splitTokensRaw.length > 0 && splitTokensRaw.every(isSpecToken);
const isSpectatorApp = Boolean(
  (!splitParam && (spectateParam === '1' || spectateParam === 'single' || spectateParam === 'broadcast' || spectateParam === 'split4')) ||
  isSplitAllSpectators
);
const isSpectatorSingle = !splitParam && (spectateParam === '1' || spectateParam === 'single');
const SPEC_TOPBAR_H = 36;
const AUTO_SWITCH_SEC = 9.0;
const AUTO_DEAD_SWITCH_SEC = 1.5;

let spectatorLayout = 'broadcast';
let prevSpectatorLayout = 'broadcast';
if (isSpectatorApp) {
  if (spectateParam === 'broadcast') spectatorLayout = 'broadcast';
  else if (spectateParam === 'split4') spectatorLayout = 'split4';
  else if (spectateParam === '1' || spectateParam === 'single') spectatorLayout = 'single';
  else if (isSplitAllSpectators) spectatorLayout = splitTokensRaw.length >= 3 ? 'split4' : 'broadcast';
  prevSpectatorLayout = spectatorLayout === 'single' ? 'broadcast' : spectatorLayout;
}
let spectatorPairStart = 0;
let spectatorSplitPage = 0;
let autoCamEnabled = true;
let autoCamTimer = 0;
let lastScoreboardDrawMs = 0;
let scoreboardRect = { x: 0, y: SPEC_TOPBAR_H, w: 640, h: 360 };
const parsedPlayer = Number.parseInt(params.get('player') || '1', 10);
const defaultPlayerId = Number.isInteger(parsedPlayer) && parsedPlayer >= 1 ? parsedPlayer : 1;
const pilotName = params.get('name') || '';
const isRemoteHost = location.hostname !== 'localhost' && location.hostname !== '127.0.0.1';
const isOfflineMode =
  params.get('offline') === '1' ||
  location.hostname.endsWith('.github.io') ||
  location.protocol === 'file:';
const isServerPlayer = !isOfflineMode && params.get('quick') !== '1' && !isSpectatorApp;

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

function makeSpectatorPane(index, label, slotId, opts = {}) {
  return {
    index,
    role: 'spectator',
    isAuto: Boolean(opts.isAuto),
    slotId,
    explicitTarget: opts.explicitTarget !== undefined ? Boolean(opts.explicitTarget) : !opts.isAuto,
    viewMode: opts.viewMode || 'cockpit',
    simpleHud: opts.simpleHud !== undefined ? Boolean(opts.simpleHud) : true,
    lockedTargetId: null,
    hitMarkerTimer: 0,
    paneLabel: label,
    viewport: { x: 0, y: 0, w: 640, h: 360 },
    prevBg: {},
  };
}

function buildSpectatorPanes(layoutName, focusSlotId = null, seedSlots = null) {
  const listIds = seedSlots && seedSlots.length > 0 ? seedSlots : [1, 2, 3, 4, 5, 6, 7, 8];
  const pickAt = (idx) => listIds[((idx % listIds.length) + listIds.length) % listIds.length];
  if (layoutName === 'broadcast') {
    const cam1Id = pickAt(spectatorPairStart);
    const cam2Id = pickAt(spectatorPairStart + 1);
    const autoId = pickAt(spectatorPairStart + 2);
    return [
      makeSpectatorPane(0, 'AUTO CAM', autoId, { isAuto: true, explicitTarget: false, viewMode: 'chase' }),
      makeSpectatorPane(1, 'CAM-1', cam1Id, { viewMode: 'cockpit' }),
      makeSpectatorPane(2, 'CAM-2', cam2Id, { viewMode: 'cockpit' }),
    ];
  }
  if (layoutName === 'split4') {
    const base = spectatorSplitPage * 4;
    return [0, 1, 2, 3].map((i) => makeSpectatorPane(i, `CAM-${i + 1}`, pickAt(base + i), { viewMode: 'cockpit' }));
  }
  const targetId = focusSlotId != null ? focusSlotId : pickAt(spectatorPairStart);
  return [makeSpectatorPane(0, 'CAM', targetId, { viewMode: 'cockpit' })];
}

let panes = isSpectatorApp
  ? buildSpectatorPanes(
      spectatorLayout,
      defaultPlayerId,
      isSplitAllSpectators
        ? splitTokensRaw
            .filter((t) => /^s\d+$/.test(t))
            .map((t) => Math.max(1, Number.parseInt(t.slice(1), 10)))
        : null
    )
  : parsePanes();
let isSplit = panes.length > 1;
let playerPanes = panes.filter((p) => p.role === 'player');
let spectatorPanes = panes.filter((p) => p.role === 'spectator');
let primaryPlayerPane = playerPanes[0] || panes[0];

if (isSpectatorApp) {
  document.title = 'BATTLE STATION : WING - Spectator Monitor';
} else if (isSplit) {
  document.title = `BATTLE STATION : WING - Split (${panes.map((p) => p.paneLabel).join(' | ')})`;
} else {
  document.title = `BATTLE STATION : WING - Slot #${primaryPlayerPane.slotId}${pilotName ? ` (${pilotName})` : ''}`;
}

const gameContainer = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const paneControlsLayer = document.getElementById('pane-controls-layer');
const spectatorTopbar = document.getElementById('spectator-topbar');
const specLayoutBtns = {
  broadcast: document.getElementById('spec-layout-broadcast'),
  split4: document.getElementById('spec-layout-split4'),
  single: document.getElementById('spec-layout-single'),
};
const specPagePrev = document.getElementById('spec-page-prev');
const specPageLabel = document.getElementById('spec-page-label');
const specPageNext = document.getElementById('spec-page-next');
const specAutoGroup = document.getElementById('spec-auto-group');
const specAutoToggle = document.getElementById('spec-auto-toggle');
const specAutoNext = document.getElementById('spec-auto-next');
const specViewAll = document.getElementById('spec-view-all');
const specFullscreen = document.getElementById('spec-fullscreen');
const spectatorScoreboardEl = document.getElementById('spectator-scoreboard');
const sbModeNameEl = document.getElementById('sb-mode-name');
const sbStatusEl = document.getElementById('sb-status');
const sbTimerEl = document.getElementById('sb-timer');
const sbSubBarEl = document.getElementById('sb-sub-bar');
const sbBossBarEl = document.getElementById('sb-boss-bar');
const sbTheadRowEl = document.getElementById('sb-thead-row');
const sbTbodyEl = document.getElementById('sb-tbody');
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
const btnReturnLobbyAll = document.getElementById('btn-return-lobby-all');
const resultHostWaitEl = document.getElementById('result-host-wait');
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
    location.href = './wing.html';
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

function syncResultActionButtons() {
  if (wasKicked) {
    if (btnRematch) btnRematch.style.display = 'none';
    btnReturnLobbyAll?.classList.add('hidden');
    resultHostWaitEl?.classList.add('hidden');
    return;
  }
  if (isServerPlayer) {
    if (btnRematch) btnRematch.style.display = 'none';
    btnReturnLobbyAll?.classList.add('hidden');
    resultHostWaitEl?.classList.remove('hidden');
  } else if (isSpectatorApp) {
    if (btnRematch) {
      btnRematch.style.display = '';
      btnRematch.textContent = 'もう一戦（継続）';
    }
    btnReturnLobbyAll?.classList.remove('hidden');
    resultHostWaitEl?.classList.add('hidden');
  } else {
    if (btnRematch) btnRematch.style.display = '';
    btnReturnLobbyAll?.classList.add('hidden');
    resultHostWaitEl?.classList.add('hidden');
  }
}
syncResultActionButtons();

if (btnRematch) {
  btnRematch.addEventListener('click', () => {
    if (isServerPlayer) return;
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
if (btnReturnLobbyAll) {
  btnReturnLobbyAll.addEventListener('click', () => {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'returnToLobby' }));
    }
    if (resultOverlay) resultOverlay.classList.add('hidden');
    lastRenderedResultSig = '';
    wasMatchEnded = false;
    finishHoldElapsed = 0;
  });
}
if (btnBackLobby) {
  btnBackLobby.addEventListener('click', () => {
    location.href = './wing.html';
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
  syncResultActionButtons();
  if (sig === lastRenderedResultSig) return;
  lastRenderedResultSig = sig;

  const isCoopMode = r.winnerType === 'coop';
  const isTeamMode = r.winnerType === 'team';
  if (isCoopMode) {
    if (r.winner === 'win') {
      resultWinnerEl.textContent = 'MISSION CLEAR! — B-29 編隊撃滅！';
      resultWinnerEl.className = 'result-title blue';
    } else {
      resultWinnerEl.textContent = r.endReason === 'host_ended'
        ? 'MISSION ENDED — ホストにより終了'
        : 'MISSION FAILED — 時間切れ';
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
    host_ended: 'ホストにより終了',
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
let touchEnabled = !isSplit && !isSpectatorApp && (params.get('touch') === '1' || (params.get('touch') !== '0' && isTouchDevice()));
if (touchEnabled) {
  primaryPlayerPane.simpleHud = true;
  renderer.setMaxPixelRatio(1.0);
  renderer.setMobileQuality(true);
}
touchControls.setEnabled(touchEnabled);
touchControls.setMenuCallback(() => togglePauseMenu(primaryPlayerPane.slotId));
if (btnTouchPad) {
  btnTouchPad.style.display = isSplit || isSpectatorApp ? 'none' : 'inline-block';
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
  return measureViewport(gameContainer);
}

// Audio routing: always centered stereo ('both') across single-screen and split-screen modes
const audioList = [];
if (isSpectatorApp) {
  const a0 = new FlightAudio(primaryPlayerPane.slotId);
  a0.setPanMode('both');
  a0.setEngineScale(0.6);
  audioList.push(a0);
  audioPanSelect.value = 'both';
} else if (panes.length === 2) {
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

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function getSortedAircraftIds(snapshot) {
  const list = snapshot?.aircraft;
  if (Array.isArray(list) && list.length > 0) {
    return list.map((a) => a.id).sort((a, b) => a - b);
  }
  return [1, 2, 3, 4, 5, 6, 7, 8];
}

function updateSpectatorTopbarUi() {
  if (!spectatorTopbar) return;
  if (!isSpectatorApp) {
    spectatorTopbar.classList.add('hidden');
    return;
  }
  spectatorTopbar.classList.remove('hidden');
  for (const [key, btn] of Object.entries(specLayoutBtns)) {
    btn?.classList.toggle('active', spectatorLayout === key);
  }
  if (specAutoGroup) {
    specAutoGroup.style.display = spectatorLayout === 'broadcast' ? 'inline-flex' : 'none';
  }
  if (specAutoToggle) {
    specAutoToggle.textContent = autoCamEnabled ? 'AUTO: ON' : 'AUTO: 停止';
    specAutoToggle.classList.toggle('active', autoCamEnabled);
  }
  if (specPageLabel) {
    const ids = getSortedAircraftIds(latestSnapshot);
    if (spectatorLayout === 'broadcast') {
      const c1 = panes[1]?.slotId ?? ids[0] ?? 1;
      const c2 = panes[2]?.slotId ?? ids[1] ?? 2;
      specPageLabel.textContent = `P${c1}-P${c2}`;
    } else if (spectatorLayout === 'split4') {
      const first = panes[0]?.slotId ?? 1;
      const last = panes[panes.length - 1]?.slotId ?? 4;
      specPageLabel.textContent = `${first}-${last}`;
    } else {
      const c = panes[0]?.slotId ?? 1;
      specPageLabel.textContent = `P${c}`;
    }
  }
}

function pickAutoCamSlot(snapshot, avoidCurrent = false) {
  const list = snapshot?.aircraft;
  if (!Array.isArray(list) || list.length === 0) return null;
  const autoPane = panes.find((p) => p.isAuto);
  const otherWatched = new Set(panes.filter((p) => !p.isAuto).map((p) => p.slotId));
  const modeId = snapshot.mode?.id || 'dogfight';
  const kingId = snapshot.mode?.kingId;
  const aliveBosses = (snapshot.mode?.bosses || []).filter((b) => b.alive);
  const aliveBalloons = (snapshot.mode?.balloons || []).filter((b) => b.a === 1);
  const isFfa = modeId === 'king_hunt' || modeId === 'deathmatch';

  const dist3 = (p1, p2) => {
    const dx = p1[0] - p2[0];
    const dy = p1[1] - p2[1];
    const dz = p1[2] - p2[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };

  let bestId = list[0].id;
  let bestScore = -Infinity;
  for (const ac of list) {
    let score = 0;
    if (!ac.alive) score -= 120;
    else if (ac.rtbMode) score -= 30;
    else if (ac.onGround) score -= 15;

    if (avoidCurrent && autoPane && ac.id === autoPane.slotId) score -= 45;
    if (otherWatched.has(ac.id)) score -= 40;

    if (ac.alive && ac.pos) {
      if (modeId === 'king_hunt' && ac.id === kingId) {
        score += 60;
      } else if (modeId === 'boss_b29' && aliveBosses.length > 0) {
        let minD = Infinity;
        for (const b of aliveBosses) {
          if (b.p) minD = Math.min(minD, dist3(ac.pos, b.p));
        }
        if (Number.isFinite(minD)) score += 35 * Math.max(0, 1 - minD / 2200);
      } else if ((modeId === 'balloon' || modeId === 'balloon_low') && aliveBalloons.length > 0) {
        let minD = Infinity;
        for (const b of aliveBalloons) {
          if (b.p) minD = Math.min(minD, dist3(ac.pos, b.p));
        }
        if (Number.isFinite(minD)) score += 30 * Math.max(0, 1 - minD / 1800);
      } else {
        let minD = Infinity;
        for (const other of list) {
          if (other.id === ac.id || !other.alive || !other.pos) continue;
          if (!isFfa && (other.team || other.colorScheme) === (ac.team || ac.colorScheme)) continue;
          minD = Math.min(minD, dist3(ac.pos, other.pos));
        }
        if (Number.isFinite(minD)) score += 40 * Math.max(0, 1 - minD / 1800);
      }
      score += Math.min(10, (ac.airspeed || 0) / 25);
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = ac.id;
    }
  }
  return bestId;
}

function advanceAutoCamNow(snapshot = latestSnapshot) {
  const autoPane = panes.find((p) => p.isAuto);
  if (!autoPane || !snapshot?.aircraft?.length) return;
  const nextId = pickAutoCamSlot(snapshot, true);
  if (nextId != null) {
    autoPane.slotId = nextId;
    autoCamTimer = 0;
    syncPaneSelectors(snapshot);
    renderSpectatorScoreboard(snapshot, true);
  }
}

function updateAutoCam(snapshot, dt) {
  if (!isSpectatorApp || spectatorLayout !== 'broadcast' || !autoCamEnabled) return;
  if (!snapshot?.aircraft?.length) return;
  const autoPane = panes.find((p) => p.isAuto);
  if (!autoPane) return;
  const cur = snapshot.aircraft.find((a) => a.id === autoPane.slotId);
  if (!cur) {
    advanceAutoCamNow(snapshot);
    return;
  }
  const curWeak = !cur.alive || Boolean(cur.rtbMode);
  autoCamTimer += dt;
  if ((curWeak && autoCamTimer >= AUTO_DEAD_SWITCH_SEC) || autoCamTimer >= AUTO_SWITCH_SEC) {
    advanceAutoCamNow(snapshot);
  }
}

function stepSpectatorPage(delta) {
  const ids = getSortedAircraftIds(latestSnapshot);
  const n = ids.length;
  if (n === 0) return;
  const pickAt = (idx) => ids[((idx % n) + n) % n];
  if (spectatorLayout === 'broadcast') {
    spectatorPairStart = ((spectatorPairStart + delta * 2) % n + n) % n;
    if (panes[1]) {
      panes[1].slotId = pickAt(spectatorPairStart);
      panes[1].explicitTarget = true;
    }
    if (panes[2]) {
      panes[2].slotId = pickAt(spectatorPairStart + 1);
      panes[2].explicitTarget = true;
    }
  } else if (spectatorLayout === 'split4') {
    const totalPages = Math.max(1, Math.ceil(n / 4));
    spectatorSplitPage = ((spectatorSplitPage + delta) % totalPages + totalPages) % totalPages;
    const base = spectatorSplitPage * 4;
    for (let i = 0; i < panes.length; i++) {
      panes[i].slotId = pickAt(base + i);
      panes[i].explicitTarget = true;
    }
  } else if (panes[0]) {
    const curIdx = Math.max(0, ids.indexOf(panes[0].slotId));
    panes[0].slotId = pickAt(curIdx + delta);
    panes[0].explicitTarget = true;
  }
  updateSpectatorTopbarUi();
  if (latestSnapshot) {
    syncPaneSelectors(latestSnapshot);
    renderSpectatorScoreboard(latestSnapshot, true);
  }
}

function applySpectatorLayout(layoutName, focusSlotId = null) {
  if (!isSpectatorApp) return;
  const nextLayout = (layoutName === 'split4' || layoutName === 'single') ? layoutName : 'broadcast';
  if (spectatorLayout !== 'single' && nextLayout === 'single') {
    prevSpectatorLayout = spectatorLayout;
  }
  const prevCam1 = panes.find((p) => !p.isAuto)?.slotId ?? defaultPlayerId;
  const prevCam2 = panes.find((p) => p.index === 2)?.slotId ?? null;
  const prevAuto = panes.find((p) => p.isAuto)?.slotId ?? null;
  const ids = getSortedAircraftIds(latestSnapshot);
  const seed = ids.length > 0 ? ids : [1, 2, 3, 4, 5, 6, 7, 8];

  spectatorLayout = nextLayout;
  panes = buildSpectatorPanes(nextLayout, focusSlotId != null ? focusSlotId : prevCam1, seed);
  if (nextLayout === 'broadcast') {
    if (prevAuto != null && panes[0]) panes[0].slotId = prevAuto;
    if (focusSlotId != null && panes[1]) {
      panes[1].slotId = focusSlotId;
      panes[1].explicitTarget = true;
    } else if (prevCam1 != null && panes[1] && seed.includes(prevCam1)) {
      panes[1].slotId = prevCam1;
    }
    if (prevCam2 != null && panes[2] && seed.includes(prevCam2) && prevCam2 !== panes[1]?.slotId) {
      panes[2].slotId = prevCam2;
    }
  }
  isSplit = panes.length > 1;
  playerPanes = [];
  spectatorPanes = panes.slice();
  primaryPlayerPane = panes[0];
  lastTargetListSig = '';
  spectatorAssigned = false;
  createPaneControls();
  computeViewports();
  updateToolbarLabels();
  updateSpectatorTopbarUi();
  if (latestSnapshot) {
    syncPaneSelectors(latestSnapshot);
    renderSpectatorScoreboard(latestSnapshot, true);
  }
}

function renderSpectatorScoreboard(snapshot, force = false) {
  if (!spectatorScoreboardEl) return;
  if (!isSpectatorApp || spectatorLayout !== 'broadcast') {
    spectatorScoreboardEl.classList.add('hidden');
    return;
  }
  spectatorScoreboardEl.classList.remove('hidden');
  const nowMs = performance.now();
  if (!force && nowMs - lastScoreboardDrawMs < 200) return;
  lastScoreboardDrawMs = nowMs;

  const mode = snapshot?.mode;
  const modeId = mode?.id || 'dogfight';
  const isTeamMode = mode ? mode.isTeamMode !== false : true;
  const isBalloon = modeId === 'balloon' || modeId === 'balloon_low';
  const isKing = modeId === 'king_hunt';
  const isBoss = modeId === 'boss_b29';
  const isDm = modeId === 'deathmatch';

  if (sbModeNameEl) {
    sbModeNameEl.textContent = mode?.name || mode?.shortName || 'DOGFIGHT';
  }
  if (sbTimerEl) {
    const match = snapshot?.match;
    if (match?.remainingSec != null) {
      sbTimerEl.textContent = formatClock(match.remainingSec);
    } else if (match?.elapsedSec != null) {
      sbTimerEl.textContent = `経過 ${formatClock(match.elapsedSec)}`;
    } else {
      sbTimerEl.textContent = '--:--';
    }
  }
  if (sbStatusEl) {
    const ss = snapshot?.startSeq;
    let label = 'LIVE';
    let cls = 'sb-status';
    if (snapshot?.match?.ended) {
      label = 'FINISHED';
      cls = 'sb-status ended';
    } else if (ss?.holdSec > 0) {
      label = ss.holdSec <= 3 ? `COUNT ${Math.ceil(ss.holdSec)}` : 'READY';
      cls = 'sb-status safe';
    } else if (ss?.safeSec > 0) {
      label = `セーフティ・オン ${Math.ceil(ss.safeSec)}s`;
      cls = 'sb-status safe';
    } else if (ss?.goFightSec > 0) {
      label = 'GO FIGHT!';
      cls = 'sb-status';
    } else if (!snapshot) {
      label = 'CONNECTING';
      cls = 'sb-status safe';
    }
    sbStatusEl.textContent = label;
    sbStatusEl.className = cls;
  }

  if (sbSubBarEl) {
    sbSubBarEl.innerHTML = '';
    if (isTeamMode && snapshot?.teams) {
      const blue = document.createElement('span');
      blue.className = 'sb-blue';
      blue.textContent = `BLUE ${snapshot.teams.blue ?? 0}`;
      const vs = document.createElement('span');
      vs.textContent = '-';
      const red = document.createElement('span');
      red.className = 'sb-red';
      red.textContent = `${snapshot.teams.red ?? 0} RED`;
      sbSubBarEl.append(blue, vs, red);
    } else if (isBalloon && mode?.balloonsTotal != null) {
      const rem = document.createElement('span');
      rem.textContent = `残風船 ${mode.balloonsRemaining ?? 0} / ${mode.balloonsTotal}`;
      sbSubBarEl.appendChild(rem);
    } else if (isKing) {
      const kingAc = mode?.kingId != null ? snapshot?.aircraft?.find((a) => a.id === mode.kingId) : null;
      const sp = document.createElement('span');
      sp.textContent = kingAc ? `👑 ACE: ${kingAc.name}` : '👑 ACE: 空位（次の撃墜で獲得）';
      sbSubBarEl.appendChild(sp);
    } else if (isBoss && Array.isArray(mode?.bosses)) {
      const aliveCnt = mode.bosses.filter((b) => b.alive).length;
      const sp = document.createElement('span');
      sp.textContent = `B-29 残存 ${aliveCnt} / ${mode.bosses.length}`;
      sbSubBarEl.appendChild(sp);
    } else if (isDm) {
      const sp = document.createElement('span');
      sp.textContent = 'FFA デスマッチ（自分以外は全員敵）';
      sbSubBarEl.appendChild(sp);
    }
  }

  if (sbBossBarEl) {
    if (isBoss && Array.isArray(mode?.bosses) && mode.bosses.length > 0) {
      sbBossBarEl.classList.remove('hidden');
      sbBossBarEl.innerHTML = '';
      for (const b of mode.bosses) {
        const item = document.createElement('div');
        item.className = `sb-boss-item${b.alive ? '' : ' dead'}`;
        const name = document.createElement('span');
        name.textContent = b.label || 'B-29';
        const track = document.createElement('div');
        track.className = 'sb-boss-track';
        const fill = document.createElement('div');
        fill.className = 'sb-boss-fill';
        const pct = b.maxHp > 0 ? Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100)) : 0;
        fill.style.width = `${pct.toFixed(1)}%`;
        track.appendChild(fill);
        const hpTxt = document.createElement('span');
        hpTxt.style.textAlign = 'right';
        hpTxt.textContent = b.alive ? `${Math.round(b.hp)}` : '撃墜';
        item.append(name, track, hpTxt);
        sbBossBarEl.appendChild(item);
      }
    } else {
      sbBossBarEl.classList.add('hidden');
    }
  }

  if (sbTheadRowEl) {
    const statLabel = isBalloon ? '風船' : isKing ? 'ACE' : isBoss ? '与ダメ' : 'K/D';
    sbTheadRowEl.innerHTML = `<th>#</th><th>機体</th><th>HP</th><th class="num">${statLabel}</th><th class="num">状態</th>`;
  }

  if (!sbTbodyEl) return;
  sbTbodyEl.innerHTML = '';
  const list = Array.isArray(snapshot?.aircraft) ? snapshot.aircraft.slice() : [];
  if (list.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.style.color = '#8ba0b5';
    td.style.padding = '12px 6px';
    td.textContent = '試合データを待機中...';
    tr.appendChild(td);
    sbTbodyEl.appendChild(tr);
    return;
  }

  const pStats = mode?.players || {};
  const scoreOf = (ac) => {
    const ps = pStats[ac.id] || {};
    if (isBalloon) return ps.popped || 0;
    if (isKing) return ps.kingTime || 0;
    if (isBoss) return ps.bossDamage || 0;
    return (ac.kills || 0) * 1000 - (ac.deaths || 0) * 10 + (ac.damageDealt || 0) * 0.01;
  };
  list.sort((a, b) => scoreOf(b) - scoreOf(a) || a.id - b.id);

  const watchedMap = new Map();
  for (const p of panes) {
    if (!watchedMap.has(p.slotId)) watchedMap.set(p.slotId, []);
    watchedMap.get(p.slotId).push(p.isAuto ? 'AUTO' : p.paneLabel);
  }
  const safeActive = (snapshot?.startSeq?.safeSec || 0) > 0;

  list.forEach((ac, idx) => {
    const tr = document.createElement('tr');
    const watchTags = watchedMap.get(ac.id) || [];
    tr.className = `sb-row${watchTags.length > 0 ? ' watched' : ''}${ac.alive ? '' : ' dead'}`;
    tr.title = `クリックで CAM-1 に #${ac.id} ${ac.name} を表示`;
    tr.addEventListener('click', () => {
      if (spectatorLayout === 'broadcast' && panes[1]) {
        panes[1].slotId = ac.id;
        panes[1].explicitTarget = true;
      } else if (panes[0]) {
        panes[0].slotId = ac.id;
        panes[0].explicitTarget = true;
      }
      updateSpectatorTopbarUi();
      syncPaneSelectors(latestSnapshot);
      renderSpectatorScoreboard(latestSnapshot, true);
    });

    const tdRank = document.createElement('td');
    tdRank.className = 'num';
    tdRank.textContent = String(idx + 1);

    const tdName = document.createElement('td');
    const nameWrap = document.createElement('span');
    nameWrap.className = 'sb-name-cell';
    const dot = document.createElement('span');
    const teamCls = isKing || isDm || isBoss ? 'ffa' : (ac.team === 'red' ? 'red' : 'blue');
    dot.className = `sb-team-dot ${teamCls}`;
    const nameTxt = document.createElement('span');
    const acePrefix = isKing && mode?.kingId === ac.id ? '👑' : '';
    const mobPrefix = ac.isMobile ? '📱' : '';
    const aiSuffix = ac.controller === 'ai' ? ' [AI]' : '';
    nameTxt.textContent = `${acePrefix}${mobPrefix}${ac.name}${aiSuffix}`;
    nameWrap.append(dot, nameTxt);
    for (const tag of watchTags) {
      const badge = document.createElement('span');
      badge.className = `sb-cam-tag${tag === 'AUTO' ? ' auto' : ''}`;
      badge.textContent = tag;
      nameWrap.appendChild(badge);
    }
    tdName.appendChild(nameWrap);

    const tdHp = document.createElement('td');
    const hpWrap = document.createElement('div');
    hpWrap.className = 'sb-hp-wrap';
    const hpBar = document.createElement('div');
    hpBar.className = 'sb-hp-bar';
    const hpFill = document.createElement('div');
    const hpPct = ac.maxHp > 0 ? Math.max(0, Math.min(100, (ac.hp / ac.maxHp) * 100)) : 0;
    hpFill.className = `sb-hp-fill${hpPct <= 30 ? ' low' : hpPct <= 60 ? ' mid' : ''}`;
    hpFill.style.width = `${ac.alive ? hpPct.toFixed(0) : 0}%`;
    hpBar.appendChild(hpFill);
    const hpNum = document.createElement('span');
    hpNum.style.fontFamily = 'monospace';
    hpNum.style.fontSize = '0.64rem';
    hpNum.textContent = ac.alive ? `${Math.round(hpPct)}%` : '0%';
    hpWrap.append(hpBar, hpNum);
    tdHp.appendChild(hpWrap);

    const tdStat = document.createElement('td');
    tdStat.className = 'num';
    const ps = pStats[ac.id] || {};
    if (isBalloon) tdStat.textContent = `${ps.popped || 0}`;
    else if (isKing) tdStat.textContent = `${(ps.kingTime || 0).toFixed(1)}s`;
    else if (isBoss) tdStat.textContent = `${ps.bossDamage || 0}`;
    else tdStat.textContent = `${ac.kills || 0}/${ac.deaths || 0}`;

    const tdState = document.createElement('td');
    tdState.className = 'num';
    const pill = document.createElement('span');
    let stTxt = 'AIR';
    let stCls = 'sb-state-pill air';
    if (!ac.alive) {
      stTxt = 'DOWN';
      stCls = 'sb-state-pill down';
    } else if (ac.rtbMode) {
      stTxt = 'RTB';
      stCls = 'sb-state-pill rtb';
    } else if (ac.onGround) {
      stTxt = safeActive ? 'SAFE' : 'GND';
      stCls = 'sb-state-pill';
    } else if (safeActive) {
      stTxt = 'SAFE';
      stCls = 'sb-state-pill rtb';
    }
    pill.className = stCls;
    pill.textContent = stTxt;
    tdState.appendChild(pill);

    tr.append(tdRank, tdName, tdHp, tdStat, tdState);
    sbTbodyEl.appendChild(tr);
  });
}

function computeViewports(w = null, h = null) {
  const vv = getVisibleViewport();
  const W = w || vv.w;
  const H = h || vv.h;
  if (isSpectatorApp) {
    const topY = SPEC_TOPBAR_H;
    const usableH = Math.max(1, H - topY);
    if (spectatorLayout === 'broadcast' && panes.length >= 3) {
      const halfW = Math.floor(W / 2);
      const halfH = Math.floor(usableH / 2);
      scoreboardRect = { x: 0, y: topY, w: halfW, h: halfH };
      panes[0].viewport = { x: halfW, y: topY, w: W - halfW, h: halfH };
      panes[1].viewport = { x: 0, y: topY + halfH, w: halfW, h: usableH - halfH };
      panes[2].viewport = { x: halfW, y: topY + halfH, w: W - halfW, h: usableH - halfH };
      if (spectatorScoreboardEl) {
        spectatorScoreboardEl.classList.remove('hidden');
        spectatorScoreboardEl.style.left = `${scoreboardRect.x}px`;
        spectatorScoreboardEl.style.top = `${scoreboardRect.y}px`;
        spectatorScoreboardEl.style.width = `${scoreboardRect.w}px`;
        spectatorScoreboardEl.style.height = `${scoreboardRect.h}px`;
      }
    } else if (spectatorLayout === 'split4' && panes.length >= 3) {
      spectatorScoreboardEl?.classList.add('hidden');
      const halfW = Math.floor(W / 2);
      const halfH = Math.floor(usableH / 2);
      const coords = [
        { x: 0, y: topY, w: halfW, h: halfH },
        { x: halfW, y: topY, w: W - halfW, h: halfH },
        { x: 0, y: topY + halfH, w: halfW, h: usableH - halfH },
        { x: halfW, y: topY + halfH, w: W - halfW, h: usableH - halfH },
      ];
      for (let i = 0; i < panes.length; i++) panes[i].viewport = coords[i];
    } else {
      spectatorScoreboardEl?.classList.add('hidden');
      if (panes[0]) panes[0].viewport = { x: 0, y: topY, w: W, h: usableH };
    }
    positionPaneBars(W);
    return;
  }
  spectatorScoreboardEl?.classList.add('hidden');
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
  if (!isSplit && !isSpectatorApp) return;

  for (const pane of panes) {
    const bar = document.createElement('div');
    bar.className = isSpectatorApp ? 'pane-bar spec-always' : 'pane-bar';

    const tag = document.createElement('span');
    tag.className = pane.isAuto ? 'pane-tag auto-tag' : 'pane-tag';
    tag.textContent = pane.paneLabel;
    bar.appendChild(tag);

    let targetSel = null;
    let typeSel = null;

    if (pane.role === 'spectator') {
      const stepPaneSlot = (delta) => {
        const ids = getSortedAircraftIds(latestSnapshot);
        if (ids.length === 0) return;
        const curIdx = Math.max(0, ids.indexOf(pane.slotId));
        pane.slotId = ids[((curIdx + delta) % ids.length + ids.length) % ids.length];
        pane.explicitTarget = true;
        if (pane.isAuto && autoCamEnabled) {
          autoCamEnabled = false;
        }
        updateSpectatorTopbarUi();
        if (latestSnapshot) {
          syncPaneSelectors(latestSnapshot);
          renderSpectatorScoreboard(latestSnapshot, true);
        }
      };

      const prevBtn = document.createElement('button');
      prevBtn.textContent = '◀';
      prevBtn.title = '前の機体へ';
      prevBtn.addEventListener('click', () => stepPaneSlot(-1));
      bar.appendChild(prevBtn);

      targetSel = document.createElement('select');
      targetSel.title = '観戦対象機体を選択';
      targetSel.addEventListener('change', () => {
        const sid = Number.parseInt(targetSel.value, 10);
        if (Number.isInteger(sid)) {
          pane.slotId = sid;
          pane.explicitTarget = true;
          if (pane.isAuto && autoCamEnabled) {
            autoCamEnabled = false;
          }
          updateSpectatorTopbarUi();
          renderSpectatorScoreboard(latestSnapshot, true);
        }
      });
      bar.appendChild(targetSel);

      const nextBtn = document.createElement('button');
      nextBtn.textContent = '▶';
      nextBtn.title = '次の機体へ';
      nextBtn.addEventListener('click', () => stepPaneSlot(1));
      bar.appendChild(nextBtn);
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

    if (isSpectatorApp) {
      const zBtn = document.createElement('button');
      if (spectatorLayout === 'single') {
        zBtn.textContent = '戻る';
        zBtn.title = 'マルチレイアウトへ戻る';
        zBtn.addEventListener('click', () => applySpectatorLayout(prevSpectatorLayout || 'broadcast', pane.slotId));
      } else {
        zBtn.textContent = '⛶';
        zBtn.title = 'この機体を1画面拡大';
        zBtn.addEventListener('click', () => applySpectatorLayout('single', pane.slotId));
      }
      bar.appendChild(zBtn);
    }

    paneControlsLayer.appendChild(bar);
    paneBarEls.push({ pane, bar, targetSel, typeSel, vBtn, sBtn });
  }
  positionPaneBars();
}

function positionPaneBars(totalW = null) {
  const W = totalW || getVisibleViewport().w;
  const debugBarOn = !isSpectatorApp && Boolean(serverRules.enableDebugToolbar);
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
  if ((!isSplit && !isSpectatorApp) || !snapshot?.aircraft?.length) return;
  const sig = snapshot.aircraft.map((a) => `${a.id}:${a.name}:${a.team}`).join('|');

  if (!spectatorAssigned && spectatorPanes.length > 0) {
    spectatorAssigned = true;
    const usedIds = new Set(playerPanes.map((p) => p.slotId));
    for (const sp of spectatorPanes) {
      if (sp.explicitTarget && snapshot.aircraft.some((a) => a.id === sp.slotId)) {
        usedIds.add(sp.slotId);
        continue;
      }
      if (sp.isAuto) {
        const picked = pickAutoCamSlot(snapshot, false);
        if (picked != null) {
          sp.slotId = picked;
          usedIds.add(picked);
          continue;
        }
      }
      const nextUnused = snapshot.aircraft.find((a) => !usedIds.has(a.id));
      if (nextUnused) {
        sp.slotId = nextUnused.id;
        usedIds.add(nextUnused.id);
      } else {
        sp.slotId = snapshot.aircraft[sp.index % snapshot.aircraft.length].id;
      }
    }
    if (isSpectatorApp) updateSpectatorTopbarUi();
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

if (isSpectatorApp) {
  btnView.style.display = 'none';
  btnSimpleHud.style.display = 'none';
  aircraftSelect.style.display = 'none';
  btnRespawn.style.display = 'none';
  btnNextCam.style.display = 'none';
  specLayoutBtns.broadcast?.addEventListener('click', () => applySpectatorLayout('broadcast'));
  specLayoutBtns.split4?.addEventListener('click', () => applySpectatorLayout('split4'));
  specLayoutBtns.single?.addEventListener('click', () => applySpectatorLayout('single'));
  specPagePrev?.addEventListener('click', () => stepSpectatorPage(-1));
  specPageNext?.addEventListener('click', () => stepSpectatorPage(1));
  specAutoToggle?.addEventListener('click', () => {
    autoCamEnabled = !autoCamEnabled;
    if (autoCamEnabled) autoCamTimer = 0;
    updateSpectatorTopbarUi();
  });
  specAutoNext?.addEventListener('click', () => advanceAutoCamNow(latestSnapshot));
  specViewAll?.addEventListener('click', () => {
    const anyCockpit = panes.some((p) => p.viewMode === 'cockpit');
    const nextView = anyCockpit ? 'chase' : 'cockpit';
    for (const p of panes) p.viewMode = nextView;
    updatePaneBarLabels();
  });
  document.getElementById('spec-end-match')?.addEventListener('click', () => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'endMatch' }));
  });
  specFullscreen?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });
} else if (isSplit) {
  btnView.style.display = 'none';
  btnSimpleHud.style.display = 'none';
  aircraftSelect.style.display = 'none';
  btnRespawn.style.display = 'none';
  btnNextCam.style.display = spectatorPanes.length > 0 ? 'inline-block' : 'none';
}

function updateToolbarLabels() {
  if (miniToolbar) {
    miniToolbar.style.display = !isSpectatorApp && serverRules.enableDebugToolbar ? 'flex' : 'none';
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
updateSpectatorTopbarUi();
if (isSpectatorApp) renderSpectatorScoreboard(null, true);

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

attachViewportSync({
  container: gameContainer,
  onResize: (w, h) => {
    renderer.resize(w, h);
    hud.resize(w, h);
    computeViewports(w, h);
    touchControls.updateOrientationGuard(w, h);
  },
});

// Prevent mobile Chrome from turning play touches/drags into page scroll or address-bar reveals
const preventPlayTouch = (e) => {
  if (e.target?.closest?.('#mini-toolbar, #spectator-topbar, #spectator-scoreboard, #pane-controls-layer, #rotate-overlay, #audio-banner, #pause-menu-overlay, #result-overlay')) {
    return;
  }
  e.preventDefault();
};
gameContainer?.addEventListener('touchstart', preventPlayTouch, { passive: false });
gameContainer?.addEventListener('touchmove', preventPlayTouch, { passive: false });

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
    const targetPane = isSpectatorApp && spectatorLayout === 'broadcast'
      ? (spectatorPanes[1] || spectatorPanes[0])
      : spectatorPanes[0];
    cycleSpectatorTarget(targetPane);
    if (isSpectatorApp) {
      updateSpectatorTopbarUi();
      renderSpectatorScoreboard(latestSnapshot, true);
    }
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
    toggleView: Boolean(pad.buttons[8]?.pressed || pad.buttons[11]?.pressed), // BACK / R3: view toggle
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
      audioList[0]?.playSignal('chime');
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
      audioList[0]?.playSignal('chime');
      if (evt.kingId == null) {
        modeToast = { text: '👑 ACE 空位（次の撃墜で獲得！）', color: '#ffd24d', timer: 2.2 };
      } else if (evt.kingId === primaryPlayerPane.slotId) {
        modeToast = { text: '👑 あなたが ACE！全快＆弾数無制限！', color: '#ffd24d', timer: 2.6 };
      } else {
        modeToast = { text: `👑 NEW ACE: ${evt.kingName || ''}`, color: '#ffe082', timer: 2.2 };
      }
    } else if (evt.type === 'takeoffGo') {
      audioList[0]?.playSignal('takeoff');
    } else if (evt.type === 'goFight') {
      audioList[0]?.playSignal('fight');
    } else if (evt.type === 'landingGrade') {
      audioList[0]?.playSignal('chime');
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
    const preserveController = Boolean(quickLaunch && Array.isArray(quickLaunch.customSlots));
    if (isSpectatorApp) {
      ws.send(JSON.stringify({ type: 'hello', role: 'spectator', name: pilotName || 'Spectator' }));
    } else if (isSplit) {
      ws.send(JSON.stringify({
        type: 'hello',
        role: 'split',
        slotIds: playerPanes.map((p) => p.slotId),
        spectatorPanes: spectatorPanes.length,
        name: pilotName || 'Split Host',
        preserveController,
      }));
    } else {
      ws.send(JSON.stringify({
        type: 'hello',
        role: 'player',
        slotId: primaryPlayerPane.slotId,
        name: pilotName,
        preserveController,
      }));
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
        syncResultActionButtons();
      }
    } else if (msg.type === 'returnToLobby') {
      if (!isSpectatorApp) {
        location.href = './wing.html?connect=1';
      }
    } else if (msg.type === 'startMode' && msg.startMode) {
      startMode = msg.startMode;
      updateToolbarLabels();
    } else if (msg.type === 'state') {
      latestSnapshot = msg;
      if (msg.startMode) startMode = msg.startMode;
      if (msg.ai) aiState = msg.ai;
      if (msg.rules) serverRules = { ...serverRules, ...msg.rules };

      if (isSplit || isSpectatorApp) {
        syncPaneSelectors(msg);
      } else {
        const selfData = msg.aircraft?.find((a) => a.id === primaryPlayerPane.slotId) || msg.aircraft?.[0];
        if (selfData) {
          if (selfData.id !== primaryPlayerPane.slotId) {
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
    audioList[0]?.playSignal('tick');
  }
  lastCountdownTick = curTick;
  for (const pane of panes) {
    if (pane.hitMarkerTimer > 0) pane.hitMarkerTimer = Math.max(0, pane.hitMarkerTimer - dt);
  }

  if (isSpectatorApp) {
    updateAutoCam(latestSnapshot, dt);
    renderSpectatorScoreboard(latestSnapshot, false);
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
    const debugBarOn = !isSpectatorApp && Boolean(serverRules.enableDebugToolbar);
    const topToolbarClear = isSpectatorApp
      ? 36
      : debugBarOn && isTopRight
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
      paneLabel: isSplit || isSpectatorApp ? pane.paneLabel : '',
      isSplit,
      touchLayout: touchEnabled,
      topToolbarClear,
      pingMs: i === 0 ? pingMs : -1,
      hitMarkerTimer: pane.hitMarkerTimer,
      startSeq: latestSnapshot?.startSeq || null,
      finishOverlay,
    });
  }
  if (isSpectatorApp && spectatorLayout === 'broadcast') {
    hud.drawSplitDividers([scoreboardRect, ...panes.map((p) => p.viewport)]);
  } else if (isSplit) {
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

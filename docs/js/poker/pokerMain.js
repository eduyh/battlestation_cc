// Client controller for BATTLE STATION : POKER (LAN WebSocket + Offline AI + Server Spectator Broadcast)
import {
  POKER_AI_SKILL_LABELS,
  POKER_MAX_SEATS,
  POKER_RANK_LABEL,
  POKER_SUIT_SYMBOL,
  PokerTable,
  computePokerAiDecision,
  evaluatePartialHand,
  normalizePokerAiSkill,
  parseCard,
  verifyDeckCommitment,
} from '../../games/poker/PokerEngine.js';
import { attachViewportSync } from '../viewportSync.js';
import { PokerAudio } from './pokerAudio.js';
import { PokerRenderer } from './pokerRenderer.js';

const container = document.getElementById('game-container');
const glCanvas = document.getElementById('gl-canvas');
const seatLayer = document.getElementById('poker-seat-layer');
const connPill = document.getElementById('pk-conn-pill');
const btnMode = document.getElementById('btn-pk-mode');
const btnSpectate = document.getElementById('btn-pk-spectate');
const btnView = document.getElementById('btn-pk-view');
const btnSeats = document.getElementById('btn-pk-seats');
const btnAudit = document.getElementById('btn-pk-audit');
const btnHands = document.getElementById('btn-pk-hands');
const btnAudio = document.getElementById('btn-pk-audio');

const ledger = document.getElementById('pk-ledger');
const btnLedgerToggle = document.getElementById('btn-pk-ledger-toggle');
const ledgerThHand = document.getElementById('pk-ledger-th-hand');
const ledgerBody = document.getElementById('pk-ledger-body');
const ledgerTotal = document.getElementById('pk-ledger-total');
const ledgerPot = document.getElementById('pk-ledger-pot');

const upcomingPanel = document.getElementById('pk-upcoming-panel');
const upcomingBody = document.getElementById('pk-upcoming-body');

const phaseEl = document.getElementById('pk-phase');
const potEl = document.getElementById('pk-pot');
const blindsEl = document.getElementById('pk-blinds');
const statusBanner = document.getElementById('pk-status-banner');
const boardEl = document.getElementById('pk-board');
const hashBar = document.getElementById('poker-hash-bar');

const pokerDock = document.getElementById('poker-dock');
const myCardsEl = document.getElementById('pk-my-cards');
const myNameEl = document.getElementById('pk-my-name');
const myChipsEl = document.getElementById('pk-my-chips');
const myRankEl = document.getElementById('pk-my-rank');
const btnPeek = document.getElementById('btn-pk-peek');
const raisePanel = document.getElementById('pk-raise-panel');
const raiseTitle = document.getElementById('pk-raise-title');
const betRange = document.getElementById('pk-bet-range');
const betVal = document.getElementById('pk-bet-val');
const btnMinus = document.getElementById('btn-bet-minus');
const btnPlus = document.getElementById('btn-bet-plus');
const btnMin = document.getElementById('btn-bet-min');
const btnHalf = document.getElementById('btn-bet-half');
const btnPot = document.getElementById('btn-bet-pot');
const btnAllin = document.getElementById('btn-bet-allin');
const btnFold = document.getElementById('btn-pk-fold');
const btnCall = document.getElementById('btn-pk-call');
const btnRaise = document.getElementById('btn-pk-raise');
const btnNext = document.getElementById('btn-pk-next');

const specBar = document.getElementById('pk-spec-bar');
const specTitle = document.getElementById('pk-spec-title');
const btnSpecHands = document.getElementById('btn-spec-hands');
const btnSpecUpcoming = document.getElementById('btn-spec-upcoming');
const btnSpecNext = document.getElementById('btn-spec-next');
const btnSpecReset = document.getElementById('btn-spec-reset');
const btnSpecJoin = document.getElementById('btn-spec-join');

const seatModal = document.getElementById('pk-seat-modal');
const seatGrid = document.getElementById('pk-seat-grid');
const lanUrlEl = document.getElementById('pk-lan-url');
const nameIn = document.getElementById('pk-name-in');
const teamIn = document.getElementById('pk-team-in');
const aiSkillIn = document.getElementById('pk-ai-skill-in');
const classIn = document.getElementById('pk-class-in');
const countIn = document.getElementById('pk-count-in');
const btnApplyCfg = document.getElementById('btn-pk-apply-cfg');
const btnReset = document.getElementById('btn-pk-reset');
const btnStartHand = document.getElementById('btn-pk-start-hand');
const btnSeatClose = document.getElementById('btn-pk-seat-close');

const auditModal = document.getElementById('pk-audit-modal');
const auditBody = document.getElementById('pk-audit-body');
const btnAuditClose = document.getElementById('btn-pk-audit-close');
const handsModal = document.getElementById('pk-hands-modal');
const btnHandsClose = document.getElementById('btn-pk-hands-close');

const renderer = new PokerRenderer(glCanvas);
const audio = new PokerAudio();

const qs = new URLSearchParams(location.search);
const launchMode = qs.get('mode') || ''; // 'quick' | 'lan' | ''
const isQuickMode = launchMode === 'quick';
const remoteServerParam = qs.get('server') || '';
const startInSpectate = qs.get('spectate') === '1';
const startRevealHands = qs.get('revealHands') !== '0';
const startShowUpcoming = qs.get('showUpcoming') === '1';
const startSeats = Math.max(2, Math.min(POKER_MAX_SEATS, Number(qs.get('seats')) || 6));
const startAiSkill = normalizePokerAiSkill(qs.get('aiSkill') || 'normal_passive');
const startTeamParam = qs.get('team') || 'random';
const startChips = Math.max(100, Number(qs.get('chips')) || 1000);
const startSb = Math.max(1, Number(qs.get('sb')) || 10);
const startBb = Math.max(startSb * 2, Number(qs.get('bb')) || startSb * 2);
const startName = (qs.get('name') || '').trim().slice(0, 16);
const startClass = ['officer', 'rifleman', 'sniper', 'gunner'].includes(qs.get('class')) ? qs.get('class') : 'officer';
const startSeatParam = qs.has('seat') ? Number(qs.get('seat')) : -1;

let transportMode = 'offline'; // 'lan' | 'offline'
let ws = null;
let lanUrls = [];
let yourSeat = startInSpectate ? -1 : (startSeatParam >= 0 && startSeatParam < POKER_MAX_SEATS ? startSeatParam : 0);
let isSpectator = startInSpectate;
let isBusted = false;
let isServerHost = true; // true on offline or local localhost server
let specRevealHands = startRevealHands;
let specShowUpcoming = startShowUpcoming;
let state = null;
let viewMode = startInSpectate ? 'overview' : 'seat';
let hideHand = false;
let lastActionSeq = -1;
let lastActingSeat = -2;
let lastTurnSoundSeq = -1;

// Local offline simulation table (randomly picks US 'blue' or German 'red' squad!)
const localTable = new PokerTable({
  stepRunout: true,
  startingChips: startChips,
  smallBlind: startSb,
  bigBlind: startBb,
  aiSkill: startAiSkill,
  tableTeam: (startTeamParam === 'blue' || startTeamParam === 'red') ? startTeamParam : undefined,
});
if (nameIn && startName) nameIn.value = startName;
if (classIn) classIn.value = startClass;
if (aiSkillIn) aiSkillIn.value = startAiSkill;
if (countIn) countIn.value = String(startSeats);
if (teamIn && ['random', 'blue', 'red'].includes(startTeamParam)) teamIn.value = startTeamParam;
if (!startInSpectate) {
  const seatIdx = startSeatParam >= 0 && startSeatParam < POKER_MAX_SEATS ? startSeatParam : 0;
  localTable.sit(seatIdx, { controller: 'human', name: startName || 'あなた', team: localTable.tableTeam, classId: startClass });
}
localTable.fillAi(startSeats);
let localAiTimer = 0;

const PHASE_JA = {
  waiting: '待機中',
  preflop: 'プリフロップ',
  flop: 'フロップ',
  turn: 'ターン',
  river: 'リバー',
  showdown: 'ショーダウン',
};

function fmtMiniCardHtml(code) {
  const c = parseCard(code);
  if (!c) return '<span class="pk-mini-blk">??</span>';
  const red = c.suit === 'h' || c.suit === 'd';
  return `<span class="${red ? 'pk-mini-red' : 'pk-mini-blk'}">${POKER_SUIT_SYMBOL[c.suit]}${POKER_RANK_LABEL[c.rank]}</span>`;
}

function makeCardEl(code, large = false, highlight = false) {
  const div = document.createElement('div');
  if (code === undefined) {
    div.className = `pk-card empty${large ? ' lg' : ''}`;
    return div;
  }
  if (code === null) {
    div.className = `pk-card back${large ? ' lg' : ''}`;
    div.textContent = '★';
    return div;
  }
  const c = parseCard(code);
  const red = c && (c.suit === 'h' || c.suit === 'd');
  div.className = `pk-card${red ? ' red' : ''}${large ? ' lg' : ''}${highlight ? ' win' : ''}`;
  const rk = document.createElement('div');
  rk.className = 'rk';
  rk.textContent = c ? POKER_RANK_LABEL[c.rank] : '?';
  const st = document.createElement('div');
  st.className = 'st';
  st.textContent = c ? POKER_SUIT_SYMBOL[c.suit] : '?';
  div.append(rk, st);
  return div;
}

function getLocalSnapshot() {
  const me = yourSeat >= 0 ? localTable.seats[yourSeat] : null;
  const busted = Boolean(me?.occupied && me.chips <= 0 && (!me.inHand || localTable.phase === 'showdown' || localTable.phase === 'waiting'));
  const spectating = Boolean(isSpectator || yourSeat < 0 || busted);
  const revealAll = Boolean(spectating && specRevealHands);
  const includeUp = Boolean(spectating && specShowUpcoming);
  return {
    state: localTable.getSnapshotForSeat(yourSeat, { revealAllHands: revealAll, includeUpcoming: includeUp }),
    busted,
    spectating,
  };
}

function refreshOffline() {
  const snap = getLocalSnapshot();
  isBusted = snap.busted;
  isSpectator = snap.spectating;
  isServerHost = true;
  if (isBusted && viewMode === 'seat') viewMode = 'overview';
  syncFromState(snap.state);
}

function toggleHideHand() {
  hideHand = !hideHand;
  if (state) syncFromState(state);
}

function getPresetValues() {
  const legal = state?.legal;
  if (!legal) return null;
  const clampV = (x) => Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(x)));
  return {
    min: legal.minRaiseTo,
    half: clampV((state.currentBet || 0) + (state.pot || 0) * 0.5),
    pot: clampV((state.currentBet || 0) + (state.pot || 0)),
    allin: legal.maxRaiseTo,
  };
}

function setBetAmount(rawVal) {
  const legal = state?.legal;
  if (!legal || !(legal.canBet || legal.canRaise)) return;
  const me = yourSeat >= 0 ? state?.seats?.[yourSeat] : null;
  const v = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(Number(rawVal) || legal.minRaiseTo)));
  if (betRange) {
    betRange.min = String(legal.minRaiseTo);
    betRange.max = String(legal.maxRaiseTo);
    betRange.value = String(v);
  }
  const added = Math.max(0, v - (me?.bet || 0));
  const isAllIn = v >= legal.maxRaiseTo;
  if (raiseTitle) {
    raiseTitle.textContent = legal.canBet ? 'ベット額（下のボタンで確定）' : 'レイズ額（下のボタンで確定）';
  }
  if (betVal) {
    betVal.textContent = isAllIn ? `ALL-IN $${v}` : `$${v} (追加+$${added})`;
  }
  if (btnRaise) {
    btnRaise.textContent = isAllIn
      ? `オールイン $${v} 確定`
      : `${legal.canBet ? 'ベット' : 'レイズ'} $${v} 確定`;
    btnRaise.classList.toggle('is-allin', isAllIn);
  }
  const presets = getPresetValues();
  if (presets) {
    btnMin?.classList.toggle('active', v === presets.min && !isAllIn);
    btnHalf?.classList.toggle('active', v === presets.half && v !== presets.min && !isAllIn);
    btnPot?.classList.toggle('active', v === presets.pot && v !== presets.min && v !== presets.half && !isAllIn);
    btnAllin?.classList.toggle('active', isAllIn);
  }
}

function sendLan(payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function emitAction(action, amount = 0) {
  audio.unlock();
  if (transportMode === 'lan') {
    sendLan({ type: 'pokerAction', action, amount });
  } else {
    localTable.applyAction(yourSeat, action, amount);
    localAiTimer = 0;
    refreshOffline();
  }
}

function startOrNextHand() {
  audio.unlock();
  if (transportMode === 'lan') {
    sendLan({ type: 'pokerNextHand' });
  } else {
    localTable.startHand();
    localAiTimer = 0;
    refreshOffline();
  }
}

function resetGame() {
  audio.unlock();
  if (transportMode === 'lan') {
    sendLan({ type: 'pokerReset' });
  } else {
    localTable.resetAllChips({ rerollTeam: true });
    isBusted = false;
    refreshOffline();
  }
}

function enterSpectator() {
  isSpectator = true;
  viewMode = 'overview';
  if (transportMode === 'lan') {
    sendLan({ type: 'pokerSpectate', revealHands: specRevealHands, showUpcoming: specShowUpcoming });
  } else {
    if (yourSeat >= 0) {
      localTable.leave(yourSeat);
      yourSeat = -1;
    }
    refreshOffline();
  }
}

function pushSpectatorOpts() {
  if (transportMode === 'lan') {
    sendLan({ type: 'pokerSetSpectatorOpts', revealHands: specRevealHands, showUpcoming: specShowUpcoming });
  } else {
    refreshOffline();
  }
}

function handleAudioForEvent(prevSeq, nextState) {
  if (!nextState || nextState.actionSeq === prevSeq) return;
  const ev = nextState.lastEvent;
  if (!ev) return;
  if (ev.type === 'handStart') audio.playShuffle();
  else if (ev.type === 'flop' || ev.type === 'turn' || ev.type === 'river') audio.playCardFlip();
  else if (ev.type === 'check') audio.playCheckKnock();
  else if (ev.type === 'fold') audio.playFoldSwoosh();
  else if (ev.type === 'call' || ev.type === 'bet') audio.playChipBet(false);
  else if (ev.type === 'raise' || ev.type === 'allin') audio.playChipBet(true);
  else if (ev.type === 'showdown' || ev.type === 'win') audio.playWinFanfare();
}

function renderLedger(st) {
  if (!ledgerBody || !st) return;
  const showHandCol = Boolean((isSpectator && specRevealHands) || (st.phase === 'showdown' && st.showdownRevealed));
  if (ledgerThHand) ledgerThHand.classList.toggle('hidden', !showHandCol);
  ledgerBody.innerHTML = '';
  for (const s of st.seats) {
    if (!s.occupied) continue;
    const tr = document.createElement('tr');
    const isAct = st.actingSeat === s.seat;
    const isWin = st.winners?.some((w) => w.seat === s.seat);
    if (isAct) tr.classList.add('acting');
    if (isWin) tr.classList.add('winner');
    if (s.seat === yourSeat) tr.classList.add('mine');
    if (s.busted) tr.classList.add('busted');
    else if (s.folded) tr.classList.add('folded');

    const role = s.seat === st.dealerSeat ? ' D' : (s.seat === st.sbSeat ? ' SB' : (s.seat === st.bbSeat ? ' BB' : ''));
    const statusTxt = s.busted ? '破産'
      : (isWin ? 'WIN'
        : (s.folded ? '降り'
          : (s.allIn ? 'ALL'
            : (isAct ? '▶' : (s.lastAction || '')))));
    const handCell = showHandCol
      ? `<td>${s.holeCards?.length === 2 && s.holeCards[0] && !s.folded ? `${fmtMiniCardHtml(s.holeCards[0])} ${fmtMiniCardHtml(s.holeCards[1])}` : '—'}</td>`
      : '';
    tr.innerHTML = `<td>${s.seat + 1}.${s.name}${role}</td><td class="num">$${s.chips}</td><td class="num">${s.bet > 0 ? `$${s.bet}` : '—'}</td>${handCell}<td>${statusTxt}</td>`;
    ledgerBody.appendChild(tr);
  }
  if (ledgerTotal) ledgerTotal.textContent = `総チップ $${st.totalChipsInPlay || 0}`;
  if (ledgerPot) ledgerPot.textContent = `POT $${st.pot || 0}`;
}

function renderUpcoming(st) {
  const show = Boolean(isSpectator && isServerHost && specShowUpcoming && st?.upcoming && st.phase !== 'waiting' && st.phase !== 'showdown');
  if (upcomingPanel) upcomingPanel.classList.toggle('hidden', !show);
  if (!show || !upcomingBody) return;
  const up = st.upcoming;
  const chip = (code, isBurn = false) => {
    const c = parseCard(code);
    if (!c) return '';
    const red = !isBurn && (c.suit === 'h' || c.suit === 'd');
    return `<span class="pk-up-chip${red ? ' red' : ''}${isBurn ? ' burn' : ''}">${POKER_SUIT_SYMBOL[c.suit]}${POKER_RANK_LABEL[c.rank]}</span>`;
  };
  const rows = [];
  if (up.flop?.length) rows.push(`<div class="pk-up-row"><span>フロップ</span><div class="pk-up-cards">${up.flop.map((x) => chip(x)).join('')}</div></div>`);
  if (up.turn) rows.push(`<div class="pk-up-row"><span>ターン</span><div class="pk-up-cards">${chip(up.turn)}</div></div>`);
  if (up.river) rows.push(`<div class="pk-up-row"><span>リバー</span><div class="pk-up-cards">${chip(up.river)}</div></div>`);
  if (up.burns?.length) rows.push(`<div class="pk-up-row"><span>バーン</span><div class="pk-up-cards">${up.burns.map((x) => chip(x, true)).join('')}</div></div>`);
  if (up.remaining?.length) {
    rows.push(`<div style="border-top:1px solid rgba(255,255,255,0.16);padding-top:4px;font-size:0.68rem;color:#9fc6e8;">山札残り ${up.remaining.length}枚（先頭順）</div>`);
    rows.push(`<div class="pk-up-cards">${up.remaining.map((x) => chip(x)).join('')}</div>`);
  }
  upcomingBody.innerHTML = rows.join('');
}

function syncFromState(nextState) {
  if (!nextState) return;
  const prevSeq = lastActionSeq;
  handleAudioForEvent(prevSeq, nextState);
  lastActionSeq = nextState.actionSeq;
  state = nextState;

  const isNewTurn = !isSpectator && state.actingSeat === yourSeat && state.actingSeat !== lastActingSeat;
  if (isNewTurn && state.actionSeq !== lastTurnSoundSeq) {
    audio.playTurnChime();
    lastTurnSoundSeq = state.actionSeq;
  }
  lastActingSeat = state.actingSeat;

  // Center board & pot
  if (phaseEl) phaseEl.textContent = `H#${state.handId} ${PHASE_JA[state.phase] || state.phase}`;
  if (potEl) potEl.textContent = `POT $${state.pot}`;
  if (blindsEl) blindsEl.textContent = `${state.smallBlind}/${state.bigBlind}`;

  const winCardSet = new Set();
  if (state.phase === 'showdown' && state.showdownRevealed && state.winners?.length) {
    for (const c of state.winners[0].cards || []) winCardSet.add(c);
  }
  if (boardEl) {
    boardEl.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const code = state.communityCards[i];
      boardEl.appendChild(makeCardEl(code, false, Boolean(code && winCardSet.has(code))));
    }
  }
  if (hashBar) {
    hashBar.textContent = state.deckHash ? `SHA256: ${state.deckHash.slice(0, 14)}… (クリックで検証)` : 'SHA256: 開始前';
  }

  // Top-left Ledger & Top-right Upcoming panel
  renderLedger(state);
  renderUpcoming(state);

  // Switch between Active Player Dock & Spectator / Game Over Bar
  if (pokerDock) pokerDock.classList.toggle('hidden', isSpectator);
  if (specBar) specBar.classList.toggle('hidden', !isSpectator);
  if (btnSpectate) {
    btnSpectate.textContent = isSpectator ? '観戦中' : '観戦モード';
    btnSpectate.classList.toggle('active', isSpectator);
  }
  if (btnView) btnView.textContent = viewMode === 'seat' ? '視点: 席' : '視点: 俯瞰';

  // Status banner
  const me = yourSeat >= 0 ? state.seats[yourSeat] : null;
  const legal = state.legal;
  const isTurn = Boolean(!isSpectator && me?.occupied && state.actingSeat === yourSeat && legal?.canFold);
  const canStart = state.phase === 'waiting' || state.phase === 'showdown';

  if (statusBanner) {
    statusBanner.className = '';
    if (state.tournamentWinner) {
      statusBanner.classList.add('winner');
      statusBanner.textContent = `🏆 優勝: ${state.tournamentWinner.name}（$${state.tournamentWinner.chips}）！`;
    } else if (isBusted) {
      statusBanner.classList.add('gameover');
      statusBanner.textContent = '💀 破産 — GAME OVER（観戦モードで手札を見られます）';
    } else if (state.phase === 'showdown' && state.winners?.length) {
      const w = state.winners[0];
      statusBanner.classList.add('winner');
      statusBanner.textContent = `🏆 ${w.name} 勝利！ (+$${w.amount}${w.handName ? `・${w.handName}` : ''})`;
    } else if (state.phase === 'waiting') {
      statusBanner.textContent = 'ハンド開始を押して配牌';
    } else if (isTurn) {
      statusBanner.classList.add('my-turn');
      statusBanner.textContent = 'あなたのターン！アクションを選択';
    } else if (state.actingSeat >= 0 && state.seats[state.actingSeat]?.occupied) {
      statusBanner.textContent = `${state.seats[state.actingSeat].name} が思考中…`;
    } else {
      statusBanner.textContent = 'カードを展開中…';
    }
  }

  // Spectator bar controls
  if (isSpectator) {
    if (specTitle) {
      specTitle.className = `pk-spec-title${isBusted ? ' gameover' : ''}`;
      if (state.tournamentWinner) specTitle.textContent = `🏆 決着！優勝: ${state.tournamentWinner.name}`;
      else if (isBusted) specTitle.textContent = '💀 破産 — GAME OVER（観戦モード）';
      else specTitle.textContent = isServerHost ? '📺 サーバ観戦モード' : '📺 観戦モード';
    }
    if (btnSpecHands) {
      btnSpecHands.textContent = `手札表示: ${specRevealHands ? 'ON' : 'OFF'}`;
      btnSpecHands.classList.toggle('active', specRevealHands);
    }
    if (btnSpecUpcoming) {
      btnSpecUpcoming.classList.toggle('hidden', !isServerHost);
      btnSpecUpcoming.textContent = `以降のカード: ${specShowUpcoming ? 'ON' : 'OFF'}`;
      btnSpecUpcoming.classList.toggle('active', specShowUpcoming);
    }
    if (btnSpecNext) btnSpecNext.disabled = !canStart || Boolean(state.tournamentWinner);
  }

  // Active player dock
  const hasRealHole = Boolean(me?.holeCards?.length >= 2 && me.holeCards[0]);
  if (myCardsEl) {
    myCardsEl.innerHTML = '';
    if (me?.holeCards?.length >= 2) {
      const c0 = hideHand ? null : me.holeCards[0];
      const c1 = hideHand ? null : me.holeCards[1];
      myCardsEl.appendChild(makeCardEl(c0, true, Boolean(!hideHand && c0 && winCardSet.has(c0))));
      myCardsEl.appendChild(makeCardEl(c1, true, Boolean(!hideHand && c1 && winCardSet.has(c1))));
    } else {
      myCardsEl.appendChild(makeCardEl(undefined, true));
      myCardsEl.appendChild(makeCardEl(undefined, true));
    }
  }
  if (btnPeek) {
    btnPeek.classList.toggle('hidden', !hasRealHole);
    btnPeek.classList.toggle('hidden-hand', hideHand);
    btnPeek.textContent = hideHand ? '手札を見る' : '手札を隠す';
  }
  if (myNameEl) myNameEl.textContent = me?.occupied ? `席${me.seat + 1} ${me.name}` : '未着席';
  if (myChipsEl) myChipsEl.textContent = me?.occupied ? `$${me.chips}` : '—';
  if (myRankEl) {
    if (hideHand && hasRealHole) myRankEl.textContent = '手札非表示（タップで確認）';
    else if (me?.winningHand?.name) myRankEl.textContent = `役: ${me.winningHand.name}`;
    else if (hasRealHole) {
      const ev = evaluatePartialHand([...me.holeCards, ...state.communityCards]);
      myRankEl.textContent = ev.name;
    } else {
      myRankEl.textContent = '—';
    }
  }

  if (btnFold) { btnFold.classList.toggle('hidden', canStart); btnFold.disabled = !isTurn; }
  if (btnCall) {
    btnCall.classList.toggle('hidden', canStart);
    btnCall.disabled = !isTurn;
    btnCall.textContent = legal?.canCheck ? 'チェック' : `コール $${legal?.callAmount || 0}`;
  }
  if (btnRaise) {
    const canAgg = Boolean(isTurn && (legal?.canBet || legal?.canRaise));
    btnRaise.classList.toggle('hidden', canStart);
    btnRaise.disabled = !canAgg;
    if (!canAgg) {
      btnRaise.textContent = legal?.canBet ? 'ベット' : 'レイズ';
      btnRaise.classList.remove('is-allin');
    }
  }
  const showRaisePanel = Boolean(isTurn && (legal?.canBet || legal?.canRaise));
  if (raisePanel) raisePanel.classList.toggle('hidden', !showRaisePanel);
  if (showRaisePanel) {
    const targetVal = isNewTurn ? legal.minRaiseTo : (Number(betRange?.value) || legal.minRaiseTo);
    setBetAmount(targetVal);
  }
  if (btnNext) {
    btnNext.classList.toggle('hidden', !canStart);
    btnNext.textContent = state.tournamentWinner ? '新規ゲーム開始' : (state.phase === 'waiting' ? 'ハンド開始' : '次のハンドへ');
  }

  if (!seatModal?.classList.contains('hidden')) renderSeatModal();
  if (!auditModal?.classList.contains('hidden')) renderAuditModal();
}

function renderSeatModal() {
  if (!seatGrid || !state) return;
  if (aiSkillIn && state.aiSkill) aiSkillIn.value = normalizePokerAiSkill(state.aiSkill);
  if (lanUrlEl) {
    const teamLbl = state.tableTeam === 'red' ? '独軍 (GER)' : '米軍 (US)';
    const connTxt = transportMode === 'lan' && lanUrls.length
      ? `スマホ参加URL (同一Wi-Fi): ${lanUrls.map((u) => `${u}poker.html`).join(' / ')}`
      : (transportMode === 'lan' ? 'LANサーバ接続中' : 'オフライン（対AIモード）');
    lanUrlEl.textContent = `今卓: ${teamLbl}で統一 ｜ ${connTxt}`;
  }
  seatGrid.innerHTML = '';
  for (let i = 0; i < POKER_MAX_SEATS; i++) {
    const s = state.seats[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pk-seat-card${i === yourSeat ? ' mine' : (s.controller === 'human' ? ' human' : '')}`;
    btn.innerHTML = `<div><b>席${i + 1}</b> ${s.occupied ? (s.controller === 'human' ? '[人]' : '[AI]') : '[空席]'}</div>`
      + `<div>${s.occupied ? s.name : 'クリックで着席'}</div>`
      + `<div style="font-family:monospace;color:#ffe08a;">${s.occupied ? `$${s.chips}${s.busted ? ' (破産)' : ''}` : '—'}</div>`;
    btn.addEventListener('click', () => {
      const pName = (nameIn?.value || '').trim() || 'プレイヤー';
      const classId = classIn?.value || 'officer';
      isSpectator = false;
      isBusted = false;
      viewMode = 'seat';
      if (transportMode === 'lan') {
        sendLan({ type: 'pokerJoin', seat: i, name: pName, classId });
      } else {
        if (yourSeat >= 0 && yourSeat !== i) localTable.leave(yourSeat);
        localTable.sit(i, { controller: 'human', name: pName, classId });
        yourSeat = i;
        refreshOffline();
      }
      seatModal?.classList.add('hidden');
    });
    seatGrid.appendChild(btn);
  }
}

function renderAuditModal() {
  if (!auditBody || !state) return;
  auditBody.innerHTML = '';
  const curDiv = document.createElement('div');
  curDiv.innerHTML = `<b>現在のハンド #${state.handId} 開始時ハッシュ:</b><br><code style="word-break:break-all;color:#8dffbe;">${state.deckHash || '（まだ開始していません）'}</code>`;
  auditBody.appendChild(curDiv);

  const audit = state.audit;
  if (!audit) {
    const note = document.createElement('div');
    note.style.color = '#ffd166';
    note.textContent = 'ハンド進行中のため、配列本体とソルトは非公開です（終了後に全52枚とソルトを公開し検証可能になります）。';
    auditBody.appendChild(note);
    return;
  }

  const v = verifyDeckCommitment(audit);
  const badge = document.createElement('div');
  badge.style.padding = '6px 10px';
  badge.style.borderRadius = '6px';
  badge.style.background = v.valid ? 'rgba(42, 112, 72, 0.35)' : 'rgba(155, 42, 36, 0.45)';
  badge.style.border = v.valid ? '1px solid #52ffa8' : '1px solid #ff6b5c';
  badge.textContent = v.valid
    ? `✅ ハンド #${audit.handId} SHA-256 検証OK — 開始時ハッシュと完全一致（全52枚重複なし・改ざん無し）`
    : `⚠ 検証エラー: ${v.reason}`;
  auditBody.appendChild(badge);

  const saltDiv = document.createElement('div');
  saltDiv.innerHTML = `<b>公開ソルト (salt):</b> <code style="word-break:break-all;color:#ffe08a;">${audit.deckSalt}</code>`;
  auditBody.appendChild(saltDiv);

  const logMap = new Map();
  for (const d of audit.dealLog || []) logMap.set(d.index, d.to);

  const grid = document.createElement('div');
  grid.className = 'pk-deck-grid';
  audit.deck.forEach((code, idx) => {
    const c = parseCard(code);
    const to = logMap.get(idx) || '残';
    const item = document.createElement('div');
    const cls = to.startsWith('burn') ? 'burn' : ((to.startsWith('flop') || to === 'turn' || to === 'river') ? 'board' : (to !== '残' ? 'used' : ''));
    item.className = `pk-deck-item ${cls}`;
    const sym = c ? `${POKER_SUIT_SYMBOL[c.suit]}${POKER_RANK_LABEL[c.rank]}` : code;
    const red = c && (c.suit === 'h' || c.suit === 'd');
    const shortTo = to.replace('seat_', 'S').replace('burn_', '燃').replace('flop_', 'F').replace('turn', 'T').replace('river', 'R');
    item.innerHTML = `<span style="opacity:0.6;">#${String(idx + 1).padStart(2, '0')}</span> <b style="color:${red ? '#ff8b80' : '#f4efe0'};">${sym}</b><div style="font-size:0.55rem;opacity:0.85;">${shortTo}</div>`;
    grid.appendChild(item);
  });
  auditBody.appendChild(grid);
}

function connectLan() {
  if (isQuickMode || location.hostname.endsWith('.github.io') || location.protocol === 'file:') {
    useOffline();
    return;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const targetHost = remoteServerParam || location.host;
  try {
    ws = new WebSocket(`${proto}//${targetHost}`);
  } catch {
    useOffline();
    return;
  }
  ws.addEventListener('open', () => {
    transportMode = 'lan';
    if (connPill) { connPill.textContent = 'LAN接続中'; connPill.className = 'poker-pill lan'; }
    ws.send(JSON.stringify({ type: 'pokerHello' }));
    if (startInSpectate || isSpectator) {
      ws.send(JSON.stringify({ type: 'pokerSpectate', revealHands: specRevealHands, showUpcoming: specShowUpcoming }));
    } else {
      const joinSeat = (startSeatParam >= 0 && startSeatParam < POKER_MAX_SEATS) ? startSeatParam : -1;
      const joinName = (nameIn?.value || startName || '').trim() || '兵士';
      const joinClass = classIn?.value || startClass || 'officer';
      ws.send(JSON.stringify({ type: 'pokerJoin', seat: joinSeat, name: joinName, classId: joinClass }));
    }
  });
  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'pokerState') {
        yourSeat = msg.yourSeat;
        isSpectator = Boolean(msg.isSpectator);
        isBusted = Boolean(msg.isBusted);
        isServerHost = Boolean(msg.isServerHost);
        specRevealHands = Boolean(msg.specRevealHands);
        specShowUpcoming = Boolean(msg.specShowUpcoming);
        lanUrls = msg.lanUrls || [];
        if (isSpectator && viewMode === 'seat') viewMode = 'overview';
        syncFromState(msg.state);
      } else if (msg.type === 'pokerReturnToLobby') {
        location.href = './poker-lobby.html';
      }
    } catch {
      // ignore malformed
    }
  });
  ws.addEventListener('error', () => {
    if (unloading) return;
    if (transportMode !== 'lan') useOffline();
  });
  ws.addEventListener('close', () => {
    if (unloading) return;
    if (transportMode === 'lan') useOffline();
  });
}

function useOffline() {
  if (ws) { try { ws.close(); } catch {} ws = null; }
  transportMode = 'offline';
  if (connPill) {
    const aiLbl = POKER_AI_SKILL_LABELS[normalizePokerAiSkill(localTable.defaultAiSkill)] || '';
    connPill.textContent = isQuickMode ? `クイックバトル (AI: ${aiLbl})` : `オフライン (AI: ${aiLbl})`;
    connPill.className = 'poker-pill offline';
  }
  if (!isSpectator && yourSeat >= 0 && !localTable.seats[yourSeat]?.occupied) {
    localTable.sit(yourSeat, { controller: 'human', name: startName || 'あなた', classId: startClass });
  }
  if (localTable.phase === 'waiting') localTable.startHand();
  refreshOffline();
}

// UI Bindings
btnMode?.addEventListener('click', () => {
  if (transportMode === 'lan') useOffline();
  else connectLan();
});
btnSpectate?.addEventListener('click', () => {
  if (!isSpectator) enterSpectator();
  else { seatModal?.classList.remove('hidden'); renderSeatModal(); }
});
btnLedgerToggle?.addEventListener('click', () => {
  const col = ledger?.classList.toggle('collapsed');
  if (btnLedgerToggle) btnLedgerToggle.textContent = col ? '開く' : '畳む';
});
btnView?.addEventListener('click', () => {
  viewMode = viewMode === 'seat' ? 'overview' : 'seat';
  if (btnView) btnView.textContent = viewMode === 'seat' ? '視点: 席' : '視点: 俯瞰';
});
btnSeats?.addEventListener('click', () => { seatModal?.classList.remove('hidden'); renderSeatModal(); });
btnSeatClose?.addEventListener('click', () => seatModal?.classList.add('hidden'));
seatModal?.addEventListener('click', (e) => { if (e.target === seatModal) seatModal.classList.add('hidden'); });
btnAudit?.addEventListener('click', () => { auditModal?.classList.remove('hidden'); renderAuditModal(); });
hashBar?.addEventListener('click', () => { auditModal?.classList.remove('hidden'); renderAuditModal(); });
btnAuditClose?.addEventListener('click', () => auditModal?.classList.add('hidden'));
auditModal?.addEventListener('click', (e) => { if (e.target === auditModal) auditModal.classList.add('hidden'); });
btnHands?.addEventListener('click', () => handsModal?.classList.remove('hidden'));
btnHandsClose?.addEventListener('click', () => handsModal?.classList.add('hidden'));
handsModal?.addEventListener('click', (e) => { if (e.target === handsModal) handsModal.classList.add('hidden'); });
btnAudio?.addEventListener('click', async () => {
  await audio.unlock();
  audio.setMuted(!audio.muted);
  if (btnAudio) btnAudio.textContent = audio.muted ? '音: OFF' : '音: ON';
});

btnSpecHands?.addEventListener('click', () => {
  specRevealHands = !specRevealHands;
  pushSpectatorOpts();
});
btnSpecUpcoming?.addEventListener('click', () => {
  specShowUpcoming = !specShowUpcoming;
  pushSpectatorOpts();
});
btnSpecNext?.addEventListener('click', startOrNextHand);
btnSpecReset?.addEventListener('click', resetGame);
btnSpecJoin?.addEventListener('click', () => { seatModal?.classList.remove('hidden'); renderSeatModal(); });

btnApplyCfg?.addEventListener('click', () => {
  const n = Number(countIn?.value) || 6;
  const tableTeam = teamIn?.value || 'random';
  const aiSkill = normalizePokerAiSkill(aiSkillIn?.value || 'normal_passive');
  if (transportMode === 'lan') sendLan({ type: 'pokerConfigure', aiTargetCount: n, tableTeam, aiSkill });
  else {
    localTable.configure({ aiTargetCount: n, tableTeam, aiSkill });
    if (connPill) {
      const aiLbl = POKER_AI_SKILL_LABELS[aiSkill] || '';
      connPill.textContent = isQuickMode ? `クイックバトル (AI: ${aiLbl})` : `オフライン (AI: ${aiLbl})`;
    }
    refreshOffline();
  }
});
btnReset?.addEventListener('click', resetGame);
btnStartHand?.addEventListener('click', () => {
  startOrNextHand();
  seatModal?.classList.add('hidden');
});

btnFold?.addEventListener('click', () => emitAction('fold'));
btnCall?.addEventListener('click', () => emitAction(state?.legal?.canCheck ? 'check' : 'call'));
btnRaise?.addEventListener('click', () => {
  const legal = state?.legal;
  if (!legal) return;
  const amt = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Number(betRange?.value) || legal.minRaiseTo));
  if (amt >= legal.maxRaiseTo) emitAction('allin');
  else emitAction(legal.canBet ? 'bet' : 'raise', amt);
});
btnNext?.addEventListener('click', () => {
  if (state?.tournamentWinner) resetGame();
  startOrNextHand();
});

betRange?.addEventListener('input', () => setBetAmount(betRange.value));
btnMinus?.addEventListener('click', () => setBetAmount((Number(betRange?.value) || 0) - (state?.bigBlind || 20)));
btnPlus?.addEventListener('click', () => setBetAmount((Number(betRange?.value) || 0) + (state?.bigBlind || 20)));
btnPeek?.addEventListener('click', toggleHideHand);
myCardsEl?.addEventListener('click', () => {
  const me = yourSeat >= 0 ? state?.seats?.[yourSeat] : null;
  if (me?.holeCards?.length >= 2 && me.holeCards[0]) toggleHideHand();
});
btnMin?.addEventListener('click', () => {
  const p = getPresetValues();
  if (p) setBetAmount(p.min);
});
btnHalf?.addEventListener('click', () => {
  const p = getPresetValues();
  if (p) setBetAmount(p.half);
});
btnPot?.addEventListener('click', () => {
  const p = getPresetValues();
  if (p) setBetAmount(p.pot);
});
btnAllin?.addEventListener('click', () => {
  const p = getPresetValues();
  if (p) setBetAmount(p.allin);
});

window.addEventListener('pointerdown', () => { if (!audio.unlocked) audio.unlock(); }, { once: true });

const viewportSync = attachViewportSync({
  container,
  onResize: (w, h) => renderer.resize(w, h),
});

let rafId = 0;
let unloading = false;

// Keep seat tag DOM pool with dirty checks to avoid 60 FPS innerHTML thrashing
const tagEls = new Map();
function updateSeatTags(projectedSeats) {
  const seen = new Set();
  const showTagCards = Boolean((isSpectator && specRevealHands) || (state?.phase === 'showdown' && state?.showdownRevealed));
  for (const ps of projectedSeats) {
    seen.add(ps.seat);
    const s = state?.seats?.[ps.seat];
    if (!s || !s.occupied || !ps.screen.inFront || (viewMode === 'seat' && ps.seat === yourSeat)) {
      const old = tagEls.get(ps.seat);
      if (old && old._lastVis !== false) {
        old.style.display = 'none';
        old._lastVis = false;
      }
      continue;
    }
    let el = tagEls.get(ps.seat);
    if (!el) {
      el = document.createElement('div');
      el.className = 'pk-seat-tag';
      seatLayer.appendChild(el);
      tagEls.set(ps.seat, el);
    }
    if (el._lastVis !== true) {
      el.style.display = '';
      el._lastVis = true;
    }
    const rx = Math.round(ps.screen.x);
    const ry = Math.round(ps.screen.y);
    if (el._lastX !== rx) {
      el.style.left = `${rx}px`;
      el._lastX = rx;
    }
    if (el._lastY !== ry) {
      el.style.top = `${ry}px`;
      el._lastY = ry;
    }
    const isAct = state.actingSeat === ps.seat;
    const isWin = state.winners?.some((w) => w.seat === ps.seat);
    const cls = `pk-seat-tag ${s.team}${isAct ? ' acting' : ''}${isWin ? ' winner' : ''}${s.folded ? ' folded' : ''}${s.busted ? ' busted' : ''}`;
    if (el._lastCls !== cls) {
      el.className = cls;
      el._lastCls = cls;
    }
    const role = ps.seat === state.dealerSeat ? '<span class="pk-seat-badge">D</span>'
      : (ps.seat === state.sbSeat ? '<span class="pk-seat-badge">SB</span>'
        : (ps.seat === state.bbSeat ? '<span class="pk-seat-badge">BB</span>' : ''));
    const speechHtml = s.speech ? `<div class="pk-seat-speech">${s.speech}</div>` : '';
    const actLine = s.busted ? `<div class="pk-seat-act">破産</div>`
      : (s.winningHand?.name ? `<div class="pk-seat-act">${s.winningHand.name}</div>`
        : (s.lastAction ? `<div class="pk-seat-act">${s.lastAction}</div>` : ''));
    const holeHtml = (showTagCards && s.holeCards?.length === 2 && s.holeCards[0] && !s.folded)
      ? `<div class="pk-seat-hole">${fmtMiniCardHtml(s.holeCards[0])} ${fmtMiniCardHtml(s.holeCards[1])}</div>`
      : '';
    const html = `${speechHtml}<div class="pk-seat-name">席${ps.seat + 1} ${s.name}${role}</div><div class="pk-seat-chips">$${s.chips}${s.bet > 0 ? ` (賭$${s.bet})` : ''}</div>${holeHtml}${actLine}`;
    if (el._lastHtml !== html) {
      el.innerHTML = html;
      el._lastHtml = html;
    }
  }
  for (const [seat, el] of tagEls.entries()) {
    if (!seen.has(seat) && el._lastVis !== false) {
      el.style.display = 'none';
      el._lastVis = false;
    }
  }
}

function cleanup() {
  if (unloading) return;
  unloading = true;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  viewportSync?.dispose?.();
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
  audio.dispose();
  renderer.dispose();
}
window.addEventListener('pagehide', cleanup);
window.addEventListener('beforeunload', cleanup);

connectLan();

let lastMs = performance.now();
function frame(now) {
  if (unloading) return;
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
  lastMs = now;

  if (transportMode === 'offline' && localTable.phase !== 'waiting' && localTable.phase !== 'showdown') {
    localAiTimer += dt;
    if (localTable.actingSeat === -1 && localAiTimer >= 1.0) {
      localAiTimer = 0;
      localTable.stepRunout();
      refreshOffline();
    } else if (localTable.actingSeat >= 0 && localTable.seats[localTable.actingSeat]?.controller === 'ai' && localAiTimer >= 0.78) {
      localAiTimer = 0;
      const dec = computePokerAiDecision(localTable, localTable.actingSeat);
      localTable.applyAction(localTable.actingSeat, dec.action, dec.amount);
      refreshOffline();
    }
  }

  const out = renderer.render(state, {
    viewMode,
    yourSeat,
    spectatorRevealHands: Boolean(isSpectator && specRevealHands),
  }, dt);
  if (out?.projectedSeats) updateSeatTags(out.projectedSeats);
  rafId = requestAnimationFrame(frame);
}
rafId = requestAnimationFrame(frame);

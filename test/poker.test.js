import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import {
  POKER_AI_SKILLS,
  POKER_AI_SKILL_LABELS,
  POKER_MAX_SEATS,
  PokerTable,
  computeDeckCommitment,
  computePokerAiDecision,
  computePokerAiDecisionFromView,
  createOrderedDeck,
  evaluateBestHand,
  normalizePokerAiSkill,
  sha256Hex,
  shuffleDeckArray,
  verifyDeckCommitment,
} from '../games/poker/PokerEngine.js';
import { loadConfig, saveConfig } from '../server/config.js';
import { createGameServer } from '../server/index.js';

test('POKER pure-JS SHA-256 matches Node crypto across ASCII and UTF-8', () => {
  for (const s of ['', 'abc', 'hello world', '1:As,Ks,Qs:deadbeef', '兵士ポーカー公正検証']) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(sha256Hex(s), expected, `SHA-256 mismatch for "${s}"`);
  }
});

test('POKER flat 52-card array shuffle is deterministic, unique, sequential, and verifiable', () => {
  const ordered = createOrderedDeck();
  assert.equal(ordered.length, 52);
  assert.equal(new Set(ordered).size, 52);

  const a = shuffleDeckArray('test-seed-1944', 1);
  const b = shuffleDeckArray('test-seed-1944', 1);
  assert.deepEqual(a.deck, b.deck, 'same seed must produce identical 52-card array');
  assert.equal(a.deckHash, b.deckHash);
  assert.equal(Object.isFrozen(a.deck), true, 'shuffled deck array must be frozen');
  assert.equal(new Set(a.deck).size, 52);

  // Deal a 6-player hand and verify strict sequential reading from deck[0], deck[1], ...
  const table = new PokerTable();
  table.fillAi(6);
  assert.equal(table.startHand({ seedHex: 'fixed-audit-seed' }), true);
  const preHash = table.deckHash;

  // Mid-hand snapshot must NEVER expose deck, salt, or audit!
  const midSnap = table.getSnapshotForSeat(0);
  assert.equal(midSnap.deckHash, preHash);
  assert.equal(midSnap.audit, null, 'audit must stay hidden until hand ends');
  assert.equal(midSnap.seats[0].holeCards.length, 2);
  assert.ok(midSnap.seats[0].holeCards[0] !== null, 'viewer sees own cards');
  assert.deepEqual(midSnap.seats[1].holeCards, [null, null], 'opponent cards must stay masked');

  // Play to completion
  let guard = 0;
  while (table.phase !== 'showdown' && guard++ < 200) {
    const dec = computePokerAiDecision(table, table.actingSeat);
    table.applyAction(table.actingSeat, dec.action, dec.amount);
  }
  assert.equal(table.phase, 'showdown');

  const endSnap = table.getSnapshotForSeat(0);
  assert.ok(endSnap.audit, 'audit must be published after hand end');
  assert.equal(endSnap.audit.deckHash, preHash, 'published hash must match pre-deal commitment');
  assert.equal(verifyDeckCommitment(endSnap.audit).valid, true);

  // Confirm sequential index order 0, 1, 2, ...
  for (let i = 0; i < endSnap.audit.dealLog.length; i++) {
    assert.equal(endSnap.audit.dealLog[i].index, i);
    assert.equal(endSnap.audit.dealLog[i].card, endSnap.audit.deck[i]);
  }

  // Tampering must fail verification
  const tampered = { ...endSnap.audit, deck: [...endSnap.audit.deck] };
  [tampered.deck[0], tampered.deck[1]] = [tampered.deck[1], tampered.deck[0]];
  assert.equal(verifyDeckCommitment(tampered).valid, false);
  assert.equal(computeDeckCommitment(1, a.deck, 'test-seed-1944'), a.deckHash);
});

test('POKER exact 7-card hand evaluator orders all 10 categories and wheel straight correctly', () => {
  const royal = evaluateBestHand(['As', 'Ks', 'Qs', 'Js', 'Ts', '2c', '3d']);
  const sf = evaluateBestHand(['9h', '8h', '7h', '6h', '5h', 'As', 'Kd']);
  const quads = evaluateBestHand(['Ah', 'Ad', 'Ac', 'As', 'Kh', '2c', '3d']);
  const full = evaluateBestHand(['Kh', 'Kd', 'Kc', 'Qs', 'Qh', '2c', '3d']);
  const flush = evaluateBestHand(['Ah', 'Jh', '8h', '5h', '2h', 'Kd', 'Qs']);
  const straight = evaluateBestHand(['9s', '8d', '7c', '6h', '5s', '2d', 'Ac']);
  const wheel = evaluateBestHand(['As', '2d', '3c', '4h', '5s', 'Kd', 'Qc']);
  const trips = evaluateBestHand(['Qs', 'Qd', 'Qc', '9h', '4s', '2d', 'Ac']);
  const twoPair = evaluateBestHand(['Js', 'Jd', '9c', '9h', 'As', '2d', '3c']);
  const onePair = evaluateBestHand(['Ts', 'Td', 'Ac', 'Kh', '8s', '2d', '3c']);
  const high = evaluateBestHand(['As', 'Kd', '9c', '7h', '4s', '2d', '3c']);

  assert.equal(royal.category, 9);
  assert.equal(sf.category, 8);
  assert.equal(quads.category, 7);
  assert.equal(full.category, 6);
  assert.equal(flush.category, 5);
  assert.equal(straight.category, 4);
  assert.equal(wheel.category, 4);
  assert.equal(wheel.ranks[0], 5, 'wheel straight high card must be 5');
  assert.ok(straight.score > wheel.score, '9-high straight must beat wheel');
  assert.equal(trips.category, 3);
  assert.equal(twoPair.category, 2);
  assert.equal(onePair.category, 1);
  assert.equal(high.category, 0);

  const ordered = [royal, sf, quads, full, flush, straight, wheel, trips, twoPair, onePair, high];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.ok(ordered[i].score > ordered[i + 1].score, `${ordered[i].name} must beat ${ordered[i + 1].name}`);
  }
});

test('POKER side pots distribute accurately and conserve 100% of chips', () => {
  const table = new PokerTable({ startingChips: 1000, smallBlind: 10, bigBlind: 20 });
  table.sit(0, { controller: 'human', name: 'P1', chips: 100 });
  table.sit(1, { controller: 'human', name: 'P2', chips: 300 });
  table.sit(2, { controller: 'human', name: 'P3', chips: 500 });
  const totalStart = 900;

  assert.equal(table.startHand({ seedHex: 'sidepot-seed' }), true);
  // Force deterministic cards so P1 (short stack 100) wins main pot, P2 (300) wins side pot, P3 gets remaining 200 back
  table.seats[0].holeCards = ['As', 'Ad']; // Best hand (full/quads etc. check board below)
  table.seats[1].holeCards = ['Ks', 'Kd'];
  table.seats[2].holeCards = ['2c', '3c'];
  // Replace remaining community slots in deck carefully
  const forcedBoard = ['Ah', 'Kh', '7d', '4s', '9c'];
  const d = [...table.deck];
  let idx = table.deckCursor;
  d[idx + 1] = forcedBoard[0]; d[idx + 2] = forcedBoard[1]; d[idx + 3] = forcedBoard[2];
  d[idx + 5] = forcedBoard[3];
  d[idx + 7] = forcedBoard[4];
  table.deck = Object.freeze(d);

  // Everyone goes all-in preflop
  table.applyAction(table.actingSeat, 'allin');
  table.applyAction(table.actingSeat, 'allin');
  table.applyAction(table.actingSeat, 'allin');

  assert.equal(table.phase, 'showdown');
  assert.equal(table.seats[0].chips, 300, 'short stack wins main pot (3 * 100 = 300)');
  assert.equal(table.seats[1].chips, 400, 'mid stack wins side pot (2 * 200 = 400)');
  assert.equal(table.seats[2].chips, 200, 'deep stack keeps uncalled excess (500 - 300 = 200)');
  const totalEnd = table.seats.reduce((sum, s) => sum + s.chips, 0);
  assert.equal(totalEnd, totalStart, 'chips must be 100% conserved');
});

test('POKER 10-player 20-hand AI tournament conserves total chips and passes audit every hand', () => {
  const table = new PokerTable({ startingChips: 1000, smallBlind: 10, bigBlind: 20 });
  table.fillAi(POKER_MAX_SEATS);
  const initialTotal = POKER_MAX_SEATS * 1000;

  for (let h = 0; h < 20; h++) {
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      if (table.seats[i].chips === 0) table.seats[i].chips = 1000; // track added chips below
    }
    const preTotal = table.seats.reduce((s, x) => s + x.chips, 0);
    assert.equal(table.startHand({ seedHex: `tourney-${h}` }), true);
    let steps = 0;
    while (table.phase !== 'showdown' && steps++ < 400) {
      const dec = computePokerAiDecision(table, table.actingSeat);
      const res = table.applyAction(table.actingSeat, dec.action, dec.amount);
      assert.equal(res.ok, true, `AI action failed at hand ${h}, step ${steps}`);
    }
    assert.equal(table.phase, 'showdown', `hand ${h} must terminate cleanly`);
    const postTotal = table.seats.reduce((s, x) => s + x.chips, 0);
    assert.equal(postTotal, preTotal, `chip conservation violated on hand ${h}`);
    assert.equal(verifyDeckCommitment(table.lastAudit).valid, true, `audit failed on hand ${h}`);
  }
  assert.ok(initialTotal > 0);
});

test('POKER bust triggers game over spectator privacy rules and active player cannot peek upcoming/hole cards', () => {
  const table = new PokerTable({ startingChips: 1000, smallBlind: 10, bigBlind: 20 });
  table.sit(0, { controller: 'human', name: 'Hero', chips: 200 });
  table.sit(1, { controller: 'human', name: 'Villain', chips: 1000 });
  assert.equal(table.startHand({ seedHex: 'bust-guard-seed' }), true);

  // Active seated player CANNOT bypass privacy even if options are passed true
  const forcedActive = table.getSnapshotForSeat(0, { revealAllHands: true, includeUpcoming: true });
  assert.deepEqual(forcedActive.seats[1].holeCards, [null, null], 'active player must never see opponent hole cards');
  assert.equal(forcedActive.upcoming, null, 'active player must never see upcoming cards');

  // Force Hero bust (all-in & lose)
  table.seats[0].holeCards = ['2c', '3d'];
  table.seats[1].holeCards = ['As', 'Ad'];
  const d = [...table.deck];
  const c = table.deckCursor;
  d[c + 1] = 'Ah'; d[c + 2] = 'Kh'; d[c + 3] = 'Qh'; d[c + 5] = '9s'; d[c + 7] = '7s';
  table.deck = Object.freeze(d);
  table.applyAction(table.actingSeat, 'allin');
  table.applyAction(table.actingSeat, 'call');
  assert.equal(table.phase, 'showdown');

  const endSnap = table.getSnapshotForSeat(0, { revealAllHands: true, includeUpcoming: false });
  assert.equal(endSnap.seats[0].busted, true, 'Hero at 0 chips must be marked busted');
  assert.ok(endSnap.tournamentWinner && endSnap.tournamentWinner.seat === 1, 'Villain must be declared tournament winner');

  // Reset restores full starting chips
  table.resetAllChips();
  assert.equal(table.seats[0].chips, 1000);
  assert.equal(table.seats[1].chips, 1000);
});

test('POKER table faction unifies all seats (US or German) and AI is isolated from hidden cards/deck', () => {
  const table = new PokerTable({ tableTeam: 'red' });
  table.sit(0, { controller: 'human', name: 'P1', team: 'blue', classId: 'officer' }); // must be unified to tableTeam!
  table.fillAi(6);
  for (let i = 0; i < 6; i++) {
    assert.equal(table.seats[i].team, 'red', `seat ${i} must match unified red tableTeam`);
  }
  assert.equal(table.setTableTeam('blue'), 'blue');
  for (let i = 0; i < 6; i++) {
    assert.equal(table.seats[i].team, 'blue', `seat ${i} must switch to unified blue tableTeam`);
  }
  const snap = table.getSnapshotForSeat(0);
  assert.equal(snap.tableTeam, 'blue');

  // Verify zero-cheating AI: mutating undealt deck & opponents' hole cards MUST produce identical AI decision
  assert.equal(table.startHand({ seedHex: 'ai-isolation-seed' }), true);
  const act = table.actingSeat;
  const view = table.getSnapshotForSeat(act);
  assert.equal(view.audit, null);
  assert.equal(view.deck, undefined, 'sanitized view must never contain deck');
  assert.equal(view.deckSalt, undefined, 'sanitized view must never contain deckSalt');
  for (const s of view.seats) {
    if (s.occupied && s.seat !== act && s.holeCards.length) {
      assert.deepEqual(s.holeCards, [null, null], 'opponent cards must be masked in AI view');
    }
  }
  const decBefore = computePokerAiDecision(table, act);
  const decFromView = computePokerAiDecisionFromView(view, act);
  assert.deepEqual(decBefore, decFromView);

  // Replace every opponent's holeCards & every remaining undealt deck card
  for (const s of table.seats) {
    if (s.occupied && s.seat !== act) s.holeCards = ['2c', '7d'];
  }
  const dCopy = [...table.deck];
  for (let i = table.deckCursor; i < dCopy.length; i++) dCopy[i] = 'As';
  table.deck = Object.freeze(dCopy);
  const decAfterTamper = computePokerAiDecision(table, act);
  assert.deepEqual(decAfterTamper, decBefore, 'AI decision must never depend on hidden cards or undealt deck');
});

test('POKER server serves /poker.html + PokerEngine.js and runs 2-client WebSocket game with hidden hole cards', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const rel of ['public/js/poker/pokerRenderer.js', 'public/js/poker/pokerMain.js']) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(src.includes('../../games/poker/PokerEngine.js'), `${rel} must import ../../games/poker/PokerEngine.js`);
    assert.ok(!src.includes('../../../games/'), `${rel} must never use ../../../games/`);
  }
  const rendSrc = fs.readFileSync(path.join(rootDir, 'public/js/poker/pokerRenderer.js'), 'utf8');
  assert.ok(rendSrc.includes('state.phase === \'showdown\' && Boolean(state.showdownRevealed)'), '3D table hole cards must stay face-down until showdown');
  const pokerHtml = fs.readFileSync(path.join(rootDir, 'public/poker.html'), 'utf8');
  assert.ok(pokerHtml.includes('id="btn-pk-peek"'), 'poker.html must include #btn-pk-peek');
  assert.ok(pokerHtml.includes('href="./poker-rules.html"'), 'poker.html must link to ./poker-rules.html');
  const rulesHtml = fs.readFileSync(path.join(rootDir, 'public/poker-rules.html'), 'utf8');
  for (const kw of ['プリフロップ', 'フロップ', 'フォールド', 'ロイヤルフラッシュ', 'SHA-256']) {
    assert.ok(rulesHtml.includes(kw), `poker-rules.html must explain ${kw}`);
  }
  assert.ok(pokerHtml.includes('id="pk-status-banner"'), 'poker.html must include #pk-status-banner');
  for (const id of ['pk-raise-panel', 'btn-bet-minus', 'btn-bet-plus', 'pk-ledger', 'btn-pk-spectate', 'btn-spec-hands', 'btn-spec-upcoming', 'pk-upcoming-panel']) {
    assert.ok(pokerHtml.includes(`id="${id}"`), `poker.html must include #${id}`);
  }
  assert.ok(!pokerHtml.includes('id="btn-pk-rebuy"'), 'rebuy button must be removed for bust = Game Over rule');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'public/js/poker/pokerMain.js'), 'utf8');
  assert.ok(!/btnAllin\?\.addEventListener\('click',\s*\(\)\s*=>\s*emitAction\('allin'\)\)/.test(mainSrc), 'btnAllin must only set slider via setBetAmount');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-poker-'));
  const gs = await createGameServer({
    port: 0, enableSdl: false, enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'), lanAdvertise: false,
  });
  let ws1; let ws2;
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/poker.html', '/poker-rules.html', '/games/poker/PokerEngine.js', '/js/poker/pokerMain.js', '/js/poker/pokerRenderer.js']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
    }

    const waitMsg = (sock, pred) => new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('WS timeout')), 4000);
      const handler = (raw) => {
        const msg = JSON.parse(raw.toString());
        if (pred(msg)) {
          clearTimeout(to);
          sock.off('message', handler);
          resolve(msg);
        }
      };
      sock.on('message', handler);
    });

    ws1 = new WebSocket(`ws://127.0.0.1:${gs.port}`);
    ws2 = new WebSocket(`ws://127.0.0.1:${gs.port}`);
    await Promise.all([
      new Promise((r) => ws1.once('open', r)),
      new Promise((r) => ws2.once('open', r)),
    ]);

    ws1.send(JSON.stringify({ type: 'pokerJoin', seat: 0, name: 'Alice' }));
    ws2.send(JSON.stringify({ type: 'pokerJoin', seat: 1, name: 'Bob' }));
    await waitMsg(ws2, (m) => m.type === 'pokerState' && m.yourSeat === 1);

    const p1Start = waitMsg(ws1, (m) => m.type === 'pokerState' && m.state.phase === 'preflop');
    const p2Start = waitMsg(ws2, (m) => m.type === 'pokerState' && m.state.phase === 'preflop');
    ws1.send(JSON.stringify({ type: 'pokerStart' }));
    const [s1, s2] = await Promise.all([p1Start, p2Start]);

    assert.ok(s1.state.deckHash.length === 64);
    assert.equal(s1.state.deckHash, s2.state.deckHash, 'both players must receive the exact same deckHash');
    assert.equal(s1.state.audit, null, 'deck audit must remain hidden mid-hand');
    assert.ok(s1.state.seats[0].holeCards[0] !== null, 'Alice sees her own cards');
    assert.deepEqual(s1.state.seats[1].holeCards, [null, null], 'Alice cannot see Bob cards');
    assert.ok(s2.state.seats[1].holeCards[0] !== null, 'Bob sees his own cards');
    assert.deepEqual(s2.state.seats[0].holeCards, [null, null], 'Bob cannot see Alice cards');

    // Local server spectator can toggle revealHands and showUpcoming
    const wsSpec = new WebSocket(`ws://127.0.0.1:${gs.port}`);
    await new Promise((r) => wsSpec.once('open', r));
    try {
      const spOnPromise = waitMsg(wsSpec, (m) => m.type === 'pokerState' && m.isSpectator && m.specRevealHands && m.specShowUpcoming);
      wsSpec.send(JSON.stringify({ type: 'pokerSpectate', revealHands: true, showUpcoming: true }));
      const spOn = await spOnPromise;
      assert.equal(spOn.isServerHost, true, '127.0.0.1 spectator must be recognized as server host');
      assert.ok(spOn.state.seats[0].holeCards[0] !== null && spOn.state.seats[1].holeCards[0] !== null, 'spectator with revealHands ON sees all hands');
      assert.ok(spOn.state.upcoming && spOn.state.upcoming.flop.length === 3 && spOn.state.upcoming.turn && spOn.state.upcoming.river, 'server host spectator with showUpcoming ON sees upcoming cards');

      const spOffPromise = waitMsg(wsSpec, (m) => m.type === 'pokerState' && m.isSpectator && !m.specRevealHands && !m.specShowUpcoming);
      wsSpec.send(JSON.stringify({ type: 'pokerSetSpectatorOpts', revealHands: false, showUpcoming: false }));
      const spOff = await spOffPromise;
      assert.deepEqual(spOff.state.seats[0].holeCards, [null, null], 'spectator with revealHands OFF must hide hands');
      assert.equal(spOff.state.upcoming, null, 'spectator with showUpcoming OFF must hide upcoming cards');
    } finally {
      wsSpec.close();
    }
  } finally {
    ws1?.close();
    ws2?.close();
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POKER renderer avoids per-frame GPU allocations, main cleans up on reload, and mid-hand leave advances cleanly', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

  // 1. Zero per-frame GPU/Vector3 allocations inside PokerRenderer.render()
  const rendSrc = fs.readFileSync(path.join(rootDir, 'public/js/poker/pokerRenderer.js'), 'utf8');
  const renderStart = rendSrc.indexOf('  render(');
  const disposeStart = rendSrc.indexOf('  dispose()');
  assert.ok(renderStart > 0 && disposeStart > renderStart, 'pokerRenderer.js must define render() and dispose()');
  const renderBody = rendSrc.slice(renderStart, disposeStart);
  for (const forbidden of [
    'new THREE.CylinderGeometry',
    'new THREE.RingGeometry',
    'new THREE.MeshStandardMaterial',
    'new THREE.MeshBasicMaterial',
    'new THREE.Vector3',
  ]) {
    assert.ok(!renderBody.includes(forbidden), `render() must not allocate ${forbidden} per frame`);
  }
  const disposeBody = rendSrc.slice(disposeStart);
  assert.ok(disposeBody.includes('this.renderer.dispose'), 'dispose() must call this.renderer.dispose');
  assert.ok(rendSrc.includes('_attachPokerArms('), 'pokerRenderer.js must attach articulated poker arms/hands');
  assert.ok(rendSrc.includes('_handPalmGeo'), 'pokerRenderer.js must pre-allocate shared _handPalmGeo');
  assert.ok(renderBody.includes('rig.pokerArms'), 'render() must animate rig.pokerArms');

  // 2. Reload teardown and dirty-checked seat tag updates in pokerMain.js
  const mainSrc = fs.readFileSync(path.join(rootDir, 'public/js/poker/pokerMain.js'), 'utf8');
  assert.ok(mainSrc.includes("addEventListener('pagehide'"), 'pokerMain.js must listen for pagehide');
  assert.ok(mainSrc.includes("addEventListener('beforeunload'"), 'pokerMain.js must listen for beforeunload');
  assert.ok(mainSrc.includes('cancelAnimationFrame'), 'pokerMain.js must cancelAnimationFrame on teardown');
  assert.ok(mainSrc.includes('renderer.dispose()'), 'pokerMain.js must dispose renderer on teardown');
  assert.ok(mainSrc.includes('_lastHtml'), 'updateSeatTags must dirty-check _lastHtml');

  // 3. Mid-hand leave() for acting and non-acting seats advances cleanly without stalling
  const tActing = new PokerTable({ tableTeam: 'blue' });
  tActing.sit(0, { controller: 'human', name: 'P0' });
  tActing.sit(1, { controller: 'human', name: 'P1' });
  tActing.sit(2, { controller: 'human', name: 'P2' });
  assert.equal(tActing.startHand({ seedHex: 'leave-acting-seed' }), true);
  const firstActor = tActing.actingSeat;
  assert.equal(tActing.leave(firstActor), true);
  assert.notEqual(tActing.actingSeat, firstActor, 'leaving acting seat must advance turn');
  assert.equal(tActing.seats[firstActor].occupied, false);

  const tNonActing = new PokerTable({ tableTeam: 'red' });
  tNonActing.sit(0, { controller: 'human', name: 'A' });
  tNonActing.sit(1, { controller: 'human', name: 'B' });
  tNonActing.sit(2, { controller: 'human', name: 'C' });
  assert.equal(tNonActing.startHand({ seedHex: 'leave-nonacting-seed' }), true);
  const bb = tNonActing.bbSeat;
  const nonBb = [0, 1, 2].find((idx) => idx !== bb && idx !== tNonActing.actingSeat);
  assert.equal(tNonActing.leave(nonBb), true);
  assert.equal(tNonActing.seats[nonBb].occupied, false);
  // Remaining acting player calls, then BB checks -> street advances cleanly to flop
  const remAct = tNonActing.actingSeat;
  assert.ok(remAct >= 0 && tNonActing.seats[remAct].occupied);
  assert.equal(tNonActing.applyAction(remAct, 'call').ok, true);
  assert.equal(tNonActing.actingSeat, bb, 'BB should get preflop option after non-acting SB leaves');
  assert.equal(tNonActing.applyAction(bb, 'check').ok, true);
  assert.equal(tNonActing.phase, 'flop', 'remaining round must advance to flop after non-acting leave');
  assert.ok(tNonActing.actingSeat >= 0 && tNonActing.seats[tNonActing.actingSeat].occupied);

  // Also cover the case where a non-acting seat leaving immediately completes the betting round
  const tImmediate = new PokerTable({ tableTeam: 'blue' });
  tImmediate.sit(0, { controller: 'human', name: 'X' });
  tImmediate.sit(1, { controller: 'human', name: 'Y' });
  tImmediate.sit(2, { controller: 'human', name: 'Z' });
  assert.equal(tImmediate.startHand({ seedHex: 'leave-immediate-seed' }), true);
  const firstAct = tImmediate.actingSeat;
  const otherSeat = [0, 1, 2].find((idx) => idx !== firstAct && idx !== tImmediate.bbSeat);
  tImmediate.seats[firstAct].acted = true;
  tImmediate.seats[firstAct].bet = tImmediate.currentBet;
  tImmediate.seats[tImmediate.bbSeat].acted = true;
  tImmediate.seats[tImmediate.bbSeat].bet = tImmediate.currentBet;
  assert.equal(tImmediate.leave(otherSeat), true);
  assert.equal(tImmediate.phase, 'flop', 'non-acting leave when others already acted must advance street immediately');
  assert.ok(tImmediate.actingSeat >= 0 && tImmediate.seats[tImmediate.actingSeat].occupied);
});

test('POKER 4-tier AI behaves distinctly, stays isolated from hidden cards, and config/lobby WS flow works', async () => {
  // 1. Skill enum & labels
  assert.deepEqual([...POKER_AI_SKILLS], ['weak', 'normal_passive', 'normal_aggro', 'strong']);
  assert.equal(POKER_AI_SKILL_LABELS.weak, '弱い');
  assert.equal(POKER_AI_SKILL_LABELS.normal_passive, '普通（弱気）');
  assert.equal(POKER_AI_SKILL_LABELS.normal_aggro, '普通（強気）');
  assert.equal(POKER_AI_SKILL_LABELS.strong, '強い');
  assert.equal(normalizePokerAiSkill('invalid'), 'normal_passive');

  // 2. Behavioral differences across the 4 AI tiers
  const makeView = ({ aiSkill, holeCards, communityCards = [], phase = 'flop', canCheck = true, callAmount = 0, pot = 100, currentBet = 0, chips = 900 }) => ({
    handId: 10,
    phase,
    aiSkill,
    communityCards,
    currentBet,
    minRaise: 20,
    bigBlind: 20,
    actionSeq: 1,
    legal: {
      canFold: true,
      canCheck,
      canCall: !canCheck,
      callAmount,
      canBet: canCheck,
      canRaise: true,
      minRaiseTo: currentBet === 0 ? 20 : currentBet + 20,
      maxRaiseTo: chips + (currentBet > 0 ? 0 : 0),
      pot,
    },
    seats: [{ seat: 0, occupied: true, controller: 'ai', aiSkill, chips, holeCards }],
  });

  // Checking with two pair (9s and 4s on 9-4-2 rainbow): aggro bets aggressively while passive checks
  const midPairCheck = { holeCards: ['9s', '4s'], communityCards: ['9h', '4d', '2c'], phase: 'flop', canCheck: true, pot: 120 };
  const makeCheckView = (aiSkill) => ({ ...makeView({ ...midPairCheck, aiSkill }), handId: 1, actionSeq: 0 });
  const decPassiveCheck = computePokerAiDecisionFromView(makeCheckView('normal_passive'), 0);
  const decAggroCheck = computePokerAiDecisionFromView(makeCheckView('normal_aggro'), 0);
  assert.equal(decPassiveCheck.action, 'check', 'normal_passive should check two pair without raising threshold');
  assert.ok(['bet', 'raise', 'allin'].includes(decAggroCheck.action), 'normal_aggro should bet aggressively with two pair');

  // Facing a large bet with junk (7-2o on A-K-Q): weak calls loosely, strong folds
  const junkFaceBet = { holeCards: ['7c', '2d'], communityCards: ['As', 'Kh', 'Qd'], phase: 'flop', canCheck: false, callAmount: 180, currentBet: 180, pot: 200 };
  const decWeakCall = computePokerAiDecisionFromView(makeView({ ...junkFaceBet, aiSkill: 'weak' }), 0);
  const decStrongFold = computePokerAiDecisionFromView(makeView({ ...junkFaceBet, aiSkill: 'strong' }), 0);
  assert.equal(decWeakCall.action, 'call', 'weak AI calls loosely even with weak hands');
  assert.equal(decStrongFold.action, 'fold', 'strong AI folds junk facing a large bet');

  // Zero-cheating isolation across all 4 tiers
  for (const skill of POKER_AI_SKILLS) {
    const t = new PokerTable({ tableTeam: 'blue', aiSkill: skill });
    t.fillAi(4);
    assert.equal(t.startHand({ seedHex: `tier-${skill}` }), true);
    const act = t.actingSeat;
    const before = computePokerAiDecision(t, act);
    for (const s of t.seats) {
      if (s.occupied && s.seat !== act) s.holeCards = ['2c', '7d'];
    }
    const copy = [...t.deck];
    for (let i = t.deckCursor; i < copy.length; i++) copy[i] = 'As';
    t.deck = Object.freeze(copy);
    const after = computePokerAiDecision(t, act);
    assert.deepEqual(after, before, `AI tier ${skill} must not read hidden cards/deck`);
  }

  // 3. Config persistence for activeTitle 'poker' & poker* fields
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-poker-lobby-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  saveConfig({
    activeTitle: 'poker',
    pokerSeats: 8,
    pokerStartingChips: 2000,
    pokerSmallBlind: 25,
    pokerBigBlind: 50,
    pokerAiFill: true,
    pokerAiSkill: 'strong',
    pokerTableTeam: 'red',
    pokerSpectatorMode: 'hidden',
  }, cfgPath);
  const loaded = loadConfig(cfgPath);
  assert.equal(loaded.activeTitle, 'poker');
  assert.equal(loaded.pokerSeats, 8);
  assert.equal(loaded.pokerStartingChips, 2000);
  assert.equal(loaded.pokerSmallBlind, 25);
  assert.equal(loaded.pokerBigBlind, 50);
  assert.equal(loaded.pokerAiSkill, 'strong');
  assert.equal(loaded.pokerTableTeam, 'red');
  assert.equal(loaded.pokerSpectatorMode, 'hidden');

  // 4. HTTP routes + WebSocket lobby lifecycle
  const gs = await createGameServer({
    port: 0, enableSdl: false, enableDiscovery: false, configPath: cfgPath, lanAdvertise: false,
  });
  let wsLobby;
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/poker', '/poker-lobby.html', '/poker.html', '/poker-rules.html']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
    }
    const lobbyHtml = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public/poker-lobby.html'), 'utf8');
    for (const label of ['クライアントモード', 'サーバモード', 'クイックバトル', '弱い', '普通（弱気）', '普通（強気）', '強い']) {
      assert.ok(lobbyHtml.includes(label), `poker-lobby.html must include "${label}"`);
    }
    const indexHtml = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public/index.html'), 'utf8');
    assert.ok(indexHtml.includes('portal-card portal-poker'), 'index.html must promote POKER to main portal card');
    assert.ok(indexHtml.includes('BATTLE STATION : POKR'), 'index.html must display BATTLE STATION : POKR');
    assert.ok(indexHtml.includes('href="./poker-lobby.html?reset=1"'), 'index.html must link to ./poker-lobby.html?reset=1');
    const readme = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../README.md'), 'utf8');
    assert.ok(readme.includes('BATTLE STATION : POKER'), 'README.md must document BATTLE STATION : POKER');

    wsLobby = new WebSocket(`ws://127.0.0.1:${gs.port}`);
    await new Promise((r) => wsLobby.once('open', r));
    const waitMsg = (pred) => new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('WS lobby timeout')), 4000);
      const handler = (raw) => {
        const m = JSON.parse(raw.toString());
        if (pred(m)) { clearTimeout(to); wsLobby.off('message', handler); resolve(m); }
      };
      wsLobby.on('message', handler);
    });

    const pHello = waitMsg((m) => m.type === 'pokerLobbyState');
    wsLobby.send(JSON.stringify({ type: 'pokerLobbyHello', name: 'LobbyTester' }));
    const helloState = await pHello;
    assert.equal(helloState.aiSkill, 'strong');
    assert.equal(helloState.tableTeam, 'red');

    const pJoined = waitMsg((m) => m.type === 'pokerLobbyJoined');
    wsLobby.send(JSON.stringify({ type: 'pokerLobbyJoin', seat: 0, name: 'LobbyTester', classId: 'officer', ready: true }));
    const joined = await pJoined;
    assert.equal(joined.seat, 0);

    const pTier = waitMsg((m) => m.type === 'pokerLobbyState' && m.seats[1]?.aiSkill === 'normal_aggro');
    wsLobby.send(JSON.stringify({ type: 'pokerSetSeatAiSkill', seat: 1, aiSkill: 'normal_aggro' }));
    await pTier;

    const pLaunch = waitMsg((m) => m.type === 'pokerMatchStarted');
    wsLobby.send(JSON.stringify({ type: 'pokerLaunchMatch', spectatorMode: 'hidden' }));
    const launched = await pLaunch;
    assert.equal(launched.spectatorMode, 'hidden');

    const pActive = waitMsg((m) => m.type === 'pokerState');
    wsLobby.send(JSON.stringify({ type: 'pokerHello' }));
    await pActive;

    const pReturn = waitMsg((m) => m.type === 'pokerReturnToLobby');
    wsLobby.send(JSON.stringify({ type: 'pokerReturnToLobby' }));
    await pReturn;
  } finally {
    wsLobby?.close();
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POKR renderer visual overhaul enables ACES tone mapping, PCF shadows, PMREM IBL, high-res textures, and bunker props', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const rendererJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'poker', 'pokerRenderer.js'), 'utf8');

  assert.ok(rendererJs.includes('ACESFilmicToneMapping'), 'pokerRenderer must enable ACESFilmicToneMapping');
  assert.ok(rendererJs.includes('PCFSoftShadowMap') && rendererJs.includes('lampSpot.castShadow = true'), 'pokerRenderer must cast soft shadows from overhead lamp');
  assert.ok(rendererJs.includes('PMREMGenerator') && rendererJs.includes('_buildBunkerEnvMap'), 'pokerRenderer must bake warm indoor bunker IBL');
  assert.ok(rendererJs.includes('makeBumpFromCanvas'), 'pokerRenderer must generate bumpMaps for PBR surfaces');
  assert.ok(rendererJs.includes('const w = 1024;') && rendererJs.includes('const h = 640;'), 'pokerRenderer must use 1024x640 felt texture');
  assert.ok(rendererJs.includes('const w = 256;') && rendererJs.includes('const h = 352;'), 'pokerRenderer must use 256x352 playing card textures');
  assert.ok(rendererJs.includes('makeChipTextures') && rendererJs.includes('makeDealerButtonTexture'), 'pokerRenderer must texture chips and engraved brass dealer button');
  assert.ok(rendererJs.includes('_smokeMotes') && rendererJs.includes('makeLightConeTexture'), 'pokerRenderer must include volumetric lamp cone and smoke motes');
  assert.ok(rendererJs.includes('this._ownTex(') && rendererJs.includes('this._ownGeo(') && rendererJs.includes('this._ownMat('), 'pokerRenderer must track owned GPU resources for clean dispose');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig, sanitizeConfig, saveConfig } from '../server/config.js';
import { createGameServer } from '../server/index.js';
import { computeTankAiInput } from '../games/tank/TankAi.js';
import { TANK_RULE_PRESETS, normalizeTankRules } from '../games/tank/tankModes.js';
import {
  BUILDINGS,
  CAP_ZONES,
  REPAIR_BASES,
  TANK_BOUNDARY,
  TANK_MAPS,
  TANK_MAP_HALF,
  TANK_MAP_LIST,
  getBuildingDestructionProfile,
  getBuildingEffectiveHeight,
  getRiverCenter,
  getTankMap,
  getTankTerrainHeight,
  hasTankLineOfSight,
  isBuildingPassable,
  isOnBridgeDeck,
  raycastTankCover,
  resolveTankBuildingCollision,
  resolveTankRiverCollision,
} from '../games/tank/tankTerrain.js';
import { TANK_TYPE_LIST, getTankSpec } from '../games/tank/tankTypes.js';
import { MAX_TANK_SLOTS, TANK_RESPAWN_SEC, TRACK_REPAIR_SEC, TankWorld, evaluateArmorHit, raycastTankHit } from '../games/tank/TankWorld.js';
import { computeTankDriveInput, resolveGearStepAction, stepPadLtPress } from '../games/tank/tankDriveControl.js';

test('TANK defines all 16 WW2 tanks ordered by nation (USA/GER/USSR/UK/JPN) and strength', () => {
  assert.equal(TANK_TYPE_LIST.length, 16);
  const ids = TANK_TYPE_LIST.map((t) => t.id);
  const expectedOrder = [
    'm4a1', 'sherman',
    'pz2l', 'pz4h', 'stug3g', 'panther', 'tiger1', 'elefant',
    't34_85', 'su100', 'kv2',
    'matilda2', 'churchill',
    'chiha_kai', 'honi3', 'chito',
  ];
  assert.deepEqual(ids, expectedOrder);

  const chiha = getTankSpec('chiha_kai');
  assert.match(chiha.name, /チハ改/);
  assert.equal(chiha.gunDepDeg, -15);
  assert.ok(getTankSpec('churchill').armor.front > getTankSpec('tiger1').armor.front);

  // Per-nation optical sight magnifications
  assert.deepEqual(getTankSpec('pz4h').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('panther').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('tiger1').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('elefant').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('stug3g').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('pz2l').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('m4a1').scopeMags, [1.5, 3.0]);
  assert.deepEqual(getTankSpec('sherman').scopeMags, [1.5, 3.0]);
  assert.deepEqual(getTankSpec('churchill').scopeMags, [1.5, 3.0]);
  assert.deepEqual(getTankSpec('matilda2').scopeMags, [1.5, 3.0]);
  assert.deepEqual(getTankSpec('t34_85').scopeMags, [2.0, 4.0]);
  assert.deepEqual(getTankSpec('su100').scopeMags, [2.0, 4.0]);
  assert.deepEqual(getTankSpec('kv2').scopeMags, [2.0, 4.0]);
  assert.deepEqual(getTankSpec('chiha_kai').scopeMags, [4.0]);
  assert.deepEqual(getTankSpec('chito').scopeMags, [4.0]);
  assert.deepEqual(getTankSpec('honi3').scopeMags, [4.0]);

  // Distinct mechanics, names & requested colors
  assert.equal(getTankSpec('pz2l').clipSize, 5);
  assert.equal(getTankSpec('pz2l').size.barrelL, 1.08);
  assert.equal(getTankSpec('pz2l').name, 'Pz.Kpfw. II L');
  assert.equal(getTankSpec('honi3').name, '三式砲戦車（ホニ3）');
  assert.equal(getTankSpec('matilda2').hullColor, 0x45573c);
  assert.equal(getTankSpec('stug3g').casemateYawLimitDeg, 12);
  assert.equal(getTankSpec('su100').casemateYawLimitDeg, 10);
  assert.equal(getTankSpec('honi3').casemateYawLimitDeg, 11);
  assert.equal(getTankSpec('elefant').casemateYawLimitDeg, 12);
  assert.equal(getTankSpec('elefant').armor.front, 200);
  assert.ok(getTankSpec('panther').maxSpeedRev < 2.2);

  // M4A1 vs M4A3E8 Sherman: lower AP pen, stronger 75mm HE
  assert.ok(getTankSpec('m4a1').apPenMm < getTankSpec('sherman').apPenMm);
  assert.ok(getTankSpec('m4a1').heDamage > getTankSpec('sherman').heDamage);

  // Agreed strength hierarchy: Pz.II L < Matilda II < Pz.IV H < StuG III G
  assert.ok(getTankSpec('pz2l').apPenMm < getTankSpec('matilda2').apPenMm);
  assert.ok(getTankSpec('matilda2').apPenMm < getTankSpec('pz4h').apPenMm);
  assert.ok(getTankSpec('pz4h').apPenMm < getTankSpec('stug3g').apPenMm);

  // Coax MG is disabled in tank combat (retained in code for future infantry reuse)
  const w = new TankWorld({ presetKey: 'casual' });
  w.step({ 1: { fireMg: true } });
  assert.equal(w.projectiles.filter((p) => p.kind === 'mg').length, 0);
});

test('TANK rule presets match exact agreed defaults (standard pen/no-ext/spot)', () => {
  assert.equal(TANK_RULE_PRESETS.mobile.enableModuleDamage, false);
  assert.equal(TANK_RULE_PRESETS.casual.allowExternalView, true);
  assert.equal(TANK_RULE_PRESETS.casual.alwaysSpotEnemies, true);
  assert.equal(TANK_RULE_PRESETS.casual.enableCommanderInjury, false);

  // Standard: pen marker ON, external OFF, spot mode ON, module & commander injury ON
  assert.equal(TANK_RULE_PRESETS.standard.showPenMarker, true);
  assert.equal(TANK_RULE_PRESETS.standard.allowExternalView, false);
  assert.equal(TANK_RULE_PRESETS.standard.alwaysSpotEnemies, false);
  assert.equal(TANK_RULE_PRESETS.standard.enableModuleDamage, true);
  assert.equal(TANK_RULE_PRESETS.standard.enableCommanderInjury, true);

  assert.equal(TANK_RULE_PRESETS.sim.showPenMarker, false);
  // Individual override allowed even in sim preset
  const customSim = normalizeTankRules({ showPenMarker: true }, 'sim');
  assert.equal(customSim.showPenMarker, true);
  assert.equal(customSim.aimAssist, undefined);
  assert.equal(customSim.showLeadMarker, undefined);
});

test('TANK armor ricochets steep angles / weak guns and multiplies side/rear penetration', () => {
  const chihaSpec = getTankSpec('chiha_kai');
  const tigerSpec = getTankSpec('tiger1');
  const tiger = { tankType: 'tiger1', pos: { x: 0, y: 0, z: 0 }, hullYaw: 0, turretYaw: 0 };

  // Steep front ricochet (shallow incidence vs Churchill/Tiger front)
  const frontHit = evaluateArmorHit({
    attackerSpec: chihaSpec,
    ammoType: 'ap',
    target: tiger,
    impactPos: { x: 0, y: 1.2, z: -2.8 },
    incomingDir: { x: 0.9, y: 0, z: 0.25 },
    distM: 120,
  });
  assert.equal(frontHit.outcome, 'ricochet');
  assert.equal(frontHit.damage, 0);

  // Direct rear hit from Tiger 88mm penetrates with 1.6x damage multiplier
  const rearHit = evaluateArmorHit({
    attackerSpec: tigerSpec,
    ammoType: 'ap',
    target: { tankType: 'sherman', pos: { x: 0, y: 0, z: 0 }, hullYaw: 0, turretYaw: 0 },
    impactPos: { x: 0, y: 1.2, z: 2.5 },
    incomingDir: { x: 0, y: 0, z: -1 },
    distM: 100,
  });
  assert.equal(rearHit.outcome, 'pen');
  assert.equal(rearHit.zone, 'rear');
  assert.ok(rearHit.damage > tigerSpec.apDamage * 1.5);
});

test('TANK track breaks auto-repair in 15s while turret/engine/commander persist until base repair', () => {
  assert.equal(TRACK_REPAIR_SEC, 15);
  const world = new TankWorld({ presetKey: 'standard' });
  const t = world.getTank(1);
  t.trackTimer = TRACK_REPAIR_SEC;
  t.trackHp = 0;
  t.turretDamaged = true;
  t.engineDamaged = true;
  t.commanderInjured = true;
  t.hatchOpen = false;
  t.hp = 100;

  // Move out in the field (away from base)
  t.pos.x = 0;
  t.pos.z = 0;
  t.pos.y = getTankTerrainHeight(0, 0);

  // After 10 seconds tracks should STILL be broken
  for (let i = 0; i < 60 * 10; i++) {
    world.step({ 1: { throttle: 1, steer: 0.5 } });
  }
  assert.ok(t.trackTimer > 0, `tracks should still be repairing after 10s (got ${t.trackTimer})`);

  // After another 6 seconds (16s total) tracks should be auto-repaired
  for (let i = 0; i < 60 * 6; i++) {
    world.step({ 1: { throttle: 1, steer: 0.5 } });
  }
  assert.equal(t.trackTimer, 0, 'tracks should auto-repair after 15s');
  assert.equal(t.turretDamaged, true, 'turret damage must persist outside base');
  assert.equal(t.engineDamaged, true, 'engine damage must persist outside base');
  assert.equal(t.commanderInjured, true, 'commander injury must persist outside base');

  // Return to friendly BLUE repair base and stop
  const base = REPAIR_BASES[0];
  t.pos.x = base.x;
  t.pos.z = base.z;
  t.pos.y = getTankTerrainHeight(base.x, base.z);
  t.speed = 0;
  for (let i = 0; i < 60 * 4; i++) {
    world.step({ 1: { throttle: 0, steer: 0 } });
  }
  assert.equal(t.turretDamaged, false);
  assert.equal(t.engineDamaged, false);
  assert.equal(t.commanderInjured, false);
  assert.equal(t.hp, t.maxHp);
});

test('TANK hatch open/close protects commander and closed cupola blocks injury', () => {
  const world = new TankWorld({ presetKey: 'standard' });
  const t = world.getTank(1);
  t.hatchOpen = false;
  const injuredClosed = world.applyCommanderInjury(t, 2, 'mg');
  assert.equal(injuredClosed, false);
  assert.equal(t.commanderInjured, false);

  world.toggleHatch(t);
  assert.equal(t.hatchOpen, true);
  const injuredOpen = world.applyCommanderInjury(t, 2, 'mg');
  assert.equal(injuredOpen, true);
  assert.equal(t.commanderInjured, true);
  assert.equal(t.hatchOpen, false);
  assert.equal(world.toggleHatch(t), false, 'injured commander cannot re-open hatch before repair');
});

test('TANK smoke clouds block line-of-sight spotting and buildings push tanks out', () => {
  const p0 = { x: 0, y: 8, z: 0 };
  const p1 = { x: 0, y: 8, z: -80 };
  assert.equal(hasTankLineOfSight(p0, p1, []), true);
  assert.equal(hasTankLineOfSight(p0, p1, [{ x: 0, y: 8, z: -40, radius: 14, life: 5 }]), false);

  const pos = { x: -58, z: -48 }; // inside village building v1
  resolveTankBuildingCollision(pos, 2.5);
  assert.ok(Math.abs(pos.x + 58) > 8 || Math.abs(pos.z + 48) > 6);
});

test('TANK conquest captures zones and AI runs stably across 30s simulation', () => {
  const world = new TankWorld({ presetKey: 'casual', rules: { gameMode: 'conquest' } });
  const b1 = world.getTank(1);
  const bCap = CAP_ZONES[1];
  b1.pos.x = bCap.x;
  b1.pos.z = bCap.z;
  for (let i = 0; i < 60 * 6; i++) {
    world.step({});
  }
  assert.equal(world.capZones[1].owner, 'blue');
  assert.ok(world.conquestScore.blue > 0);

  // Full AI battle stability check
  for (const t of world.tanks) t.controller = 'ai';
  for (let i = 0; i < 60 * 15; i++) {
    const inputs = {};
    for (const t of world.tanks) inputs[t.id] = computeTankAiInput(t, world);
    world.step(inputs);
  }
  for (const t of world.tanks) {
    assert.ok(Number.isFinite(t.pos.x) && Number.isFinite(t.pos.y) && Number.isFinite(t.pos.z));
  }
});

test('TANK frontend modules use ../../games/ relative imports (never ../../../games/)', () => {
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'js', 'tank');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.ok(!src.includes('../../../games/'), `${file} has broken ../../../games/ import`);
    if (src.includes('games/tank/')) {
      assert.ok(src.includes('../../games/tank/'), `${file} should use ../../games/tank/`);
    }
  }
});

test('server serves portal, WING, TANK, /games/tank/*, and ARMY prototypes with HTTP 200', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-routes-'));
  const gs = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'),
    lanAdvertise: false,
  });
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/', '/wing.html', '/tank.html', '/tank-game.html', '/games/tank/tankTypes.js', '/army-topdown.html', '/army-fps.html']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}, got ${res.status}`);
    }
    // Verify TANK real-audio SFX pack & MIME types
    const sfxDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'sfx', 'tank');
    for (const fname of [
      'cannon_ap.mp3', 'cannon_he.mp3', 'reload_ready.mp3', 'hit_pen.mp3',
      'ricochet.mp3', 'explosion.mp3', 'collapse.mp3', 'smoke.mp3',
      'engine_loop.wav', 'track_loop.wav', 'turret_loop.wav',
    ]) {
      const st = fs.statSync(path.join(sfxDir, fname));
      assert.ok(st.size > 1000, `expected non-empty SFX file ${fname}`);
    }
    const mp3Res = await fetch(`${base}/sfx/tank/cannon_ap.mp3`);
    assert.equal(mp3Res.status, 200);
    assert.match(mp3Res.headers.get('content-type') || '', /audio\/mpeg/);
    const wavRes = await fetch(`${base}/sfx/tank/engine_loop.wav`);
    assert.equal(wavRes.status, 200);
    assert.match(wavRes.headers.get('content-type') || '', /audio\/wav/);
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('config.js persists activeTitle (wing/tank) and TANK rules cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-tank-cfg-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    assert.equal(loadConfig(cfgPath).activeTitle, 'wing');
    const saved = saveConfig({
      activeTitle: 'tank',
      tankGameMode: 'deathmatch',
      tankAllowExternalView: false,
      tankAlwaysSpotEnemies: false,
      tankEnableCommanderInjury: true,
    }, cfgPath);
    assert.equal(saved.activeTitle, 'tank');
    assert.equal(saved.tankGameMode, 'deathmatch');
    assert.equal(saved.tankAllowExternalView, false);
    assert.equal(saved.tankAlwaysSpotEnemies, false);
    assert.equal(saved.tankEnableCommanderInjury, true);
    const loaded = loadConfig(cfgPath);
    assert.equal(loaded.activeTitle, 'tank');
    assert.equal(sanitizeConfig({ activeTitle: 'bogus' }, loaded).activeTitle, 'tank');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket setActiveTitle switches server title and TANK lobby/multiplayer runs end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-tank-ws-'));
  const gs = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'),
    lanAdvertise: false,
  });
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
  try {
    const msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });

    const waitFor = async (pred, label) => {
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline) {
        const hit = msgs.find(pred);
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`timeout waiting for ${label}`);
    };

    // Switch host title to TANK
    ws.send(JSON.stringify({ type: 'setActiveTitle', title: 'tank' }));
    const switched = await waitFor((m) => m.type === 'activeTitleChanged', 'activeTitleChanged');
    assert.equal(switched.activeTitle, 'tank');
    const infoRes = await fetch(`http://127.0.0.1:${gs.port}/api/info`);
    const info = await infoRes.json();
    assert.equal(info.activeTitle, 'tank');
    assert.equal(info.capabilities.titleSwitch, true);
    assert.equal(info.capabilities.tankMulti, true);

    // Join TANK lobby & launch
    ws.send(JSON.stringify({ type: 'tankJoinLobby', name: 'PANZER-1', tankType: 'tiger1', ready: true, isMobile: false }));
    const joined = await waitFor((m) => m.type === 'tankLobbyJoined', 'tankLobbyJoined');
    assert.equal(joined.name, 'PANZER-1');
    assert.equal(joined.tankType, 'tiger1');

    ws.send(JSON.stringify({ type: 'tankApplyPreset', preset: '3v3' }));
    await waitFor((m) => m.type === 'tankLobbyState' && m.tanks.length === 6, '3v3 tankLobbyState');

    ws.send(JSON.stringify({ type: 'tankLaunchMatch', spectatorMode: 'single' }));
    const started = await waitFor((m) => m.type === 'tankMatchStarted', 'tankMatchStarted');
    assert.equal(started.spectatorMode, 'single');

    // Enter game as player & verify live tankState stream
    ws.send(JSON.stringify({ type: 'tankHello', role: 'player', slotId: 1, name: 'PANZER-1' }));
    ws.send(JSON.stringify({ type: 'tankInput', slotId: 1, throttle: 1, steer: 0 }));
    const state = await waitFor((m) => m.type === 'tankState', 'tankState');
    assert.ok(Array.isArray(state.tanks) && state.tanks.length === 6);

    // Kick slot cleanly
    ws.send(JSON.stringify({ type: 'tankKickSlot', slotId: 1 }));
    await waitFor((m) => m.type === 'tankKicked' && m.slotId === 1, 'tankKicked');
  } finally {
    ws.close();
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('TANK AI avoids village building v7 and clears it without getting stuck', () => {
  const world = new TankWorld({
    presetKey: 'casual',
    rules: { gameMode: 'conquest' },
    customSlots: [
      { tankType: 'sherman', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'tiger1', controller: 'ai', aiSkill: 'normal' },
    ],
  });
  const t1 = world.getTank(1);
  const t2 = world.getTank(2);
  // Place t1 directly west of building v7 (x=-102, z=-4, w=14, d=24) heading East toward CAP B (0,0)
  t1.pos.x = -120;
  t1.pos.z = -4;
  t1.pos.y = getTankTerrainHeight(-120, -4);
  t1.hullYaw = -Math.PI / 2;
  t1.turretYaw = -Math.PI / 2;
  // Park t2 far away so t1 navigates purely around v7 toward CAP B
  t2.pos.x = 500;
  t2.pos.z = 500;

  for (let i = 0; i < 60 * 20; i++) {
    const inp = computeTankAiInput(t1, world);
    world.step({ 1: inp, 2: {} });
  }
  assert.ok(t1.pos.x > -80, `expected AI tank to navigate past building v7, got x=${t1.pos.x.toFixed(1)}, z=${t1.pos.z.toFixed(1)}`);
});

test('TANK zero-speed pivot turn (信地旋回) rotates hull in place without creeping', () => {
  const world = new TankWorld({ presetKey: 'casual' });
  const t = world.getTank(1);
  t.pos.x = 0; t.pos.z = 0; t.speed = 0; t.hullYaw = 0;
  for (let i = 0; i < 30; i++) {
    world.step({ 1: { throttle: 0, steer: 1 } });
  }
  assert.equal(t.pivotTurning, true);
  assert.equal(t.speed, 0);
  assert.ok(t.hullYaw < -0.2, `expected clockwise pivot turn, got hullYaw=${t.hullYaw}`);
  assert.ok(Math.hypot(t.pos.x, t.pos.z) < 0.01, 'pivot turn should stay in place');
});

test('TANK drivetrain supports gear-shift lag, cruise gear notches, and heavy coasting', () => {
  const world = new TankWorld({ presetKey: 'standard' });
  const t = world.getTank(1);
  t.pos.x = -200; t.pos.z = 0; t.hullYaw = -Math.PI / 2;

  // Step gear up twice (2nd gear cruise) and verify tank accelerates without holding throttle
  world.step({ 1: { gearStepUp: true } });
  world.step({ 1: { gearStepUp: true } });
  assert.equal(t.gearNotch, 2);
  for (let i = 0; i < 120; i++) world.step({ 1: {} });
  assert.ok(t.speed > 2.5, `expected cruise acceleration in 2nd gear, got ${t.speed}`);
  assert.equal(t.activeGear, 2, `expected activeGear 2 in 2nd-gear cruise, got ${t.activeGear}`);

  // Manual full forward (W / stick) overrides cruise gear to N yet HUD activeGear climbs to 4
  world.step({ 1: { gearNeutral: true } });
  for (let i = 0; i < 240; i++) world.step({ 1: { throttle: 1 } });
  assert.equal(t.gearNotch, 0);
  assert.equal(t.activeGear, 4, `expected activeGear 4 at manual full forward, got ${t.activeGear}`);

  // Switch straight to reverse: must brake to stop and engage shift lag before moving backwards
  world.step({ 1: { throttle: -1 } });
  let sawShiftLag = false;
  for (let i = 0; i < 220; i++) {
    world.step({ 1: { throttle: -1 } });
    if (t.shiftTimer > 0) sawShiftLag = true;
  }
  assert.equal(sawShiftLag, true, 'expected forward->reverse gear shift lag');
  assert.ok(t.speed < -0.5, `expected reverse movement after shift lag, got ${t.speed}`);
  assert.equal(t.activeGear, -2, `expected activeGear -2 (R2) at manual full reverse, got ${t.activeGear}`);

  // Neutral coast: speed decreases gradually instead of instant stop
  const beforeCoast = Math.abs(t.speed);
  world.step({ 1: {} });
  assert.ok(Math.abs(t.speed) > beforeCoast * 0.8, 'coasting should decelerate gradually');
});

test('TANK OBB raycast prevents shell tunneling, classifies faces accurately, and applies angling & overmatch', () => {
  // 1. Live high-speed AP shot from 120m hits Sherman front cleanly without tunneling or rear-inversion
  const world = new TankWorld({
    presetKey: 'standard',
    customSlots: [
      { tankType: 'tiger1', controller: 'human' },
      { tankType: 'sherman', controller: 'human' },
    ],
  });
  const shooter = world.getTank(1);
  const target = world.getTank(2);
  // Place both tanks on an open lane (x=-180) clear of village buildings (v7 sits near x=-102, z=-4)
  shooter.pos.x = -180; shooter.pos.z = -120; shooter.pos.y = getTankTerrainHeight(-180, -120);
  target.pos.x = -180; target.pos.z = 0; target.pos.y = getTankTerrainHeight(-180, 0);
  // Target faces North (-Z -> hullYaw=0) directly toward shooter; shooter faces South (+Z -> yaw=PI)
  target.hullYaw = 0; target.turretYaw = 0;
  shooter.hullYaw = Math.PI; shooter.turretYaw = Math.PI;
  const sSpec = getTankSpec('tiger1');
  const dist = 120;
  const tof = dist / sSpec.apMuzzleVel;
  const aimY = target.pos.y + 1.2 + 0.5 * 9.81 * tof * tof;
  shooter.gunPitch = Math.atan2(aimY - (shooter.pos.y + sSpec.size.h + sSpec.size.turretH * 0.48), dist);

  assert.equal(world.fireMainGun(shooter, true), true);
  let penEvt = null;
  for (let i = 0; i < 30; i++) {
    world.step({ 1: {}, 2: {} });
    const snap = world.consumeSnapshot();
    const hit = snap.events.find((e) => e.type === 'penetration' || e.type === 'ricochet');
    if (hit) { penEvt = hit; break; }
  }
  assert.ok(penEvt, 'expected 773m/s AP shell to hit Sherman without tunneling');
  assert.equal(penEvt.type, 'penetration');
  assert.ok(penEvt.zone === 'front' || penEvt.zone === 'turret_front', `expected front zone, got ${penEvt.zone}`);

  // 2. raycastTankHit accurately distinguishes front, side, rear, and turret
  const dummy = { tankType: 'tiger1', pos: { x: 0, y: 0, z: 0 }, hullYaw: 0, turretYaw: 0 };
  assert.equal(raycastTankHit({ x: 0, y: 1.0, z: -10 }, { x: 0, y: 1.0, z: 10 }, dummy)?.face, 'front');
  assert.equal(raycastTankHit({ x: 0, y: 1.0, z: 10 }, { x: 0, y: 1.0, z: -10 }, dummy)?.face, 'rear');
  assert.equal(raycastTankHit({ x: 10, y: 1.0, z: 0 }, { x: -10, y: 1.0, z: 0 }, dummy)?.face, 'right');
  assert.equal(raycastTankHit({ x: 0, y: 2.4, z: -10 }, { x: 0, y: 2.4, z: 10 }, dummy)?.isTurret, true);

  // 3. Diamond angling Tiger I hull by 42 deg boosts effective armor and defeats Sherman 76mm frontal hit
  const shermanSpec = getTankSpec('sherman');
  const flatTiger = evaluateArmorHit({
    attackerSpec: shermanSpec,
    ammoType: 'ap',
    target: dummy,
    impactPos: { x: 0, y: 1.0, z: -3.1 },
    incomingDir: { x: 0, y: 0, z: 1 },
    distM: 250,
    hitFace: 'front',
    hitIsTurret: false,
  });
  const angledTiger = evaluateArmorHit({
    attackerSpec: shermanSpec,
    ammoType: 'ap',
    target: { ...dummy, hullYaw: (42 * Math.PI) / 180 },
    impactPos: { x: 0, y: 1.0, z: -3.1 },
    incomingDir: { x: 0, y: 0, z: 1 },
    distM: 250,
    hitFace: 'front',
    hitIsTurret: false,
  });
  assert.ok(angledTiger.effectiveArmor > flatTiger.effectiveArmor + 25, `expected angling to boost armor (${flatTiger.effectiveArmor} -> ${angledTiger.effectiveArmor})`);
  assert.ok(angledTiger.outcome === 'ricochet' || angledTiger.outcome === 'marginal', `expected angled hit to be marginal/ricochet, got ${angledTiger.outcome}`);
  const farAngledTiger = evaluateArmorHit({
    attackerSpec: shermanSpec,
    ammoType: 'ap',
    target: { ...dummy, hullYaw: (42 * Math.PI) / 180 },
    impactPos: { x: 0, y: 1.0, z: -3.1 },
    incomingDir: { x: 0, y: 0, z: 1 },
    distM: 480,
    hitFace: 'front',
    hitIsTurret: false,
  });
  assert.equal(farAngledTiger.outcome, 'ricochet');

  // 4. 3x caliber overmatch: Tiger 88mm (165mm pen) ignores auto-ricochet against thin Chi-Ha (25mm)
  const overmatchHit = evaluateArmorHit({
    attackerSpec: getTankSpec('tiger1'),
    ammoType: 'ap',
    target: { tankType: 'chiha_kai', pos: { x: 0, y: 0, z: 0 }, hullYaw: 0, turretYaw: 0 },
    impactPos: { x: 0, y: 1.0, z: -2.5 },
    incomingDir: { x: 0.94, y: 0, z: 0.34 },
    distM: 120,
    hitFace: 'front',
    hitIsTurret: false,
  });
  assert.equal(overmatchHit.outcome, 'pen', `expected 3x overmatch penetration, got ${overmatchHit.outcome} (${overmatchHit.impactAngleDeg}°)`);
});

test('TANK follow-drive, Option B cruise gear, bumper pivot/brake, and LT optics cycle behave as specified', () => {
  // 1. Follow Drive camera-relative forward & right turn
  const fwd = computeTankDriveInput({ rawX: 0, rawY: 1, followDrive: true, camYaw: 0, hullYaw: 0, speed: 0, gearNotch: 0 });
  assert.ok(fwd.throttle > 0.99 && Math.abs(fwd.steer) < 1e-6);

  const rightFromStopped = computeTankDriveInput({ rawX: 1, rawY: 0, followDrive: true, camYaw: 0, hullYaw: 0, speed: 0, gearNotch: 0 });
  // desiredHeading = -PI/2 -> err = -PI/2 -> |err| = 1.57 > 0.95 & speed = 0 -> pivot turn first
  assert.equal(rightFromStopped.throttle, 0);
  assert.equal(rightFromStopped.steer, 1);

  const rightWhileMoving = computeTankDriveInput({ rawX: 1, rawY: 0, followDrive: true, camYaw: 0, hullYaw: 0, speed: 3.0, gearNotch: 0 });
  assert.ok(rightWhileMoving.throttle > 0.15 && rightWhileMoving.steer === 1);

  // 2. Follow Drive auto-reverse without 180° flip when pulling straight back
  const rev = computeTankDriveInput({ rawX: 0.25, rawY: -1, followDrive: true, camYaw: 0, hullYaw: 0, speed: 0, gearNotch: 0 });
  assert.ok(rev.throttle < -0.5, `expected auto-reverse negative throttle, got ${rev.throttle}`);
  assert.ok(rev.steer < 0, `expected tail-aligning steer sign, got ${rev.steer}`);

  // 3. LB/RB bumper override in Follow Drive ON + LB+RB emergency brake + Neutral
  const lbTurn = computeTankDriveInput({ rawX: 0, rawY: 0, followDrive: true, camYaw: 0, hullYaw: 0, speed: 0, gearNotch: 0, lbHeld: true });
  assert.equal(lbTurn.steer, -1);
  assert.equal(lbTurn.throttle, 0);
  const rbTurn = computeTankDriveInput({ rawX: 0, rawY: 0, followDrive: true, camYaw: 0, hullYaw: 0, speed: 0, gearNotch: 0, rbHeld: true });
  assert.equal(rbTurn.steer, 1);
  assert.equal(rbTurn.throttle, 0);
  const bothBrake = computeTankDriveInput({ rawX: 0, rawY: 1, followDrive: true, camYaw: 0, hullYaw: 0, speed: 5, gearNotch: 2, lbHeld: true, rbHeld: true });
  assert.deepEqual(bothBrake, { throttle: 0, steer: 0, gearNeutral: true, brake: true });

  // 4. Option B Cruise Gear: X steers without dropping gear; mild Y ignored; strong opposite Y cancels & brakes
  const cruiseSteer = computeTankDriveInput({ rawX: 0.7, rawY: -0.35, followDrive: true, gearNotch: 2 });
  assert.deepEqual(cruiseSteer, { throttle: 0, steer: 0.7, gearNeutral: false, brake: false });
  const cruiseCancel = computeTankDriveInput({ rawX: 0.1, rawY: -0.9, followDrive: false, gearNotch: 2 });
  assert.deepEqual(cruiseCancel, { throttle: 0, steer: 0, gearNeutral: true, brake: true });

  // 5. resolveGearStepAction: Follow Drive opposite triggers emergency_brake; Classic steps normally
  assert.equal(resolveGearStepAction({ dir: -1, followDrive: true, speed: 2.0, gearNotch: 0 }), 'emergency_brake');
  assert.equal(resolveGearStepAction({ dir: 1, followDrive: true, speed: 0, gearNotch: -1 }), 'emergency_brake');
  assert.equal(resolveGearStepAction({ dir: 1, followDrive: true, speed: 2.0, gearNotch: 1 }), 'step_up');
  assert.equal(resolveGearStepAction({ dir: -1, followDrive: false, speed: 2.0, gearNotch: 2 }), 'step_down');

  // 6. stepPadLtPress cycles cleanly across external, gunner (dual & fixed mag), and commander views
  let st = stepPadLtPress({ viewMode: 'external', allowExternalView: true, mags: [2.5, 5.0], padLtGunnerActive: false, scopeMagIdx: 0 });
  assert.equal(st.padLtGunnerActive, true);
  assert.equal(st.scopeMagIdx, 0);
  st = stepPadLtPress({ viewMode: 'external', allowExternalView: true, mags: [2.5, 5.0], ...st });
  assert.equal(st.padLtGunnerActive, true);
  assert.equal(st.scopeMagIdx, 1);
  st = stepPadLtPress({ viewMode: 'external', allowExternalView: true, mags: [2.5, 5.0], ...st });
  assert.equal(st.padLtGunnerActive, false);
  assert.equal(st.scopeMagIdx, 0);

  // Fixed-mag external <-> gunner
  let fx = stepPadLtPress({ viewMode: 'external', allowExternalView: true, mags: [4.0], padLtGunnerActive: false, scopeMagIdx: 0 });
  assert.equal(fx.padLtGunnerActive, true);
  fx = stepPadLtPress({ viewMode: 'external', allowExternalView: true, mags: [4.0], ...fx });
  assert.equal(fx.padLtGunnerActive, false);

  // Gunner dual-mag toggle & fixed-mag toast
  assert.equal(stepPadLtPress({ viewMode: 'gunner', mags: [2.0, 4.0], scopeMagIdx: 0 }).scopeMagIdx, 1);
  assert.equal(stepPadLtPress({ viewMode: 'gunner', mags: [2.0, 4.0], scopeMagIdx: 1 }).scopeMagIdx, 0);
  assert.match(stepPadLtPress({ viewMode: 'gunner', mags: [4.0], scopeMagIdx: 0 }).toast || '', /固定/);

  // Commander open <-> binoculars; closed returns toast
  assert.equal(stepPadLtPress({ viewMode: 'commander', hatchOpen: true, commanderInjured: false, padBinoToggle: false }).padBinoToggle, true);
  assert.equal(stepPadLtPress({ viewMode: 'commander', hatchOpen: true, commanderInjured: false, padBinoToggle: true }).padBinoToggle, false);
  const closed = stepPadLtPress({ viewMode: 'commander', hatchOpen: false, commanderInjured: false, padBinoToggle: false });
  assert.equal(closed.padBinoToggle, false);
  assert.ok(closed.toast);
});

test('TANK Option C destructible buildings support 2-stage collapse, impassable rubble, ramming, HE bonus, and reset', () => {
  assert.ok(BUILDINGS.length > 145, `expected denser town with >145 buildings, got ${BUILDINGS.length}`);

  const world = new TankWorld({ presetKey: 'casual' });
  const house = BUILDINGS.find((b) => b.id === 'v1');
  const wall = BUILDINGS.find((b) => b.id === 'w1');
  const bar = BUILDINGS.find((b) => b.id === 'bc1');
  const rock = BUILDINGS.find((b) => b.id === 'rk1');
  const bunker = BUILDINGS.find((b) => b.id === 'bk1');
  assert.ok(house && wall && bar && rock && bunker);

  // 1. 2-stage house destruction: intact -> half-destroyed (lower effH) -> impassable rubble (LOS passes over, hull blocked!)
  const gy = getTankTerrainHeight(house.x, house.z);
  const viewer = { x: house.x, y: gy + 2.4, z: house.z - 25 };
  const behind = { x: house.x, y: gy + 2.4, z: house.z + 25 };
  assert.equal(hasTankLineOfSight(viewer, behind, [], world.buildingStates), false);

  const dmg1 = world.damageBuilding(house, 120, { attackerId: 1 });
  assert.equal(dmg1.state, 1);
  assert.ok(getBuildingEffectiveHeight(house, 1) < house.h);
  const dmg2 = world.damageBuilding(house, 120, { attackerId: 1 });
  assert.equal(dmg2.state, 2);
  assert.equal(isBuildingPassable(house, 2), false);
  assert.equal(getBuildingEffectiveHeight(house, 2), 1.35);
  assert.equal(hasTankLineOfSight(viewer, behind, [], world.buildingStates), true, 'LOS should pass over collapsed 1.35m rubble');

  // Tank hull must still be pushed out of collapsed house rubble
  const posInHouse = { x: house.x, y: gy, z: house.z };
  resolveTankBuildingCollision(posInHouse, 2.6, world.buildingStates);
  assert.ok(Math.abs(posInHouse.x - house.x) > 1 || Math.abs(posInHouse.z - house.z) > 1, 'collapsed house rubble must remain impassable');

  // 2. Ramming destroys barricade/wall/hedge (passable) & slows tank, but does NOT destroy houses
  const t1 = world.getTank(1);
  t1.pos.x = bar.x; t1.pos.z = bar.z; t1.speed = 5.0;
  let barRammed = false;
  resolveTankBuildingCollision(t1.pos, 2.6, world.buildingStates, (b) => {
    const prof = getBuildingDestructionProfile(b);
    if (prof.ramDestructible && Math.abs(t1.speed) >= 2.2) {
      world.damageBuilding(b, prof.maxHp + 10, { cause: 'ram', attackerId: t1.id });
      t1.speed *= 0.62;
      barRammed = true;
      return true;
    }
    return false;
  });
  assert.equal(barRammed, true);
  assert.equal(isBuildingPassable(bar, world.buildingStates.get(bar.id).state), true);
  assert.ok(t1.speed < 4.0, 'ramming should slow tank');
  // Collapsed barricade no longer blocks cover raycasts
  assert.equal(raycastTankCover({ x: bar.x - 10, y: getTankTerrainHeight(bar.x, bar.z) + 1.2, z: bar.z }, { x: bar.x + 10, y: getTankTerrainHeight(bar.x, bar.z) + 1.2, z: bar.z }, world.buildingStates), null);

  // Ramming an intact house does NOT destroy it
  const house2 = BUILDINGS.find((b) => b.id === 'v2');
  const houseProf = getBuildingDestructionProfile(house2);
  assert.equal(houseProf.ramDestructible, false);

  // 3. Indestructible anchors (rock / bunker) stay intact under heavy damage
  assert.equal(world.damageBuilding(rock, 9999), null);
  assert.equal(world.damageBuilding(bunker, 9999), null);

  // 4. Snapshot exposes compact buildingStates and resetMatchState restores everything
  const snap = world.consumeSnapshot();
  assert.equal(snap.buildingStates[house.id], 2);
  assert.equal(snap.buildingStates[bar.id], 2);
  assert.ok(snap.events.some((e) => e.type === 'buildingCollapse' && e.id === house.id));
  world.resetMatchState(true);
  assert.equal(world.buildingStates.size, 0);
  assert.equal(Object.keys(world.consumeSnapshot().buildingStates).length, 0);

  // 5. Verify HE shell deals significantly more building damage than AP
  const heWorld = new TankWorld({
    presetKey: 'casual',
    customSlots: [{ tankType: 'sherman', controller: 'human' }, { tankType: 'tiger1', controller: 'human' }],
  });
  const shooter = heWorld.getTank(1);
  const tgt = BUILDINGS.find((b) => b.id === 'w1');
  shooter.ammoType = 'he';
  shooter.pos.x = tgt.x; shooter.pos.z = tgt.z - 35; shooter.pos.y = getTankTerrainHeight(shooter.pos.x, shooter.pos.z);
  shooter.hullYaw = Math.PI; shooter.turretYaw = Math.PI; shooter.gunPitch = -0.04;
  heWorld.fireMainGun(shooter, true);
  for (let i = 0; i < 30; i++) heWorld.step({ 1: {}, 2: {} });
  assert.equal(heWorld.buildingStates.get(tgt.id)?.state, 2, 'HE direct hit should obliterate thin stone wall');

  // Verify AP direct hit damages house less than HE direct hit (fire from clear lane south of v5)
  const cmpWorld = new TankWorld({
    presetKey: 'casual',
    customSlots: [{ tankType: 'sherman', controller: 'human' }, { tankType: 'tiger1', controller: 'human' }],
  });
  const cmpShooter = cmpWorld.getTank(1);
  const houseTgt = BUILDINGS.find((b) => b.id === 'v5');
  cmpShooter.ammoType = 'ap';
  cmpShooter.pos.x = houseTgt.x; cmpShooter.pos.z = houseTgt.z + 24; cmpShooter.pos.y = getTankTerrainHeight(cmpShooter.pos.x, cmpShooter.pos.z);
  cmpShooter.hullYaw = 0; cmpShooter.turretYaw = 0; cmpShooter.gunPitch = 0;
  cmpWorld.fireMainGun(cmpShooter, true);
  for (let i = 0; i < 20; i++) cmpWorld.step({ 1: {}, 2: {} });
  const v5Entry = cmpWorld.buildingStates.get(houseTgt.id);
  assert.ok(v5Entry, 'expected AP shot to hit v5');
  const apDmgTaken = v5Entry.maxHp - v5Entry.hp;
  assert.ok(apDmgTaken > 0 && apDmgTaken < 110, `expected moderate AP building damage (<110), got ${apDmgTaken}`);
});

test('TANK 4 maps, Western Front uncrossable river & 3 bridges, 10s respawn, and 10v10 (20 tanks) support work end-to-end', () => {
  // 1. 10-second respawn timer & 20 max slots
  assert.equal(TANK_RESPAWN_SEC, 10.0);
  assert.equal(MAX_TANK_SLOTS, 20);
  const wDef = new TankWorld({ presetKey: 'casual' });
  assert.equal(wDef.tanks.length, 6, 'default TankWorld slots should be 3v3 (6 tanks)');
  const victim = wDef.getTank(2);
  wDef.damageTank(victim, 1, 9999, { ammoType: 'ap' });
  assert.equal(victim.alive, false);
  assert.equal(victim.respawnTimer, 10.0);

  // 2. All 4 maps exist with valid geometry & assets fitting inside compact ±520m (1.04km) scale
  assert.equal(TANK_MAP_HALF, 520);
  assert.equal(TANK_BOUNDARY, 495);
  assert.equal(TANK_MAP_LIST.length, 4);
  for (const id of ['eastern_front', 'capital_siege', 'western_front', 'open_plains']) {
    const m = TANK_MAPS[id];
    assert.ok(m, `missing map ${id}`);
    assert.equal(m.capZones.length, 3);
    assert.equal(m.repairBases.length, 2);
    assert.ok(m.buildings.length >= 40, `expected buildings on ${id}`);
    assert.ok(m.repairBases.every((rb) => Math.hypot(rb.x, rb.z) + rb.radius <= TANK_MAP_HALF), `repair bases must fit inside circular map on ${id}`);
    assert.ok(m.buildings.every((b) => Math.hypot(b.x, b.z) <= TANK_BOUNDARY), `buildings must fit inside circular boundary on ${id}`);
    assert.ok(m.trees.every((tr) => Math.hypot(tr.x, tr.z) <= TANK_MAP_HALF), `trees must fit inside circular map on ${id}`);
  }
  // Verify radial boundary clamp pushes diagonal corner coordinates onto circle r = TANK_BOUNDARY
  const boundWorld = new TankWorld({ presetKey: 'casual' });
  const bt = boundWorld.getTank(1);
  bt.pos.x = 485;
  bt.pos.z = 485;
  boundWorld.step({ 1: {} });
  assert.ok(Math.hypot(bt.pos.x, bt.pos.z) <= TANK_BOUNDARY + 0.01, `expected radial clamp <= ${TANK_BOUNDARY}, got ${Math.hypot(bt.pos.x, bt.pos.z)}`);
  assert.ok(TANK_MAPS.capital_siege.buildings.length >= 170, `expected dense capital siege, got ${TANK_MAPS.capital_siege.buildings.length}`);
  assert.equal(TANK_MAPS.western_front.bridges.length, 3, 'western_front must have 3 bridges');
  assert.equal(TANK_MAPS.western_front.river.passable, false);
  assert.ok(TANK_MAPS.open_plains.trees.length >= 420, `expected dense forests on open_plains, got ${TANK_MAPS.open_plains.trees.length}`);

  // Verify ram-/blast-destructible fallen_tree props are populated across maps
  for (const m of TANK_MAP_LIST) {
    assert.ok(m.buildings.some((b) => b.kind === 'fallen_tree'), `expected fallen_tree props on ${m.id}`);
  }
  const fTree = TANK_MAPS.eastern_front.buildings.find((b) => b.kind === 'fallen_tree');
  const ftProf = getBuildingDestructionProfile(fTree);
  assert.equal(ftProf.ramDestructible, true);
  assert.equal(ftProf.passableWhenDestroyed, true);
  assert.equal(ftProf.maxHp, 70);

  // 3. Western Front river blocks tank off-bridge, allows crossing on bridge deck, and allows LOS across water
  const wf = getTankMap('western_front');
  const riverMidZ = 115; // midway between center bridge (0) and south bridge (230)
  const rx = getRiverCenter(wf.river, riverMidZ);
  const offBridgePos = { x: rx + 2, z: riverMidZ };
  assert.equal(resolveTankRiverCollision(offBridgePos, 2.6, wf), true);
  assert.ok(Math.abs(offBridgePos.x - rx) >= wf.river.halfWidth + 2.5);

  const cBr = wf.bridges[1];
  const onBridgePos = { x: cBr.x, z: cBr.z };
  assert.ok(isOnBridgeDeck(onBridgePos.x, onBridgePos.z, wf, 0));
  assert.equal(resolveTankRiverCollision(onBridgePos, 2.6, wf), false);
  // LOS clears water across river
  const westBank = { x: rx - 55, y: 10, z: riverMidZ };
  const eastBank = { x: rx + 55, y: 10, z: riverMidZ };
  assert.equal(hasTankLineOfSight(westBank, eastBank, [], null, wf), true);

  // 4. 10v10 (20 tanks) spawns cleanly in 2x5 columns and steps stably on western_front
  const wfWorld = new TankWorld({
    rules: { mapId: 'western_front', gameMode: 'conquest' },
    customSlots: Array.from({ length: 20 }, (_, i) => ({
      tankType: ['sherman', 't34_85', 'pz4h', 'tiger1', 'churchill', 'chiha_kai'][i % 6],
      controller: 'ai',
      aiSkill: 'normal',
    })),
  });
  assert.equal(wfWorld.tanks.length, 20);
  assert.equal(wfWorld.mapId, 'western_front');
  const blueSpawns = wfWorld.tanks.filter((t) => t.team === 'blue');
  assert.equal(blueSpawns.length, 10);
  // Verify distinct 2x5 formation positions
  const uniquePos = new Set(blueSpawns.map((t) => `${Math.round(t.pos.x)}_${Math.round(t.pos.z)}`));
  assert.equal(uniquePos.size, 10, 'all 10 blue tanks should spawn at distinct grid positions');

  for (let i = 0; i < 60; i++) {
    const inputs = {};
    for (const t of wfWorld.tanks) inputs[t.id] = computeTankAiInput(t, wfWorld);
    wfWorld.step(inputs);
  }
  const snap = wfWorld.consumeSnapshot();
  assert.equal(snap.mapId, 'western_front');
  assert.equal(snap.tanks.length, 20);
  assert.ok(snap.tanks.every((t) => Number.isFinite(t.pos[0]) && Number.isFinite(t.pos[2])));

  // 5. config.js persists tankMap and 10v10 preset
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-tank-map-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    const saved = saveConfig({ tankMap: 'western_front', tankPreset: '10v10' }, cfgPath);
    assert.equal(saved.tankMap, 'western_front');
    assert.equal(saved.tankPreset, '10v10');
    assert.equal(sanitizeConfig({ tankMap: 'unknown' }, saved).tankMap, 'eastern_front');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('TANK AI brakes to a full halt and settles before firing (no firing on the move)', () => {
  const world = new TankWorld({
    presetKey: 'casual',
    rules: { mapId: 'open_plains', gameMode: 'deathmatch' },
    customSlots: [
      { tankType: 'sherman', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'pz4h', controller: 'ai', aiSkill: 'normal' },
    ],
  });
  const t1 = world.getTank(1);
  const t2 = world.getTank(2);
  t1.team = 'blue';
  t2.team = 'red';
  t1.pos.x = -80;
  t1.pos.z = 0;
  t1.pos.y = getTankTerrainHeight(-80, 0, world.map);
  t1.hullYaw = -Math.PI / 2;
  t1.turretYaw = -Math.PI / 2;
  t1.speed = 8.5;
  t1.driveDir = 1;
  t1.reloadTimer = 0;

  t2.pos.x = 80;
  t2.pos.z = 0;
  t2.pos.y = getTankTerrainHeight(80, 0, world.map);
  t2.hullYaw = Math.PI / 2;
  t2.turretYaw = Math.PI / 2;
  t2.speed = 0;

  let firstMovingTickChecked = false;
  let haltedTicks = 0;
  let haltedTicksAtFirstShot = -1;
  let prevShots = t1.shotsFired;

  for (let i = 0; i < 60 * 5; i++) {
    const speedBefore = t1.speed;
    const pivotBefore = t1.pivotTurning;
    const inp = computeTankAiInput(t1, world);
    if (!firstMovingTickChecked) {
      firstMovingTickChecked = true;
      assert.ok(speedBefore > 0.35, 'test setup should start tank moving');
      assert.equal(inp.brake, true, 'AI must actively brake when ready to fire');
      assert.equal(inp.throttle, 0, 'AI must cut throttle during firing halt');
      assert.equal(inp.steer, 0, 'AI must stop hull steering during firing halt');
      assert.equal(inp.fireMain, false, 'AI must not fire on the move');
    }
    if (inp.fireMain) {
      assert.ok(Math.abs(speedBefore) <= 0.35 && !pivotBefore, `AI fired while moving (speed=${speedBefore}, pivot=${pivotBefore})`);
    }
    if (Math.abs(speedBefore) <= 0.35 && !pivotBefore) {
      haltedTicks++;
    } else {
      haltedTicks = 0;
    }
    world.step({ 1: inp, 2: {} });
    if (t1.shotsFired > prevShots) {
      assert.ok(Math.abs(t1.speed) <= 0.35 && !t1.pivotTurning, `AI shot completed while moving (speed=${t1.speed}, pivot=${t1.pivotTurning})`);
      if (haltedTicksAtFirstShot === -1) haltedTicksAtFirstShot = haltedTicks;
      prevShots = t1.shotsFired;
    }
  }

  assert.ok(t1.shotsFired >= 1, 'AI should fire after halting and settling');
  assert.ok(haltedTicksAtFirstShot >= Math.floor(0.5 * 60), `expected >=0.5s halt before firing, got ${haltedTicksAtFirstShot} ticks`);
});

test('TANK new roster supports casemate traverse clamp, casemate AI pivot, Pz.II L 5-round clip, and KV-2 1-shot building collapse', () => {
  // 1. Casemate gun traverse strictly clamped within hullYaw ± casemateYawLimitDeg
  for (const [id, limDeg] of [['stug3g', 12], ['su100', 10], ['honi3', 11], ['elefant', 12]]) {
    const w = new TankWorld({
      presetKey: 'casual',
      rules: { mapId: 'open_plains', gameMode: 'deathmatch' },
      customSlots: [{ tankType: id, controller: 'human' }],
    });
    const t = w.getTank(1);
    t.hullYaw = 0;
    t.turretYaw = 0;
    for (let i = 0; i < 60 * 3; i++) {
      w.step({ 1: { aimYaw: Math.PI / 2, throttle: 0, steer: 0 } });
    }
    const maxRad = (limDeg * Math.PI) / 180;
    assert.ok(
      Math.abs(t.turretYaw - t.hullYaw) <= maxRad + 1e-4 && Math.abs(t.turretYaw - t.hullYaw) >= maxRad * 0.95,
      `${id} expected casemate clamp at ±${limDeg}°, got ${((t.turretYaw - t.hullYaw) * 180 / Math.PI).toFixed(2)}°`
    );
  }

  // 2. Casemate AI pivots hull onto target positioned 60° off-axis, then fires
  const tdWorld = new TankWorld({
    presetKey: 'casual',
    rules: { mapId: 'open_plains', gameMode: 'deathmatch' },
    customSlots: [
      { tankType: 'stug3g', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'sherman', controller: 'ai', aiSkill: 'normal' },
    ],
  });
  const td = tdWorld.getTank(1);
  const foe = tdWorld.getTank(2);
  td.team = 'blue';
  foe.team = 'red';
  td.pos.x = 0; td.pos.z = 0; td.pos.y = getTankTerrainHeight(0, 0, tdWorld.map);
  td.hullYaw = 0; td.turretYaw = 0; td.speed = 0; td.reloadTimer = 0;
  const ang = -Math.PI / 3; // 60° to the right (east-north-east)
  foe.pos.x = -Math.sin(ang) * 120;
  foe.pos.z = -Math.cos(ang) * 120;
  foe.pos.y = getTankTerrainHeight(foe.pos.x, foe.pos.z, tdWorld.map);
  for (let i = 0; i < 60 * 5; i++) {
    const inp = computeTankAiInput(td, tdWorld);
    tdWorld.step({ 1: inp, 2: {} });
    if (td.shotsFired >= 1) break;
  }
  assert.ok(td.shotsFired >= 1, `StuG III G AI should pivot hull onto 60° target and fire (hullYaw=${td.hullYaw.toFixed(2)})`);

  // 3. Pz.II L 5-round autocannon clip burst & 2.6s reload refill
  const luchsWorld = new TankWorld({
    presetKey: 'casual',
    rules: { mapId: 'open_plains', gameMode: 'deathmatch' },
    customSlots: [{ tankType: 'pz2l', controller: 'human' }],
  });
  const luchs = luchsWorld.getTank(1);
  const shotEvents = [];
  for (let i = 0; i < 60 * 1.2; i++) {
    luchsWorld.step({ 1: { fireMain: true } });
    for (const e of luchsWorld.events.splice(0)) {
      if (e.type === 'shot') shotEvents.push(e);
    }
  }
  assert.equal(luchs.shotsFired, 5, 'Pz.II L should fire all 5 rounds in rapid clip burst');
  assert.equal(luchs.clipLeft, 0);
  assert.equal(luchs.clipReloading, true);
  assert.ok(luchs.reloadTimer > 1.5 && luchs.reloadTimer <= 3.5, `expected full clip reload, got ${luchs.reloadTimer}`);
  assert.equal(shotEvents[0].isAutocannon, true);
  for (let i = 0; i < 60 * 4.0; i++) {
    luchsWorld.step({ 1: {} });
  }
  assert.equal(luchs.reloadTimer, 0);
  assert.equal(luchs.clipReloading, false);
  assert.equal(luchs.clipLeft, 5, 'Pz.II L clip should refill to 5 rounds after reload');

  // 4. KV-2 152mm HE collapses a standard house in 1 shot
  const kvWorld = new TankWorld({
    presetKey: 'casual',
    rules: { mapId: 'eastern_front', gameMode: 'deathmatch' },
    customSlots: [{ tankType: 'kv2', controller: 'human' }],
  });
  const kv = kvWorld.getTank(1);
  const house = kvWorld.map.buildings.find((b) => b.id === 'v1');
  assert.ok(house, 'expected eastern_front house v1');
  kv.ammoType = 'he';
  kv.pos.x = house.x - 28;
  kv.pos.z = house.z;
  kv.pos.y = getTankTerrainHeight(kv.pos.x, kv.pos.z, kvWorld.map);
  kv.hullYaw = -Math.PI / 2;
  kv.turretYaw = -Math.PI / 2;
  kv.gunPitch = 0.04;
  kv.reloadTimer = 0;
  assert.equal(kvWorld.fireMainGun(kv, true), true);
  for (let i = 0; i < 60; i++) {
    kvWorld.step({});
  }
  assert.equal(kvWorld.buildingStates.get('v1')?.state, 2, 'KV-2 152mm HE should collapse house v1 in 1 shot');

  // 5. Elefant front 200mm bounces SU-100 AP (185mm pen), side 80mm is penetrated by Sherman AP (128mm pen)
  const elefantTarget = { tankType: 'elefant', pos: { x: 0, y: 0, z: 0 }, hullYaw: 0, turretYaw: 0 };
  const frontHit = evaluateArmorHit({
    attackerSpec: getTankSpec('su100'),
    ammoType: 'ap',
    target: elefantTarget,
    impactPos: { x: 0, y: 1.0, z: -3.4 },
    incomingDir: { x: 0, y: 0, z: 1 },
    distM: 150,
    hitFace: 'front',
    hitIsTurret: false,
  });
  assert.equal(frontHit.outcome, 'ricochet', `expected Elefant 200mm front to bounce SU-100 AP, got ${frontHit.outcome}`);
  const sideHit = evaluateArmorHit({
    attackerSpec: getTankSpec('sherman'),
    ammoType: 'ap',
    target: elefantTarget,
    impactPos: { x: 1.7, y: 1.0, z: 0 },
    incomingDir: { x: -1, y: 0, z: 0 },
    distM: 150,
    hitFace: 'right',
    hitIsTurret: false,
  });
  assert.equal(sideHit.outcome, 'pen', `expected Sherman AP to penetrate Elefant 80mm side, got ${sideHit.outcome}`);

  // 6. Ricocheting AP hit on Elefant track band still breaks tracks without penetrating 200mm hull
  const trkWorld = new TankWorld({
    presetKey: 'standard',
    rules: { mapId: 'open_plains', gameMode: 'deathmatch' },
    customSlots: [
      { tankType: 'sherman', controller: 'human' },
      { tankType: 'elefant', controller: 'human' },
    ],
  });
  const sTk = trkWorld.getTank(1);
  const eTk = trkWorld.getTank(2);
  sTk.team = 'blue'; eTk.team = 'red';
  eTk.pos.x = 0; eTk.pos.z = 0; eTk.pos.y = getTankTerrainHeight(0, 0, trkWorld.map);
  eTk.hullYaw = 0; eTk.turretYaw = 0;
  sTk.pos.x = 0; sTk.pos.z = -35; sTk.pos.y = getTankTerrainHeight(0, -35, trkWorld.map);
  sTk.hullYaw = Math.PI; sTk.turretYaw = Math.PI; sTk.gunPitch = -0.025;
  eTk.trackHp = 40;
  assert.equal(trkWorld.fireMainGun(sTk, true), true);
  // Aim directly into Elefant front track band (outer wheel edge, low height)
  const p = trkWorld.projectiles[0];
  p.pos = { x: 1.45, y: eTk.pos.y + 0.55, z: -4.2 };
  p.vel = { x: 0, y: 0, z: 400 };
  for (let i = 0; i < 4; i++) trkWorld.step({});
  assert.equal(eTk.hp, eTk.maxHp, 'Elefant 200mm front should bounce Sherman AP with 0 hull dmg');
  assert.ok(eTk.trackTimer > 14.5 && eTk.trackTimer <= 15, `ricocheting hit on track band should still break tracks for 15s (got ${eTk.trackTimer})`);

  // 7. KV-2 152mm HE against Elefant 200mm front deals >= 85 dmg (explode)
  const kvHe = evaluateArmorHit({
    attackerSpec: getTankSpec('kv2'),
    ammoType: 'he',
    target: elefantTarget,
    impactPos: { x: 0, y: 1.0, z: -3.4 },
    incomingDir: { x: 0, y: 0, z: 1 },
    distM: 150,
    hitFace: 'front',
    hitIsTurret: false,
  });
  assert.equal(kvHe.outcome, 'explode');
  assert.ok(kvHe.damage >= 85, `expected KV-2 152mm HE to deal >=85 dmg vs Elefant front, got ${kvHe.damage}`);

  // 8. AI commander hatch discipline: closes when halting to fire / under fire, re-opens safely out of combat
  const hWorld = new TankWorld({
    presetKey: 'standard',
    rules: { mapId: 'open_plains', gameMode: 'deathmatch' },
    customSlots: [
      { tankType: 'sherman', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'pz4h', controller: 'ai', aiSkill: 'normal' },
    ],
  });
  const aiTank = hWorld.getTank(1);
  const foeTank = hWorld.getTank(2);
  aiTank.team = 'blue'; foeTank.team = 'red';
  aiTank.pos.x = 0; aiTank.pos.z = 0; aiTank.pos.y = getTankTerrainHeight(0, 0, hWorld.map);
  aiTank.hatchOpen = true;
  aiTank.underFireTimer = 5.0;
  foeTank.pos.x = 400; foeTank.pos.z = 400; foeTank.pos.y = getTankTerrainHeight(400, 400, hWorld.map);
  hWorld.step({ 1: computeTankAiInput(aiTank, hWorld), 2: {} });
  assert.equal(aiTank.hatchOpen, false, 'AI should button up immediately when under fire');
  // Move out of combat & clear underFireTimer + cooldown -> AI pops back out
  aiTank.underFireTimer = 0;
  aiTank.aiState.hatchCooldown = 0;
  hWorld.step({ 1: computeTankAiInput(aiTank, hWorld), 2: {} });
  assert.equal(aiTank.hatchOpen, true, 'AI should reopen hatch once safe out of combat');
});

test('TANK AI does not freeze against orbiting, close no-LOS, reversed-turret, or ammo-depleted enemies', () => {
  // 1. Orbiting enemy at 15m (0.19 rad/s around Tiger I): AI pivots/breaks halt and fires >= 1 shot within 10s
  const w1 = new TankWorld({
    rules: { gameMode: 'tdm', mapId: 'eastern_front' },
    customSlots: [
      { id: 1, name: 'AI-1', team: 'blue', controller: 'ai', tankType: 'tiger1', aiSkill: 'normal' },
      { id: 2, name: 'ENEMY', team: 'red', controller: 'human', tankType: 't34_85' },
    ],
  });
  const a1 = w1.tanks[0];
  const e1 = w1.tanks[1];
  a1.pos.x = 0; a1.pos.z = 0; a1.hullYaw = 0; a1.turretYaw = -Math.PI / 2 + 0.25;
  a1.pos.y = getTankTerrainHeight(0, 0, w1.map);
  let shots1 = 0;
  let curStill1 = 0;
  let maxStill1 = 0;
  const dt = 1 / 60;
  for (let i = 0; i < 600; i++) {
    const ang = i * dt * 0.19;
    e1.pos.x = a1.pos.x + Math.cos(ang) * 15;
    e1.pos.z = a1.pos.z + Math.sin(ang) * 15;
    e1.pos.y = getTankTerrainHeight(e1.pos.x, e1.pos.z, w1.map);
    const inp = computeTankAiInput(a1, w1);
    if (inp.fireMain) shots1++;
    const prevX = a1.pos.x;
    const prevZ = a1.pos.z;
    const prevYaw = a1.hullYaw;
    w1.step({ [a1.id]: inp }, dt);
    const moved = Math.hypot(a1.pos.x - prevX, a1.pos.z - prevZ);
    const turned = Math.abs(a1.hullYaw - prevYaw);
    if (moved < 0.002 && turned < 0.0005) {
      curStill1++;
      if (curStill1 > maxStill1) maxStill1 = curStill1;
    } else {
      curStill1 = 0;
    }
  }
  assert.ok(shots1 >= 1, `expected AI to fire at least once at orbiting enemy, got ${shots1}`);
  assert.ok(maxStill1 * dt < 2.5, `expected max motionless streak < 2.5s, got ${(maxStill1 * dt).toFixed(2)}s`);

  // 2. Enemy 120m away with Tiger I turret initially facing 180° away: hull assists turret and fires within 10s
  const w2 = new TankWorld({
    rules: { gameMode: 'tdm', mapId: 'eastern_front' },
    customSlots: [
      { id: 1, name: 'AI-1', team: 'blue', controller: 'ai', tankType: 'tiger1', aiSkill: 'normal' },
      { id: 2, name: 'ENEMY', team: 'red', controller: 'human', tankType: 't34_85' },
    ],
  });
  const a2 = w2.tanks[0];
  const e2 = w2.tanks[1];
  a2.pos.x = 0; a2.pos.z = 0; a2.hullYaw = 0; a2.turretYaw = Math.PI;
  a2.pos.y = getTankTerrainHeight(0, 0, w2.map);
  e2.pos.x = 0; e2.pos.z = -120;
  e2.pos.y = getTankTerrainHeight(0, -120, w2.map);
  let shots2 = 0;
  for (let i = 0; i < 600; i++) {
    const inp = computeTankAiInput(a2, w2);
    if (inp.fireMain) shots2++;
    w2.step({ [a2.id]: inp }, dt);
  }
  assert.ok(shots2 >= 1, `expected AI with reversed turret to assist turn and fire within 10s, got ${shots2}`);

  // 3. Enemy 10m away behind smoke (no LOS) with AI within 14m of goal: does not idle at (0, 0)
  const w3 = new TankWorld({
    rules: { gameMode: 'tdm', mapId: 'eastern_front' },
    customSlots: [
      { id: 1, name: 'AI-1', team: 'blue', controller: 'ai', tankType: 'tiger1', aiSkill: 'normal' },
      { id: 2, name: 'ENEMY', team: 'red', controller: 'human', tankType: 't34_85' },
    ],
  });
  const a3 = w3.tanks[0];
  const e3 = w3.tanks[1];
  a3.pos.x = 0; a3.pos.z = 0; a3.hullYaw = 0; a3.turretYaw = 0;
  a3.pos.y = getTankTerrainHeight(0, 0, w3.map);
  e3.pos.x = 10; e3.pos.z = 0;
  e3.pos.y = getTankTerrainHeight(10, 0, w3.map);
  w3.smokeClouds.push({ x: 5, y: a3.pos.y + 2.5, z: 0, radius: 6, life: 10, maxLife: 10, ownerId: 2 });
  const inp3 = computeTankAiInput(a3, w3);
  assert.ok(
    Math.abs(inp3.steer || 0) > 0.05 || Math.abs(inp3.throttle || 0) > 0.05,
    `expected non-zero steer/throttle against close no-LOS enemy, got steer=${inp3.steer}, throttle=${inp3.throttle}`
  );

  // 4. Tiger I with ammoAp = 0, ammoHe = 5, ammoType = 'ap' facing enemy: switches to HE and fires
  const w4 = new TankWorld({
    rules: { gameMode: 'tdm', mapId: 'eastern_front' },
    customSlots: [
      { id: 1, name: 'AI-1', team: 'blue', controller: 'ai', tankType: 'tiger1', aiSkill: 'normal' },
      { id: 2, name: 'ENEMY', team: 'red', controller: 'human', tankType: 't34_85' },
    ],
  });
  const a4 = w4.tanks[0];
  const e4 = w4.tanks[1];
  a4.pos.x = 0; a4.pos.z = 0; a4.hullYaw = 0; a4.turretYaw = 0;
  a4.pos.y = getTankTerrainHeight(0, 0, w4.map);
  e4.pos.x = 0; e4.pos.z = -50;
  e4.pos.y = getTankTerrainHeight(0, -50, w4.map);
  a4.ammoAp = 0;
  a4.ammoHe = 5;
  a4.ammoType = 'ap';
  let shots4 = 0;
  for (let i = 0; i < 300; i++) {
    const inp = computeTankAiInput(a4, w4);
    if (inp.fireMain) shots4++;
    w4.step({ [a4.id]: inp }, dt);
  }
  assert.equal(a4.ammoType, 'he', 'expected AI to switch from depleted AP to HE');
  assert.ok(shots4 >= 1, `expected AI to fire HE after switching from depleted AP, got ${shots4}`);
});

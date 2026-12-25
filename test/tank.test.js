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
  CAP_ZONES,
  REPAIR_BASES,
  getTankTerrainHeight,
  hasTankLineOfSight,
  resolveTankBuildingCollision,
} from '../games/tank/tankTerrain.js';
import { TANK_TYPE_LIST, getTankSpec } from '../games/tank/tankTypes.js';
import { TRACK_REPAIR_SEC, TankWorld, evaluateArmorHit, raycastTankHit } from '../games/tank/TankWorld.js';
import { computeTankDriveInput, resolveGearStepAction, stepPadLtPress } from '../games/tank/tankDriveControl.js';

test('TANK defines all 6 WW2 tanks including Chi-Ha Kai', () => {
  assert.equal(TANK_TYPE_LIST.length, 6);
  const ids = TANK_TYPE_LIST.map((t) => t.id);
  for (const id of ['sherman', 't34_85', 'pz4h', 'tiger1', 'churchill', 'chiha_kai']) {
    assert.ok(ids.includes(id), `missing tank ${id}`);
  }
  const chiha = getTankSpec('chiha_kai');
  assert.match(chiha.name, /チハ改/);
  assert.equal(chiha.gunDepDeg, -15);
  assert.ok(getTankSpec('churchill').armor.front > getTankSpec('tiger1').armor.front);

  // Per-nation optical sight magnifications
  assert.deepEqual(getTankSpec('pz4h').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('tiger1').scopeMags, [2.5, 5.0]);
  assert.deepEqual(getTankSpec('sherman').scopeMags, [1.5, 3.0]);
  assert.deepEqual(getTankSpec('churchill').scopeMags, [1.5, 3.0]);
  assert.deepEqual(getTankSpec('t34_85').scopeMags, [2.0, 4.0]);
  assert.deepEqual(getTankSpec('chiha_kai').scopeMags, [4.0]);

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

test('TANK track breaks auto-repair in 10s while turret/engine/commander persist until base repair', () => {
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

  // Simulate 11 seconds with throttle input
  for (let i = 0; i < 60 * 11; i++) {
    world.step({ 1: { throttle: 1, steer: 0.5 } });
  }
  assert.equal(t.trackTimer, 0, 'tracks should auto-repair after 10s');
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

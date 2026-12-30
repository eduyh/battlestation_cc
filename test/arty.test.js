import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ARTY_BATTERY_RESPAWN_SEC,
  ARTY_CELL_SIZE,
  ARTY_CHARGES,
  ARTY_DEPLOY_TRANSITION_SEC,
  ARTY_DIRECT_MAX_RANGE,
  ARTY_MAX_GUN_RANGE,
  ARTY_MOVE_DURATION,
  ARTY_POWER_LEVELS,
  ARTY_REVEAL_DURATION,
  ARTY_SIM_DT,
  ARTY_UNIT_RESPAWN_SEC,
  ARTY_WIND_DRIFT_COEFF,
  ArtyWorld,
  computeArtyAiInput,
  computeSpotterCorrection,
  generateRandomWind,
  getArtyTerrainHeight,
  getBatteryMuzzlePos,
  gridToWorld,
  isLineBlockedBySmoke,
  isVisibleToTeam,
  sampleBallisticArc,
  solveBallisticAngle,
  solveWindlessAimPoint,
  worldToGrid,
} from '../games/arty/ArtyWorld.js';
import { createGameServer } from '../server/index.js';

test('ARTY 10km grid round-trips cleanly across A1..J10 (1000m cells)', () => {
  assert.equal(ARTY_CELL_SIZE, 1000);
  const a1 = gridToWorld(0, 0);
  assert.equal(a1.label, 'A1');
  assert.equal(a1.x, -4500);
  assert.equal(a1.z, -4500);
  assert.equal(worldToGrid(a1.x, a1.z).label, 'A1');

  const j10 = gridToWorld(9, 9);
  assert.equal(j10.label, 'J10');
  assert.equal(j10.x, 4500);
  assert.equal(j10.z, 4500);
  assert.equal(worldToGrid(j10.x, j10.z).label, 'J10');

  const c9 = gridToWorld(2, 8);
  assert.equal(c9.label, 'C9');
  assert.equal(worldToGrid(c9.x + 250, c9.z - 250).label, 'C9');
});

test('ARTY enforces 5km max gun range and spawns 3vs3 batteries with random wind', () => {
  const rndWind = generateRandomWind();
  assert.ok(Number.isFinite(rndWind.vx) && Number.isFinite(rndWind.vz));
  assert.ok(rndWind.speed >= 3.0 && rndWind.speed <= 8.5);

  const world = new ArtyWorld();
  assert.equal(world.batteries.length, 6);
  assert.equal(world.batteries.filter((b) => b.team === 'blue').length, 3);
  assert.equal(world.batteries.filter((b) => b.team === 'red').length, 3);

  const b1 = world.getBattery('blue_1');
  const enemyHq = world.units.find((u) => u.team === 'red' && u.kind === 'hq');
  const farAim = solveWindlessAimPoint(b1, enemyHq.x, enemyHq.z, 'he');
  assert.equal(farAim.valid, false);
  assert.equal(farAim.outOfRange, true, 'enemy HQ (~8km away) must be out of 5km starting range');

  const nearPt = { x: b1.x, z: b1.z - (ARTY_MAX_GUN_RANGE - 600) };
  const okAim = solveWindlessAimPoint(b1, nearPt.x, nearPt.z, 'he');
  assert.equal(okAim.valid, true);
  assert.equal(okAim.outOfRange, false);

  const directPt = { x: b1.x, z: b1.z - (ARTY_DIRECT_MAX_RANGE - 800) };
  const apDirect = solveWindlessAimPoint(b1, directPt.x, directPt.z, 'ap');
  assert.equal(apDirect.valid, true);
  assert.equal(apDirect.directMode, true, 'AP < 2.6km must switch to flat direct speed');
});

test('ARTY wind drift matches analytical parabola within 3.5m across 10km scale', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  const bat = world.getBattery('blue_1');
  const muzzle = getBatteryMuzzlePos(bat);
  const target = { x: bat.x, z: bat.z - 4000, y: getArtyTerrainHeight(bat.x, bat.z - 4000) };
  const speed = ARTY_CHARGES[2];
  const sol = solveBallisticAngle(muzzle, target, speed, false);
  assert.equal(sol.valid, true);

  const arcNoWind = sampleBallisticArc(muzzle, sol.azimuthDeg, sol.elevationDeg, speed, null);
  const arcWind = sampleBallisticArc(muzzle, sol.azimuthDeg, sol.elevationDeg, speed, world.wind);
  const driftX = arcWind.impact.x - arcNoWind.impact.x;
  const est = 0.5 * world.wind.vx * ARTY_WIND_DRIFT_COEFF * sol.flightTime * sol.flightTime;
  assert.ok(driftX > 80 && Math.abs(driftX - est) < 35, `expected strong wind drift (${driftX.toFixed(1)}m vs est ${est.toFixed(1)}m)`);

  bat.azimuthDeg = sol.azimuthDeg;
  bat.elevationDeg = sol.elevationDeg;
  bat.charge = 3;
  bat.ammoId = 'he';
  world.fireBattery('blue_1', 2);
  for (let i = 0; i < 1600 && !bat.lastImpact; i++) world.step({}, ARTY_SIM_DT);
  assert.ok(bat.lastImpact);
  const err = Math.hypot(bat.lastImpact.x - arcWind.impact.x, bat.lastImpact.z - arcWind.impact.z);
  assert.ok(err < 3.5, `Verlet wind shell must match analytical arc (err=${err.toFixed(2)}m)`);

  const corr = computeSpotterCorrection(bat, bat.lastImpact, target, 1.0, 'he', 3);
  assert.ok(corr && corr.summaryText.length > 0);
});

test('ARTY 4 shell types: airburst mid-air vs infantry, ap vs bunker, smoke blocks LOS', () => {
  const shootZeroWind = (kind, ammoId) => {
    const world = new ArtyWorld({ windIdx: 0 });
    world.wind = { id: 'calm', label: '無風', vx: 0, vz: 0 };
    const bat = world.getBattery('blue_1');
    const tgt = world.units.find((u) => u.team === 'red' && u.kind === kind);
    tgt.speed = 0; tgt.range = 0;
    tgt.x = bat.x;
    tgt.z = bat.z - 2200;
    tgt.y = getArtyTerrainHeight(tgt.x, tgt.z);
    // Keep other enemy units far away so they don't interfere
    for (const u of world.units) {
      if (u.id !== tgt.id && u.team === 'red') { u.x = 4500; u.z = -4500; }
      if (u.team === 'blue') { u.x = -4500; u.z = 4500; }
    }
    const aim = solveWindlessAimPoint(bat, tgt.x, tgt.z, ammoId);
    assert.equal(aim.valid, true, `expected valid shot for ${ammoId} vs ${kind}`);
    bat.ammoId = ammoId;
    bat.charge = aim.charge;
    bat.directMode = Boolean(aim.directMode);
    bat.azimuthDeg = aim.azimuthDeg;
    bat.elevationDeg = aim.elevationDeg;
    const startHp = tgt.hp;
    let impactEvent = null;
    world.fireBattery('blue_1', 2, aim.directMode ? aim.speed : null);
    for (let i = 0; i < 1200 && !bat.lastImpact; i++) {
      world.step({}, ARTY_SIM_DT);
      const ev = world.consumeEvents().find((e) => e.type === 'impact');
      if (ev) impactEvent = ev;
    }
    return { dmg: startHp - tgt.hp, impactEvent, world };
  };

  const abInf = shootZeroWind('infantry', 'airburst');
  const apInf = shootZeroWind('infantry', 'ap');
  assert.equal(abInf.impactEvent?.airburst, true, 'airburst must detonate mid-air');
  assert.ok(abInf.dmg > apInf.dmg * 2, `airburst (${abInf.dmg}) must outperform ap (${apInf.dmg}) vs infantry`);

  const apBunk = shootZeroWind('bunker', 'ap');
  const heBunk = shootZeroWind('bunker', 'he');
  assert.ok(apBunk.dmg > heBunk.dmg * 1.5, `AP (${apBunk.dmg}) must outperform HE (${heBunk.dmg}) vs bunker`);

  const smk = shootZeroWind('bunker', 'smoke');
  assert.equal(smk.dmg, 0, 'smoke must deal zero damage');
  assert.equal(smk.world.smokeClouds.length, 1, 'smoke must spawn a smoke cloud');
  const sc = smk.world.smokeClouds[0];
  assert.equal(isLineBlockedBySmoke(smk.world.smokeClouds, sc.x - 500, sc.z, sc.x + 500, sc.z), true);
  assert.equal(isLineBlockedBySmoke(smk.world.smokeClouds, sc.x - 500, sc.z + 900, sc.x + 500, sc.z + 900), false);
});

test('ARTY 3 firepower levels scale damage, reload, spotting smoke, and exposure', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  const bat = world.getBattery('blue_1');
  bat.ammoId = 'he';

  world.fireBattery('blue_1', 1);
  assert.equal(bat.exposure, ARTY_POWER_LEVELS[1].exposure);
  const r1 = bat.reloadMax;
  for (let i = 0; i < 1200 && !bat.lastImpact; i++) world.step({}, ARTY_SIM_DT);
  assert.ok(world.spotSmokes.length >= 1, 'power 1 must drop spotting smoke');

  bat.reloadTimer = 0;
  bat.exposure = 0;
  world.fireBattery('blue_1', 3);
  assert.equal(bat.exposure, ARTY_POWER_LEVELS[3].exposure);
  assert.ok(bat.reloadMax > r1 * 2.0, 'power 3 must have substantially longer reload than power 1');
});

test('ARTY orderScout and Fog of War visibility respond cleanly', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  const scout = world.units.find((u) => u.team === 'blue' && u.kind === 'scout');
  const redHq = world.units.find((u) => u.team === 'red' && u.kind === 'hq');
  assert.equal(isVisibleToTeam(world, 'blue', redHq.x, redHq.z), false, 'enemy HQ should start hidden in fog');

  const ordered = world.orderScout('blue', redHq.x, redHq.z);
  assert.ok(ordered && ordered.orderTarget);
  const startDist = Math.hypot(scout.x - redHq.x, scout.z - redHq.z);
  for (let i = 0; i < 1200; i++) world.step({}, ARTY_SIM_DT);
  const afterDist = Math.hypot(ordered.x - redHq.x, ordered.z - redHq.z);
  assert.ok(afterDist < startDist - 500, `ordered scout must advance toward destination (delta=${(startDist - afterDist).toFixed(1)}m)`);
});

test('ARTY 60s 3vs3 AI skirmish runs stably with both sides firing and advancing', () => {
  const world = new ArtyWorld();
  let sawTracer = false;
  for (let i = 0; i < 3600 && !world.ended; i++) {
    const inputs = {};
    for (const b of world.batteries) inputs[b.id] = computeArtyAiInput(b.id, world, ARTY_SIM_DT);
    world.step(inputs, ARTY_SIM_DT);
    if (world.fireTracers.length > 0) sawTracer = true;
  }
  const blueShots = world.batteries.filter((b) => b.team === 'blue').reduce((a, b) => a + b.shots, 0);
  const redShots = world.batteries.filter((b) => b.team === 'red').reduce((a, b) => a + b.shots, 0);
  const blueMoved = world.batteries.some((b) => b.team === 'blue' && (b.row < 8 || b.moveTimer > 0));
  const redMoved = world.batteries.some((b) => b.team === 'red' && (b.row > 1 || b.moveTimer > 0));
  assert.ok(blueShots >= 2 && redShots >= 2, `both sides must fire (blue=${blueShots}, red=${redShots})`);
  assert.ok(blueMoved || redMoved, 'at least one battery should advance/reposition during 60s skirmish');
  assert.ok(sawTracer, 'ground units should engage and emit tracers');
  for (const u of world.units) assert.ok(Number.isFinite(u.x) && Number.isFinite(u.y) && Number.isFinite(u.z));
  for (const b of world.batteries) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z));

  // Verify move duration constant is sane
  assert.ok(ARTY_MOVE_DURATION >= 4 && ARTY_MOVE_DURATION <= 12);
});

test('ARTY infantry vs infantry forms pinning stalemate and emits supportRequests', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  const blueInf = world.units.find((u) => u.team === 'blue' && u.kind === 'infantry');
  const redInf = world.units.find((u) => u.team === 'red' && u.kind === 'infantry');
  // Isolate the two infantry squads facing each other at 400m
  for (const u of world.units) {
    if (u.id !== blueInf.id && u.id !== redInf.id) {
      u.x = 4500; u.z = u.team === 'blue' ? 4500 : -4500; u.speed = 0; u.range = 0;
    }
  }
  blueInf.x = 0; blueInf.z = 200; blueInf.speed = 0; blueInf.fireTimer = 0;
  redInf.x = 0; redInf.z = -200; redInf.speed = 0; redInf.fireTimer = 0;
  const startBlueHp = blueInf.hp;
  const startRedHp = redInf.hp;

  for (let i = 0; i < 1800; i++) world.step({}, ARTY_SIM_DT); // 30s firefight
  assert.equal(blueInf.alive, true, 'blue infantry must survive 30s vs infantry');
  assert.equal(redInf.alive, true, 'red infantry must survive 30s vs infantry');
  assert.ok(startBlueHp - blueInf.hp < 8, `infantry vs infantry damage must be minimal (lost ${startBlueHp - blueInf.hp})`);
  assert.ok(startRedHp - redInf.hp < 8, `infantry vs infantry damage must be minimal (lost ${startRedHp - redInf.hp})`);
  assert.ok(world.supportRequests.some((r) => r.team === 'blue'), 'engaged blue infantry must generate support request');
  assert.ok(world.supportRequests.some((r) => r.team === 'red'), 'engaged red infantry must generate support request');
});

test('ARTY exposure reveal triggers on 1 strong / 2 medium / 3 weak shots and clears after 450m tow', () => {
  const testRule = (powerLevel, expectedShotToReveal) => {
    const world = new ArtyWorld({ windIdx: 0 });
    const b1 = world.getBattery('blue_1');
    for (let shot = 1; shot <= expectedShotToReveal; shot++) {
      b1.reloadTimer = 0;
      world.fireBattery('blue_1', powerLevel);
      if (shot < expectedShotToReveal) {
        assert.equal(b1.revealTimer, 0, `power ${powerLevel} shot ${shot} must not reveal yet (exp=${b1.exposure})`);
      } else {
        assert.ok(b1.revealTimer >= ARTY_REVEAL_DURATION - 0.1, `power ${powerLevel} shot ${shot} must reveal battery`);
      }
    }
    return { world, b1 };
  };

  testRule(3, 1); // Strong = 1 shot
  testRule(2, 2); // Medium = 2 shots
  const { world, b1 } = testRule(1, 3); // Weak = 3 shots

  // Verify towing >= 450m clears revealTimer & exposure
  world.toggleBatteryDeploy('blue_1');
  for (let i = 0; i < Math.ceil((ARTY_DEPLOY_TRANSITION_SEC + 0.2) / ARTY_SIM_DT); i++) world.step({}, ARTY_SIM_DT);
  for (let i = 0; i < Math.ceil(5.0 / ARTY_SIM_DT); i++) {
    world.step({ blue_1: { driveX: 1, driveZ: 0 } }, ARTY_SIM_DT); // 115m/s * 5s = 575m
  }
  assert.equal(b1.exposure, 0, 'moving >= 450m must clear exposure');
  assert.equal(b1.revealTimer, 0, 'moving >= 450m must clear revealTimer');
});

test('ARTY Tow/Deploy toggle and WASD continuous driving enforce team row bounds', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  const b1 = world.getBattery('blue_1');
  assert.equal(b1.stowed, false);
  assert.equal(world.toggleBatteryDeploy('blue_1'), true);
  assert.equal(b1.stowed, true);
  assert.equal(world.fireBattery('blue_1', 2), null, 'cannot fire while stowed');

  // Wait for 3s hitch transition
  for (let i = 0; i < Math.ceil((ARTY_DEPLOY_TRANSITION_SEC + 0.1) / ARTY_SIM_DT); i++) world.step({}, ARTY_SIM_DT);
  const startZ = b1.z;
  for (let i = 0; i < 600; i++) {
    world.step({ blue_1: { driveX: 0, driveZ: -1 } }, ARTY_SIM_DT); // 10s north = 1150m
  }
  assert.ok(b1.z < startZ - 900, `stowed battery must drive smoothly north (${startZ.toFixed(0)} -> ${b1.z.toFixed(0)})`);

  // Push hard north to verify blue row boundary clamp (row >= 2 -> z >= -2880)
  for (let i = 0; i < 4000; i++) {
    world.step({ blue_1: { driveX: 0, driveZ: -1 } }, ARTY_SIM_DT);
  }
  assert.ok(b1.row >= 2 && b1.z >= -3000, `blue battery must not cross allowed frontline row 3 (row=${b1.row}, z=${b1.z.toFixed(0)})`);

  // Deploy again and wait transition
  assert.equal(world.toggleBatteryDeploy('blue_1'), true);
  assert.equal(b1.stowed, false);
  assert.equal(world.fireBattery('blue_1', 2), null, 'cannot fire during deploy transition');
  for (let i = 0; i < Math.ceil((ARTY_DEPLOY_TRANSITION_SEC + 0.1) / ARTY_SIM_DT); i++) world.step({}, ARTY_SIM_DT);
  assert.ok(world.fireBattery('blue_1', 2), 'must fire cleanly after deploy finishes');
});

test('ARTY destroyed battery respawns from alive friendly HQ after ARTY_BATTERY_RESPAWN_SEC', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  world.wind = { id: 'calm', label: '無風', vx: 0, vz: 0 };
  const b1 = world.getBattery('blue_1');
  const r1 = world.getBattery('red_1');

  // Move blue_1 forward to row 5 (col 2, row 4) and leave it at 1 HP
  const fwdPos = gridToWorld(2, 4);
  b1.col = 2; b1.row = 4; b1.targetCol = 2; b1.targetRow = 4;
  b1.x = fwdPos.x; b1.z = fwdPos.z; b1.y = fwdPos.y; b1.grid = fwdPos.label;
  b1.hp = 1;

  // Aim red_1 directly at b1 (~3km south)
  const aim = solveWindlessAimPoint(r1, b1.x, b1.z, 'he');
  assert.equal(aim.valid, true);
  r1.ammoId = 'he';
  r1.charge = aim.charge;
  r1.azimuthDeg = aim.azimuthDeg;
  r1.elevationDeg = aim.elevationDeg;
  world.fireBattery('red_1', 3);

  let destroyedEv = null;
  for (let i = 0; i < 1200 && b1.alive; i++) {
    world.step({}, ARTY_SIM_DT);
    const ev = world.consumeEvents().find((e) => e.type === 'batteryDestroyed' && e.victimId === 'blue_1');
    if (ev) destroyedEv = ev;
  }
  assert.equal(b1.alive, false, 'blue_1 must be destroyed when HP drops to 0');
  assert.ok(destroyedEv, 'batteryDestroyed event must be emitted');
  assert.equal(world.fireBattery('blue_1', 2), null, 'destroyed battery cannot fire');
  assert.equal(world.moveBattery('blue_1', 0, -1), false, 'destroyed battery cannot move');

  // Advance past respawn delay
  let respawnEv = null;
  for (let i = 0; i < Math.ceil((ARTY_BATTERY_RESPAWN_SEC + 0.6) / ARTY_SIM_DT); i++) {
    world.step({}, ARTY_SIM_DT);
    const ev = world.consumeEvents().find((e) => e.type === 'batteryRespawned' && e.batteryId === 'blue_1');
    if (ev) respawnEv = ev;
  }
  assert.equal(b1.alive, true, 'blue_1 must respawn after respawn delay');
  assert.equal(b1.hp, b1.maxHp, 'respawned battery must have full HP');
  assert.ok(b1.row >= 8, `respawned battery must spawn beside blue HQ in row 9/10 (got row ${b1.row})`);
  assert.ok(respawnEv, 'batteryRespawned event must be emitted');
});

test('ARTY destroyed ground units reinforce in 10-20s from forward bunker (途中陣地) or HQ', () => {
  const world = new ArtyWorld({ windIdx: 0 });
  world.wind = { id: 'calm', label: '無風', vx: 0, vz: 0 };
  const b1 = world.getBattery('blue_1');
  const r1 = world.getBattery('red_1');

  // Keep other units inactive for clean test
  for (const u of world.units) {
    u.speed = 0; u.range = 0;
  }
  const blueInf = world.units.find((u) => u.team === 'blue' && u.kind === 'infantry');
  const blueScout = world.units.find((u) => u.team === 'blue' && u.kind === 'scout');
  const blueTank = world.units.find((u) => u.team === 'blue' && u.kind === 'tank');
  const blueBunkers = world.units.filter((u) => u.team === 'blue' && u.kind === 'bunker');
  const blueHqs = world.units.filter((u) => u.team === 'blue' && u.kind === 'hq');

  // Place blueInf and blueScout near red_1 range and kill them via shell blast
  const killByShell = (tgt, ammoId = 'he') => {
    tgt.hp = 1;
    tgt.x = r1.x;
    tgt.z = r1.z + 2000;
    tgt.y = getArtyTerrainHeight(tgt.x, tgt.z);
    const aim = solveWindlessAimPoint(r1, tgt.x, tgt.z, ammoId);
    assert.equal(aim.valid, true);
    r1.ammoId = ammoId; r1.charge = aim.charge; r1.directMode = Boolean(aim.directMode);
    r1.azimuthDeg = aim.azimuthDeg; r1.elevationDeg = aim.elevationDeg; r1.reloadTimer = 0;
    world.fireBattery('red_1', 3, aim.directMode ? aim.speed : null);
    for (let i = 0; i < 1200 && tgt.alive; i++) world.step({}, ARTY_SIM_DT);
    assert.equal(tgt.alive, false, `${tgt.kind} should die from shell`);
  };

  // Kill infantry & scout while bunkers are alive -> must reinforce from bunker
  killByShell(blueInf, 'he');
  killByShell(blueScout, 'he');

  let infEv = null;
  let scoutEv = null;
  for (let i = 0; i < Math.ceil((ARTY_UNIT_RESPAWN_SEC.scout + 1.0) / ARTY_SIM_DT); i++) {
    world.step({}, ARTY_SIM_DT);
    for (const ev of world.consumeEvents()) {
      if (ev.type === 'unitReinforced' && ev.team === 'blue' && ev.kind === 'infantry') infEv = ev;
      if (ev.type === 'unitReinforced' && ev.team === 'blue' && ev.kind === 'scout') scoutEv = ev;
    }
  }
  assert.ok(infEv && infEv.fromKind === 'bunker', `infantry must reinforce from forward bunker (got ${infEv?.fromKind})`);
  assert.ok(scoutEv && scoutEv.fromKind === 'bunker', `scout must reinforce from forward bunker (got ${scoutEv?.fromKind})`);
  assert.ok(blueBunkers.every((b) => b.alive));

  // Now destroy both blue bunkers, then kill a tank (18s) and an infantry (12s) -> both must reinforce from HQ
  for (const bk of blueBunkers) bk.alive = false;
  const freshInf = world.units.find((u) => u.alive && u.team === 'blue' && u.kind === 'infantry');
  killByShell(freshInf, 'he');
  killByShell(blueTank, 'ap');

  let infHqEv = null;
  let tankHqEv = null;
  for (let i = 0; i < Math.ceil((ARTY_UNIT_RESPAWN_SEC.tank + 1.0) / ARTY_SIM_DT); i++) {
    world.step({}, ARTY_SIM_DT);
    for (const ev of world.consumeEvents()) {
      if (ev.type === 'unitReinforced' && ev.team === 'blue' && ev.kind === 'infantry') infHqEv = ev;
      if (ev.type === 'unitReinforced' && ev.team === 'blue' && ev.kind === 'tank') tankHqEv = ev;
    }
  }
  assert.ok(infHqEv && infHqEv.fromKind === 'hq', `infantry must fall back to HQ when bunkers are gone (got ${infHqEv?.fromKind})`);
  assert.ok(tankHqEv && tankHqEv.fromKind === 'hq', `tank must reinforce from HQ (got ${tankHqEv?.fromKind})`);
  assert.ok(blueHqs.every((h) => h.alive));
  assert.ok(b1.alive);
});

test('ARTY frontend imports, exports, AI-watch UI, and server HTTP 200', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const rel of [
    'public/js/arty/artyRenderer.js',
    'public/js/arty/artyHud.js',
    'public/js/arty/artyMapModal.js',
    'public/js/arty/artyMain.js',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(src.includes('../../games/arty/ArtyWorld.js'), `${rel} must import ../../games/arty/ArtyWorld.js`);
    assert.ok(!src.includes('../../../games/'), `${rel} must never use ../../../games/`);
  }
  const rendSrc = fs.readFileSync(path.join(rootDir, 'public/js/arty/artyRenderer.js'), 'utf8');
  assert.ok(rendSrc.includes('export class ArtyRenderer'));
  assert.ok(rendSrc.includes('../tank/tankMesh.js'), 'artyRenderer must reuse TANK mesh');
  assert.ok(rendSrc.includes('../army/armyMesh.js'), 'artyRenderer must reuse ARMY mesh');

  const artyHtml = fs.readFileSync(path.join(rootDir, 'public/arty.html'), 'utf8');
  for (const id of ['btn-aiwatch', 'btn-speed', 'btn-fog', 'btn-arty-fire', 'btn-map-mode-scout', 'btn-deploy']) {
    assert.ok(artyHtml.includes(`id="${id}"`), `arty.html must include #${id}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-arty-'));
  const gs = await createGameServer({
    port: 0, enableSdl: false, enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'), lanAdvertise: false,
  });
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/arty.html', '/games/arty/ArtyWorld.js', '/js/tank/tankMesh.js', '/js/army/armyMesh.js']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
    }
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

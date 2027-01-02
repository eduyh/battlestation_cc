import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import WebSocket from 'ws';
import { loadConfig, sanitizeConfig, saveConfig } from '../server/config.js';
import { LocalSimTransport } from '../docs/js/localSimTransport.js';
import { createGameServer } from '../server/index.js';
import { InputManager } from '../server/input/InputManager.js';
import { computeAiInput, selectBestTarget, selectWingmanLeader } from '../server/sim/AiPilot.js';
import { SIM_DT } from '../server/sim/constants.js';
import { Quat } from '../server/sim/math.js';
import { WorldState } from '../server/sim/WorldState.js';
import { AIRCRAFT_TYPES, getAircraftDropdownLabel } from '../shared/aircraftTypes.js';
import {
  SEAPLANE_ZONES,
  getNearestRunway,
  getRunwayIslands,
  getRunwaySpawnAt,
  getRunwaySurfaceAt,
  getSeaplaneSpawnAt,
  getSeaplaneZoneAt,
  getTerrainHeight,
} from '../shared/terrainMath.js';

function runTicks(world, ticks, inputsFn) {
  for (let i = 0; i < ticks; i++) {
    world.step(SIM_DT, inputsFn ? inputsFn(i) : {});
  }
}

test('rotation conventions match Three.js right-handed axes (+X right, +Y up, -Z forward)', () => {
  const world = new WorldState();
  const ac = world.getAircraft(1);

  // Pitch UP input (+1) should lift nose (+Y component of forward vector becomes > 0)
  runTicks(world, 25, () => ({ 1: { pitch: 1 }, 2: {} }));
  const fwdAfterPitch = Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat);
  assert.ok(fwdAfterPitch.y > 0.1, `Expected nose UP (fwd.y > 0.1), got ${fwdAfterPitch.y}`);

  // Roll RIGHT input (+1) should drop right wing (+X axis y component becomes < 0)
  const worldRoll = new WorldState();
  const acRoll = worldRoll.getAircraft(1);
  runTicks(worldRoll, 25, () => ({ 1: { roll: 1 }, 2: {} }));
  const rightAfterRoll = Quat.rotateVec({ x: 1, y: 0, z: 0 }, acRoll.quat);
  assert.ok(rightAfterRoll.y < -0.1, `Expected right wing DOWN (right.y < -0.1), got ${rightAfterRoll.y}`);

  // Yaw RIGHT input (+1) should turn nose right (+X component of forward vector becomes > 0)
  const worldYaw = new WorldState();
  const acYaw = worldYaw.getAircraft(1);
  runTicks(worldYaw, 30, () => ({ 1: { yaw: 1 }, 2: {} }));
  const fwdAfterYaw = Quat.rotateVec({ x: 0, y: 0, z: -1 }, acYaw.quat);
  assert.ok(fwdAfterYaw.x > 0.08, `Expected nose RIGHT (fwd.x > 0.08), got ${fwdAfterYaw.x}`);
});

test('cruise flight remains stable without numerical divergence', () => {
  const world = new WorldState();
  const ac = world.getAircraft(1);
  const startAlt = ac.pos.y;

  runTicks(world, 60 * 6, () => ({ 1: {}, 2: {} }));

  assert.ok(ac.alive, 'aircraft should remain airborne during 6s cruise');
  assert.ok(Number.isFinite(ac.airspeed) && ac.airspeed > 70 && ac.airspeed < 180, `unexpected cruise speed: ${ac.airspeed}`);
  assert.ok(Math.abs(ac.pos.y - startAlt) < 260, `unexpected altitude swing: ${ac.pos.y} vs ${startAlt}`);
  assert.ok(ac.stallFactor === 0, 'cruise should not stall');
});

test('sustained pitch-up induces aerodynamic stall and buffet', () => {
  const world = new WorldState();
  const ac = world.getAircraft(1);
  let maxStall = 0;
  let maxBuffet = 0;

  // Throttle down slightly and pull hard to bleed energy into a stall
  ac.throttle = 0.25;
  ac.vel = { x: 0, y: 0, z: -65 };
  for (let i = 0; i < 60 * 4; i++) {
    world.step(SIM_DT, { 1: { pitch: 1 }, 2: {} });
    if (ac.stallFactor > maxStall) maxStall = ac.stallFactor;
    if (ac.buffet > maxBuffet) maxBuffet = ac.buffet;
  }

  assert.ok(maxStall > 0.2, `Expected stallFactor > 0.2, got ${maxStall}`);
  assert.ok(maxBuffet > 0.5, `Expected buffet > 0.5, got ${maxBuffet}`);
});

test('hard banked turn produces high G-load and bleeds airspeed via induced drag', () => {
  const world = new WorldState();
  const ac = world.getAircraft(1);
  ac.vel = { x: 0, y: 0, z: -135 };
  ac.throttle = 0.5;
  const initialSpeed = 135;
  let maxG = 0;

  // Bank ~75 deg right first
  runTicks(world, 30, () => ({ 1: { roll: 1 }, 2: {} }));
  // Pull hard through the turn
  for (let i = 0; i < 110; i++) {
    world.step(SIM_DT, { 1: { pitch: 1 }, 2: {} });
    if (ac.gLoad > maxG) maxG = ac.gLoad;
  }

  assert.ok(maxG > 2.2, `Expected max G > 2.2 in hard turn, got ${maxG}`);
  assert.ok(ac.airspeed < initialSpeed - 5, `Expected speed bleed in turn: ${ac.airspeed} vs ${initialSpeed}`);
});

test('machine gun spawns projectiles with gravity, hits enemy, destroys & respawns', () => {
  const world = new WorldState();
  const p1 = world.getAircraft(1);
  const p2 = world.getAircraft(2);

  // Align P1 directly behind P2 at 180m for deterministic hit test
  p1.pos = { x: 0, y: 900, z: 0 };
  p1.vel = { x: 0, y: 0, z: -110 };
  p1.quat = Quat.identity();

  p2.pos = { x: 0, y: 900, z: -180 };
  p2.vel = { x: 0, y: 0, z: -110 };
  p2.quat = Quat.identity();

  // Check bullets spawn and ammo decreases
  const startAmmo = p1.weapons[0].ammo;
  world.step(SIM_DT, { 1: { firePrimary: true }, 2: {} });
  assert.ok(world.projectiles.length >= 2, 'expected wing guns to spawn at least 2 projectiles');
  assert.ok(p1.weapons[0].ammo < startAmmo, 'expected ammo to decrease');

  const bullet = world.projectiles[0];
  const vy0 = bullet.vel.y;
  world.step(SIM_DT, { 1: {}, 2: {} });
  assert.ok(bullet.vel.y < vy0, 'expected gravity to pull bullet downward');

  // Hold fire until P2 is shot down (keep positions aligned cleanly)
  let sawHit = false;
  let sawKill = false;
  for (let i = 0; i < 60 * 3; i++) {
    p1.pos = { x: 0, y: 900, z: 0 };
    p1.vel = { x: 0, y: 0, z: -110 };
    p1.quat = Quat.identity();
    if (p2.alive) {
      p2.pos = { x: 0, y: 900, z: -180 };
      p2.vel = { x: 0, y: 0, z: -110 };
      p2.quat = Quat.identity();
    }
    world.step(SIM_DT, { 1: { firePrimary: p2.alive }, 2: {} });
    const snap = world.consumeSnapshot();
    for (const evt of snap.events) {
      if (evt.type === 'hit') sawHit = true;
      if (evt.type === 'kill' && evt.targetId === 2) sawKill = true;
    }
    if (sawKill) break;
  }

  assert.ok(sawHit, 'expected at least one hit event');
  assert.ok(sawKill, 'expected P2 kill event');
  assert.equal(p1.kills, 1);
  assert.equal(p2.deaths, 1);
  assert.equal(p2.alive, false);

  // Advance past respawn timer (3.5s)
  runTicks(world, 60 * 4, () => ({ 1: {}, 2: {} }));
  assert.equal(p2.alive, true, 'expected P2 to respawn automatically');
  assert.equal(p2.hp, p2.maxHp);
});

test('terrain height function returns sea level offshore and positive elevation on volcano island', () => {
  assert.equal(getTerrainHeight(6000, 6000), 0);
  const centerHeight = getTerrainHeight(0, 0);
  assert.ok(centerHeight > 120, `expected central volcano island height > 120m, got ${centerHeight}`);
});

test('HTTP static assets and two simultaneous WebSocket players work end-to-end', async () => {
  const gs = await createGameServer({ port: 0, enableSdl: false });
  const baseUrl = `http://127.0.0.1:${gs.port}`;
  const wsUrl = `ws://127.0.0.1:${gs.port}`;

  try {
    // Check critical HTTP routes
    for (const p of ['/', '/game.html', '/shared/terrainMath.js', '/shared/aircraftTypes.js', '/vendor/three/build/three.module.js', '/js/main.js', '/js/aircraftMesh.js', '/js/cockpitPanel.js']) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 200, `Expected 200 OK for ${p}, got ${res.status}`);
    }
    // Verify WING real-audio SFX pack & MIME types
    const wingSfxDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'sfx', 'wing');
    for (const fname of [
      'mg_shot.mp3', 'hit_self.mp3', 'hit_confirm.mp3', 'explosion.mp3', 'gear_clunk.mp3',
      'prop_engine_loop.wav', 'rocket_loop.wav',
    ]) {
      const st = fs.statSync(path.join(wingSfxDir, fname));
      assert.ok(st.size > 1000, `expected non-empty WING SFX file ${fname}`);
    }
    const wingMp3 = await fetch(`${baseUrl}/sfx/wing/mg_shot.mp3`);
    assert.equal(wingMp3.status, 200);
    assert.match(wingMp3.headers.get('content-type') || '', /audio\/mpeg/);
    const wingWav = await fetch(`${baseUrl}/sfx/wing/prop_engine_loop.wav`);
    assert.equal(wingWav.status, 200);
    assert.match(wingWav.headers.get('content-type') || '', /audio\/wav/);

    // Connect two player WebSockets simultaneously
    const ws1 = new WebSocket(wsUrl);
    const ws2 = new WebSocket(wsUrl);
    await Promise.all([
      ws1.readyState === WebSocket.OPEN
        ? Promise.resolve()
        : new Promise((res, rej) => { ws1.once('open', res); ws1.once('error', rej); }),
      ws2.readyState === WebSocket.OPEN
        ? Promise.resolve()
        : new Promise((res, rej) => { ws2.once('open', res); ws2.once('error', rej); }),
    ]);

    ws1.send(JSON.stringify({ type: 'hello', role: 'player1' }));
    ws2.send(JSON.stringify({ type: 'hello', role: 'player2' }));

    let p1Snapshots = 0;
    let p2Snapshots = 0;
    let lastP1Roll = 0;

    ws1.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'state') {
        p1Snapshots++;
        const a1 = msg.aircraft.find((a) => a.id === 1);
        if (a1) lastP1Roll = a1.rollDeg;
      }
    });
    ws2.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'state') p2Snapshots++;
    });

    // Send sustained roll input from Player 1 over WS
    const inputInterval = setInterval(() => {
      ws1.send(JSON.stringify({
        type: 'input',
        playerId: 1,
        source: 'keyboard',
        roll: 1,
        pitch: 0,
        yaw: 0,
        firePrimary: true,
      }));
    }, 30);

    await new Promise((r) => setTimeout(r, 450));
    clearInterval(inputInterval);

    ws1.close();
    ws2.close();

    assert.ok(p1Snapshots >= 10, `Expected >=10 snapshots for P1, got ${p1Snapshots}`);
    assert.ok(p2Snapshots >= 10, `Expected >=10 snapshots for P2, got ${p2Snapshots}`);
    assert.ok(Math.abs(lastP1Roll) > 5, `Expected P1 to roll in response to WS input, got rollDeg=${lastP1Roll}`);
  } finally {
    await gs.close();
  }
});

test('AI vs AI dogfight stays numerically stable, fires, scores hits, and achieves kills', () => {
  const world = new WorldState();
  const p1 = world.getAircraft(1);
  const p2 = world.getAircraft(2);
  let shots = 0;
  let hits = 0;
  let kills = 0;

  for (let i = 0; i < 60 * 90; i++) {
    const i1 = computeAiInput(p1, p2, world, SIM_DT);
    const i2 = computeAiInput(p2, p1, world, SIM_DT);
    world.step(SIM_DT, { 1: i1, 2: i2 });
    assert.ok(Number.isFinite(p1.pos.x) && Number.isFinite(p1.airspeed), 'P1 state must stay finite');
    assert.ok(Number.isFinite(p2.pos.x) && Number.isFinite(p2.airspeed), 'P2 state must stay finite');
    const snap = world.consumeSnapshot();
    for (const evt of snap.events) {
      if (evt.type === 'shot') shots++;
      if (evt.type === 'hit') hits++;
      if (evt.type === 'kill') kills++;
    }
  }

  assert.ok(shots > 20, `Expected AI pilots to fire bursts (>20), got ${shots}`);
  assert.ok(hits > 0, `Expected AI pilots to score hits (>0), got ${hits}`);
  assert.ok(kills >= 1, `Expected at least one kill within 90s demo, got ${kills}`);
});

test('all 10 aircraft variants fly and fire, with Zero turning sharper than heavier Fw190 and Bf109 K-4 differentiated from Fw190', () => {
  const variants = ['mustang', 'zero', 'spitfire', 'fw190', 'bf109', 'p38', 'shinden', 'savoia', 'curtiss', 'me263'];
  for (const v of variants) {
    const w = new WorldState();
    assert.equal(w.setAircraftType(1, v), true);
    const ac = w.getAircraft(1);
    assert.equal(ac.aircraftType, v);
    w.step(SIM_DT, { 1: { firePrimary: true }, 2: {} });
    assert.ok(w.projectiles.length >= 2, `${v} should fire nose/wing guns`);
    assert.ok(Number.isFinite(ac.airspeed) && ac.alive, `${v} should fly stably`);
  }

  // Bf 109 K-4 vs Fw 190A-8 differentiation: lighter & higher P/W vs heavier high-roll/HP
  const fwSpec = AIRCRAFT_TYPES.fw190;
  const bfSpec = AIRCRAFT_TYPES.bf109;
  assert.ok(bfSpec.mass < fwSpec.mass, 'Bf 109 K-4 should be lighter than Fw 190A-8');
  assert.ok(bfSpec.maxPower / bfSpec.mass > fwSpec.maxPower / fwSpec.mass, 'Bf 109 K-4 should have higher power-to-weight than Fw 190A-8');
  assert.ok(fwSpec.rollAuthority > bfSpec.rollAuthority, 'Fw 190A-8 should roll faster than Bf 109 K-4');
  assert.ok(fwSpec.maxHp > bfSpec.maxHp, 'Fw 190A-8 should have more HP than Bf 109 K-4');

  // Compare pitch rate response between Zero (light/agile) and Fw190 (heavy)
  const wZero = new WorldState();
  wZero.setAircraftType(1, 'zero');
  const wFw = new WorldState();
  wFw.setAircraftType(1, 'fw190');
  runTicks(wZero, 20, () => ({ 1: { pitch: 1 }, 2: {} }));
  runTicks(wFw, 20, () => ({ 1: { pitch: 1 }, 2: {} }));
  const zeroFwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, wZero.getAircraft(1).quat);
  const fwFwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, wFw.getAircraft(1).quat);
  assert.ok(zeroFwd.y > fwFwd.y, `Expected Zero (${zeroFwd.y.toFixed(3)}) to pitch up faster than Fw190 (${fwFwd.y.toFixed(3)})`);

  // Zero must NOT have WEP boost
  const wZeroWep = new WorldState();
  wZeroWep.setAircraftType(1, 'zero');
  const z = wZeroWep.getAircraft(1);
  assert.equal(z.hasWep, false);
  z.throttleCmd = 1.0; z.throttle = 1.0;
  wZeroWep.step(SIM_DT, { 1: { throttleStepUp: true, throttleHoldUp: true }, 2: {} });
  assert.equal(z.throttleCmd, 1.0, 'Zero must stay capped at MIL 1.0');
  wZeroWep.step(SIM_DT, { 1: { throttleTarget: 1.38 }, 2: {} });
  assert.equal(z.throttleCmd, 1.0, 'Zero throttleTarget must also clamp at MIL 1.0');
});

test('landing gear adds drag without breaking and auto-flaps switch automatically', () => {
  const wClean = new WorldState();
  const wDirty = new WorldState();
  const clean = wClean.getAircraft(1);
  const dirty = wDirty.getAircraft(1);

  // Set both to slow approach speed so auto-flaps engage when gear is deployed
  clean.vel = { x: 0, y: 0, z: -55 };
  dirty.vel = { x: 0, y: 0, z: -55 };
  clean.throttleCmd = 0.35;
  dirty.throttleCmd = 0.35;
  clean.throttle = 0.35;
  dirty.throttle = 0.35;

  wDirty.step(SIM_DT, { 1: { toggleGear: true }, 2: {} });
  runTicks(wClean, 60 * 5, () => ({ 1: {}, 2: {} }));
  runTicks(wDirty, 60 * 5, () => ({ 1: {}, 2: {} }));

  assert.ok(dirty.alive, 'gear should NOT break at flight speed');
  assert.ok(dirty.gearPos > 0.95, `Expected gear fully deployed, got ${dirty.gearPos}`);
  assert.equal(dirty.flapStage, 2, 'Auto-flaps should deploy LANDING stage when gear down & slow');
  assert.ok(dirty.flapPos > 0.9, `Expected auto-flaps extended, got ${dirty.flapPos}`);
  assert.ok(dirty.airspeed < clean.airspeed - 6, `Expected gear+auto-flap drag to slow aircraft (${dirty.airspeed.toFixed(1)} vs ${clean.airspeed.toFixed(1)})`);

  // High-speed cruise retracts auto-flaps automatically
  const wFast = new WorldState();
  const fast = wFast.getAircraft(1);
  fast.vel = { x: 0, y: 0, z: -130 };
  runTicks(wFast, 60 * 2, () => ({ 1: {}, 2: {} }));
  assert.equal(fast.flapStage, 0, 'Auto-flaps should retract in fast cruise');
});

test('continuous throttle detent, 5-min WEP reserve, airflow cooling & 120C malfunction', () => {
  // --- Smooth hold stops at 100% MIL detent; re-press engages WEP ---
  const wSmooth = new WorldState();
  const s = wSmooth.getAircraft(1);
  assert.equal(s.wepFuel, 300);
  s.throttleCmd = 0.6;
  s.throttle = 0.6;
  runTicks(wSmooth, 60 * 2, () => ({ 1: { throttleHoldUp: true }, 2: {} }));
  assert.equal(s.throttleCmd, 1.0, 'Smooth hold should stop at 100% MIL detent');

  wSmooth.step(SIM_DT, { 1: { throttleStepUp: true, throttleHoldUp: true }, 2: {} });
  assert.ok(s.throttleCmd > 1.30, `Re-press at 100% should engage WEP (138%), got ${s.throttleCmd}`);

  // Verify crisp speed difference between MIL (100%) and WEP (138%)
  const wMil = new WorldState();
  const wWep = new WorldState();
  const mil = wMil.getAircraft(1);
  const wep = wWep.getAircraft(1);
  mil.pos.y = 1500; wep.pos.y = 1500;
  mil.vel = { x: 0, y: 0, z: -130 }; wep.vel = { x: 0, y: 0, z: -130 };
  for (let i = 0; i < 60 * 30; i++) {
    wMil.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: Math.max(-0.4, Math.min(0.6, -mil.vel.y * 0.05)) }, 2: {} });
    wWep.step(SIM_DT, { 1: { throttleTarget: 1.38, pitch: Math.max(-0.4, Math.min(0.6, -wep.vel.y * 0.05)) }, 2: {} });
  }
  const diffKmh = (wep.airspeed - mil.airspeed) * 3.6;
  assert.ok(diffKmh >= 35, `Expected WEP (138%) to beat MIL (100%) by >=35 km/h, got +${diffKmh.toFixed(1)} km/h`);

  // Airflow-dependent heating: low speed (75 m/s) heats faster than high speed (145 m/s)
  const wSlow = new WorldState();
  const wFast = new WorldState();
  const slow = wSlow.getAircraft(1);
  const fast = wFast.getAircraft(1);
  slow.throttleCmd = 1.38; slow.throttle = 1.38; slow.engineTemp = 86;
  fast.throttleCmd = 1.38; fast.throttle = 1.38; fast.engineTemp = 86;
  for (let i = 0; i < 60 * 20; i++) {
    slow.pos.y = 1000; slow.vel = { x: 0, y: 0, z: -75 };
    fast.pos.y = 1000; fast.vel = { x: 0, y: 0, z: -145 };
    wSlow.step(SIM_DT, { 1: {}, 2: {} });
    wFast.step(SIM_DT, { 1: {}, 2: {} });
  }
  assert.ok(slow.engineTemp > fast.engineTemp + 2.5, `Low-speed WEP (${slow.engineTemp.toFixed(1)}°C) should heat faster than high-speed (${fast.engineTemp.toFixed(1)}°C)`);
  assert.ok(slow.wepFuel < 282 && slow.wepFuel > 278, `WEP reserve should drain 20s (~280s left), got ${slow.wepFuel.toFixed(1)}`);

  // Staying past 120°C causes engine malfunction (engineDamaged = true) without hard lockout
  slow.engineTemp = 123;
  for (let i = 0; i < 60 * 8; i++) {
    slow.pos.y = 1000; slow.vel = { x: 0, y: 0, z: -75 };
    wSlow.step(SIM_DT, { 1: {}, 2: {} });
  }
  assert.equal(slow.overheated, true);
  assert.equal(slow.engineDamaged, true, 'Sustained >120°C overheat should damage engine');

  // Exhausting 5-min WEP reserve drops throttle back to MIL and prevents re-engaging WEP
  slow.wepFuel = 0.05;
  runTicks(wSlow, 10, () => ({ 1: {}, 2: {} }));
  assert.equal(slow.wepEmpty, true);
  assert.ok(slow.throttleCmd <= 1.0, 'Exhausted WEP must return to MIL (<= 1.0)');
  wSlow.step(SIM_DT, { 1: { throttleStepUp: true }, 2: {} });
  assert.ok(slow.throttleCmd <= 1.0, 'Cannot re-engage WEP when 5-min reserve is empty');

  // --- Prop brake deceleration in flight at 0% throttle ---
  const wBrake = new WorldState();
  const b = wBrake.getAircraft(1);
  b.vel = { x: 0, y: 0, z: -140 };
  b.throttleCmd = 0;
  b.throttle = 0;
  for (let i = 0; i < 60 * 14; i++) {
    const pitchCmd = Math.max(-0.4, Math.min(0.6, -b.vel.y * 0.05));
    wBrake.step(SIM_DT, { 1: { pitch: pitchCmd }, 2: {} });
  }
  assert.ok(b.airspeed * 3.6 < 335, `Expected windmilling prop brake to drop 504 -> <335 km/h, got ${(b.airspeed * 3.6).toFixed(0)}`);

  // --- Precision aim: LT zoom dampens roll deflection ~52% ---
  const wNormal = new WorldState();
  const wZoom = new WorldState();
  runTicks(wNormal, 20, () => ({ 1: { roll: 1 }, 2: {} }));
  runTicks(wZoom, 20, () => ({ 1: { roll: 1, zoom: true }, 2: {} }));
  assert.ok(wZoom.getAircraft(1).aileron < wNormal.getAircraft(1).aileron * 0.65, 'Zoom should dampen control sensitivity for precision aiming');
});

test('AI pilot makes deliberate throttle changes without rapid spamming', () => {
  const w = new WorldState();
  const a1 = w.getAircraft(1);
  const a2 = w.getAircraft(2);
  let changes = 0;
  let lastTarget = a1.aiDesiredThrottle;
  for (let i = 0; i < 60 * 40; i++) {
    w.step(SIM_DT, { 1: computeAiInput(a1, a2, w, SIM_DT), 2: computeAiInput(a2, a1, w, SIM_DT) });
    if (a1.aiDesiredThrottle !== lastTarget) {
      changes++;
      lastTarget = a1.aiDesiredThrottle;
    }
  }
  assert.ok(changes <= 16, `Expected calm AI throttle decisions (<=16 in 40s), got ${changes}`);
});

test('runway start spawns on paved airstrips and AI executes clean takeoff & gear retraction', () => {
  const w = new WorldState({ startMode: 'runway' });
  w.startHoldTimer = 0;
  const p1 = w.getAircraft(1);
  const p2 = w.getAircraft(2);
  assert.equal(p1.onGround, true);
  assert.equal(p1.onRunway, true);
  assert.equal(p1.gearPos, 1);
  assert.equal(p2.onGround, true);
  assert.equal(p2.onRunway, true);

  for (let i = 0; i < 60 * 30; i++) {
    w.step(SIM_DT, { 1: computeAiInput(p1, p2, w, SIM_DT), 2: computeAiInput(p2, p1, w, SIM_DT) });
  }

  assert.equal(p1.alive, true, 'P1 should survive takeoff');
  assert.equal(p2.alive, true, 'P2 should survive takeoff');
  assert.equal(p1.onGround, false, 'P1 should be airborne');
  assert.equal(p2.onGround, false, 'P2 should be airborne');
  assert.ok(p1.gearPos < 0.05 && p2.gearPos < 0.05, 'Both AI pilots should retract landing gear after takeoff');
  assert.ok(p1.agl > 40 && p2.agl > 40, `Expected climb-out AGL > 40m (got ${p1.agl.toFixed(1)}, ${p2.agl.toFixed(1)})`);
});

test('team management and friendly-fire prevention work across squad slots', () => {
  const w = new WorldState();
  const ally = w.addSlot({ team: 'blue', controller: 'human', aircraftType: 'spitfire' });
  assert.ok(ally, 'Should add a blue wingman slot');
  assert.equal(w.aircraft.length, 3);

  // Align wingman directly in front of P1 (same blue team) and fire!
  const p1 = w.getAircraft(1);
  p1.pos = { x: 0, y: 900, z: 0 };
  p1.vel = { x: 0, y: 0, z: -110 };
  p1.quat = Quat.identity();
  ally.pos = { x: 0, y: 900, z: -120 };
  ally.vel = { x: 0, y: 0, z: -110 };
  ally.quat = Quat.identity();
  const startHp = ally.hp;

  for (let i = 0; i < 40; i++) {
    p1.pos = { x: 0, y: 900, z: 0 };
    p1.vel = { x: 0, y: 0, z: -110 };
    p1.quat = Quat.identity();
    ally.pos = { x: 0, y: 900, z: -120 };
    ally.vel = { x: 0, y: 0, z: -110 };
    ally.quat = Quat.identity();
    w.step(SIM_DT, { 1: { firePrimary: true } });
  }
  assert.equal(ally.hp, startHp, 'Friendly bullets must NOT damage teammate');

  // Switch ally to red team and confirm removal/protection rules
  assert.equal(w.setSlotTeam(ally.id, 'red'), true);
  assert.equal(ally.team, 'red');
  assert.equal(w.removeSlot(ally.id), true);
  assert.equal(w.aircraft.length, 2);
  assert.equal(w.removeSlot(1), false, 'Cannot shrink below 2 total aircraft');
});

test('2v2 (4-aircraft) runway column start executes staggered AI takeoffs without crashes', () => {
  const w = new WorldState({ startMode: 'runway' });
  w.applyPreset('2v2');
  assert.equal(w.aircraft.length, 4);
  for (const ac of w.aircraft) {
    assert.equal(ac.onGround, true);
    assert.equal(ac.onRunway, true, `${ac.name} should start on paved runway`);
  }

  for (let i = 0; i < 60 * 45; i++) {
    const inputs = {};
    for (const ac of w.aircraft) {
      inputs[ac.id] = computeAiInput(ac, null, w, SIM_DT);
    }
    w.step(SIM_DT, inputs);
  }

  for (const ac of w.aircraft) {
    assert.equal(ac.alive, true, `${ac.name} should survive staggered takeoff`);
    assert.equal(ac.onGround, false, `${ac.name} should be airborne`);
    assert.ok(ac.gearPos < 0.05, `${ac.name} should retract gear after takeoff`);
  }
});

test('lobby WebSocket API handles serverInfo, ping/pong, presets, and slot operations', async () => {
  const gs = await createGameServer({ port: 0, enableSdl: false });
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
  try {
    const received = [];
    ws.on('message', (d) => received.push(JSON.parse(d.toString())));
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });

    ws.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
    ws.send(JSON.stringify({ type: 'ping', t: 1234.5 }));
    ws.send(JSON.stringify({ type: 'applyPreset', preset: '2v2' }));
    ws.send(JSON.stringify({ type: 'addSlot', team: 'red', controller: 'ai', aircraftType: 'fw190' }));
    await new Promise((r) => setTimeout(r, 200));

    assert.ok(received.some((m) => m.type === 'serverInfo' && Array.isArray(m.lanUrls)), 'expected serverInfo with lanUrls');
    assert.ok(received.some((m) => m.type === 'pong' && m.t === 1234.5), 'expected pong reply');
    assert.equal(gs.world.aircraft.length, 5, 'expected 2v2 preset (4) + 1 added red slot = 5 aircraft');
  } finally {
    ws.close();
    await gs.close();
  }
});

test('InputManager maps up to 4 SDL controllers to 4 human slots and routes rumble', () => {
  const mgr = new InputManager();
  const rumbled = [];
  mgr.sdlProvider.poll = () => ({
    inputs: {
      1: { source: 'sdl', deviceName: 'Pad1', roll: 0.1, pitch: 0, yaw: 0, lookX: 0, lookY: 0, firePrimary: false, zoom: false },
      2: { source: 'sdl', deviceName: 'Pad2', roll: 0.2, pitch: 0, yaw: 0, lookX: 0, lookY: 0, firePrimary: false, zoom: false },
      3: { source: 'sdl', deviceName: 'Pad3', roll: 0.3, pitch: 0, yaw: 0, lookX: 0, lookY: 0, firePrimary: false, zoom: false },
      4: { source: 'sdl', deviceName: 'Pad4', roll: 0.4, pitch: 0, yaw: 0, lookX: 0, lookY: 0, firePrimary: false, zoom: false },
    },
    diagnostics: {
      available: true,
      error: null,
      swapped: false,
      connectedCount: 4,
      devices: [1, 2, 3, 4].map((i) => ({ playerId: i, id: i, name: `Pad${i}`, power: null, axes: {}, buttons: {} })),
    },
  });
  mgr.sdlProvider.triggerRumble = (idx, low, high, ms) => rumbled.push([idx, low, high, ms]);

  const out = mgr.poll([1, 2, 3, 4, 5], [2, 4, 5, 1]);
  assert.equal(out[2].deviceName, 'Pad1');
  assert.equal(out[4].deviceName, 'Pad2');
  assert.equal(out[5].deviceName, 'Pad3');
  assert.equal(out[1].deviceName, 'Pad4');

  mgr.rumble(5, 0.5, 0.2, 60);
  mgr.rumble(1, 0.8, 0.4, 90);
  assert.deepEqual(rumbled, [[3, 0.5, 0.2, 60], [4, 0.8, 0.4, 90]]);
});

test('WebSocket split hello registers multiple player slots and spectator panes', async () => {
  const gs = await createGameServer({ port: 0, enableSdl: false });
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
  try {
    const received = [];
    ws.on('message', (d) => received.push(JSON.parse(d.toString())));
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });

    ws.send(JSON.stringify({ type: 'hello', role: 'split', slotIds: [1, 2], spectatorPanes: 2, name: 'Host' }));
    await new Promise((r) => setTimeout(r, 200));

    const welcome = received.find((m) => m.type === 'welcome');
    assert.ok(welcome, 'expected welcome message');
    assert.equal(welcome.role, 'split');
    assert.deepEqual(welcome.slotIds, [1, 2]);
    assert.equal(welcome.spectatorPanes, 2);

    const state = received.find((m) => m.type === 'state' && m.clients?.bySlot?.[1] && m.clients?.bySlot?.[2]);
    assert.ok(state, 'expected state with both split slots registered');
    assert.equal(state.clients.spectatorCount, 2);
  } finally {
    ws.close();
    await gs.close();
  }
});

test('all 10 aircraft define distinct propeller and canopy visual profiles', () => {
  const list = Object.values(AIRCRAFT_TYPES);
  assert.equal(list.length, 10);
  const radii = new Set(list.map((a) => a.visual.propRadius));
  const chords = new Set(list.map((a) => a.visual.bladeChordScale));
  const spinners = new Set(list.map((a) => a.visual.spinnerStyle));
  const canopies = new Set(list.map((a) => a.visual.canopyStyle));
  assert.equal(radii.size, 10, 'each aircraft should have a distinct propRadius');
  assert.equal(chords.size, 10, 'each aircraft should have a distinct bladeChordScale');
  assert.equal(spinners.size, 10, 'each aircraft should have a distinct spinnerStyle');
  assert.equal(canopies.size, 10, 'each aircraft should have a distinct canopyStyle');
});

test('config.js load/save/sanitize round-trips cleanly using temp file', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop-duel-cfg-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    const def = loadConfig(cfgPath);
    assert.equal(def.startMode, 'air');
    assert.equal(def.enableStickyAim, true);
    assert.equal(def.enableGloc, false);
    assert.equal(def.damageMode, 'smoke');
    assert.equal(def.downedMode, 'parachute');
    assert.equal(def.enableBulletMagnetism, true);
    assert.equal(def.enableInfiniteAmmo, true);
    assert.equal(def.tankEnableModuleDamage, false);
    assert.equal(def.lanAdvertise, true);

    const saved = saveConfig({
      serverName: '  Test Wing  ',
      port: 3456,
      startMode: 'air',
      defaultPreset: 'solo2v2',
      defaultAircraft: 'spitfire',
      pilotName: 'ACE',
      lanAdvertise: false,
      autoOpenBrowser: true,
    }, cfgPath);
    assert.equal(saved.serverName, 'Test Wing');
    assert.equal(saved.port, 3456);
    assert.equal(saved.startMode, 'air');
    assert.equal(saved.defaultPreset, 'solo2v2');
    assert.equal(saved.defaultAircraft, 'spitfire');
    assert.equal(saved.pilotName, 'ACE');
    assert.equal(saved.lanAdvertise, false);
    assert.equal(saved.autoOpenBrowser, true);

    const reloaded = loadConfig(cfgPath);
    assert.deepEqual(reloaded, saved);

    const clamped = sanitizeConfig({ port: 99, startMode: 'invalid', defaultAircraft: 'ufo' }, saved);
    assert.equal(clamped.port, 3456, 'invalid port should fall back to base');
    assert.equal(clamped.startMode, 'air', 'invalid startMode should fall back to base');
    assert.equal(clamped.defaultAircraft, 'spitfire', 'invalid aircraft should fall back to base');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WorldState solo and solo2v2 presets spawn correct human/AI counts and respect defaultAircraft', () => {
  const w = new WorldState();
  w.applyPreset('solo', { defaultAircraft: 'spitfire' });
  assert.equal(w.aircraft.length, 2);
  assert.equal(w.aircraft[0].controller, 'human');
  assert.equal(w.aircraft[0].aircraftType, 'spitfire');
  assert.equal(w.aircraft[1].controller, 'ai');
  assert.equal(w.aircraft[1].team, 'red');

  w.applyPreset('solo', { defaultAircraft: 'zero' });
  assert.equal(w.aircraft[0].aircraftType, 'zero');
  assert.equal(w.aircraft[1].aircraftType, 'mustang', 'solo enemy should swap when player picks zero');

  w.applyPreset('solo2v2', { defaultAircraft: 'fw190' });
  assert.equal(w.aircraft.length, 4);
  assert.equal(w.aircraft.filter((a) => a.controller === 'human').length, 1);
  assert.equal(w.aircraft.filter((a) => a.controller === 'ai').length, 3);
  assert.equal(w.aircraft[0].aircraftType, 'fw190');
});

test('HTTP config/info APIs and UDP LAN discovery work across multiple servers', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop-duel-lan-'));
  const cfgPathA = path.join(tmpDir, 'cfg-a.json');
  const discPort = 41299;
  const hostA = await createGameServer({
    port: 0,
    enableSdl: false,
    configPath: cfgPathA,
    enableDiscovery: true,
    discoveryPort: discPort,
    serverName: 'Alpha Host',
    lanAdvertise: true,
  });
  const hostB = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: true,
    discoveryPort: discPort,
    serverName: 'Bravo Public',
    lanAdvertise: true,
  });
  const hostPrivate = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: true,
    discoveryPort: discPort,
    serverName: 'Private Solo',
    lanAdvertise: false,
  });

  let wsA = null;
  try {
    // 1. HTTP /api/info and POST /api/config
    const infoRes = await fetch(`http://127.0.0.1:${hostA.port}/api/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.serverName, 'Alpha Host');
    assert.equal(info.port, hostA.port);

    const postRes = await fetch(`http://127.0.0.1:${hostA.port}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverName: 'Alpha Renamed' }),
    });
    assert.equal(postRes.status, 200);
    const postData = await postRes.json();
    assert.equal(postData.ok, true);
    assert.equal(postData.config.serverName, 'Alpha Renamed');
    assert.equal(loadConfig(cfgPathA).serverName, 'Alpha Renamed');

    // 2. HTTP /api/lan-servers?scan=1 discovers Bravo Public but NOT Private Solo
    const lanRes = await fetch(`http://127.0.0.1:${hostA.port}/api/lan-servers?scan=1`);
    assert.equal(lanRes.status, 200);
    const lanData = await lanRes.json();
    assert.equal(lanData.available, true);
    assert.ok(
      lanData.servers.some((s) => s.serverName === 'Bravo Public' && s.port === hostB.port),
      `Expected Alpha Host to discover Bravo Public, got: ${JSON.stringify(lanData.servers)}`
    );
    assert.ok(
      !lanData.servers.some((s) => s.serverName === 'Private Solo'),
      'Private solo server (lanAdvertise: false) must NOT appear in LAN list'
    );

    // 3. WebSocket scanLan returns discovered servers
    wsA = new WebSocket(`ws://127.0.0.1:${hostA.port}`);
    const received = [];
    wsA.on('message', (d) => received.push(JSON.parse(d.toString())));
    await new Promise((res, rej) => { wsA.once('open', res); wsA.once('error', rej); });
    wsA.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
    wsA.send(JSON.stringify({ type: 'scanLan' }));
    await new Promise((r) => setTimeout(r, 450));

    const lanMsg = received.find((m) => m.type === 'lanServers' && m.servers.some((s) => s.serverName === 'Bravo Public'));
    assert.ok(lanMsg, 'Expected WebSocket lanServers message containing Bravo Public');
  } finally {
    wsA?.close();
    await hostPrivate.close();
    await hostB.close();
    await hostA.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('G-LOC OFF softens high-G turns with capped visual strain while G-LOC ON triggers unconsciousness', () => {
  const wOn = new WorldState({ rules: { enableGloc: true } });
  const wOff = new WorldState({ rules: { enableGloc: false } });
  const aOn = wOn.getAircraft(1);
  const aOff = wOff.getAircraft(1);
  aOn.pos = { x: 0, y: 1500, z: 0 };
  aOff.pos = { x: 0, y: 1500, z: 0 };
  aOn.vel = { x: 0, y: 0, z: -165 };
  aOff.vel = { x: 0, y: 0, z: -165 };

  let maxGOff = 0;
  let maxBlackoutOff = 0;
  let glocTriggered = false;
  let firedWhileGloc = 0;
  let minAbsElevDuringGloc = Infinity;
  let minOffElevWhenStrained = Infinity;

  for (let i = 0; i < 60 * 6; i++) {
    const prevAmmoOn = aOn.weapons[0].ammo;
    const wasGloc = (aOn.glocTimer || 0) > 0;
    wOn.step(SIM_DT, { 1: { pitch: 1, throttleTarget: 1.0, firePrimary: wasGloc }, 2: {} });
    wOff.step(SIM_DT, { 1: { pitch: 1, throttleTarget: 1.0 }, 2: {} });
    if (aOff.gLoad > maxGOff) maxGOff = aOff.gLoad;
    if (aOff.blackout > maxBlackoutOff) maxBlackoutOff = aOff.blackout;
    if (aOff.blackout > 0.45 && aOff.elevator < minOffElevWhenStrained) {
      minOffElevWhenStrained = aOff.elevator;
    }
    if ((aOn.glocTimer || 0) > 0) {
      glocTriggered = true;
      if (wasGloc && aOn.weapons[0].ammo < prevAmmoOn) firedWhileGloc++;
      if (i > 0 && Math.abs(aOn.elevator) < minAbsElevDuringGloc) {
        minAbsElevDuringGloc = Math.abs(aOn.elevator);
      }
    }
  }

  assert.ok(maxGOff > 5.0, `Expected high-G maneuver (>5G), got ${maxGOff.toFixed(2)}G`);
  assert.ok(maxBlackoutOff > 0.45 && maxBlackoutOff <= 0.78, `Expected capped blackout visual strain when enableGloc=false, got ${maxBlackoutOff}`);
  assert.equal(aOff.glocTimer, 0, 'enableGloc=false must never trigger G-LOC unconsciousness');
  assert.ok(minOffElevWhenStrained < 0.75, `Expected soft turn easing when enableGloc=false, got min elevator ${minOffElevWhenStrained}`);
  assert.equal(glocTriggered, true, 'Expected sustained high-G turn with enableGloc=true to trigger G-LOC');
  assert.ok(minAbsElevDuringGloc < 0.25, `Expected controls to relax toward neutral during G-LOC, got ${minAbsElevDuringGloc}`);
  assert.equal(firedWhileGloc, 0, 'Pilot must not fire weapons while unconscious in G-LOC');
});

test('WorldState.setRules propagates rules to snapshot', () => {
  const w = new WorldState();
  w.setRules({
    allowAssist: false,
    allowLeadMarker: false,
    enableStickyAim: true,
    enableGloc: false,
    allowSimpleHud: false,
    allowRadar: false,
    damageMode: 'smoke',
    enablePartDamage: false,
    downedMode: 'rtb',
    enableLargeHitbox: false,
    enableBulletMagnetism: false,
    enableLowHp: true,
    enableInfiniteAmmo: true,
    enableDebugToolbar: false,
    matchTimeSec: 300,
    killLimit: 5,
    gameMode: 'dogfight',
  });

  const snap = w.consumeSnapshot();
  assert.deepEqual(snap.rules, {
    allowAssist: false,
    allowLeadMarker: false,
    enableStickyAim: true,
    enableGloc: false,
    allowSimpleHud: false,
    allowRadar: false,
    damageMode: 'smoke',
    enablePartDamage: false,
    downedMode: 'rtb',
    enableLargeHitbox: false,
    enableBulletMagnetism: false,
    enableLowHp: true,
    enableInfiniteAmmo: true,
    enableDebugToolbar: false,
    matchTimeSec: 300,
    killLimit: 5,
    gameMode: 'dogfight',
  });
});

test('HTTP /api/config and /api/info persist and return all match rules', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop-duel-rules-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const gs = await createGameServer({ port: 0, enableSdl: false, configPath: cfgPath });
  try {
    const res = await fetch(`http://127.0.0.1:${gs.port}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        allowAssist: false,
        allowLeadMarker: false,
        enableStickyAim: true,
        enableGloc: false,
        allowSimpleHud: false,
        allowRadar: false,
        enablePartDamage: false,
        downedMode: 'rtb',
        enableLargeHitbox: false,
        enableBulletMagnetism: false,
        enableLowHp: true,
        enableInfiniteAmmo: true,
        matchTimeSec: 180,
        killLimit: 10,
      }),
    });
    assert.equal(res.status, 200);
    const saved = await res.json();
    assert.equal(saved.ok, true);
    assert.equal(saved.config.allowAssist, false);
    assert.equal(saved.config.allowLeadMarker, false);
    assert.equal(saved.config.enableStickyAim, true);
    assert.equal(saved.config.enableGloc, false);
    assert.equal(saved.config.allowSimpleHud, false);
    assert.equal(saved.config.allowRadar, false);
    assert.equal(saved.config.enablePartDamage, false);
    assert.equal(saved.config.downedMode, 'rtb');
    assert.equal(saved.config.enableLargeHitbox, false);
    assert.equal(saved.config.enableBulletMagnetism, false);
    assert.equal(saved.config.enableLowHp, true);
    assert.equal(saved.config.enableInfiniteAmmo, true);
    assert.equal(saved.config.matchTimeSec, 180);
    assert.equal(saved.config.killLimit, 10);

    const infoRes = await fetch(`http://127.0.0.1:${gs.port}/api/info`);
    const info = await infoRes.json();
    assert.deepEqual(info.rules, {
      allowAssist: false,
      allowLeadMarker: false,
      enableStickyAim: true,
      enableGloc: false,
      allowSimpleHud: false,
      allowRadar: false,
      damageMode: 'smoke',
      enablePartDamage: false,
      downedMode: 'rtb',
      enableLargeHitbox: false,
      enableBulletMagnetism: false,
      enableLowHp: true,
      enableInfiniteAmmo: true,
      enableDebugToolbar: false,
      matchTimeSec: 180,
      killLimit: 10,
      gameMode: 'dogfight',
    });

    const reloaded = loadConfig(cfgPath);
    assert.equal(reloaded.enableGloc, false);
    assert.equal(reloaded.allowRadar, false);
    assert.equal(reloaded.allowSimpleHud, false);
    assert.equal(reloaded.enablePartDamage, false);
    assert.equal(reloaded.downedMode, 'rtb');
    assert.equal(reloaded.enableStickyAim, true);
    assert.equal(reloaded.enableLargeHitbox, false);
    assert.equal(reloaded.enableBulletMagnetism, false);
    assert.equal(reloaded.enableLowHp, true);
    assert.equal(reloaded.enableInfiniteAmmo, true);
    assert.equal(reloaded.matchTimeSec, 180);
    assert.equal(reloaded.killLimit, 10);
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('InputManager accepts touch source with clamped throttleTarget', () => {
  const mgr = new InputManager();
  mgr.ingestRemoteInput(2, {
    source: 'touch',
    deviceName: 'iPhone Touch',
    roll: 0.4,
    pitch: -0.2,
    yaw: 0.4,
    throttleTarget: 2.0, // should clamp to 1.45
    zoom: true,
    firePrimary: true,
  });
  const out = mgr.poll([1, 2], [1, 2]);
  assert.equal(out[2].source, 'touch');
  assert.equal(out[2].throttleTarget, 1.45);
  assert.equal(out[2].zoom, true);
  assert.equal(out[2].firePrimary, true);
});

test('LocalSimTransport runs in-browser style solo sim and emits state snapshots', async () => {
  const sim = new LocalSimTransport({
    startMode: 'air',
    preset: 'solo',
    aircraftType: 'spitfire',
    rules: { enableGloc: false, allowLeadMarker: true, allowAssist: true, allowSimpleHud: true, allowRadar: true },
  });
  const received = [];
  sim.addEventListener('message', (ev) => received.push(JSON.parse(ev.data)));
  try {
    sim.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1 }));
    sim.send(JSON.stringify({ type: 'input', playerId: 1, source: 'touch', throttleTarget: 1.0, roll: 0.5, zoom: true }));
    await new Promise((r) => setTimeout(r, 120));

    const welcome = received.find((m) => m.type === 'welcome');
    assert.ok(welcome, 'expected welcome message');
    assert.equal(welcome.offline, true);
    assert.equal(welcome.rules.enableGloc, false);

    const state = received.find((m) => m.type === 'state' && m.aircraft?.length === 2);
    assert.ok(state, 'expected state snapshot with 2 aircraft');
    assert.equal(state.aircraft[0].aircraftType, 'spitfire');
    assert.equal(state.aircraft[1].controller, 'ai');
    assert.equal(state.rules.enableGloc, false);
  } finally {
    sim.close();
  }
});

test('all 10 aircraft define reference speeds and strong ground braking stops fast on runway', () => {
  for (const spec of Object.values(AIRCRAFT_TYPES)) {
    assert.ok(spec.vStallLandKmh > 0 && spec.vStallLandKmh < spec.vLandKmh, `${spec.id} stall < land`);
    assert.ok(spec.vLandKmh < spec.vTakeoffKmh, `${spec.id} land < takeoff`);
  }

  const w = new WorldState({ startMode: 'runway' });
  w.startHoldTimer = 0;
  const p1 = w.getAircraft(1);
  const startX = p1.pos.x;
  const startZ = p1.pos.z;
  const fwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, p1.quat);
  const speedMs = 220 / 3.6;
  p1.vel = { x: fwd.x * speedMs, y: 0, z: fwd.z * speedMs };
  p1.throttle = 0;
  p1.throttleCmd = 0;

  for (let i = 0; i < 60 * 10; i++) {
    w.step(SIM_DT, { 1: { throttleTarget: 0, brake: true }, 2: {} });
    if (p1.airspeed < 0.5) break;
  }
  const dist = Math.hypot(p1.pos.x - startX, p1.pos.z - startZ);
  assert.ok(p1.airspeed < 1.0, `Expected Mustang to stop cleanly, still moving at ${(p1.airspeed * 3.6).toFixed(1)} km/h`);
  assert.ok(dist < 260, `Expected stopping distance from 220 km/h < 260m, got ${dist.toFixed(1)}m`);
});

test('P-38L and J7W1 Shinden have tricycle gear, zero twin torque, 30mm power, and clean AI takeoffs', () => {
  // 1. config.js accepts both new aircraft IDs
  const cfgP38 = sanitizeConfig({ defaultAircraft: 'p38' });
  const cfgShinden = sanitizeConfig({ defaultAircraft: 'shinden' });
  assert.equal(cfgP38.defaultAircraft, 'p38');
  assert.equal(cfgShinden.defaultAircraft, 'shinden');

  // 2. Runway resting pitch: tricycle spawns at 0 deg vs taildragger Mustang > 6 deg
  const wRunway = new WorldState({ startMode: 'runway' });
  wRunway.setAircraftType(1, 'p38');
  wRunway.setAircraftType(2, 'shinden');
  const p38R = wRunway.getAircraft(1);
  const shindenR = wRunway.getAircraft(2);
  const p38Pitch = (Quat.toEulerYawPitchRoll(p38R.quat).pitch * 180) / Math.PI;
  const shindenPitch = (Quat.toEulerYawPitchRoll(shindenR.quat).pitch * 180) / Math.PI;
  assert.ok(Math.abs(p38Pitch) < 0.5, `Expected P-38 tricycle pitch ~0°, got ${p38Pitch.toFixed(2)}°`);
  assert.ok(Math.abs(shindenPitch) < 0.5, `Expected Shinden tricycle pitch ~0°, got ${shindenPitch.toFixed(2)}°`);

  const wTail = new WorldState({ startMode: 'runway' });
  const mustangPitch = (Quat.toEulerYawPitchRoll(wTail.getAircraft(1).quat).pitch * 180) / Math.PI;
  assert.ok(mustangPitch > 6, `Expected Mustang taildragger pitch >6°, got ${mustangPitch.toFixed(2)}°`);

  // Both P-38L and Shinden complete clean AI runway takeoffs and retract gear
  for (let i = 0; i < 60 * 32; i++) {
    wRunway.step(SIM_DT, {
      1: computeAiInput(p38R, shindenR, wRunway, SIM_DT),
      2: computeAiInput(shindenR, p38R, wRunway, SIM_DT),
    });
  }
  assert.equal(p38R.alive, true, 'P-38L should survive AI runway takeoff');
  assert.equal(shindenR.alive, true, 'Shinden should survive AI runway takeoff');
  assert.equal(p38R.onGround, false, 'P-38L should be airborne');
  assert.equal(shindenR.onGround, false, 'Shinden should be airborne');
  assert.ok(p38R.gearPos < 0.05 && shindenR.gearPos < 0.05, 'Both tricycle fighters should retract gear after takeoff');

  // 3. P-38 counter-rotating props produce virtually zero roll torque in neutral cruise
  const wP38Torque = new WorldState();
  wP38Torque.setAircraftType(1, 'p38');
  const wMustangTorque = new WorldState();
  wMustangTorque.setAircraftType(1, 'mustang');
  runTicks(wP38Torque, 60 * 2, () => ({ 1: { throttleTarget: 1.0 }, 2: {} }));
  runTicks(wMustangTorque, 60 * 2, () => ({ 1: { throttleTarget: 1.0 }, 2: {} }));
  const p38Roll = Math.abs((Quat.toEulerYawPitchRoll(wP38Torque.getAircraft(1).quat).roll * 180) / Math.PI);
  const mustangRoll = Math.abs((Quat.toEulerYawPitchRoll(wMustangTorque.getAircraft(1).quat).roll * 180) / Math.PI);
  assert.ok(p38Roll < 0.1, `Expected P-38 zero prop-torque roll (<0.1°), got ${p38Roll.toFixed(2)}°`);
  assert.ok(mustangRoll > p38Roll + 0.3, `Expected single-engine Mustang (${mustangRoll.toFixed(2)}°) to roll more from torque than P-38 (${p38Roll.toFixed(2)}°)`);

  // 4. Shinden 30mm damage & higher MIL level speed than Zero
  assert.ok(AIRCRAFT_TYPES.shinden.gun.damagePerRound >= 30, 'Shinden 30mm cannons should deal >=30 dmg/round');
  const wShinden = new WorldState();
  wShinden.setAircraftType(1, 'shinden');
  const wZero = new WorldState();
  wZero.setAircraftType(1, 'zero');
  const sh = wShinden.getAircraft(1);
  const zr = wZero.getAircraft(1);
  sh.pos.y = 1500; zr.pos.y = 1500;
  sh.vel = { x: 0, y: 0, z: -135 }; zr.vel = { x: 0, y: 0, z: -120 };
  for (let i = 0; i < 60 * 28; i++) {
    wShinden.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: Math.max(-0.4, Math.min(0.6, -sh.vel.y * 0.05)) }, 2: {} });
    wZero.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: Math.max(-0.4, Math.min(0.6, -zr.vel.y * 0.05)) }, 2: {} });
  }
  assert.ok(sh.airspeed > zr.airspeed + 25 / 3.6, `Expected Shinden MIL (${(sh.airspeed * 3.6).toFixed(1)} km/h) faster than Zero (${(zr.airspeed * 3.6).toFixed(1)} km/h)`);
});

test('Savoia S.21 and Curtiss R3C-0 spawn on open-water zones, take off, land safely on sea, and fire 2 guns every burst', () => {
  // 1. Ensure both seaplane zones sit strictly over open sea (elevation 0)
  for (const z of SEAPLANE_ZONES) {
    assert.equal(getTerrainHeight(z.x, z.z), 0, `${z.id} center must be open sea`);
    assert.ok(getSeaplaneZoneAt(z.x, z.z), `${z.id} lookup must match its center`);
  }

  // 2. Spawn on water lanes under startMode='runway'
  const w = new WorldState({ startMode: 'runway' });
  w.setAircraftType(1, 'savoia');
  w.setAircraftType(2, 'curtiss');
  const s = w.getAircraft(1);
  const c = w.getAircraft(2);
  assert.equal(s.onGround, true);
  assert.equal(s.onWater, true);
  assert.equal(s.inWaterZone, true);
  assert.equal(getTerrainHeight(s.pos.x, s.pos.z), 0, 'Savoia spawn must be over water');
  assert.equal(c.onGround, true);
  assert.equal(c.onWater, true);
  assert.equal(c.inWaterZone, true);
  assert.equal(getTerrainHeight(c.pos.x, c.pos.z), 0, 'Curtiss spawn must be over water');
  assert.equal(s.hasWep, false);
  assert.equal(c.hasWep, false);

  // 3. Consecutive 2-gun firing test in flight (ensures WeaponSystem doesn't skip every other cycle)
  const wFire = new WorldState({ startMode: 'air' });
  wFire.setAircraftType(1, 'savoia');
  const sf = wFire.getAircraft(1);
  const ammoBefore = sf.weapons[0].ammo;
  runTicks(wFire, 12, () => ({ 1: { firePrimary: true }, 2: {} }));
  assert.ok(ammoBefore - sf.weapons[0].ammo >= 6, `Expected twin nose guns to fire multiple pairs, used ${ammoBefore - sf.weapons[0].ammo}`);

  // 4. Clean AI water takeoff & smooth climbout without stall-porpoising for both seaplanes
  let sStallTicks = 0;
  let cStallTicks = 0;
  let sMinSpeedHigh = Infinity;
  let cMinSpeedHigh = Infinity;
  for (let i = 0; i < 60 * 65; i++) {
    w.step(SIM_DT, {
      1: computeAiInput(s, c, w, SIM_DT),
      2: computeAiInput(c, s, w, SIM_DT),
    });
    if (!s.onGround && s.stallFactor > 0.05) sStallTicks++;
    if (!c.onGround && c.stallFactor > 0.05) cStallTicks++;
    if (s.pos.y > 200) sMinSpeedHigh = Math.min(sMinSpeedHigh, s.airspeed);
    if (c.pos.y > 200) cMinSpeedHigh = Math.min(cMinSpeedHigh, c.airspeed);
  }
  assert.equal(s.alive, true, 'Savoia should survive AI water takeoff');
  assert.equal(c.alive, true, 'Curtiss should survive AI water takeoff');
  assert.equal(s.onGround, false, 'Savoia should be airborne after takeoff');
  assert.equal(c.onGround, false, 'Curtiss should be airborne after takeoff');
  assert.equal(s.onWater, false);
  assert.equal(c.onWater, false);
  assert.ok(s.pos.y > 260, `Savoia should climb smoothly above 260m, got ${s.pos.y.toFixed(1)}m`);
  assert.ok(c.pos.y > 260, `Curtiss should climb smoothly above 260m, got ${c.pos.y.toFixed(1)}m`);
  assert.equal(sStallTicks, 0, `Savoia AI should not stall-porpoise, got ${sStallTicks} stall ticks`);
  assert.equal(cStallTicks, 0, `Curtiss AI should not stall-porpoise, got ${cStallTicks} stall ticks`);
  assert.ok(sMinSpeedHigh * 3.6 >= 140, `Savoia speed above 200m should stay >= 140 km/h, got ${(sMinSpeedHigh * 3.6).toFixed(1)}`);
  assert.ok(cMinSpeedHigh * 3.6 >= 140, `Curtiss speed above 200m should stay >= 140 km/h, got ${(cMinSpeedHigh * 3.6).toFixed(1)}`);

  // 5. Authentic 1920s speed envelope: slower than WW2 Mustang at MIL
  const wSp = new WorldState();
  wSp.setAircraftType(1, 'savoia');
  const wMu = new WorldState();
  wMu.setAircraftType(1, 'mustang');
  const sv = wSp.getAircraft(1);
  const mu = wMu.getAircraft(1);
  sv.pos.y = 1000; mu.pos.y = 1000;
  sv.vel = { x: 0, y: 0, z: -100 }; mu.vel = { x: 0, y: 0, z: -130 };
  for (let i = 0; i < 60 * 25; i++) {
    wSp.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: Math.max(-0.4, Math.min(0.6, -sv.vel.y * 0.05)) }, 2: {} });
    wMu.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: Math.max(-0.4, Math.min(0.6, -mu.vel.y * 0.05)) }, 2: {} });
  }
  assert.ok(sv.airspeed < mu.airspeed - 20 / 3.6, `Expected Savoia 1920s MIL (${(sv.airspeed * 3.6).toFixed(1)} km/h) slower than Mustang (${(mu.airspeed * 3.6).toFixed(1)} km/h)`);

  // 6. Water landing safety: Savoia touches down safely on sea while Mustang crashes
  const seaZone = SEAPLANE_ZONES[0];
  const wLandS = new WorldState();
  wLandS.setAircraftType(1, 'savoia');
  const sl = wLandS.getAircraft(1);
  sl.pos = { x: seaZone.x, y: 2.0, z: seaZone.z };
  sl.vel = { x: 0, y: -3.5, z: -30 };
  sl.quat = Quat.identity();
  runTicks(wLandS, 40, () => ({ 1: { throttleTarget: 0 }, 2: {} }));
  assert.equal(sl.alive, true, 'Savoia should safely land on open sea');
  assert.equal(sl.onWater, true, 'Savoia should enter onWater state');

  const wLandM = new WorldState();
  wLandM.setAircraftType(1, 'mustang');
  const ml = wLandM.getAircraft(1);
  ml.pos = { x: seaZone.x, y: 2.5, z: seaZone.z };
  ml.vel = { x: 0, y: -3.5, z: -40 };
  ml.quat = Quat.identity();
  runTicks(wLandM, 30, () => ({ 1: { throttleTarget: 0 }, 2: {} }));
  assert.equal(ml.alive, false, 'Mustang must still crash on sea contact');

  // 7. Solo preset pairs Savoia vs Curtiss automatically
  const wSolo = new WorldState();
  wSolo.applyPreset('solo', { defaultAircraft: 'savoia' });
  assert.equal(wSolo.aircraft[0].aircraftType, 'savoia');
  assert.equal(wSolo.aircraft[1].aircraftType, 'curtiss');
  wSolo.applyPreset('solo', { defaultAircraft: 'curtiss' });
  assert.equal(wSolo.aircraft[0].aircraftType, 'curtiss');
  assert.equal(wSolo.aircraft[1].aircraftType, 'savoia');
});

test('Me 263 rocket interceptor reaches authentic speed, burns limited fuel, glides empty, and refuels on runway', () => {
  const spec = AIRCRAFT_TYPES.me263;
  assert.equal(spec.propulsion, 'rocket');
  assert.equal(spec.gearLayout, 'tricycle');
  assert.equal(spec.gun.muzzleSpeed, 540);
  assert.equal(spec.gun.maxAmmo, 120);
  assert.ok(spec.gun.damagePerRound >= 40);

  // 1. Clean AI runway takeoff & gear retraction
  const wR = new WorldState({ startMode: 'runway' });
  wR.setAircraftType(1, 'me263');
  const mr = wR.getAircraft(1);
  const opp = wR.getAircraft(2);
  for (let i = 0; i < 60 * 28; i++) {
    wR.step(SIM_DT, { 1: computeAiInput(mr, opp, wR, SIM_DT), 2: {} });
  }
  assert.equal(mr.alive, true, 'Me 263 should survive AI runway takeoff');
  assert.equal(mr.onGround, false, 'Me 263 should be airborne');
  assert.ok(mr.gearPos < 0.05, 'Me 263 should retract tricycle gear');

  // 2. High authentic rocket speed (> 850 km/h at MIL) & proportional fuel drain
  const wSpd = new WorldState({ startMode: 'air' });
  wSpd.setAircraftType(1, 'me263');
  const ms = wSpd.getAircraft(1);
  const startFuel = ms.rocketFuel;
  ms.pos.y = 1500;
  ms.vel = { x: 0, y: 0, z: -210 };
  for (let i = 0; i < 60 * 30; i++) {
    wSpd.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: Math.max(-0.4, Math.min(0.6, -ms.vel.y * 0.05)) }, 2: {} });
  }
  const spdKmh = ms.airspeed * 3.6;
  assert.ok(spdKmh > 850, `Expected Me 263 MIL speed > 850 km/h, got ${spdKmh.toFixed(1)} km/h`);
  assert.ok(ms.rocketFuel < startFuel - 25 && ms.rocketFuel > startFuel - 35, `Expected ~30s fuel burn, got ${(startFuel - ms.rocketFuel).toFixed(1)}s`);

  // 2b. Rapid rocket acceleration under WEP from 165 m/s (594 km/h) at 1,500m
  const wAcc = new WorldState({ startMode: 'air' });
  wAcc.setAircraftType(1, 'me263');
  const ma = wAcc.getAircraft(1);
  ma.pos.y = 1500;
  ma.vel = { x: 0, y: 0, z: -165 };
  ma.throttleCmd = spec.wepMultiplier;
  ma.throttle = spec.wepMultiplier;
  let spdAt10s = 0;
  for (let i = 1; i <= 60 * 20; i++) {
    wAcc.step(SIM_DT, { 1: { throttleTarget: spec.wepMultiplier, pitch: Math.max(-0.4, Math.min(0.6, -ma.vel.y * 0.08)) }, 2: {} });
    if (i === 60 * 10) spdAt10s = ma.airspeed * 3.6;
  }
  const spdAt20s = ma.airspeed * 3.6;
  assert.ok(spdAt10s > 820, `Expected Me 263 WEP > 820 km/h in 10s, got ${spdAt10s.toFixed(1)} km/h`);
  assert.ok(spdAt20s > 950, `Expected Me 263 WEP > 950 km/h in 20s, got ${spdAt20s.toFixed(1)} km/h`);

  // 3. Fuel exhaustion shuts off rocket cleanly & glides stably
  ms.rocketFuel = 0.2;
  runTicks(wSpd, 60 * 3, () => ({ 1: { throttleTarget: 1.28, pitch: Math.max(-0.4, Math.min(0.6, -ms.vel.y * 0.05)) }, 2: {} }));
  assert.equal(ms.rocketFuelEmpty, true, 'Me 263 should flag rocketFuelEmpty');
  assert.equal(ms.throttle, 0, 'Rocket throttle should shut off cleanly when empty');
  assert.ok(ms.alive && Number.isFinite(ms.airspeed) && ms.airspeed > 120, 'Me 263 should glide stably after flame-out');

  // 4. Stopped on runway refuels rocket tank
  const wRef = new WorldState({ startMode: 'runway' });
  wRef.setAircraftType(1, 'me263');
  const rf = wRef.getAircraft(1);
  rf.rocketFuel = 100;
  rf.rocketFuelEmpty = false;
  runTicks(wRef, 60 * 2, () => ({ 1: { throttleTarget: 0 }, 2: {} }));
  assert.equal(rf.repairing, true);
  assert.ok(rf.rocketFuel > 200, `Expected runway refueling to increase fuel from 100, got ${rf.rocketFuel.toFixed(1)}`);
});

test('Test Flight mode (preset: test) spawns non-hostile target drone and supports live aircraft switching', async () => {
  const w = new WorldState({ startMode: 'air' });
  w.applyPreset('test', { defaultAircraft: 'me263' });
  assert.equal(w.aircraft.length, 2);
  assert.equal(w.aircraft[0].controller, 'human');
  assert.equal(w.aircraft[0].aircraftType, 'me263');
  assert.equal(w.aircraft[1].passiveTarget, true);
  assert.equal(w.aircraft[1].controller, 'ai');

  const p1 = w.aircraft[0];
  const drone = w.aircraft[1];
  for (let i = 0; i < 60 * 12; i++) {
    const aiIn = computeAiInput(drone, p1, w, SIM_DT);
    assert.equal(aiIn.firePrimary, false, 'Target drone must never fire during Test Flight');
    w.step(SIM_DT, { 1: { throttleTarget: 0.5 }, 2: aiIn });
  }
  assert.equal(drone.alive, true, 'Target drone should orbit safely');

  const sim = new LocalSimTransport({
    startMode: 'runway',
    preset: 'test',
    aircraftType: 'mustang',
  });
  const received = [];
  sim.addEventListener('message', (ev) => received.push(JSON.parse(ev.data)));
  try {
    sim.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1 }));
    sim.send(JSON.stringify({ type: 'setAircraftType', playerId: 1, aircraftType: 'savoia' }));
    await new Promise((r) => setTimeout(r, 120));
    const state = received.filter((m) => m.type === 'state').at(-1);
    assert.ok(state, 'expected state snapshot');
    assert.equal(state.aircraft[0].aircraftType, 'savoia');
    assert.equal(state.aircraft[0].onWater, true, 'switching to savoia in runway mode spawns on water zone');
    assert.equal(state.aircraft[1].passiveTarget, true);
  } finally {
    sim.close();
  }
});

test('aircraft dropdown labels follow exact format across shared, public, and docs', () => {
  const formatRe = /^[^（）]+（\d+km\/h \/ [^（）]+ \/ WEP(有|無)）$/;
  const specs = Object.values(AIRCRAFT_TYPES);
  assert.equal(specs.length, 10);

  for (const spec of specs) {
    const label = getAircraftDropdownLabel(spec);
    assert.match(label, formatRe, `${spec.id} label "${label}" does not match expected format`);
  }

  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const readRel = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

  const extractSelectOptions = (html, selectId) => {
    const selectRe = new RegExp(`<select\\s+id="${selectId}"[^>]*>([\\s\\S]*?)<\\/select>`);
    const match = html.match(selectRe);
    assert.ok(match, `missing <select id="${selectId}">`);
    const opts = [];
    for (const m of match[1].matchAll(/<option\s+value="([^"]+)">([^<]+)<\/option>/g)) {
      opts.push([m[1], m[2]]);
    }
    return opts;
  };

  const extractArrayOptions = (html) => {
    const match = html.match(/const AIRCRAFT_OPTIONS = \[([\s\S]*?)\];/);
    assert.ok(match, 'missing AIRCRAFT_OPTIONS');
    const opts = [];
    for (const m of match[1].matchAll(/\{\s*id:\s*'([^']+)',\s*label:\s*'([^']+)'\s*\}/g)) {
      opts.push([m[1], m[2]]);
    }
    return opts;
  };

  const expected = specs.map((s) => [s.id, getAircraftDropdownLabel(s)]);

  for (const rel of ['public/wing.html', 'docs/wing.html']) {
    const html = readRel(rel);
    assert.deepEqual(extractArrayOptions(html), expected, `${rel} AIRCRAFT_OPTIONS mismatch`);
    assert.match(html, /fillAircraftSelect\(qAcEls\[3\],\s*true,\s*'bf109'\);/, `${rel} Quick Launch slot 4 should default to bf109`);
  }
  for (const rel of ['public/game.html', 'docs/game.html']) {
    const html = readRel(rel);
    assert.deepEqual(extractSelectOptions(html, 'aircraft-select'), expected, `${rel} #aircraft-select mismatch`);
  }
});

test('part damage ON causes engine/tail/wing degradation; OFF is smoke-only', () => {
  // --- Engine damage / failure ---
  const wOn = new WorldState({ rules: { enablePartDamage: true } });
  const eng = wOn.getAircraft(2);
  wOn.applyDamage(eng, 1, 25, 'engine', { ...eng.pos });
  assert.equal(eng.engineDamaged, true);
  assert.equal(eng.engineFailed, false);
  assert.ok(eng.smokeLevel > 0.3);
  wOn.applyDamage(eng, 1, 25, 'engine', { ...eng.pos });
  assert.equal(eng.engineFailed, true);
  assert.equal(eng.smokeType, 'fire');
  const spdBefore = eng.airspeed;
  for (let i = 0; i < 60 * 3; i++) {
    wOn.step(SIM_DT, { 1: {}, 2: { throttleTarget: 1.0 } });
  }
  assert.ok(eng.airspeed < spdBefore - 5, `Engine-failed aircraft should lose speed even at 100% throttle (${eng.airspeed.toFixed(1)} vs ${spdBefore.toFixed(1)})`);

  // --- Tail damage reduces pitch authority ---
  const wCleanP = new WorldState({ rules: { enablePartDamage: true } });
  const wTailP = new WorldState({ rules: { enablePartDamage: true } });
  const aCleanP = wCleanP.getAircraft(1);
  const aTailP = wTailP.getAircraft(1);
  wTailP.applyDamage(aTailP, 2, 42, 'tail', { ...aTailP.pos });
  assert.ok(aTailP.partDamage.tail > 0.8);
  runTicks(wCleanP, 30, () => ({ 1: { pitch: 1 }, 2: {} }));
  runTicks(wTailP, 30, () => ({ 1: { pitch: 1 }, 2: {} }));
  const cleanPitch = Quat.toEulerYawPitchRoll(aCleanP.quat).pitch;
  const tailPitch = Quat.toEulerYawPitchRoll(aTailP.quat).pitch;
  assert.ok(tailPitch < cleanPitch * 0.45, `Tail-damaged pitch (${tailPitch.toFixed(3)}) should be sharply reduced vs clean (${cleanPitch.toFixed(3)})`);

  // --- Wing damage induces roll asymmetry and weakens aileron response ---
  const wCleanR = new WorldState({ rules: { enablePartDamage: true } });
  const wWingR = new WorldState({ rules: { enablePartDamage: true } });
  const aWingR = wWingR.getAircraft(1);
  wWingR.applyDamage(aWingR, 2, 42, 'wing_left', { ...aWingR.pos });
  assert.ok(aWingR.partDamage.wingLeft > 0.8);
  // Neutral roll input should bank left wing down (+roll torque in FlightModel)
  runTicks(wWingR, 40, () => ({ 1: { roll: 0 }, 2: {} }));
  const wingAsymRoll = Quat.toEulerYawPitchRoll(aWingR.quat).roll;
  assert.ok(Math.abs(wingAsymRoll) > 0.08, `Expected damaged left wing to induce roll asymmetry, got ${wingAsymRoll.toFixed(3)}`);

  const wWingCmd = new WorldState({ rules: { enablePartDamage: true } });
  wWingCmd.applyDamage(wWingCmd.getAircraft(1), 2, 42, 'wing_left', { ...wWingCmd.getAircraft(1).pos });
  runTicks(wCleanR, 25, () => ({ 1: { roll: 1 }, 2: {} }));
  runTicks(wWingCmd, 25, () => ({ 1: { roll: 1 }, 2: {} }));
  const cleanRoll = Quat.rotateVec({ x: 1, y: 0, z: 0 }, wCleanR.getAircraft(1).quat).y;
  const dmgRoll = Quat.rotateVec({ x: 1, y: 0, z: 0 }, wWingCmd.getAircraft(1).quat).y;
  assert.ok(Math.abs(dmgRoll) < Math.abs(cleanRoll) * 0.65, `Wing damage should weaken roll response (${dmgRoll.toFixed(3)} vs ${cleanRoll.toFixed(3)})`);

  // --- Smoke-only mode (enablePartDamage: false) ---
  const wSmoke = new WorldState({ rules: { enablePartDamage: false } });
  const sAc = wSmoke.getAircraft(1);
  wSmoke.applyDamage(sAc, 2, 50, 'engine', { ...sAc.pos });
  wSmoke.applyDamage(sAc, 2, 30, 'tail', { ...sAc.pos });
  assert.equal(sAc.engineDamaged, false);
  assert.equal(sAc.engineFailed, false);
  assert.deepEqual(sAc.partDamage, { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 });
  assert.ok(sAc.smokeLevel > 0.4, 'Smoke-only mode must still emit smoke');
  const wBase = new WorldState({ rules: { enablePartDamage: false } });
  runTicks(wBase, 25, () => ({ 1: { pitch: 1 }, 2: {} }));
  runTicks(wSmoke, 25, () => ({ 1: { pitch: 1 }, 2: {} }));
  const basePitch = Quat.toEulerYawPitchRoll(wBase.getAircraft(1).quat).pitch;
  const smokePitch = Quat.toEulerYawPitchRoll(wSmoke.getAircraft(1).quat).pitch;
  assert.ok(Math.abs(smokePitch - basePitch) < 0.01, `Smoke-only mode must not degrade pitch (${smokePitch.toFixed(3)} vs ${basePitch.toFixed(3)})`);
});

test('HP 0 parachute mode spawns descending parachute and respawns', () => {
  const w = new WorldState({ rules: { downedMode: 'parachute' } });
  const p1 = w.getAircraft(1);
  const p2 = w.getAircraft(2);
  w.applyDamage(p2, p1.id, p2.maxHp + 10, 'fuselage', { ...p2.pos });

  const snap = w.consumeSnapshot();
  const killEvt = snap.events.find((e) => e.type === 'kill' && e.targetId === p2.id);
  assert.ok(killEvt, 'expected kill event');
  assert.equal(killEvt.mode, 'parachute');
  assert.equal(p2.alive, false);
  assert.equal(p2.downedState, 'parachute');
  assert.ok(p2.parachutePos);
  const startY = p2.parachutePos.y;

  runTicks(w, 60 * 2, () => ({ 1: {}, 2: {} }));
  assert.ok(p2.parachutePos.y < startY - 5, `Expected parachute to descend (${p2.parachutePos.y.toFixed(1)} vs ${startY.toFixed(1)})`);

  runTicks(w, 60 * 2, () => ({ 1: {}, 2: {} }));
  assert.equal(p2.alive, true, 'expected respawn after countdown');
  assert.equal(p2.downedState, 'none');
  assert.equal(p2.parachutePos, null);
});

test('HP 0 RTB mode is invulnerable, ignored by AI, auto-lands & repairs both landplane and seaplane', () => {
  // 1. Landplane (Blue Mustang) RTB
  const wLand = new WorldState({ startMode: 'air', rules: { downedMode: 'rtb', enablePartDamage: true } });
  const p1 = wLand.getAircraft(1);
  const p2 = wLand.getAircraft(2);
  wLand.applyDamage(p1, p2.id, 30, 'tail', { ...p1.pos });
  wLand.applyDamage(p1, p2.id, p1.hp + 5, 'fuselage', { ...p1.pos });

  assert.equal(p1.alive, true);
  assert.equal(p1.rtbMode, true);
  assert.equal(p1.downedState, 'rtb');
  assert.equal(p2.kills, 1);
  assert.equal(p1.deaths, 1);
  assert.equal(selectBestTarget(p2, wLand), null, 'AI must ignore aircraft in RTB mode');

  // Verify invulnerability during RTB
  const snap0 = wLand.consumeSnapshot();
  assert.equal(snap0.events.find((e) => e.type === 'kill')?.mode, 'rtb');
  wLand.applyDamage(p1, p2.id, 50, 'engine', { ...p1.pos });
  assert.equal(p1.rtbMode, true);
  assert.equal(p1.alive, true);

  let sawLandRtbComplete = false;
  for (let i = 0; i < 60 * 75; i++) {
    wLand.step(SIM_DT, { 1: {}, 2: {} });
    const s = wLand.consumeSnapshot();
    if (s.events.some((e) => e.type === 'rtbComplete' && e.playerId === 1)) {
      sawLandRtbComplete = true;
      break;
    }
  }
  assert.equal(sawLandRtbComplete, true, `Expected landplane RTB to complete (phase=${p1.rtbPhase}, pos=${JSON.stringify(p1.pos)})`);
  assert.equal(p1.rtbMode, false);
  assert.equal(p1.hp, p1.maxHp);
  assert.equal(p1.partDamage.tail, 0);
  assert.equal(p1.smokeLevel, 0);

  // 2. Seaplane (Red Savoia) RTB to sea lane
  const wSea = new WorldState({ startMode: 'air', rules: { downedMode: 'rtb', enablePartDamage: true } });
  wSea.setAircraftType(2, 'savoia');
  const s1 = wSea.getAircraft(1);
  const s2 = wSea.getAircraft(2);
  wSea.applyDamage(s2, s1.id, s2.maxHp + 5, 'fuselage', { ...s2.pos });
  assert.equal(s2.rtbMode, true);
  let sawSeaRtbComplete = false;
  for (let i = 0; i < 60 * 75; i++) {
    wSea.step(SIM_DT, { 1: {}, 2: {} });
    const s = wSea.consumeSnapshot();
    if (s.events.some((e) => e.type === 'rtbComplete' && e.playerId === 2)) {
      sawSeaRtbComplete = true;
      break;
    }
  }
  assert.equal(sawSeaRtbComplete, true, `Expected seaplane RTB to complete (phase=${s2.rtbPhase}, pos=${JSON.stringify(s2.pos)})`);
  assert.equal(s2.rtbMode, false);
  assert.equal(s2.hp, s2.maxHp);
  assert.equal(s2.onWater, true);
});

test('legacy downedMode auto safely sanitizes to rtb (only parachute and rtb remain)', () => {
  const wLegacy = new WorldState({ startMode: 'air', rules: { downedMode: 'auto' } });
  assert.equal(wLegacy.rules.downedMode, 'rtb');
  const san = sanitizeConfig({ downedMode: 'auto' });
  assert.equal(san.downedMode, 'rtb');
  assert.equal(sanitizeConfig({ downedMode: 'parachute' }).downedMode, 'parachute');
  const a1 = wLegacy.getAircraft(1);
  const a2 = wLegacy.getAircraft(2);
  a2.agl = 40;
  wLegacy.applyDamage(a2, a1.id, a2.maxHp * 2, 'engine', { ...a2.pos });
  assert.equal(a2.rtbMode, true, 'rtb mode must always enter RTB even on low-alt overkill');
  assert.equal(a2.downedState, 'rtb');
});

test('WorldState.applyCustomSlots supports 2-4 custom aircraft slots and LocalSimTransport runs them', async () => {
  const w = new WorldState({ startMode: 'air' });
  assert.equal(w.applyCustomSlots([{ aircraftType: 'mustang', controller: 'human' }]), false, 'need at least 2 slots');
  assert.equal(w.applyCustomSlots([
    { aircraftType: 'mustang', controller: 'human' },
    { aircraftType: 'zero', controller: 'human' },
    { aircraftType: 'spitfire', controller: 'ai' },
    { aircraftType: 'me263', controller: 'ai' },
  ]), true);
  assert.equal(w.aircraft.length, 4);
  assert.deepEqual(w.aircraft.map((a) => [a.team, a.aircraftType, a.controller]), [
    ['blue', 'mustang', 'human'],
    ['red', 'zero', 'human'],
    ['blue', 'spitfire', 'ai'],
    ['red', 'me263', 'ai'],
  ]);

  const sim = new LocalSimTransport({
    startMode: 'runway',
    customSlots: [
      { aircraftType: 'p38', controller: 'human' },
      { aircraftType: 'fw190', controller: 'ai' },
      { aircraftType: 'shinden', controller: 'ai' },
    ],
    rules: { enablePartDamage: false, downedMode: 'rtb' },
  });
  const received = [];
  sim.addEventListener('message', (ev) => received.push(JSON.parse(ev.data)));
  try {
    sim.send(JSON.stringify({ type: 'hello', role: 'split', slotIds: [1, 2], spectatorPanes: 0 }));
    await new Promise((r) => setTimeout(r, 100));
    const st = received.filter((m) => m.type === 'state').at(-1);
    assert.ok(st, 'expected state from LocalSimTransport');
    assert.equal(st.aircraft.length, 3);
    assert.equal(st.aircraft[0].aircraftType, 'p38');
    assert.equal(st.aircraft[2].aircraftType, 'shinden');
    assert.equal(st.rules.enablePartDamage, false);
    assert.equal(st.rules.downedMode, 'rtb');
  } finally {
    sim.close();
  }
});

test('config.js persists spectatorMode cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop-duel-spec-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    assert.equal(loadConfig(cfgPath).spectatorMode, 'broadcast');
    const savedBroadcast = saveConfig({ spectatorMode: 'broadcast' }, cfgPath);
    assert.equal(savedBroadcast.spectatorMode, 'broadcast');
    assert.equal(loadConfig(cfgPath).spectatorMode, 'broadcast');
    const saved = saveConfig({ spectatorMode: 'split4' }, cfgPath);
    assert.equal(saved.spectatorMode, 'split4');
    assert.equal(loadConfig(cfgPath).spectatorMode, 'split4');
    const clamped = sanitizeConfig({ spectatorMode: 'invalid' }, saved);
    assert.equal(clamped.spectatorMode, 'split4');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket lobby matching (joinLobby, setReady, balanceTeams, launchMatch, startQuickMatch) & LAN rules beacon', async () => {
  const discPort = 41305;
  const hostA = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: true,
    discoveryPort: discPort,
    serverName: 'Rules Host',
    lanAdvertise: true,
  });
  const hostB = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: true,
    discoveryPort: discPort,
    serverName: 'Rules Viewer',
    lanAdvertise: true,
  });

  const ws1 = new WebSocket(`ws://127.0.0.1:${hostA.port}`);
  const ws2 = new WebSocket(`ws://127.0.0.1:${hostA.port}`);
  const rec1 = [];
  const rec2 = [];
  ws1.on('message', (d) => rec1.push(JSON.parse(d.toString())));
  ws2.on('message', (d) => rec2.push(JSON.parse(d.toString())));

  try {
    // Verify LAN beacon carries rules
    const lanRes = await fetch(`http://127.0.0.1:${hostB.port}/api/lan-servers?scan=1`);
    const lanData = await lanRes.json();
    const peerA = lanData.servers.find((s) => s.serverName === 'Rules Host');
    assert.ok(peerA && peerA.rules, `Expected peerA with rules in LAN discovery, got ${JSON.stringify(lanData.servers)}`);
    assert.equal(typeof peerA.rules.enablePartDamage, 'boolean');
    assert.equal(peerA.rules.downedMode, 'parachute');

    await Promise.all([
      ws1.readyState === WebSocket.OPEN
        ? Promise.resolve()
        : new Promise((res, rej) => { ws1.once('open', res); ws1.once('error', rej); }),
      ws2.readyState === WebSocket.OPEN
        ? Promise.resolve()
        : new Promise((res, rej) => { ws2.once('open', res); ws2.once('error', rej); }),
    ]);

    ws1.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
    ws2.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
    ws1.send(JSON.stringify({ type: 'joinLobby', name: '', aircraftType: 'spitfire', ready: false }));
    ws2.send(JSON.stringify({ type: 'joinLobby', name: 'VIPER', aircraftType: 'fw190', ready: true, isMobile: true }));
    await new Promise((r) => setTimeout(r, 180));

    const joined1 = rec1.filter((m) => m.type === 'lobbyJoined').at(-1);
    const joined2 = rec2.filter((m) => m.type === 'lobbyJoined').at(-1);
    assert.ok(joined1 && /^PILOT-\d{2}$/.test(joined1.name), `Expected auto random callsign, got ${JSON.stringify(joined1)}`);
    assert.equal(joined1.aircraftType, 'spitfire');
    assert.equal(joined1.isMobile, false);
    assert.equal(joined2.name, 'VIPER');
    assert.equal(joined2.ready, true);
    assert.equal(joined2.isMobile, true);

    ws1.send(JSON.stringify({ type: 'setReady', ready: true }));
    ws1.send(JSON.stringify({ type: 'balanceTeams' }));
    await new Promise((r) => setTimeout(r, 150));

    const latestState = rec1.filter((m) => m.type === 'state').at(-1);
    assert.ok(latestState?.clients?.readyCount >= 2, `Expected readyCount >= 2, got ${JSON.stringify(latestState?.clients)}`);
    assert.ok(latestState?.clients?.mobileCount >= 1, `Expected mobileCount >= 1, got ${JSON.stringify(latestState?.clients)}`);
    const viperAc = latestState?.aircraft?.find((a) => a.name === 'VIPER');
    assert.equal(viperAc?.isMobile, true, 'expected VIPER slot snapshot to report isMobile: true');

    // Toggle mobile declaration off, then verify leaveLobby resets it
    ws2.send(JSON.stringify({ type: 'setMobile', isMobile: false }));
    await new Promise((r) => setTimeout(r, 80));
    const joined2Off = rec2.filter((m) => m.type === 'lobbyJoined').at(-1);
    assert.equal(joined2Off?.isMobile, false, 'expected setMobile false to update lobbyJoined');

    ws2.send(JSON.stringify({ type: 'setMobile', isMobile: true }));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(hostA.world.getAircraft(joined2.slotId)?.isMobile, true);
    ws2.send(JSON.stringify({ type: 'leaveLobby' }));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(hostA.world.getAircraft(joined2.slotId)?.isMobile, false, 'expected leaveLobby to clear isMobile');
    ws2.send(JSON.stringify({ type: 'joinLobby', name: 'VIPER', aircraftType: 'fw190', ready: true, isMobile: true }));
    await new Promise((r) => setTimeout(r, 80));

    ws1.send(JSON.stringify({ type: 'launchMatch', spectatorMode: 'split2' }));
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(rec2.some((m) => m.type === 'matchStarted' && m.spectatorMode === 'split2'), 'expected matchStarted broadcast');

    ws1.send(JSON.stringify({
      type: 'startQuickMatch',
      startMode: 'air',
      rules: { enablePartDamage: false, downedMode: 'rtb' },
      slots: [
        { aircraftType: 'mustang', controller: 'human' },
        { aircraftType: 'zero', controller: 'human' },
        { aircraftType: 'spitfire', controller: 'ai' },
        { aircraftType: 'fw190', controller: 'ai' },
      ],
    }));
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(hostA.world.aircraft.length, 4);
    assert.equal(hostA.world.rules.enablePartDamage, false);
    assert.equal(hostA.world.rules.downedMode, 'rtb');
  } finally {
    ws1.close();
    ws2.close();
    await hostB.close();
    await hostA.close();
  }
});

test('startQuickMatch resets runway & full fuel from empty air Me263, advertises capabilities, and avoids idle drain', async () => {
  const gs = await createGameServer({ port: 0, enableSdl: false, startMode: 'air' });
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
  const received = [];
  ws.on('message', (d) => received.push(JSON.parse(d.toString())));

  try {
    await new Promise((res, rej) => {
      if (ws.readyState === WebSocket.OPEN) return res();
      ws.once('open', res);
      ws.once('error', rej);
    });

    // Wait briefly for serverInfo
    await new Promise((r) => setTimeout(r, 80));
    const info = received.find((m) => m.type === 'serverInfo');
    assert.ok(info?.capabilities?.quickMatch === true, 'expected capabilities.quickMatch === true');

    // Simulate an already-drained airborne Me 263
    gs.world.setAircraftType(1, 'me263');
    const a1 = gs.world.getAircraft(1);
    a1.rocketFuel = 0;
    a1.rocketFuelEmpty = true;
    a1.onGround = false;

    // Send startQuickMatch with runway start
    ws.send(JSON.stringify({
      type: 'startQuickMatch',
      startMode: 'runway',
      rules: { enablePartDamage: true, downedMode: 'parachute' },
      slots: [
        { aircraftType: 'me263', controller: 'human' },
        { aircraftType: 'zero', controller: 'ai' },
      ],
    }));
    await new Promise((r) => setTimeout(r, 180));

    const ac1 = gs.world.getAircraft(1);
    assert.equal(gs.world.startMode, 'runway');
    assert.equal(ac1.onGround, true, 'expected Me 263 on runway after startQuickMatch');
    assert.equal(ac1.onRunway, true, 'expected Me 263 on paved runway');
    assert.equal(ac1.rocketFuel, 360, 'expected full 360s rocket fuel after startQuickMatch');
    assert.equal(ac1.rocketFuelEmpty, false, 'expected rocketFuelEmpty === false');

    // Verify no idle fuel drain when only lobby client is connected (0 active game/spectator clients)
    ac1.throttle = 1.0;
    ac1.throttleCmd = 1.0;
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(ac1.rocketFuel, 360, 'expected rocket fuel to stay topped up while idle with 0 game clients');
  } finally {
    ws.close();
    await gs.close();
  }
});

test('POST /api/restart advertises capability, broadcasts serverRestarting, and invokes onRestart once', async () => {
  let restartCalls = 0;
  const gs = await createGameServer({
    port: 0,
    enableSdl: false,
    onRestart: () => { restartCalls++; },
  });
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
  const received = [];
  ws.on('message', (d) => received.push(JSON.parse(d.toString())));

  try {
    await new Promise((res, rej) => {
      if (ws.readyState === WebSocket.OPEN) return res();
      ws.once('open', res);
      ws.once('error', rej);
    });

    const infoRes = await fetch(`http://127.0.0.1:${gs.port}/api/info`);
    const info = await infoRes.json();
    assert.equal(info.capabilities?.restart, true);

    const restartRes = await fetch(`http://127.0.0.1:${gs.port}/api/restart`, { method: 'POST' });
    assert.equal(restartRes.status, 200);
    const data = await restartRes.json();
    assert.equal(data.ok, true);
    assert.equal(data.restarting, true);
    assert.equal(typeof data.targetPort, 'number');

    await new Promise((r) => setTimeout(r, 220));
    assert.equal(restartCalls, 1, 'expected onRestart callback to be invoked once');
    assert.ok(received.some((m) => m.type === 'serverRestarting'), 'expected WS serverRestarting broadcast');
  } finally {
    ws.close();
    await gs.close();
  }
});

test('enableLargeHitbox, enableBulletMagnetism, enableLowHp, and Assist sticky aim behave as configured', () => {
  // 1. Enlarged hitbox: bullet passing 1.8m above fuselage center (radius 1.45m, scaled 2.10m) hits ONLY when enableLargeHitbox=true
  const runNearMiss = (enableLargeHitbox) => {
    const w = new WorldState({ rules: { enableLargeHitbox, enableLowHp: false } });
    const t = w.getAircraft(2);
    t.pos = { x: 0, y: 900, z: -200 };
    t.vel = { x: 0, y: 0, z: 0 };
    t.quat = Quat.identity();
    const hp0 = t.hp;
    w.spawnProjectile({
      kind: 'bullet',
      ownerId: 1,
      ownerTeam: 'blue',
      pos: { x: 0, y: 901.85, z: -190 },
      prevPos: { x: 0, y: 901.85, z: -190 },
      vel: { x: 0, y: 0, z: -800 },
      life: 1.0,
      drag: 0,
      damage: 20,
      tracer: true,
    });
    w.step(SIM_DT, { 1: {}, 2: {} });
    return hp0 - t.hp;
  };
  assert.ok(runNearMiss(true) > 0, 'expected near-miss to hit with enableLargeHitbox=true');
  assert.equal(runNearMiss(false), 0, 'expected near-miss to miss with enableLargeHitbox=false');

  // 2. Low-HP multiplier deals 1.45x damage
  const runDmg = (enableLowHp) => {
    const w = new WorldState({ rules: { enableLowHp, enableLargeHitbox: false } });
    const t = w.getAircraft(2);
    t.pos = { x: 0, y: 900, z: -200 };
    t.vel = { x: 0, y: 0, z: 0 };
    t.quat = Quat.identity();
    const hp0 = t.hp;
    w.spawnProjectile({
      kind: 'bullet',
      ownerId: 1,
      ownerTeam: 'blue',
      pos: { x: 0, y: 900.05, z: -195 },
      prevPos: { x: 0, y: 900.05, z: -195 },
      vel: { x: 0, y: 0, z: -800 },
      life: 1.0,
      drag: 0,
      damage: 20,
      tracer: true,
    });
    w.step(SIM_DT, { 1: {}, 2: {} });
    return hp0 - t.hp;
  };
  const baseDmg = runDmg(false);
  const lowHpDmg = runDmg(true);
  assert.ok(lowHpDmg > baseDmg * 1.4 && lowHpDmg < baseDmg * 1.5, `Expected 1.45x damage (${lowHpDmg} vs ${baseDmg})`);

  // 3. Soft bullet magnetism bends human shots toward target with 400m-600m taper, NOT when disabled, AI, or >600m
  const measureBulletX = (enableBulletMagnetism, controller, dist = 250) => {
    const origRandom = Math.random;
    Math.random = () => 0.5;
    try {
      const w = new WorldState({ rules: { enableBulletMagnetism } });
      const shooter = w.getAircraft(1);
      const target = w.getAircraft(2);
      shooter.controller = controller;
      shooter.pos = { x: 0, y: 900, z: 0 };
      shooter.vel = { x: 0, y: 0, z: -100 };
      shooter.quat = Quat.identity();
      // Place target 2.5 deg to the right at `dist`
      target.pos = { x: Math.tan((2.5 * Math.PI) / 180) * dist, y: 900, z: -dist };
      target.vel = { x: 0, y: 0, z: -100 };
      target.quat = Quat.identity();
      w.step(SIM_DT, { 1: { firePrimary: true }, 2: {} });
      return w.projectiles.reduce((sum, p) => sum + p.vel.x, 0) / Math.max(1, w.projectiles.length);
    } finally {
      Math.random = origRandom;
    }
  };
  const magHuman250 = measureBulletX(true, 'human', 250);
  const noMagHuman250 = measureBulletX(false, 'human', 250);
  const magAi250 = measureBulletX(true, 'ai', 250);
  assert.ok(magHuman250 > noMagHuman250 + 8, `Expected magnetism to bend shot right at 250m (${magHuman250.toFixed(1)} vs ${noMagHuman250.toFixed(1)})`);
  assert.ok(magAi250 < magHuman250 - 5, `Expected AI shot NOT to use human magnetism (${magAi250.toFixed(1)} vs ${magHuman250.toFixed(1)})`);

  const magHuman500 = measureBulletX(true, 'human', 500);
  const noMagHuman500 = measureBulletX(false, 'human', 500);
  const magHuman650 = measureBulletX(true, 'human', 650);
  const noMagHuman650 = measureBulletX(false, 'human', 650);
  const bend250 = magHuman250 - noMagHuman250;
  const bend500 = magHuman500 - noMagHuman500;
  assert.ok(bend500 > 2 && bend500 < bend250 * 0.75, `Expected tapered magnetism at 500m (${bend500.toFixed(2)} vs 250m ${bend250.toFixed(2)})`);
  assert.ok(Math.abs(magHuman650 - noMagHuman650) < 0.01, `Expected zero magnetism beyond 600m (${magHuman650.toFixed(3)} vs ${noMagHuman650.toFixed(3)})`);

  // 4. Sticky aim is controlled independently by enableStickyAim (even when allowAssist=false) and tapers 400m-600m
  const measureElevator = (enableStickyAim) => {
    const w = new WorldState({ rules: { allowAssist: false, enableStickyAim } });
    const shooter = w.getAircraft(1);
    const target = w.getAircraft(2);
    shooter.pos = { x: 0, y: 900, z: 0 };
    shooter.vel = { x: 0, y: 0, z: -120 };
    shooter.quat = Quat.identity();
    target.pos = { x: 2, y: 902, z: -250 };
    target.vel = { x: 0, y: 0, z: -120 };
    runTicks(w, 12, () => ({ 1: { pitch: 0.8 }, 2: {} }));
    return Math.abs(shooter.elevator);
  };
  const elWithSticky = measureElevator(true);
  const elNoSticky = measureElevator(false);
  assert.ok(elWithSticky < elNoSticky * 0.85, `Expected enableStickyAim to damp pitch deflection independently (${elWithSticky.toFixed(3)} vs ${elNoSticky.toFixed(3)})`);

  const stickyAtDist = (dist) => {
    const w = new WorldState({ rules: { enableStickyAim: true } });
    const shooter = w.getAircraft(1);
    const target = w.getAircraft(2);
    shooter.pos = { x: 0, y: 900, z: 0 };
    shooter.vel = { x: 0, y: 0, z: -120 };
    shooter.quat = Quat.identity();
    target.pos = { x: 2, y: 902, z: -dist };
    target.vel = { x: 0, y: 0, z: -120 };
    return w._computeStickyAim(shooter, {});
  };
  const sticky250 = stickyAtDist(250);
  const sticky500 = stickyAtDist(500);
  const sticky650 = stickyAtDist(650);
  assert.ok(sticky250 && sticky250.strength > 0.85, `Expected strong sticky aim at 250m (${sticky250?.strength})`);
  assert.ok(sticky500 && sticky500.strength > 0.35 && sticky500.strength < sticky250.strength * 0.65, `Expected tapered sticky aim at 500m (${sticky500?.strength} vs ${sticky250?.strength})`);
  assert.equal(sticky650, null, 'Expected sticky aim to be null beyond 600m');

  // 5. Infinite ammo keeps gun ammo full while firing
  const wInf = new WorldState({ rules: { enableInfiniteAmmo: true } });
  const infAc = wInf.getAircraft(1);
  const infMax = infAc.weapons[0].maxAmmo;
  runTicks(wInf, 20, () => ({ 1: { firePrimary: true }, 2: {} }));
  assert.equal(infAc.weapons[0].ammo, infMax, 'Infinite ammo must never decrement gun ammo');
  assert.ok(infAc.shotsFired > 0, 'Infinite ammo must still fire bullets');

  const wFin = new WorldState({ rules: { enableInfiniteAmmo: false } });
  const finAc = wFin.getAircraft(1);
  const finMax = finAc.weapons[0].maxAmmo;
  runTicks(wFin, 20, () => ({ 1: { firePrimary: true }, 2: {} }));
  assert.ok(finAc.weapons[0].ammo < finMax, 'Finite ammo must decrement gun ammo');
});

test('match timer, kill limit, stats/score result, MVP, and rematch work end-to-end', () => {
  // 1. Time-limit match end with combat stats
  const wTime = new WorldState({ startMode: 'air', rules: { matchTimeSec: 2, killLimit: 0 } });
  const p1 = wTime.getAircraft(1);
  const p2 = wTime.getAircraft(2);
  p1.pos = { x: 0, y: 900, z: 0 };
  p1.vel = { x: 0, y: 0, z: -110 };
  p1.quat = Quat.identity();
  p2.pos = { x: 0, y: 900, z: -180 };
  p2.vel = { x: 0, y: 0, z: -110 };
  p2.quat = Quat.identity();

  // Fire a short burst so shotsFired / shotsHit / damageDealt are recorded
  wTime.step(SIM_DT, { 1: { firePrimary: true }, 2: {} });
  wTime.applyDamage(p2, p1.id, 35, 'fuselage', { ...p2.pos });
  for (let i = 0; i < 60 * 2 + 5; i++) {
    wTime.step(SIM_DT, { 1: {}, 2: {} });
  }
  const snapT = wTime.consumeSnapshot();
  assert.equal(snapT.match.ended, true);
  assert.equal(snapT.match.result.endReason, 'time');
  assert.equal(snapT.match.result.winner, 'blue');
  assert.equal(snapT.match.result.mvpId, 1);
  const row1 = snapT.match.result.players[0];
  assert.equal(row1.id, 1);
  assert.ok(row1.shotsFired >= 2);
  assert.ok(row1.shotsHit >= 1);
  assert.ok(row1.damageDealt >= 35);
  assert.ok(row1.accuracy > 0 && row1.score > 0);

  // Rematch resets stats & resumes
  wTime.resetMatch();
  const snapAfter = wTime.consumeSnapshot();
  assert.equal(snapAfter.match.ended, false);
  assert.equal(snapAfter.match.result, null);
  assert.equal(wTime.getAircraft(1).shotsFired, 0);
  assert.equal(wTime.getAircraft(1).damageDealt, 0);

  // 2. Kill-limit match end
  const wKill = new WorldState({ startMode: 'air', rules: { matchTimeSec: 0, killLimit: 1, downedMode: 'parachute' } });
  const k1 = wKill.getAircraft(1);
  const k2 = wKill.getAircraft(2);
  wKill.applyDamage(k2, k1.id, k2.maxHp + 10, 'fuselage', { ...k2.pos });
  wKill.step(SIM_DT, { 1: {}, 2: {} });
  const snapK = wKill.consumeSnapshot();
  assert.equal(snapK.match.ended, true);
  assert.equal(snapK.match.result.endReason, 'kill_limit');
  assert.equal(snapK.match.result.winner, 'blue');
});

test('per-slot AI skill and tactics persist and drive distinct behavior', () => {
  const w = new WorldState({ startMode: 'air' });
  w.applyCustomSlots([
    { aircraftType: 'mustang', controller: 'ai', aiSkill: 'rookie', aiTactic: 'passive' },
    { aircraftType: 'zero', controller: 'ai', aiSkill: 'ace', aiTactic: 'bnz' },
  ]);
  const a1 = w.getAircraft(1);
  const a2 = w.getAircraft(2);
  assert.equal(a1.aiSkill, 'rookie');
  assert.equal(a1.aiTactic, 'passive');
  assert.equal(a2.aiSkill, 'ace');
  assert.equal(a2.aiTactic, 'bnz');

  // Passive tactic never fires even when aligned
  a1.pos = { x: 0, y: 900, z: 0 };
  a1.quat = Quat.identity();
  a2.pos = { x: 0, y: 900, z: -200 };
  const passiveIn = computeAiInput(a1, a2, w, SIM_DT);
  assert.equal(passiveIn.firePrimary, false);

  // BnZ tactic climbs when below enemy at medium-long range
  a2.pos = { x: 0, y: 700, z: -800 };
  a2.vel = { x: 0, y: 0, z: 120 };
  a2.quat = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI);
  a1.pos = { x: 0, y: 1000, z: 0 };
  const bnzIn = computeAiInput(a2, a1, w, SIM_DT);
  assert.ok(bnzIn.pitch > 0.15, `Expected BnZ AI below enemy to pitch up/climb, got ${bnzIn.pitch.toFixed(3)}`);

  // setSlotAiProfile updates live
  assert.equal(w.setSlotAiProfile(1, { aiSkill: 'veteran', aiTactic: 'aggressive' }), true);
  assert.equal(a1.aiSkill, 'veteran');
  assert.equal(a1.aiTactic, 'aggressive');
  assert.equal(a1.passiveTarget, false);

  // Rookie vs Ace range difference (600m straight ahead: Ace fires, Rookie holds fire because maxRange=480)
  a1.pos = { x: 0, y: 900, z: 0 };
  a1.vel = { x: 0, y: 0, z: -120 };
  a1.quat = Quat.identity();
  a2.pos = { x: 0, y: 900, z: -600 };
  a2.vel = { x: 0, y: 0, z: -120 };
  a2.quat = Quat.identity();
  w.setSlotAiProfile(1, { aiSkill: 'rookie', aiTactic: 'dogfight' });
  const rookieIn = computeAiInput(a1, a2, w, SIM_DT);
  w.setSlotAiProfile(1, { aiSkill: 'ace', aiTactic: 'dogfight' });
  const aceIn = computeAiInput(a1, a2, w, SIM_DT);
  assert.equal(rookieIn.firePrimary, false, 'Rookie must hold fire at 600m (>480m)');
  assert.equal(aceIn.firePrimary, true, 'Ace should open fire at 600m (<=840m)');
});

test('redesigned archipelago map: central volcano, 4 flat runway islands, 4 parallel neutral seaplane lanes, neutral RTB, and 4-plane single-runway takeoff', () => {
  // 1. Central volcano at (0,0) with crater rim > 300m and center height > 120m
  const centerH = getTerrainHeight(0, 0);
  const rimH = Math.max(
    getTerrainHeight(310, 0),
    getTerrainHeight(-310, 0),
    getTerrainHeight(0, 310),
    getTerrainHeight(0, -310)
  );
  assert.ok(centerH > 120, `Expected central volcano center height > 120m, got ${centerH.toFixed(1)}`);
  assert.ok(rimH > 300, `Expected crater rim height > 300m, got ${rimH.toFixed(1)}`);

  // 2. Exactly 4 flat runway islands evenly spaced at R=2800m
  const rwIslands = getRunwayIslands();
  assert.equal(rwIslands.length, 4);
  for (const isl of rwIslands) {
    const rw = isl.runway;
    const dist = Math.hypot(isl.x, isl.z);
    assert.ok(Math.abs(dist - 2800) < 1, `${isl.id} should sit at R=2800m, got ${dist.toFixed(1)}`);
    assert.equal(getTerrainHeight(rw.x, rw.z), rw.elevation, `${isl.id} center must be flat`);
    // Sample plateau offsets in runway-local space
    const cosH = Math.cos(rw.heading);
    const sinH = Math.sin(rw.heading);
    for (const [lx, lz] of [[-80, -350], [80, -350], [-80, 350], [80, 350], [0, 440], [0, -440]]) {
      const wx = rw.x + lx * cosH + lz * sinH;
      const wz = rw.z - lx * sinH + lz * cosH;
      assert.equal(getTerrainHeight(wx, wz), rw.elevation, `${isl.id} plateau offset (${lx},${lz}) must be flat`);
    }
    // 4-aircraft column fits on paved runway
    for (let s = 0; s < 4; s++) {
      const sp = getRunwaySpawnAt(isl.id, s, false);
      assert.ok(getRunwaySurfaceAt(sp.pos.x, sp.pos.z), `${isl.id} slot ${s} must sit on paved runway`);
    }
  }

  // 3. Exactly 4 parallel neutral seaplane lanes strictly over open sea
  assert.equal(SEAPLANE_ZONES.length, 4);
  for (const z of SEAPLANE_ZONES) {
    assert.equal(z.team, undefined, `${z.id} must be neutral (no team property)`);
    const paired = rwIslands.find((isl) => isl.id === z.airfieldId);
    assert.ok(paired, `${z.id} must reference a valid runway island`);
    assert.equal(z.heading, paired.runway.heading, `${z.id} must be parallel to ${paired.id}`);
    assert.equal(getTerrainHeight(z.x, z.z), 0, `${z.id} center must be open sea`);
    const cosH = Math.cos(z.heading || 0);
    const sinH = Math.sin(z.heading || 0);
    for (const [lx, lz] of [[-z.width * 0.5, -z.length * 0.5], [z.width * 0.5, -z.length * 0.5], [-z.width * 0.5, z.length * 0.5], [z.width * 0.5, z.length * 0.5]]) {
      const wx = z.x + lx * cosH + lz * sinH;
      const wz = z.z - lx * sinH + lz * cosH;
      assert.equal(getTerrainHeight(wx, wz), 0, `${z.id} corner (${lx},${lz}) must be open sea`);
    }
    for (let s = 0; s < 4; s++) {
      const sp = getSeaplaneSpawnAt(z.id, s, false);
      assert.equal(getTerrainHeight(sp.pos.x, sp.pos.z), 0, `${z.id} slot ${s} must be open sea`);
      assert.ok(getSeaplaneZoneAt(sp.pos.x, sp.pos.z), `${z.id} slot ${s} must be inside zone`);
    }
  }

  // 4. Neutral RTB chooses the nearest runway regardless of team
  assert.equal(getNearestRunway(2600, 0).island.id, 'airfield_east');
  assert.equal(getNearestRunway(-2600, 0).island.id, 'airfield_west');
  const wRtb = new WorldState({ startMode: 'air', rules: { downedMode: 'rtb' } });
  const blueAc = wRtb.getAircraft(1);
  const redAc = wRtb.getAircraft(2);
  blueAc.pos = { x: 2600, y: 500, z: 0 };
  redAc.pos = { x: -2600, y: 500, z: 0 };
  wRtb.applyDamage(blueAc, redAc.id, blueAc.maxHp + 5, 'fuselage', { ...blueAc.pos });
  wRtb.applyDamage(redAc, blueAc.id, redAc.maxHp + 5, 'fuselage', { ...redAc.pos });
  wRtb.step(SIM_DT, { 1: {}, 2: {} });
  assert.equal(blueAc.rtbBaseId, 'airfield_east', 'Blue aircraft near East Airbase should RTB to East Airbase');
  assert.equal(redAc.rtbBaseId, 'airfield_west', 'Red aircraft near West Airbase should RTB to West Airbase');

  // 5. 4 aircraft lined up on a single runway take off cleanly under AI control
  const w4 = new WorldState({ startMode: 'runway' });
  w4.applyCustomSlots([
    { aircraftType: 'mustang', controller: 'ai' },
    { aircraftType: 'zero', controller: 'ai' },
    { aircraftType: 'spitfire', controller: 'ai' },
    { aircraftType: 'fw190', controller: 'ai' },
  ]);
  // Put all 4 on airfield_north in a single column (same blue team behavior)
  w4.aircraft.forEach((ac, idx) => {
    const sp = getRunwaySpawnAt('airfield_north', idx, false);
    ac.team = 'blue';
    ac.pos = { ...sp.pos };
    const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, sp.headingRad);
    const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, 0.14);
    ac.quat = Quat.normalize(Quat.multiply(qYaw, qPitch));
    ac.vel = { x: 0, y: 0, z: 0 };
    ac.airspeed = 0;
    ac.onGround = true;
    ac.onRunway = true;
    ac.gearPos = 1;
    ac.gearTarget = 1;
  });
  for (let i = 0; i < 60 * 50; i++) {
    const inputs = {};
    for (const ac of w4.aircraft) {
      inputs[ac.id] = computeAiInput(ac, null, w4, SIM_DT);
    }
    w4.step(SIM_DT, inputs);
  }
  for (const ac of w4.aircraft) {
    assert.equal(ac.alive, true, `${ac.name} should survive 4-plane single-runway takeoff`);
    assert.equal(ac.onGround, false, `${ac.name} should be airborne after 4-plane single-runway takeoff`);
  }
});

test('cycleTarget latches and consumes cleanly in InputManager and LocalSimTransport', async () => {
  // 1. InputManager latching and single consumption
  const im = new InputManager();
  im.ingestRemoteInput(1, { source: 'gamepad', cycleTarget: true });
  im.ingestRemoteInput(1, { source: 'gamepad', cycleTarget: false });
  const polled1 = im.poll([1, 2], [1, 2]);
  assert.equal(polled1[1].cycleTarget, true, 'Expected cycleTarget edge to latch until consumed');
  const polled2 = im.poll([1, 2], [1, 2]);
  assert.equal(polled2[1].cycleTarget, false, 'Expected cycleTarget edge to clear after consumption');
  im.close();

  // 2. LocalSimTransport forwards cycleTarget into uiActions
  const sim = new LocalSimTransport({ startMode: 'air', preset: 'solo' });
  const states = [];
  sim.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'state') states.push(m);
  });
  try {
    sim.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1 }));
    sim.send(JSON.stringify({ type: 'input', playerId: 1, source: 'gamepad', cycleTarget: true }));
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(states.some((s) => s.uiActions?.[1]?.cycleTarget === true), 'Expected LocalSimTransport to forward cycleTarget in uiActions');
  } finally {
    sim.close();
  }
});

test('game mode 1 (balloon): 20 fixed scramble balloons, no respawn, PvP off, balloons_cleared end & draw handling', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'balloon', matchTimeSec: 180 } });
  const p1 = w.getAircraft(1);
  const p2 = w.getAircraft(2);
  assert.equal(w.modeManager.balloons.length, 20);
  assert.ok(w.modeManager.balloons.every((b) => b.alive && b.team === 'scramble' && b.r === 17));
  assert.ok(w.modeManager.balloons.every((b) => !getRunwaySurfaceAt(b.pos.x, b.pos.z)));

  // 1. Shoot balloon #0 -> popped count increments, balloon stays dead (no respawn), remaining = 19
  const b0 = w.modeManager.balloons[0];
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: p1.id,
    ownerTeam: p1.team,
    pos: { x: b0.pos.x, y: b0.pos.y, z: b0.pos.z + 5 },
    prevPos: { x: b0.pos.x, y: b0.pos.y, z: b0.pos.z - 5 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 10,
    tracer: true,
  });
  w.step(SIM_DT, { 1: {}, 2: {} });
  let snap = w.consumeSnapshot();
  const pop0 = snap.events.find((e) => e.type === 'balloonPop' && e.method === 'gun');
  assert.ok(pop0, 'expected gun balloonPop event');
  assert.equal(pop0.popped, 1);
  assert.equal(pop0.remaining, 19);
  assert.equal(pop0.total, 20);
  assert.equal(snap.mode.players[1].popped, 1);
  assert.equal(snap.mode.players[1].score, 1);
  assert.equal(snap.mode.balloonsRemaining, 19);
  assert.equal(snap.mode.balloonsTotal, 20);
  assert.equal(w.modeManager.balloons.length, 20);
  assert.equal(w.modeManager.balloons[0].alive, false, 'popped balloon must NOT respawn');
  assert.equal(w.modeManager.balloons.filter((b) => b.alive).length, 19);

  // 2. PvP damage is disabled in balloon mode
  const hpBefore = p2.hp;
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: p1.id,
    ownerTeam: p1.team,
    pos: { x: p2.pos.x, y: p2.pos.y, z: p2.pos.z + 2 },
    prevPos: { x: p2.pos.x, y: p2.pos.y, z: p2.pos.z - 2 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 40,
    tracer: true,
  });
  w.step(SIM_DT, { 1: {}, 2: {} });
  assert.equal(p2.hp, hpBefore, 'PvP damage must be disabled in balloon mode');

  // 3. Ram remaining 19 balloons: P1 pops 11 more (total 12), P2 pops 8 (total 8) -> all cleared ends match!
  for (let i = 1; i <= 11; i++) {
    const b = w.modeManager.balloons[i];
    p1.pos = { ...b.pos };
    p1.vel = { x: 100, y: 0, z: 0 };
    w.modeManager.step(SIM_DT);
    assert.equal(b.alive, false);
  }
  for (let i = 12; i < 20; i++) {
    const b = w.modeManager.balloons[i];
    p2.pos = { ...b.pos };
    p2.vel = { x: 100, y: 0, z: 0 };
    w.modeManager.step(SIM_DT);
    assert.equal(b.alive, false);
  }
  assert.equal(w.modeManager.balloons.filter((b) => b.alive).length, 0);

  w.step(SIM_DT, { 1: {}, 2: {} });
  snap = w.consumeSnapshot();
  assert.equal(snap.match.ended, true);
  assert.equal(snap.match.result.endReason, 'balloons_cleared');
  assert.equal(snap.match.result.winner, p1.name);
  assert.equal(snap.match.result.mvpId, p1.id);
  assert.equal(snap.match.result.players[0].popped, 12);
  assert.equal(snap.match.result.players[0].modeStatText, '12個');
  assert.equal(snap.match.result.players[1].popped, 8);
  assert.equal(snap.mode.balloonsRemaining, 0);

  // 4. Reset restores all 20 balloons to alive: true
  w.resetMatch();
  const resetSnap = w.consumeSnapshot();
  assert.equal(resetSnap.match.ended, false);
  assert.equal(resetSnap.mode.players[1].popped, 0);
  assert.equal(resetSnap.mode.balloons.length, 20);
  assert.ok(w.modeManager.balloons.every((b) => b.alive));
  assert.equal(resetSnap.mode.balloonsRemaining, 20);

  // 5. 10-10 tie produces winner === 'DRAW'
  for (let i = 0; i < 10; i++) {
    const b = w.modeManager.balloons[i];
    p1.pos = { ...b.pos };
    p1.vel = { x: 100, y: 0, z: 0 };
    w.modeManager.step(SIM_DT);
  }
  for (let i = 10; i < 20; i++) {
    const b = w.modeManager.balloons[i];
    p2.pos = { ...b.pos };
    p2.vel = { x: 100, y: 0, z: 0 };
    w.modeManager.step(SIM_DT);
  }
  w.step(SIM_DT, { 1: {}, 2: {} });
  const tieSnap = w.consumeSnapshot();
  assert.equal(tieSnap.match.ended, true);
  assert.equal(tieSnap.match.result.endReason, 'balloons_cleared');
  assert.equal(tieSnap.match.result.winner, 'DRAW');
});

test('game mode 2 (king_hunt / ACE HUNT): vacant start, first-kill ACE, infinite ammo for ACE only, FFA damage, parachute/RTB transfer, self-crash vacancy, hold-time ranking', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'king_hunt', matchTimeSec: 5, downedMode: 'parachute' } });
  const p3 = w.addSlot({ team: 'blue', controller: 'human', aircraftType: 'mustang', name: 'P3-ALLY' });
  assert.ok(p3);
  const p1 = w.getAircraft(1); // blue
  const p2 = w.getAircraft(2); // red
  w.resetMatch();

  // 1. Starts vacant — nobody gets ACE points during takeoff and nobody has infinite ammo
  assert.equal(w.modeManager.kingId, null, 'ACE must start vacant on match reset');
  assert.equal(w.modeManager.hasInfiniteAmmo(p1), false);
  assert.equal(w.modeManager.hasInfiniteAmmo(p2), false);
  assert.equal(w.modeManager.hasInfiniteAmmo(p3), false);
  for (let i = 0; i < 60; i++) w.modeManager.step(SIM_DT);
  const startSnap = w.consumeSnapshot();
  assert.equal(startSnap.mode.kingId, null);
  assert.equal(startSnap.mode.players[p1.id].kingTime, 0);
  assert.equal(startSnap.mode.players[p2.id].kingTime, 0);
  assert.equal(startSnap.mode.players[p3.id].kingTime, 0);

  // 2. First kill crowns P1 as ACE and fully restores HP, ammo, part damage, engine & smoke
  p1.hp = 35;
  p1.weapons[0].ammo = 10;
  p1.partDamage = { engine: 0.7, tail: 0.6, wingLeft: 0.5, wingRight: 0.4, fuselage: 0.5 };
  p1.engineDamaged = true;
  p1.engineFailed = true;
  p1.smokeLevel = 0.9;
  p1.smokeType = 'fire';
  w.destroyAircraft(p2, p1.id, 'shot_down');
  assert.equal(w.modeManager.kingId, p1.id, 'first kill must crown the killer as ACE');
  assert.equal(p1.hp, p1.maxHp, 'claiming ACE must fully restore HP');
  assert.equal(p1.weapons[0].ammo, p1.weapons[0].maxAmmo, 'claiming ACE must fully restore ammo');
  assert.deepEqual(p1.partDamage, { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 }, 'claiming ACE must clear all partDamage');
  assert.equal(p1.engineDamaged, false);
  assert.equal(p1.engineFailed, false);
  assert.equal(p1.smokeLevel, 0);
  assert.equal(p1.smokeType, 'none');
  const firstEvt = w.consumeSnapshot().events.find((e) => e.type === 'kingChanged');
  assert.ok(firstEvt && firstEvt.kingId === p1.id && firstEvt.prevKingId === null);
  assert.equal(w.modeManager.hasInfiniteAmmo(p1), true, 'ACE must have infinite ammo');
  assert.equal(w.modeManager.hasInfiniteAmmo(p2), false, 'non-ACE must NOT have infinite ammo');
  assert.equal(w.modeManager.hasInfiniteAmmo(p3), false, 'non-ACE must NOT have infinite ammo');

  // ACE weapon ammo stays intact while firing
  const p1AmmoBefore = p1.weapons[0].ammo;
  p1.weapons[0].tryFire(p1, w);
  assert.equal(p1.weapons[0].ammo, p1AmmoBefore, 'ACE ammo should not decrement');
  const p3AmmoBefore = p3.weapons[0].ammo;
  p3.weapons[0].tryFire(p3, w);
  assert.ok(p3.weapons[0].ammo < p3AmmoBefore, 'non-ACE ammo should decrement');

  // 3. FFA damage: same-team P3 can damage P1!
  const hpBefore = p1.hp;
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: p3.id,
    ownerTeam: p3.team,
    pos: { x: p1.pos.x, y: p1.pos.y, z: p1.pos.z + 2 },
    prevPos: { x: p1.pos.x, y: p1.pos.y, z: p1.pos.z - 2 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 25,
    tracer: true,
  });
  w.step(SIM_DT, { 1: {}, 2: {}, 3: {} });
  assert.ok(p1.hp < hpBefore, 'same-team aircraft must deal FFA damage in king_hunt');

  // Accumulate hold time for P1 (1 second)
  for (let i = 0; i < 60; i++) w.modeManager.step(SIM_DT);
  assert.ok(w.consumeSnapshot().mode.players[p1.id].kingTime >= 0.9);

  // Respawn P2 cleanly so it can contest ACE
  w.resetAircraft(p2, true);

  // Crown transfer on parachute knockdown: P3 knocks down ACE P1 -> P3 becomes ACE and gets full restore
  p3.hp = 40;
  p3.weapons[0].ammo = 5;
  w.destroyAircraft(p1, p3.id, 'shot_down');
  assert.equal(w.modeManager.kingId, p3.id);
  assert.equal(p3.hp, p3.maxHp, 'taking ACE crown must fully restore HP');
  assert.equal(p3.weapons[0].ammo, p3.weapons[0].maxAmmo, 'taking ACE crown must fully restore ammo');
  const kcEvt = w.consumeSnapshot().events.find((e) => e.type === 'kingChanged');
  assert.ok(kcEvt && kcEvt.kingId === p3.id && kcEvt.prevKingId === p1.id);

  // Crown transfer on RTB knockdown: P2 knocks down ACE P3 -> P2 becomes ACE
  w.setRules({ downedMode: 'rtb' });
  p3.hp = 10;
  w.applyDamage(p3, p2.id, 30, 'fuselage', { ...p3.pos });
  assert.equal(p3.rtbMode, true);
  assert.equal(w.modeManager.kingId, p2.id);

  // 4. P2 holds crown for 2s, then self-crashes -> ACE becomes vacant (no points accrue)
  for (let i = 0; i < 120; i++) w.modeManager.step(SIM_DT);
  const p2TimeAtCrash = w.consumeSnapshot().mode.players[p2.id].kingTime;
  assert.ok(p2TimeAtCrash >= 1.9);
  w.destroyAircraft(p2, null, 'crash');
  assert.equal(w.modeManager.kingId, null, 'self-crash of ACE must vacate the crown');
  const vacateEvt = w.consumeSnapshot().events.find((e) => e.type === 'kingChanged');
  assert.ok(vacateEvt && vacateEvt.kingId === null && vacateEvt.prevKingId === p2.id);
  for (let i = 0; i < 60; i++) w.modeManager.step(SIM_DT);
  assert.equal(w.consumeSnapshot().mode.players[p2.id].kingTime, p2TimeAtCrash, 'no points should accrue while ACE is vacant');

  // Re-claim ACE on next kill after respawn
  w.resetAircraft(p1, true);
  w.resetAircraft(p2, true);
  w.destroyAircraft(p1, p2.id, 'shot_down');
  assert.equal(w.modeManager.kingId, p2.id, 'next kill while vacant must reclaim ACE');

  // Timeout ranks #1 P2 (~2s) ahead of P1 (~1s) and P3 (0s)
  w.matchElapsed = 5.1;
  w.step(SIM_DT, { 1: {}, 2: {}, 3: {} });
  const endSnap = w.consumeSnapshot();
  assert.equal(endSnap.match.ended, true);
  assert.equal(endSnap.match.result.mvpId, p2.id);
  assert.ok(endSnap.match.result.players[0].kingTime >= 1.9);
  assert.ok(endSnap.match.result.players[0].modeStatText.endsWith('秒'));
});

test('server max 8 slots and kickSlot / kickAll disconnect clients cleanly for tournament rotation', async () => {
  const srv = await createGameServer({ port: 0, enableSdl: false, enableDiscovery: false });
  const port = srv.port;

  const openWs = () => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
  const waitMsg = (ws, pred) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WS timeout')), 2000);
    const handler = (raw) => {
      const m = JSON.parse(raw.toString());
      if (pred(m)) {
        clearTimeout(t);
        ws.off('message', handler);
        resolve(m);
      }
    };
    ws.on('message', handler);
  });

  const admin = await openWs();
  const pWsList = [];
  try {
    // Fresh server starts with all unoccupied slots as AI
    assert.ok(srv.world.aircraft.every((a) => a.controller === 'ai'), 'fresh server slots should default to AI');

    const welcome = waitMsg(admin, (m) => m.type === 'welcome');
    admin.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
    const wMsg = await welcome;
    assert.equal(wMsg.capabilities.kick, true);
    assert.equal(wMsg.capabilities.maxSlots, 8);

    // Applying 4v4 preset with 0 connected players keeps all 8 slots as AI
    admin.send(JSON.stringify({ type: 'applyPreset', preset: '4v4' }));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(srv.world.aircraft.length, 8);
    assert.ok(srv.world.aircraft.every((a) => a.controller === 'ai'), 'unoccupied 4v4 slots should all be AI');

    // Join 8 lobby players -> replaces the 8 AI slots with humans (still 8 total)
    for (let i = 0; i < 8; i++) {
      const pws = await openWs();
      pWsList.push(pws);
      pws.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
      const joined = waitMsg(pws, (m) => m.type === 'lobbyJoined');
      pws.send(JSON.stringify({ type: 'joinLobby', name: `P${i + 1}`, aircraftType: 'p38' }));
      await joined;
    }
    assert.equal(srv.world.aircraft.length, 8, 'joining players should replace AI slots without exceeding 8');
    assert.ok(srv.world.aircraft.every((a) => a.controller === 'human'));

    // 9th player receives lobbyFull
    const extra = await openWs();
    pWsList.push(extra);
    extra.send(JSON.stringify({ type: 'hello', role: 'lobby' }));
    const fullP = waitMsg(extra, (m) => m.type === 'lobbyFull');
    extra.send(JSON.stringify({ type: 'joinLobby', name: 'P9', aircraftType: 'zero' }));
    const fullMsg = await fullP;
    assert.equal(fullMsg.maxSlots, 8);

    // Admin kicks slot 1 -> client gets kicked event & close code 4001, admin stays alive
    const p1 = pWsList[0];
    const kickedP = waitMsg(p1, (m) => m.type === 'kicked');
    const closedP = new Promise((res) => p1.once('close', (code) => res(code)));
    admin.send(JSON.stringify({ type: 'kickSlot', slotId: 1 }));
    const kickedMsg = await kickedP;
    assert.equal(kickedMsg.slotId, 1);
    assert.equal(await closedP, 4001);
    assert.equal(admin.readyState, WebSocket.OPEN);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(srv.world.getAircraft(1).controller, 'ai', 'kicked slot should revert back to AI');

    // Admin calls kickAll -> remaining players receive kicked event and all slots revert to AI
    const remaining = pWsList.slice(1, 8);
    const allKicked = Promise.all(remaining.map((c) => waitMsg(c, (m) => m.type === 'kicked')));
    admin.send(JSON.stringify({ type: 'kickAll' }));
    await allKicked;
    assert.equal(admin.readyState, WebSocket.OPEN);
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(srv.world.aircraft.every((a) => a.controller === 'ai'), 'all slots should revert to AI after kickAll');
  } finally {
    admin.close();
    for (const c of pWsList) {
      if (c.readyState === WebSocket.OPEN || c.readyState === WebSocket.CONNECTING) c.close();
    }
    await srv.close();
  }
});

test('game mode 3 (landing_challenge): landplane & seaplane stop grading advances legs', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'landing_challenge' } });
  const p1 = w.getAircraft(1); // mustang -> airfield_east, airfield_south
  const p2 = w.getAircraft(2);
  w.setAircraftType(2, 'savoia'); // seaplane -> seaplane_east, seaplane_south

  // Simulate leg 1 (East Airbase) & leg 2 (South Airbase) for P1
  const landBases = [
    { x: 2800, y: 16.55, z: 0 },
    { x: 0, y: 16.55, z: 2800 },
  ];
  for (const base of landBases) {
    p1.pos = { x: base.x, y: 300, z: base.z };
    p1.onGround = false;
    p1.onRunway = false;
    p1.agl = 280;
    p1.climbRate = -2.0;
    w.step(SIM_DT, { 1: {}, 2: {} });

    // Touchdown
    p1.pos = { x: base.x, y: base.y, z: base.z };
    p1.onGround = true;
    p1.onRunway = true;
    p1.vel = { x: 0, y: 0, z: 0 };
    p1.airspeed = 1;
    p1.gearPos = 1;
    p1.agl = 1.95;
    p1.climbRate = -1.8;
    w.modeManager.step(SIM_DT);
    w.modeManager.step(SIM_DT);
  }
  const snap = w.consumeSnapshot();
  assert.equal(snap.mode.players[1].progress, 2);
  assert.ok(snap.mode.players[1].score > 0);
  const grades = snap.events.filter((e) => e.type === 'landingGrade' && e.playerId === 1);
  assert.equal(grades.length, 2);
  assert.ok(['S', 'A', 'B', 'C'].includes(grades[0].grade));

  // Verify seaplane P2 targets seaplane_east
  assert.equal(snap.mode.players[2].targetBaseId, 'seaplane_east');
  assert.equal(snap.mode.players[2].targetIsSeaplane, true);

  // Verify 1-plane solo custom slot works for landing_challenge
  assert.equal(w.applyCustomSlots([{ aircraftType: 'p38', controller: 'human' }]), true);
  assert.equal(w.aircraft.length, 1);
  assert.equal(w.aircraft[0].aircraftType, 'p38');
});

test('game mode 4 (balloon_low): 20 fixed low-altitude (10m-100m AGL) balloons, no respawn, AI lowAltFloor, timer & balloons_cleared end', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'balloon_low', matchTimeSec: 2 } });
  const p1 = w.getAircraft(1);
  assert.equal(w.modeManager.balloons.length, 20);

  for (const b of w.modeManager.balloons) {
    assert.equal(b.team, 'low');
    assert.equal(b.r, 13);
    assert.equal(getRunwaySurfaceAt(b.pos.x, b.pos.z), null, 'low balloon must not spawn over a runway');
    const th = getTerrainHeight(b.pos.x, b.pos.z);
    const agl = b.pos.y - th;
    assert.ok(th <= 120, `low balloon terrain height ${th} should be <= 120m`);
    assert.ok(agl >= 14.5 && agl <= 100.5, `low balloon AGL ${agl.toFixed(1)}m must be in 15..100m range`);
    assert.ok(b.pos.y - b.r >= 1.5, 'low balloon bottom must stay above sea level');
  }

  // AI objective exposes lowAltFloor for low-altitude hunting
  const aiObj = w.modeManager.getAiObjective(p1);
  assert.ok(aiObj && aiObj.kind === 'balloon' && aiObj.lowAltFloor === 32);

  // Pop decrements alive count to 19 (no respawn)
  const target = w.modeManager.balloons[0];
  p1.pos = { ...target.pos };
  p1.vel = { x: 100, y: 0, z: 0 };
  w.modeManager.step(SIM_DT);
  assert.equal(w.modeManager.balloons.length, 20);
  assert.equal(w.modeManager.balloons[0].alive, false, 'popped low balloon must NOT respawn');
  assert.equal(w.modeManager.balloons.filter((b) => b.alive).length, 19);

  // Time limit still ends match when not all 20 are popped
  w.matchElapsed = 2.1;
  w.step(SIM_DT, { 1: {}, 2: {} });
  const snapEnd = w.consumeSnapshot();
  assert.equal(snapEnd.match.ended, true);
  assert.equal(snapEnd.match.result.endReason, 'time');
  assert.equal(snapEnd.match.result.mvpId, p1.id);
  assert.equal(snapEnd.match.result.players[0].popped, 1);
  assert.equal(snapEnd.match.result.players[0].score, 1);
  assert.equal(snapEnd.match.result.players[0].modeStatText, '1個');
  assert.equal(snapEnd.mode.balloonsRemaining, 19);

  // Reset and pop all 20 low balloons -> balloons_cleared
  w.resetMatch();
  for (let i = 0; i < 20; i++) {
    const b = w.modeManager.balloons[i];
    p1.pos = { ...b.pos };
    p1.vel = { x: 100, y: 0, z: 0 };
    w.modeManager.step(SIM_DT);
  }
  w.step(SIM_DT, { 1: {}, 2: {} });
  const clearSnap = w.consumeSnapshot();
  assert.equal(clearSnap.match.ended, true);
  assert.equal(clearSnap.match.result.endReason, 'balloons_cleared');
  assert.equal(clearSnap.match.result.mvpId, p1.id);
  assert.equal(clearSnap.match.result.players[0].popped, 20);
  assert.equal(clearSnap.mode.balloonsRemaining, 0);
});

test('game mode 5 (boss_b29): 3-plane non-overlapping column (#3 lead + 2x#4), rear-most spawn/respawn, turret burst/cooldown, armor vs weakspots, +50% HP/ammo resupply, Co-op win & MVP', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'boss_b29', matchTimeSec: 300, enableLowHp: true } });
  const p1 = w.getAircraft(1);
  const p2 = w.getAircraft(2);
  assert.equal(w.modeManager.bosses.length, 3, 'should spawn 3 B-29 bombers in single-file column');
  const [b1, b2, b3] = w.modeManager.bosses;

  // 1. 3-plane non-overlapping column: lead #1 uses #3-tier strength, trailing #2 & #3 use #4-tier strength
  assert.ok(b1.isFlagship && !b2.isFlagship && !b3.isFlagship);
  assert.equal(b1.maxHp, Math.round((1200 + 2 * 650) * 1.20), 'lead #1 HP should match 1.2x');
  assert.equal(b2.maxHp, 1200 + 2 * 650, 'trailing #2 HP should match baseline 1.0x');
  assert.equal(b3.maxHp, 1200 + 2 * 650, 'trailing #3 HP should match baseline 1.0x');
  assert.ok(b1.maxHp > b2.maxHp, 'lead HP must exceed trailing bombers');

  // Adjacent bombers spaced > 1,000m apart (exceeds max turret range 900m -> zero crossfire overlap)
  for (const [a, b] of [[b1, b2], [b2, b3]]) {
    const gap = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
    assert.ok(gap > 1000, `column gap between #${a.id} and #${b.id} must be >1000m, got ${gap.toFixed(1)}m`);
  }

  // Initial air-start spawns fighters targeting the rear-most bomber (b3)
  const p1DistB3 = Math.hypot(p1.pos.x - b3.pos.x, p1.pos.z - b3.pos.z);
  const p1DistB1 = Math.hypot(p1.pos.x - b1.pos.x, p1.pos.z - b1.pos.z);
  assert.ok(p1DistB3 >= 1000 && p1DistB3 <= 1600, `initial air-start should be ~1300m from rear-most b3, got ${p1DistB3.toFixed(1)}m`);
  assert.ok(p1DistB3 < p1DistB1, `initial air-start should target rear b3 (${p1DistB3.toFixed(0)}m) rather than lead b1 (${p1DistB1.toFixed(0)}m)`);

  // Column orbits smoothly around Mt. Kurogane
  const pos0 = { ...b1.pos };
  w.modeManager.step(1.0);
  const movedDist = Math.hypot(b1.pos.x - pos0.x, b1.pos.z - pos0.z);
  assert.ok(movedDist > 50, `B-29 column should move along orbit, moved ${movedDist.toFixed(1)}m`);

  // 2. PvP damage between players is disabled in Co-op boss raid
  const p2HpBefore = p2.hp;
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: p1.id,
    ownerTeam: p1.team,
    pos: { x: p2.pos.x, y: p2.pos.y, z: p2.pos.z + 2 },
    prevPos: { x: p2.pos.x, y: p2.pos.y, z: p2.pos.z - 2 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 40,
    tracer: true,
  });
  w.step(SIM_DT, { 1: {}, 2: {} });
  assert.equal(p2.hp, p2HpBefore, 'friendly fire must be disabled in boss_b29');

  // 3. Armor vs weakspot contrast: engine hit (1.55x) deals > 2.5x armored fuselage hit (0.45x)
  const hpBeforeHull = b1.hp;
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: p1.id,
    ownerTeam: p1.team,
    pos: { x: b1.pos.x, y: b1.pos.y, z: b1.pos.z + 1 },
    prevPos: { x: b1.pos.x, y: b1.pos.y, z: b1.pos.z - 1 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 100,
    tracer: true,
  });
  w.step(SIM_DT, { 1: {}, 2: {} });
  const hullDmg = hpBeforeHull - b1.hp;
  assert.ok(hullDmg > 0 && hullDmg <= 60, `armored fuselage hit should be ~45 dmg, got ${hullDmg}`);

  const qRot = (v, q) => {
    const ux = q.x, uy = q.y, uz = q.z, s = q.w;
    const dotUV = ux * v.x + uy * v.y + uz * v.z;
    const dotUU = ux * ux + uy * uy + uz * uz;
    const cx = uy * v.z - uz * v.y;
    const cy = uz * v.x - ux * v.z;
    const cz = ux * v.y - uy * v.x;
    return {
      x: 2 * dotUV * ux + (s * s - dotUU) * v.x + 2 * s * cx,
      y: 2 * dotUV * uy + (s * s - dotUU) * v.y + 2 * s * cy,
      z: 2 * dotUV * uz + (s * s - dotUU) * v.z + 2 * s * cz,
    };
  };
  const engOff = qRot({ x: -13.2, y: -0.3, z: -1.5 }, b1.quat);
  const engPos = { x: b1.pos.x + engOff.x, y: b1.pos.y + engOff.y, z: b1.pos.z + engOff.z };
  const hpBeforeEng = b1.hp;
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: p1.id,
    ownerTeam: p1.team,
    pos: { x: engPos.x, y: engPos.y, z: engPos.z + 0.5 },
    prevPos: { x: engPos.x, y: engPos.y, z: engPos.z - 0.5 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 100,
    tracer: true,
  });
  w.step(SIM_DT, { 1: {}, 2: {} });
  const engDmg = hpBeforeEng - b1.hp;
  assert.ok(engDmg > hullDmg * 2.5, `engine weakspot (${engDmg}) should deal much more than armored hull (${hullDmg})`);

  // 4. Defensive turret fires bursts then pauses for cooldown before resuming
  // Temporarily isolate b1 so trailing bombers don't contaminate projectile counts
  b2.alive = false;
  b3.alive = false;
  const placeBehindB1 = () => {
    p2.pos = { x: b1.pos.x - b1.vel.x * 4, y: b1.pos.y, z: b1.pos.z - b1.vel.z * 4 };
    p2.vel = { ...b1.vel };
    p2.hp = p2.maxHp;
    p2.alive = true;
    p2.rtbMode = false;
  };
  b1.turretCooldowns = [0, 0, 0];
  b1.turretBurstElapsed = [0, 0, 0];
  b1.turretReloadTimers = [0, 0, 0];
  w.projectiles = [];
  for (let i = 0; i < Math.ceil(3.2 / SIM_DT); i++) {
    placeBehindB1();
    w.modeManager.step(SIM_DT);
  }
  assert.ok(w.projectiles.some((pr) => pr.ownerTeam === 'boss'), 'B-29 defensive turret should fire at rear attacker');
  assert.ok(b1.turretReloadTimers.some((t) => t > 0), 'at least one turret should enter cooldown after 2.6s burst');

  b1.turretReloadTimers = [1.5, 1.5, 1.5];
  b1.turretCooldowns = [0, 0, 0];
  w.projectiles = [];
  placeBehindB1();
  w.modeManager.step(SIM_DT);
  assert.equal(w.projectiles.filter((pr) => pr.ownerTeam === 'boss').length, 0, 'turrets must not fire while cooling down');

  for (let i = 0; i < Math.ceil(1.6 / SIM_DT); i++) {
    placeBehindB1();
    w.modeManager.step(SIM_DT);
  }
  assert.ok(w.projectiles.some((pr) => pr.ownerTeam === 'boss'), 'turrets should resume firing after cooldown finishes');
  b2.alive = true;
  b3.alive = true;

  // 5. Ramming B-29 deals ZERO damage and crashes player with 5s standoff respawn behind rear-most b3
  const hpBeforeRam = b1.hp;
  p2.pos = { ...b1.pos };
  w.modeManager.step(SIM_DT);
  assert.equal(b1.hp, hpBeforeRam, 'ramming must deal zero damage to B-29');
  assert.equal(p2.alive, false, 'ramming must crash the player aircraft');
  assert.ok(p2.respawnTimer >= 4.9, `boss_b29 respawn timer should be 5s, got ${p2.respawnTimer}`);

  w.resetAircraft(p2, true);
  const respawnDistB3 = Math.hypot(p2.pos.x - b3.pos.x, p2.pos.z - b3.pos.z);
  const respawnDistB1 = Math.hypot(p2.pos.x - b1.pos.x, p2.pos.z - b1.pos.z);
  assert.ok(respawnDistB3 >= 1000 && respawnDistB3 <= 1600, `expected standoff respawn ~1300m behind b3, got ${respawnDistB3.toFixed(1)}m`);
  assert.ok(respawnDistB3 < respawnDistB1, `respawn must target rear b3 (${respawnDistB3.toFixed(0)}m) rather than lead b1 (${respawnDistB1.toFixed(0)}m)`);

  // 6. Destroying rear bomber b3 grants surviving players +50% HP & +50% ammo resupply while shifting respawn to b2
  const shootDown = (target, attacker) => {
    target.hp = 10;
    w.spawnProjectile({
      kind: 'bullet',
      ownerId: attacker.id,
      ownerTeam: attacker.team,
      pos: { x: target.pos.x, y: target.pos.y, z: target.pos.z + 2 },
      prevPos: { x: target.pos.x, y: target.pos.y, z: target.pos.z - 2 },
      vel: { x: 0, y: 0, z: -800 },
      life: 1.0,
      drag: 0,
      damage: 100,
      tracer: true,
    });
    w.step(SIM_DT, { 1: {}, 2: {} });
  };
  p1.hp = p1.maxHp * 0.25;
  p1.weapons[0].ammo = Math.floor(p1.weapons[0].maxAmmo * 0.2);
  const ammoBefore = p1.weapons[0].ammo;
  shootDown(b3, p1);
  let snap = w.consumeSnapshot();
  assert.equal(snap.match.ended, false, 'destroying 1 of 3 bombers must NOT end match');
  const d1 = snap.events.find((e) => e.type === 'bossDestroyed');
  assert.ok(d1 && d1.remaining === 2 && d1.resupplied === true);
  assert.ok(Math.abs(p1.hp - p1.maxHp * 0.75) < 2, `HP should refill +50%, got ${p1.hp}/${p1.maxHp}`);
  assert.equal(p1.weapons[0].ammo, Math.min(p1.weapons[0].maxAmmo, Math.round(ammoBefore + p1.weapons[0].maxAmmo * 0.5)));

  const poseAfterB3 = w.modeManager.getBossRespawnPose(p2);
  const nextDistB2 = Math.hypot(poseAfterB3.pos.x - b2.pos.x, poseAfterB3.pos.z - b2.pos.z);
  const nextDistB1 = Math.hypot(poseAfterB3.pos.x - b1.pos.x, poseAfterB3.pos.z - b1.pos.z);
  assert.ok(nextDistB2 >= 1000 && nextDistB2 <= 1600, `respawn after b3 down should be ~1300m behind b2, got ${nextDistB2.toFixed(1)}m`);
  assert.ok(nextDistB2 < nextDistB1, `respawn after b3 down should target b2 (${nextDistB2.toFixed(0)}m) rather than b1 (${nextDistB1.toFixed(0)}m)`);

  // 7. Destroying remaining 2 bombers ends match with Co-op win, MVP & finisher
  shootDown(b2, p1);
  shootDown(b1, p1);
  snap = w.consumeSnapshot();
  assert.equal(snap.match.ended, true);
  assert.equal(snap.match.result.endReason, 'boss_defeated');
  assert.equal(snap.match.result.winnerType, 'coop');
  assert.equal(snap.match.result.winner, 'win');
  assert.equal(snap.match.result.mvpId, p1.id);
  assert.equal(snap.match.result.players[0].isFinisher, true);
});

test('gameMode persists in config.js, migrates legacy modes, and runs in LocalSimTransport', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop-duel-mode-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    const saved = saveConfig({ gameMode: 'balloon_low' }, cfgPath);
    assert.equal(saved.gameMode, 'balloon_low');
    assert.equal(loadConfig(cfgPath).gameMode, 'balloon_low');
    assert.equal(sanitizeConfig({ gameMode: 'bogus' }, saved).gameMode, 'balloon_low');
    assert.equal(sanitizeConfig({ gameMode: 'balloon_course' }, saved).gameMode, 'balloon');
    assert.equal(sanitizeConfig({ gameMode: 'balloon_team' }).gameMode, 'dogfight');
    assert.equal(sanitizeConfig({ gameMode: 'air_race' }).gameMode, 'dogfight');
    assert.equal(sanitizeConfig({ gameMode: 'low_altitude' }).gameMode, 'dogfight');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const sim = new LocalSimTransport({ startMode: 'air', rules: { gameMode: 'balloon' } });
  const states = [];
  sim.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'state') states.push(m);
  });
  try {
    sim.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1 }));
    await new Promise((r) => setTimeout(r, 80));
    const st = states.at(-1);
    assert.ok(st?.mode, 'expected snapshot.mode from LocalSimTransport');
    assert.equal(st.mode.id, 'balloon');
    assert.equal(st.mode.balloons.length, 20);
  } finally {
    sim.close();
  }
});

test('damageMode uniform (balanced) scales speed/power/controls symmetrically below 80% HP without part breakage', () => {
  // 1. Persistence round-trip
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop-duel-dmg-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    const saved = saveConfig({ damageMode: 'uniform' }, cfgPath);
    assert.equal(saved.damageMode, 'uniform');
    assert.equal(saved.enablePartDamage, false);
    assert.equal(loadConfig(cfgPath).damageMode, 'uniform');
    assert.equal(sanitizeConfig({ damageMode: 'invalid' }, saved).damageMode, 'uniform');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. Above 80% HP -> no pitch degradation vs 100% HP
  const runPitch = (hpFrac) => {
    const w = new WorldState({ startMode: 'air', rules: { damageMode: 'uniform' } });
    const ac = w.getAircraft(1);
    ac.hp = ac.maxHp * hpFrac;
    runTicks(w, 30, () => ({ 1: { pitch: 1 }, 2: {} }));
    return Quat.toEulerYawPitchRoll(ac.quat).pitch;
  };
  const pitch100 = runPitch(1.0);
  const pitch90 = runPitch(0.9);
  const pitch20 = runPitch(0.2);
  assert.ok(Math.abs(pitch90 - pitch100) < 0.005, `HP 90% must not degrade pitch (${pitch90.toFixed(4)} vs ${pitch100.toFixed(4)})`);
  assert.ok(pitch20 < pitch100 * 0.90, `HP 20% must reduce pitch authority (${pitch20.toFixed(4)} vs ${pitch100.toFixed(4)})`);

  // 3. Speed/power degrades symmetrically below 80% HP with zero partDamage and zero roll asymmetry
  const runSpeed = (hpFrac) => {
    const w = new WorldState({ startMode: 'air', rules: { damageMode: 'uniform' } });
    const ac = w.getAircraft(1);
    ac.hp = ac.maxHp * hpFrac;
    ac.vel = { x: 0, y: 0, z: -135 };
    for (let i = 0; i < 60 * 18; i++) {
      w.step(SIM_DT, { 1: { throttleTarget: 1.0, pitch: 0 }, 2: {} });
    }
    return ac;
  };
  const acClean = runSpeed(1.0);
  const acDamaged = runSpeed(0.2);
  assert.ok(acDamaged.airspeed < acClean.airspeed - 5, `HP 20% should fly slower than HP 100% (${acDamaged.airspeed.toFixed(1)} vs ${acClean.airspeed.toFixed(1)})`);

  // 4. Hit in uniform mode emits smoke without partDamage or engineFailed
  const wHit = new WorldState({ startMode: 'air', rules: { damageMode: 'uniform' } });
  const hAc = wHit.getAircraft(1);
  wHit.applyDamage(hAc, 2, hAc.maxHp * 0.6, 'wing_left', { ...hAc.pos });
  assert.equal(hAc.engineDamaged, false);
  assert.equal(hAc.engineFailed, false);
  assert.deepEqual(hAc.partDamage, { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 });
  assert.ok(hAc.smokeLevel > 0.4, 'Uniform damage mode must still emit smoke');
  // Neutral roll after wing_left hit must match clean roll (no asymmetric wing drop torque)
  const wCleanR = new WorldState({ startMode: 'air', rules: { damageMode: 'uniform' } });
  runTicks(wCleanR, 40, () => ({ 1: { roll: 0 }, 2: {} }));
  runTicks(wHit, 40, () => ({ 1: { roll: 0 }, 2: {} }));
  const rClean = Quat.toEulerYawPitchRoll(wCleanR.getAircraft(1).quat).roll;
  const rHit = Quat.toEulerYawPitchRoll(hAc.quat).roll;
  assert.ok(Math.abs(rHit - rClean) < 0.01, `Uniform damage must remain roll-symmetric (${rHit.toFixed(4)} vs ${rClean.toFixed(4)})`);
});

test('Me 263-only airborne airbrake, fireGun (X) trigger, and Start menu latch/consume', async () => {
  // 1. Me 263 engages airborne airbrake and decelerates faster; Mustang does NOT
  const runAirbrakeCheck = (typeId, useBrake) => {
    const w = new WorldState({ startMode: 'air' });
    w.setAircraftType(1, typeId);
    const ac = w.getAircraft(1);
    ac.pos = { x: 0, y: 1200, z: 0 };
    ac.vel = { x: 0, y: 0, z: -200 };
    ac.airspeed = 200;
    ac.throttle = 0.0;
    ac.throttleCmd = 0.0;
    runTicks(w, 60 * 2, () => ({ 1: { brake: useBrake, throttleTarget: 0 }, 2: {} }));
    return ac;
  };
  const meClean = runAirbrakeCheck('me263', false);
  const meBrk = runAirbrakeCheck('me263', true);
  assert.equal(meBrk.hasAirbrake, true);
  assert.equal(meBrk.airbrake, true);
  assert.ok(meBrk.airspeed < meClean.airspeed - 12, `Me 263 airbrake must decelerate sharply (${meBrk.airspeed.toFixed(1)} vs ${meClean.airspeed.toFixed(1)})`);

  const p51Clean = runAirbrakeCheck('mustang', false);
  const p51Brk = runAirbrakeCheck('mustang', true);
  assert.equal(p51Brk.hasAirbrake, false);
  assert.equal(p51Brk.airbrake, false);
  assert.ok(Math.abs(p51Brk.airspeed - p51Clean.airspeed) < 0.05, `Piston aircraft must not have airborne airbrake (${p51Brk.airspeed.toFixed(2)} vs ${p51Clean.airspeed.toFixed(2)})`);

  // 2. fireGun (X button) fires primary machine gun just like firePrimary (RT)
  const wGun = new WorldState({ startMode: 'air' });
  const gAc = wGun.getAircraft(1);
  const ammoBefore = gAc.weapons[0].ammo;
  wGun.step(SIM_DT, { 1: { fireGun: true }, 2: {} });
  assert.ok(gAc.weapons[0].ammo < ammoBefore, 'fireGun must fire weapons[0]');

  // 3. toggleMenu latches and consumes cleanly in InputManager & LocalSimTransport
  const im = new InputManager();
  im.ingestRemoteInput(1, { source: 'gamepad', toggleMenu: true, menuRight: true });
  im.ingestRemoteInput(1, { source: 'gamepad', toggleMenu: false, menuRight: false });
  const p1 = im.poll([1], [1]);
  assert.equal(p1[1].toggleMenu, true, 'toggleMenu edge must stay latched until polled');
  assert.equal(p1[1].menuRight, true, 'menuRight edge must stay latched until polled');
  assert.equal(p1[1].respawn, false, 'Start menu must not trigger instant respawn');
  const p2 = im.poll([1], [1]);
  assert.equal(p2[1].toggleMenu, false, 'toggleMenu edge must clear after poll');
  im.close();

  const sim = new LocalSimTransport({ startMode: 'air' });
  const msgs = [];
  sim.addEventListener('message', (ev) => msgs.push(JSON.parse(ev.data)));
  try {
    sim.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1 }));
    sim.send(JSON.stringify({ type: 'input', playerId: 1, source: 'gamepad', toggleMenu: true }));
    await new Promise((r) => setTimeout(r, 90));
    assert.ok(msgs.some((m) => m.type === 'state' && m.uiActions?.[1]?.toggleMenu === true), 'expected uiActions[1].toggleMenu');
  } finally {
    sim.close();
  }
});

test('wingman AI tactic supports formation escort, leader-six rescue, target split, and high cover', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'dogfight' } });
  assert.equal(
    w.applyCustomSlots([
      { aircraftType: 'mustang', controller: 'human', aiSkill: 'normal', aiTactic: 'auto' }, // #1 blue leader
      { aircraftType: 'zero', controller: 'ai', aiSkill: 'normal', aiTactic: 'auto' }, // #2 red enemy 1
      { aircraftType: 'spitfire', controller: 'ai', aiSkill: 'normal', aiTactic: 'wingman' }, // #3 blue wingman
      { aircraftType: 'fw190', controller: 'ai', aiSkill: 'normal', aiTactic: 'auto' }, // #4 red enemy 2
    ]),
    true
  );
  const leader = w.getAircraft(1);
  const red1 = w.getAircraft(2);
  const wing = w.getAircraft(3);
  const red2 = w.getAircraft(4);
  assert.equal(wing.aiTactic, 'wingman');
  assert.equal(selectWingmanLeader(wing, w)?.id, leader.id);

  const faceNegZ = { x: 0, y: 0, z: 0, w: 1 };
  const place = (ac, x, y, z, q = faceNegZ, speed = 120) => {
    ac.pos = { x, y, z };
    ac.quat = { ...q };
    ac.vel = { x: 0, y: 0, z: -speed };
    ac.airspeed = speed;
    ac.agl = Math.max(100, y - getTerrainHeight(x, z));
    ac.onGround = false;
    ac.gearPos = 0;
    ac.gearTarget = 0;
    ac.alive = true;
    ac.rtbMode = false;
    ac.stallFactor = 0;
    ac.alpha = 0;
  };

  // 1. Formation escort when all enemies are far away (> 1,150m)
  place(leader, 0, 1000, 0);
  place(wing, -220, 1020, 260);
  place(red1, 0, 1000, -1800);
  place(red2, 1600, 1000, -1800);
  const formIn = computeAiInput(wing, null, w, SIM_DT);
  assert.equal(wing.aiWingmanRole, 'formation');
  assert.equal(formIn.firePrimary, false);

  // 2. Leader-six rescue takes priority over a closer enemy near the wingman
  place(leader, 0, 1000, 0);
  place(wing, 250, 1000, 200);
  place(red1, 0, 1000, 320, faceNegZ); // 320m behind leader pointing straight at leader (-Z)
  place(red2, 320, 1000, 50, faceNegZ); // closer to wingman than red1, not threatening leader
  computeAiInput(wing, null, w, SIM_DT);
  assert.equal(wing.aiWingmanRole, 'rescue');

  // 3. Target split when leader is chasing red1 and red2 is nearby
  place(leader, 0, 1000, 0, faceNegZ);
  place(wing, 180, 1000, 120, faceNegZ);
  place(red1, 0, 1000, -350, faceNegZ); // directly ahead of leader
  place(red2, 600, 1000, -400, faceNegZ); // separate target
  computeAiInput(wing, null, w, SIM_DT);
  assert.equal(wing.aiWingmanRole, 'split');

  // 4. High cover (no double-fire) when only red1 is alive and leader is already within 650m behind it
  red2.alive = false;
  place(leader, 0, 1000, 0, faceNegZ);
  place(wing, 220, 1180, -300, faceNegZ);
  place(red1, 0, 1000, -350, faceNegZ);
  const coverIn = computeAiInput(wing, null, w, SIM_DT);
  assert.equal(wing.aiWingmanRole, 'high_cover');
  assert.equal(coverIn.firePrimary, false);
});

test('evasive target AI tactic never fires, breaks defensively when approached, and stays alive', () => {
  const w = new WorldState({ startMode: 'air', rules: { gameMode: 'dogfight' } });
  assert.equal(
    w.applyCustomSlots([
      { aircraftType: 'mustang', controller: 'human', aiSkill: 'normal', aiTactic: 'auto' },
      { aircraftType: 'zero', controller: 'ai', aiSkill: 'normal', aiTactic: 'evasive' },
    ]),
    true
  );
  const attacker = w.getAircraft(1);
  const target = w.getAircraft(2);
  assert.equal(target.aiTactic, 'evasive');
  assert.equal(target.passiveTarget, false);

  const faceNegZ = { x: 0, y: 0, z: 0, w: 1 };
  target.pos = { x: 0, y: 1000, z: 0 };
  target.quat = { ...faceNegZ };
  target.vel = { x: 0, y: 0, z: -120 };
  target.airspeed = 120;
  target.agl = 540;
  target.onGround = false;
  target.gearPos = 0;
  target.gearTarget = 0;

  // Enemy directly in front within 400m -> must STILL NOT fire, and must maneuver defensively
  attacker.pos = { x: 0, y: 1000, z: -380 };
  attacker.quat = { ...faceNegZ };
  attacker.vel = { x: 0, y: 0, z: -120 };
  const evIn = computeAiInput(target, attacker, w, SIM_DT);
  assert.equal(evIn.firePrimary, false, 'evasive target must never fire');
  assert.equal(evIn.zoom, false, 'evasive target must not zoom to aim');
  assert.ok(evIn.throttleTarget >= 1.0, `evasive target should push power during break, got ${evIn.throttleTarget}`);
  assert.ok(Math.abs(evIn.roll) > 0.2 || Math.abs(evIn.pitch) > 0.2, `evasive target must break defensively (${evIn.roll.toFixed(2)}, ${evIn.pitch.toFixed(2)})`);

  // 120-tick pursuit simulation: 0 shots fired, remains alive & numerically stable
  const ammoStart = target.weapons[0].ammo;
  for (let i = 0; i < 120; i++) {
    const tIn = computeAiInput(target, attacker, w, SIM_DT);
    w.step(SIM_DT, { 1: { pitch: 0, roll: 0, throttleTarget: 0.9 }, 2: tIn });
  }
  assert.equal(target.weapons[0].ammo, ammoStart, 'evasive target must fire 0 rounds over 120 ticks');
  assert.equal(target.alive, true, 'evasive target must remain alive and clear of terrain');
  assert.ok(Number.isFinite(target.pos.x) && Number.isFinite(target.pos.y) && Number.isFinite(target.pos.z));
});

test('game mode 6 (deathmatch): FFA PvP damage, kill-limit ranking, 8-aircraft 4-runway spread, AI FFA targeting', () => {
  const w = new WorldState({ startMode: 'runway', rules: { gameMode: 'deathmatch', killLimit: 2, matchTimeSec: 300 } });
  w.applyPreset('4v4');
  assert.equal(w.aircraft.length, 8);

  // 8 aircraft spread evenly across 4 neutral compass airbases (2 each; seaplane uses parallel sea lane)
  const regionCounts = {};
  for (const ac of w.aircraft) {
    const rw = getRunwaySurfaceAt(ac.pos.x, ac.pos.z)?.island?.id || getSeaplaneZoneAt(ac.pos.x, ac.pos.z)?.id;
    assert.ok(rw, `expected ${ac.name} to spawn on a runway or seaplane lane`);
    const region = rw.split('_')[1];
    regionCounts[region] = (regionCounts[region] || 0) + 1;
  }
  assert.deepEqual(regionCounts, { north: 2, east: 2, south: 2, west: 2 }, `expected 2 per compass airbase, got ${JSON.stringify(regionCounts)}`);

  // AI targets nearest other aircraft even if same team label
  const a1 = w.getAircraft(1); // blue
  const a2 = w.getAircraft(2); // blue (same team label!)
  const a5 = w.getAircraft(5); // red
  a1.pos = { x: 0, y: 900, z: 0 };
  a2.pos = { x: 180, y: 900, z: 0 };
  a5.pos = { x: 1600, y: 900, z: 0 };
  a1.onGround = false; a2.onGround = false; a5.onGround = false;
  assert.equal(selectBestTarget(a1, w)?.id, a2.id, 'FFA AI must target nearest aircraft regardless of team label');

  // Same-team PvP damage works and killLimit ends match ranked by kills
  w.startHoldTimer = 0;
  w.combatSafeTimer = 0;
  const hpBefore = a2.hp;
  w.spawnProjectile({
    kind: 'bullet',
    ownerId: a1.id,
    ownerTeam: a1.team,
    pos: { x: a2.pos.x, y: a2.pos.y, z: a2.pos.z + 2 },
    prevPos: { x: a2.pos.x, y: a2.pos.y, z: a2.pos.z - 2 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 40,
    tracer: true,
  });
  w.step(SIM_DT, {});
  assert.ok(a2.hp < hpBefore, 'same-team PvP damage must apply in deathmatch');

  a1.kills = 2;
  a5.kills = 1;
  w.step(SIM_DT, {});
  const snap = w.consumeSnapshot();
  assert.equal(snap.match.ended, true);
  assert.equal(snap.match.result.endReason, 'kill_limit');
  assert.equal(snap.match.result.winnerType, 'player');
  assert.equal(snap.match.result.mvpId, a1.id);
  assert.equal(snap.match.result.players[0].kills, 2);
});

test('runway_grid starting grid (up to 8 planes), 5s brake hold + 30s no-damage window + GO FIGHT!', () => {
  // 1. config.js accepts runway_grid
  const cfg = sanitizeConfig({ startMode: 'runway_grid' });
  assert.equal(cfg.startMode, 'runway_grid');

  // 2. 8-aircraft team mode places all 8 inside North Airbase 52m runway (blue left, red right)
  const w8 = new WorldState({ startMode: 'runway_grid', rules: { gameMode: 'dogfight' } });
  w8.applyPreset('4v4');
  // Replace Savoia red-4 with landplane so all 8 share airfield_north
  w8.setAircraftType(8, 'bf109');
  w8.resetMatch();
  const rwNorth = getRunwaySurfaceAt(w8.getAircraft(1).pos.x, w8.getAircraft(1).pos.z);
  assert.ok(rwNorth && rwNorth.island.id === 'airfield_north');
  const cosH = Math.cos(rwNorth.runway.heading);
  const sinH = Math.sin(rwNorth.runway.heading);
  for (const ac of w8.aircraft) {
    const rw = getRunwaySurfaceAt(ac.pos.x, ac.pos.z);
    assert.equal(rw?.island?.id, 'airfield_north', `${ac.name} must spawn on airfield_north`);
    const dx = ac.pos.x - rw.runway.x;
    const dz = ac.pos.z - rw.runway.z;
    const lx = dx * cosH - dz * sinH;
    assert.ok(Math.abs(lx) <= 20, `${ac.name} lateral offset ${lx.toFixed(1)}m must stay inside 52m runway`);
    if (ac.team === 'blue') assert.ok(lx < -5, `BLUE ${ac.name} should occupy left column, got ${lx.toFixed(1)}`);
    else assert.ok(lx > 5, `RED ${ac.name} should occupy right column, got ${lx.toFixed(1)}`);
  }

  // Verify seaplane grid spawns on seaplane_north in 2 columns
  const wSea = new WorldState({ startMode: 'runway_grid', rules: { gameMode: 'dogfight' } });
  wSea.setAircraftType(1, 'savoia');
  wSea.setAircraftType(2, 'curtiss');
  wSea.resetMatch();
  const z1 = getSeaplaneZoneAt(wSea.getAircraft(1).pos.x, wSea.getAircraft(1).pos.z);
  const z2 = getSeaplaneZoneAt(wSea.getAircraft(2).pos.x, wSea.getAircraft(2).pos.z);
  assert.equal(z1?.id, 'seaplane_north');
  assert.equal(z2?.id, 'seaplane_north');
  const seaSep = Math.hypot(wSea.getAircraft(1).pos.x - wSea.getAircraft(2).pos.x, wSea.getAircraft(1).pos.z - wSea.getAircraft(2).pos.z);
  assert.ok(seaSep >= 40, `side-by-side seaplanes should be ~44m apart, got ${seaSep.toFixed(1)}m`);

  // 3. Air start & test preset skip hold/safe sequence; runway & runway_grid enable it
  const wAir = new WorldState({ startMode: 'air' });
  assert.equal(wAir.startHoldTimer, 0);
  assert.equal(wAir.combatSafeTimer, 0);
  const wTest = new WorldState({ startMode: 'runway_grid' });
  wTest.applyPreset('test', { defaultAircraft: 'mustang' });
  assert.equal(wTest.startHoldTimer, 0);
  assert.equal(wTest.combatSafeTimer, 0);

  const wSeq = new WorldState({ startMode: 'runway', rules: { gameMode: 'dogfight', matchTimeSec: 300 } });
  assert.equal(wSeq.startHoldTimer, 5.0);
  assert.equal(wSeq.combatSafeTimer, 30.0);
  const a1 = wSeq.getAircraft(1);
  const a2 = wSeq.getAircraft(2);
  const p0 = { ...a1.pos };

  // During 0..5s brake hold: full throttle stays pinned at speed 0 & matchElapsed stays 0
  runTicks(wSeq, 60 * 3, () => ({ 1: { throttleTarget: 1.38 }, 2: {} }));
  assert.ok(wSeq.startHoldTimer > 1.5 && wSeq.startHoldTimer < 2.5);
  assert.equal(wSeq.matchElapsed, 0, 'matchElapsed must not drain during 5s brake hold');
  assert.equal(a1.airspeed, 0);
  assert.ok(Math.hypot(a1.pos.x - p0.x, a1.pos.z - p0.z) < 0.05);

  // Finish hold -> takeoffGo event fires & match clock starts
  let sawTakeoffGo = false;
  for (let i = 0; i < 60 * 2 + 10; i++) {
    wSeq.step(SIM_DT, { 1: {}, 2: {} });
    const evts = wSeq.consumeSnapshot().events;
    if (evts.some((e) => e.type === 'takeoffGo')) sawTakeoffGo = true;
  }
  assert.equal(sawTakeoffGo, true, 'expected takeoffGo event when 5s brake hold ends');
  assert.equal(wSeq.startHoldTimer, 0);
  assert.ok(wSeq.combatSafeTimer > 29.0 && wSeq.combatSafeTimer <= 30.0);
  assert.ok(wSeq.matchElapsed > 0);

  // During 30s safe window: firing spawns projectiles, but bullets deal ZERO damage
  a1.onGround = false; a2.onGround = false;
  a1.pos = { x: 0, y: 900, z: 0 }; a1.vel = { x: 0, y: 0, z: -100 }; a1.quat = Quat.identity();
  a2.pos = { x: 0, y: 900, z: -80 }; a2.vel = { x: 0, y: 0, z: -100 }; a2.quat = Quat.identity();
  const hpSafe = a2.hp;
  wSeq.step(SIM_DT, { 1: { firePrimary: true }, 2: {} });
  assert.ok(wSeq.projectiles.length > 0, 'guns must still fire during no-damage safe window');
  wSeq.spawnProjectile({
    kind: 'bullet',
    ownerId: a1.id,
    ownerTeam: a1.team,
    pos: { x: a2.pos.x, y: a2.pos.y, z: a2.pos.z + 2 },
    prevPos: { x: a2.pos.x, y: a2.pos.y, z: a2.pos.z - 2 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 40,
    tracer: true,
  });
  wSeq.step(SIM_DT, { 1: {}, 2: {} });
  assert.equal(a2.hp, hpSafe, 'bullets must deal 0 damage during 30s safe window');

  // Advance past remaining safe window -> goFight event fires & damage works normally
  let sawGoFight = false;
  for (let i = 0; i < 60 * 30 + 10; i++) {
    wSeq.step(SIM_DT, { 1: {}, 2: {} });
    const evts = wSeq.consumeSnapshot().events;
    if (evts.some((e) => e.type === 'goFight')) sawGoFight = true;
  }
  assert.equal(sawGoFight, true, 'expected goFight event when 30s safe window ends');
  assert.ok(wSeq.goFightBannerTimer > 1.5);
  assert.equal(wSeq.isCombatSafeActive(), false);
  a2.pos = { x: 0, y: 900, z: -80 }; a2.vel = { x: 0, y: 0, z: -100 }; a2.quat = Quat.identity();
  wSeq.spawnProjectile({
    kind: 'bullet',
    ownerId: a1.id,
    ownerTeam: a1.team,
    pos: { x: a2.pos.x, y: a2.pos.y, z: a2.pos.z + 2 },
    prevPos: { x: a2.pos.x, y: a2.pos.y, z: a2.pos.z - 2 },
    vel: { x: 0, y: 0, z: -800 },
    life: 1.0,
    drag: 0,
    damage: 40,
    tracer: true,
  });
  wSeq.step(SIM_DT, { 1: {}, 2: {} });
  assert.ok(a2.hp < hpSafe, 'bullets must deal normal damage after GO FIGHT!');

  // 4. 8-aircraft (4v4) team runway start splits 2-2-2-2 (BLUE: North/East, RED: South/West) & all take off cleanly
  const w4v4 = new WorldState({ startMode: 'runway', rules: { gameMode: 'dogfight' } });
  w4v4.applyPreset('4v4');
  assert.equal(w4v4.aircraft.length, 8);
  const baseCounts = { blue: {}, red: {} };
  for (const ac of w4v4.aircraft) {
    const baseId = getRunwaySurfaceAt(ac.pos.x, ac.pos.z)?.island?.id || getSeaplaneZoneAt(ac.pos.x, ac.pos.z)?.id;
    assert.ok(baseId, `${ac.name} must spawn on a runway or sea lane`);
    const region = baseId.split('_')[1];
    baseCounts[ac.team][region] = (baseCounts[ac.team][region] || 0) + 1;
  }
  assert.deepEqual(baseCounts.blue, { north: 2, east: 2 });
  assert.deepEqual(baseCounts.red, { south: 2, west: 2 });
  assert.equal(getSeaplaneZoneAt(w4v4.getAircraft(8).pos.x, w4v4.getAircraft(8).pos.z)?.id, 'seaplane_west');
  const airborneSet = new Set();
  for (let i = 0; i < 60 * 50; i++) {
    const inputs = {};
    for (const ac of w4v4.aircraft) {
      inputs[ac.id] = computeAiInput(ac, null, w4v4, SIM_DT);
    }
    w4v4.step(SIM_DT, inputs);
    for (const ac of w4v4.aircraft) {
      if (!ac.onGround && ac.alive) airborneSet.add(ac.id);
    }
  }
  for (const ac of w4v4.aircraft) {
    assert.ok(airborneSet.has(ac.id), `${ac.name} should take off cleanly in 4v4 2-2-2-2 runway takeoff`);
    if (ac.deaths === 0) {
      assert.equal(ac.alive, true, `${ac.name} should survive 4v4 2-2-2-2 runway takeoff`);
      assert.equal(ac.onGround, false, `${ac.name} should be airborne after 4v4 2-2-2-2 runway takeoff`);
    }
  }

  // 5. 8-aircraft (4v4) simultaneous runway_grid AI takeoff completes straight down each column (< 3m drift)
  const w8Grid = new WorldState({ startMode: 'runway_grid', rules: { gameMode: 'dogfight' } });
  w8Grid.applyPreset('4v4');
  w8Grid.setAircraftType(8, 'bf109');
  w8Grid.resetMatch();
  const origins8 = new Map();
  const maxLatDrift8 = new Map();
  const right8 = Quat.rotateVec({ x: 1, y: 0, z: 0 }, w8Grid.getAircraft(1).quat);
  for (const ac of w8Grid.aircraft) {
    origins8.set(ac.id, { x: ac.pos.x, z: ac.pos.z });
    maxLatDrift8.set(ac.id, 0);
  }
  for (let i = 0; i < 60 * 34; i++) {
    const inputs = {};
    for (const ac of w8Grid.aircraft) {
      inputs[ac.id] = computeAiInput(ac, null, w8Grid, SIM_DT);
    }
    w8Grid.step(SIM_DT, inputs);
    for (const ac of w8Grid.aircraft) {
      if (ac.onGround) {
        const o = origins8.get(ac.id);
        const lat = Math.abs((ac.pos.x - o.x) * right8.x + (ac.pos.z - o.z) * right8.z);
        if (lat > maxLatDrift8.get(ac.id)) maxLatDrift8.set(ac.id, lat);
      }
    }
  }
  for (const ac of w8Grid.aircraft) {
    assert.equal(ac.alive, true, `${ac.name} should survive 8-plane runway_grid takeoff`);
    assert.equal(ac.onGround, false, `${ac.name} should be airborne after 8-plane runway_grid takeoff`);
    const drift = maxLatDrift8.get(ac.id);
    assert.ok(drift < 3.0, `${ac.name} ground roll lateral drift ${drift.toFixed(2)}m must stay < 3.0m`);
  }
});

test('WING AI aircraft still take off cleanly when a human lead aircraft stays stationary', () => {
  for (const startMode of ['runway', 'runway_grid']) {
    const w = new WorldState({ startMode, rules: { gameMode: 'dogfight' } });
    w.applyCustomSlots([
      { aircraftType: 'zero', controller: 'human', team: 'blue' },
      { aircraftType: 'bf109', controller: 'ai', team: 'red' },
      { aircraftType: 'spitfire', controller: 'ai', team: 'blue' },
      { aircraftType: 'mustang', controller: 'ai', team: 'red' },
    ]);
    for (let i = 0; i < 60 * 25; i++) {
      const inputs = {};
      for (const ac of w.aircraft) {
        if (ac.controller === 'ai') inputs[ac.id] = computeAiInput(ac, null, w, SIM_DT);
      }
      w.step(SIM_DT, inputs);
    }
    for (const ac of w.aircraft) {
      if (ac.controller !== 'ai') continue;
      assert.equal(ac.alive, true, `${startMode} AI ${ac.name} should survive takeoff behind idle human`);
      assert.equal(ac.onGround, false, `${startMode} AI ${ac.name} must not deadlock behind idle human`);
    }
  }
});

test('WING startQuickMatch + hello with preserveController keeps Player 1 as AI', async () => {
  const gs = await createGameServer({ port: 0, enableSdl: false, enableDiscovery: false, lanAdvertise: false });
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
  try {
    const msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });

    // 1. Single-player quick match with Slot 1 set to AI + preserveController: true
    ws.send(JSON.stringify({
      type: 'startQuickMatch',
      startMode: 'runway',
      slots: [
        { aircraftType: 'zero', controller: 'ai' },
        { aircraftType: 'bf109', controller: 'ai' },
      ],
    }));
    ws.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1, name: 'P1', preserveController: true }));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(gs.world.getAircraft(1).controller, 'ai', 'Slot 1 must remain AI when preserveController is true');
    assert.notEqual(gs.world.getAircraft(1).name, 'P1', 'AI slot name must not be overwritten by client name');

    // 2. Split quick match with Slot 1 AI & Slot 2 human + preserveController: true
    ws.send(JSON.stringify({
      type: 'startQuickMatch',
      startMode: 'runway',
      slots: [
        { aircraftType: 'zero', controller: 'ai' },
        { aircraftType: 'bf109', controller: 'human' },
      ],
    }));
    ws.send(JSON.stringify({ type: 'hello', role: 'split', slotIds: [1, 2], preserveController: true }));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(gs.world.getAircraft(1).controller, 'ai', 'split Slot 1 must remain AI when preserveController is true');
    assert.equal(gs.world.getAircraft(2).controller, 'human', 'split Slot 2 must remain human');

    // 3. Legacy hello without preserveController still claims human control
    ws.send(JSON.stringify({ type: 'hello', role: 'player', slotId: 1, name: 'HumanP1' }));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(gs.world.getAircraft(1).controller, 'human', 'legacy hello without preserveController must claim human');
    assert.equal(gs.world.getAircraft(1).name, 'HumanP1');
  } finally {
    ws.close();
    await gs.close();
  }
});

test('Ace AI resolves pure turn-fight with accurate ballistic lead and High Yo-Yo', () => {
  const w = new WorldState({
    rules: { startMode: 'air', gameMode: 'dogfight', matchTimeSec: 0, killLimit: 0, enableLargeHitbox: true, enableBulletMagnetism: true },
  });
  w.applyCustomSlots([
    { aircraftType: 'zero', controller: 'ai', aiSkill: 'ace' },
    { aircraftType: 'zero', controller: 'ai', aiSkill: 'ace' },
  ]);
  const a = w.aircraft[0];
  const b = w.aircraft[1];
  a.pos = { x: -110, y: 800, z: 0 }; a.quat = { x: 0, y: 0, z: 0, w: 1 }; a.vel = { x: 0, y: 0, z: -115 }; a.airspeed = 115;
  b.pos = { x: 110, y: 800, z: 0 }; b.quat = { x: 0, y: 0, z: 0, w: 1 }; b.vel = { x: 0, y: 0, z: -115 }; b.airspeed = 115;
  const dt = 1 / 60;
  let firstHitSec = null;
  for (let i = 0; i < 60 * 60; i++) {
    const inputs = {};
    for (const ac of w.aircraft) inputs[ac.id] = computeAiInput(ac, null, w, dt);
    w.step(dt, inputs);
    const snap = w.consumeSnapshot();
    for (const ev of snap.events || []) {
      if (ev.type === 'hit' && firstHitSec == null) firstHitSec = i * dt;
    }
  }
  assert.ok(firstHitSec != null && firstHitSec <= 45, `expected first hit within 45s in pure turn-fight, got ${firstHitSec}`);
  assert.ok(a.shotsHit + b.shotsHit >= 4, `expected meaningful hits in turn-fight, got ${a.shotsHit + b.shotsHit}`);
  assert.ok(a.kills + b.kills >= 1, `expected at least 1 kill in 60s pure turn-fight, got ${a.kills + b.kills}`);
});

test('WING visual detail-up configures 512px textures, cirrus sky, shadows, panel bumpMap, sun glint PMREM, ocean drift, gun light, and wingtip vapor', () => {
  const texSrc = fs.readFileSync(new URL('../public/js/wingTextures.js', import.meta.url), 'utf8');
  const terrainSrc = fs.readFileSync(new URL('../public/js/terrain.js', import.meta.url), 'utf8');
  const meshSrc = fs.readFileSync(new URL('../public/js/aircraftMesh.js', import.meta.url), 'utf8');
  const rendererSrc = fs.readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');

  assert.match(texSrc, /function buildIslandDetailPair\(\)[\s\S]*const size = 512;/);
  assert.match(texSrc, /anisotropy = 8/);

  assert.match(terrainSrc, /const SUN_DIR =/);
  assert.match(terrainSrc, /cirrusFbm/);
  assert.match(terrainSrc, /inst\.setColorAt\(i, puffColors\[i\]\)/);
  assert.match(terrainSrc, /sun\.shadow\.mapSize\.set\(2048, 2048\)/);
  assert.match(terrainSrc, /mesh\.receiveShadow = true/);
  assert.match(terrainSrc, /strip\.receiveShadow = true/);
  assert.match(terrainSrc, /sea\.receiveShadow = true/);
  assert.match(terrainSrc, /return \{ sky, sea, clouds, sun, sunTarget, sunDir:/);

  assert.match(meshSrc, /function getSkinBumpTexture\(\)/);
  assert.match(meshSrc, /bumpMap:\s*skinBumpTex/);
  assert.match(meshSrc, /obj\.castShadow = true/);
  assert.match(meshSrc, /wingTips,/);

  assert.match(rendererSrc, /THREE\.PCFSoftShadowMap/);
  assert.match(rendererSrc, /pow\(sunDot, 96\.0\)/);
  assert.match(rendererSrc, /this\._oceanTime \+= dt/);
  assert.match(rendererSrc, /this\.gunLight = new THREE\.PointLight/);
  assert.match(rendererSrc, /_spawnWingtipVapor\(/);
});

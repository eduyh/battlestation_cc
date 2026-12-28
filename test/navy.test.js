import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  NAVY_BAFFLES_HALF_RAD,
  NAVY_PERISCOPE_READY_Y,
  NAVY_SIM_DT,
  NAVY_THERMOCLINE_SONAR_DIST,
  NavyWorld,
  computeNavyAiInput,
  computeTorpedoIntercept,
} from '../games/navy/NavyWorld.js';
import { createGameServer } from '../server/index.js';

test('NAVY acoustic noise, battery drain/recharge, and deep thermocline sonar attenuation', () => {
  const world = new NavyWorld();
  world.sub.throttleNotch = 0;
  world.step({ sub: { throttleNotch: 0 } }, 3.0);
  assert.equal(world.sub.noiseRadius, 0, 'silent running must decay noiseRadius to 0');

  // Deep layer drains battery faster than mid, and active sonar is masked beyond 320m
  const startBat = world.sub.battery;
  world.sub.depthLayer = 2;
  world.sub.x = 0;
  world.sub.z = -150;
  world.dd.x = 0;
  world.dd.z = 260; // 410m away > 320m thermocline cutoff
  assert.ok(410 > NAVY_THERMOCLINE_SONAR_DIST);
  for (let i = 0; i < 60; i++) world.step({ sub: { throttleNotch: 2 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);
  assert.ok(world.sub.battery < startBat - 0.8, 'deep submerged sailing must drain battery');

  world.triggerSonarPing();
  for (let i = 0; i < 90; i++) world.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);
  assert.equal(world.sonarEchoes.length, 0, 'deep sub beyond 320m must be masked by thermocline');
  assert.ok(world.sub.pingWarning, 'sub must still receive active sonar warning bearing');

  // Surfacing to shallow recharges battery and sets periscopeReady
  const lowBat = world.sub.battery;
  world.setSubDepthLayer(0);
  for (let i = 0; i < 600; i++) world.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);
  assert.ok(world.sub.battery > lowBat, 'shallow depth must recharge battery');
  assert.ok(world.sub.depthY >= NAVY_PERISCOPE_READY_Y, 'sub must reach periscope depth');
  assert.equal(world.sub.periscopeReady, true, 'periscopeReady must become true at shallow depth');
});

test('NAVY 270-degree dome enforces 90-degree stern baffles and classifies near/mid/far tiers', () => {
  const world = new NavyWorld();
  assert.equal(Math.round((NAVY_BAFFLES_HALF_RAD * 180) / Math.PI), 45);

  // Place submarine at origin facing north (-Z, yaw = 0)
  world.sub.x = 0;
  world.sub.z = 0;
  world.sub.yaw = 0;
  world.sub.throttleNotch = 0;
  world.sub.depthLayer = 1;

  // Move DD far behind the stern (+Z, relAz = 180° inside stern baffles)
  world.dd.x = 0;
  world.dd.z = 260;
  // Place 3 convoy freighters at near (120m), mid (300m), and far (550m) ahead/flank
  world.convoy[0].x = 0;    world.convoy[0].z = -120; // near (< 160m)
  world.convoy[1].x = 212;  world.convoy[1].z = -212; // mid (~300m, +45°)
  world.convoy[2].x = -550; world.convoy[2].z = 0;    // far (550m, -90°)

  world.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 2 } }, NAVY_SIM_DT);

  assert.equal(
    world.subDomeContacts.some((c) => c.kind === 'dd'),
    false,
    'destroyer directly astern inside ±45° baffles must produce 0 passive dome contacts',
  );
  const c0 = world.subDomeContacts.find((c) => c.id === 'cv1');
  const c1 = world.subDomeContacts.find((c) => c.id === 'cv2');
  const c2 = world.subDomeContacts.find((c) => c.id === 'cv3');
  assert.equal(c0?.tier, 'near', '120m contact must be classified near');
  assert.equal(c1?.tier, 'mid', '300m contact must be classified mid');
  assert.equal(c2?.tier, 'far', '550m contact must be classified far');
});

test('NAVY active sonar echo reports depth layer, decoy spoofs return, and ddDomeContacts tracks forward arc', () => {
  const world = new NavyWorld();
  world.sub.x = 0;
  world.sub.z = 50;
  world.sub.depthLayer = 1;
  world.dd.x = 0;
  world.dd.z = 240;
  world.dd.yaw = 0; // looking north toward sub

  world.dropDecoy();
  world.triggerSonarPing();
  for (let i = 0; i < 60; i++) world.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);

  assert.ok(world.sonarEchoes.some((e) => !e.isDecoy && e.depthLayer === 1), 'sonar must return true sub echo with depth layer');
  assert.ok(world.sonarEchoes.some((e) => e.isDecoy), 'sonar must also return spoofed decoy echo');
  assert.ok(world.ddDomeContacts.some((c) => c.kind === 'echo' && c.depthLayer === 1), 'DD 270° dome must display depth-layered sonar echo');
});

test('NAVY computeTorpedoIntercept accurately hits moving convoy freighter', () => {
  const world = new NavyWorld();
  const target = world.convoy[0];
  target.x = 0;
  target.z = 0;
  target.yaw = 0;
  target.speed = 3.2;
  world.sub.x = -260;
  world.sub.z = -60;
  world.sub.depthLayer = 0;
  world.sub.depthY = -5.5;
  world.sub.spreadMode = 0; // narrow 3 deg

  const vel = { x: 0, z: -target.speed };
  const lead = computeTorpedoIntercept(world.sub, target, vel);
  assert.equal(lead.valid, true, 'intercept solution should be valid');

  const launched = world.fireTorpedoSalvo(lead.yaw);
  assert.ok(launched >= 1, 'should launch torpedo salvo');

  // Step simulation until torpedo reaches target (~14s at 20 m/s)
  for (let i = 0; i < 1200 && target.alive; i++) {
    world.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);
  }
  assert.equal(target.alive, false, 'lead-predicted torpedo salvo must hit and sink moving freighter');
  assert.ok(world.stats.torpedoesHit >= 1);
});

test('NAVY depth charges damage on matched depth, miss when mismatched, and trigger control room reactions', () => {
  // Matching mid depth + physical reactions
  const wHit = new NavyWorld();
  wHit.sub.x = 0; wHit.sub.z = 225; wHit.sub.depthLayer = 1; wHit.sub.depthY = -28;
  wHit.dd.x = 0; wHit.dd.z = 212; wHit.dd.yaw = 0; wHit.dd.chargeDepthLayer = 1;
  wHit.dropDepthCharges();
  let maxShake = 0;
  let maxFlicker = 0;
  let maxSteam = 0;
  for (let i = 0; i < 240; i++) {
    wHit.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);
    if (wHit.sub.shake > maxShake) maxShake = wHit.sub.shake;
    if (wHit.sub.lampFlicker > maxFlicker) maxFlicker = wHit.sub.lampFlicker;
    if (wHit.sub.steamTimer > maxSteam) maxSteam = wHit.sub.steamTimer;
  }
  assert.ok(wHit.sub.hp < wHit.sub.maxHp, `matching depth charge must damage sub (hp=${wHit.sub.hp})`);
  assert.ok(maxShake > 0, 'nearby depth-charge blast must trigger hull shake');
  assert.ok(maxFlicker > 0, 'nearby depth-charge blast must trigger combat lamp flicker');
  assert.ok(maxSteam > 0, 'nearby depth-charge blast must trigger pipe steam burst');

  // Mismatched depth (charge set shallow -10m, sub deep -65m)
  const wMiss = new NavyWorld();
  wMiss.sub.x = 0; wMiss.sub.z = 225; wMiss.sub.depthLayer = 2; wMiss.sub.depthY = -65;
  wMiss.dd.x = 0; wMiss.dd.z = 212; wMiss.dd.yaw = 0; wMiss.dd.chargeDepthLayer = 0;
  wMiss.dropDepthCharges();
  for (let i = 0; i < 180; i++) wMiss.step({ sub: { throttleNotch: 0 }, dd: { throttleNotch: 0 } }, NAVY_SIM_DT);
  assert.equal(wMiss.sub.hp, wMiss.sub.maxHp, 'depth-mismatched charge must not damage deep sub');
});

test('NAVY 30s AI vs AI skirmish runs cleanly with no NaN positions', () => {
  const world = new NavyWorld();
  for (let i = 0; i < 1800 && !world.ended; i++) {
    world.step({
      sub: computeNavyAiInput('sub', world, NAVY_SIM_DT),
      dd: computeNavyAiInput('dd', world, NAVY_SIM_DT),
    }, NAVY_SIM_DT);
  }
  assert.ok(Number.isFinite(world.sub.x) && Number.isFinite(world.sub.z) && Number.isFinite(world.sub.depthY));
  assert.ok(Number.isFinite(world.dd.x) && Number.isFinite(world.dd.z));
  assert.ok(world.stats.sonarPings >= 1, 'AI destroyer should actively ping sonar during skirmish');
});

test('NAVY frontend modules use ../../games/navy/ imports and server serves /navy.html + NavyWorld.js', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const rel of ['public/js/navy/navyRenderer.js', 'public/js/navy/navyHud.js', 'public/js/navy/navyMain.js']) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(src.includes('../../games/navy/NavyWorld.js'), `${rel} must import ../../games/navy/NavyWorld.js`);
    assert.ok(!src.includes('../../../games/'), `${rel} must never use ../../../games/`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-navy-'));
  const gs = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'),
    lanAdvertise: false,
  });
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/navy.html', '/games/navy/NavyWorld.js']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
    }
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

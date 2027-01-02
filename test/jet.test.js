import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeJetAiInput } from '../games/jet/JetAi.js';
import { JET_MAP_HALF, getJetTerrainHeight, hasJetLineOfSight } from '../games/jet/jetTerrain.js';
import { JET_ORDER, JET_TYPES } from '../games/jet/jetTypes.js';
import { JET_SIM_DT, JetWorld } from '../games/jet/JetWorld.js';
import { createGameServer } from '../server/index.js';

test('JET defines 4 iconic fighters, 36km terrain, mountain LOS masking, and flight dynamics', () => {
  assert.deepEqual([...JET_ORDER], ['f15c', 'f16c', 'su27', 'mig29']);
  for (const id of JET_ORDER) assert.ok(JET_TYPES[id].maxSpeed >= 580);
  assert.equal(JET_MAP_HALF, 18000);

  // Coastal bay is sea level (y = 0) and central peak rises high enough to mask low radar LOS
  assert.equal(getJetTerrainHeight(-12500, 11500), 0);
  const peakY = getJetTerrainHeight(1800, -1600);
  assert.ok(peakY > 900, `expected alpine peak > 900m (got ${peakY.toFixed(0)}m)`);
  assert.equal(hasJetLineOfSight(-2000, 300, -1600, 5600, 300, -1600), false, 'mountain must mask low-altitude radar LOS');
  assert.equal(hasJetLineOfSight(-2000, 4000, -1600, 5600, 4000, -1600), true, 'high-altitude LOS must be clear');

  const w = new JetWorld({ mode: '1v1', playerJetId: 'f15c' });
  const p = w.getAircraft('blue_1');
  const startSpeed = p.speed;
  // Level AB flight builds speed rapidly
  for (let i = 0; i < 120; i++) w.step({ blue_1: { throttle: 1.0, pitch: 0.0, roll: 0 } }, JET_SIM_DT);
  assert.equal(p.afterburner, true);
  assert.ok(p.speed > startSpeed + 18, `afterburner must accelerate aircraft (${startSpeed} -> ${p.speed.toFixed(1)})`);
  const levelSpeed = p.speed;

  // Hard pitch pull produces real positive AoA, G-load, induced drag & buffet!
  for (let i = 0; i < 90; i++) w.step({ blue_1: { throttle: 0.85, pitch: 1.0, roll: 0 } }, JET_SIM_DT);
  assert.ok(p.aoaDeg > 3.0, `pulling pitch must build real positive AoA (got ${p.aoaDeg.toFixed(2)}°)`);
  assert.ok(p.gLoad > 2.5, `pulling pitch must produce real aerodynamic G-load (got ${p.gLoad.toFixed(2)}G)`);
  assert.ok(p.speed < levelSpeed, `induced drag + climb must bleed speed (${levelSpeed.toFixed(1)} -> ${p.speed.toFixed(1)})`);
  assert.ok(p.buffet > 0, `high-G turn must trigger aerodynamic buffet (got ${p.buffet.toFixed(2)})`);
});

test('JET IR missile locks, tracks RWR, and is deterministically spoofed by Flare + AB off + break turn', () => {
  const w = new JetWorld({ mode: '1v1', playerJetId: 'f15c' });
  const b = w.getAircraft('blue_1');
  const r = w.getAircraft('red_1');
  // Place Red directly 2.6km north of Blue at same altitude, flying north (tail-chase IR lock!)
  b.x = 0; b.y = 4000; b.z = 2600; b.q = { x: 0, y: 0, z: 0, w: 1 }; b.weaponMode = 'ir';
  b.vx = 0; b.vy = 0; b.vz = -255;
  r.x = 0; r.y = 4000; r.z = 0; r.q = { x: 0, y: 0, z: 0, w: 1 }; r.throttle = 1.0; r.afterburner = true;
  r.vx = 0; r.vy = 0; r.vz = -255;

  for (let i = 0; i < 70; i++) w.step({ blue_1: { throttle: 0.8, weaponMode: 'ir' }, red_1: { throttle: 1.0 } }, JET_SIM_DT);
  assert.equal(b.lockedTargetId, 'red_1', 'IR seeker must lock target in front cone');
  assert.ok(r.rwrContacts.some((c) => c.threat === 'lock'), 'RWR must report radar/lock threat');

  const msl = w.launchMissile('blue_1', 'ir', 'red_1');
  assert.ok(msl);
  w.step({}, JET_SIM_DT);
  assert.ok(r.rwrContacts.some((c) => c.threat === 'missile' && c.kind === 'ir'), 'RWR must report inbound IR missile');

  // Target cuts afterburner, drops flare, and pulls a hard break turn -> deterministic spoof!
  r.throttle = 0.65;
  r.afterburner = false;
  r.gLoad = 4.5;
  w.deployCountermeasure('red_1', 'flare');
  let spoofed = false;
  for (let i = 0; i < 120; i++) {
    w.step({ red_1: { throttle: 0.60, pitch: 0.9, roll: 0.8 } }, JET_SIM_DT);
    if (w.consumeEvents().some((e) => e.type === 'missileSpoofed' && e.kind === 'flare')) {
      spoofed = true;
      break;
    }
  }
  assert.equal(spoofed, true, 'Flare + AB off + break turn must deterministically spoof IR missile');
  assert.equal(r.alive, true, 'spoofed missile must not splash target');
});

test('JET BVR radar missile is deterministically spoofed by Chaff + 90-degree notch', () => {
  const w = new JetWorld({ mode: '1v1', playerJetId: 'f15c' });
  const b = w.getAircraft('blue_1');
  const r = w.getAircraft('red_1');
  b.x = 0; b.y = 4500; b.z = 5000; b.q = { x: 0, y: 0, z: 0, w: 1 }; b.weaponMode = 'bvr';
  b.vx = 0; b.vy = 0; b.vz = -255;
  // Red beaming East (90° perpendicular notch to South-incoming missile!)
  r.x = 0; r.y = 4500; r.z = 0;
  const q90 = { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }; // yaw -90° facing +X east
  r.q = q90;
  r.vx = 255; r.vy = 0; r.vz = 0;

  for (let i = 0; i < 110; i++) {
    w.step({ blue_1: { weaponMode: 'bvr', throttle: 0.8 }, red_1: { throttle: 0.8 } }, JET_SIM_DT);
    // Keep red near beam axis during lock-on test
    if (i < 109) { r.x = 0; r.z = 0; }
  }
  assert.equal(b.lockedTargetId, 'red_1', 'BVR radar must lock target in front cone');
  const msl = w.launchMissile('blue_1', 'bvr', 'red_1');
  assert.ok(msl);

  w.deployCountermeasure('red_1', 'chaff');
  let spoofed = false;
  for (let i = 0; i < 60; i++) {
    w.step({}, JET_SIM_DT);
    if (w.consumeEvents().some((e) => e.type === 'missileSpoofed' && e.kind === 'chaff')) {
      spoofed = true;
      break;
    }
  }
  assert.equal(spoofed, true, 'Chaff + 90-degree notch must deterministically spoof BVR radar missile');
});

test('JET 40s 4v4 AI air combat runs stably with missiles, countermeasures, and finite coords', () => {
  const w = new JetWorld({ mode: '4v4', playerJetId: 'f15c', targetKills: 10 });
  let launches = 0;
  let cms = 0;
  for (let i = 0; i < 2400 && !w.ended; i++) {
    const inputs = {};
    for (const ac of w.aircraft) inputs[ac.id] = computeJetAiInput(ac.id, w, JET_SIM_DT);
    w.step(inputs, JET_SIM_DT);
    for (const ev of w.consumeEvents()) {
      if (ev.type === 'missileLaunch') launches++;
      if (ev.type === 'countermeasure') cms++;
    }
  }
  assert.ok(launches >= 2, `AI fighters must launch missiles in 40s BVR merge (got ${launches})`);
  assert.ok(cms >= 1 || w.teamKills.blue + w.teamKills.red >= 1, 'AI must either defend with countermeasures or score splash');
  for (const ac of w.aircraft) {
    assert.ok(Number.isFinite(ac.x) && Number.isFinite(ac.y) && Number.isFinite(ac.z));
  }
});

test('JET frontend imports, HTML IDs, portal card, and server HTTP 200', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const rel of [
    'public/js/jet/jetMesh.js',
    'public/js/jet/jetRenderer.js',
    'public/js/jet/jetHud.js',
    'public/js/jet/jetMain.js',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(src.includes('../../games/jet/'), `${rel} must import ../../games/jet/`);
    assert.ok(!src.includes('../../../games/'), `${rel} must never use ../../../games/`);
  }

  const html = fs.readFileSync(path.join(rootDir, 'public/jet.html'), 'utf8');
  for (const id of ['btn-mode', 'btn-aiwatch', 'btn-view', 'btn-restart', 't-btn-fire', 't-btn-flare', 't-btn-chaff']) {
    assert.ok(html.includes(`id="${id}"`), `jet.html must include #${id}`);
  }
  const portal = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  assert.ok(!portal.includes('./jet.html'), 'JET must remain unlisted from portal');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-jet-'));
  const gs = await createGameServer({
    port: 0, enableSdl: false, enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'), lanAdvertise: false,
  });
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/jet', '/jet.html', '/games/jet/JetWorld.js']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
    }
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

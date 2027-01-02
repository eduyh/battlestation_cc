import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ARTY_BUILDINGS,
  ARTY_CELL_SIZE,
  ARTY_CLICKS_PER_GRID,
  ARTY_DEPLOY_TRANSITION_SEC,
  ARTY_MAX_GUN_RANGE,
  ARTY_MOVE_CLEAR_DIST,
  ARTY_NOTCH_METERS,
  ARTY_SIM_DT,
  ARTY_SQUAD_RESPAWN_SEC,
  ARTY_SQUAD_SIZE,
  ARTY_TOW_SPEED,
  ARTY_WIND_DRIFT_COEFF,
  ArtyWorld,
  computeArtyAiInput,
  computeGunRelativeAim,
  computeSpotterCorrection,
  computeTankUnitAiInput,
  getArtyTerrainHeight,
  getBatteryMuzzlePos,
  gridToWorld,
  isSpottedForArtillery,
  parseGridLabel,
  sampleBallisticArc,
  solveBallisticAngle,
  solveWindlessAimPoint,
  worldToGrid,
} from '../games/arty/ArtyWorld.js';
import { createGameServer } from '../server/index.js';

test('ARTY 2.0km 10x10 grid round-trips cleanly (200m/cell, 50m/click) and wind drift matches Verlet', () => {
  assert.equal(ARTY_CELL_SIZE, 200);
  assert.equal(ARTY_CLICKS_PER_GRID, 4);
  assert.equal(ARTY_NOTCH_METERS, 50);

  const a1 = gridToWorld(0, 0);
  assert.equal(a1.label, 'A-1');
  assert.equal(worldToGrid(a1.x, a1.z).label, 'A-1');
  assert.equal(parseGridLabel('E-5')?.label, 'E-5');
  assert.equal(parseGridLabel('Z-99'), null);

  const world = new ArtyWorld({ windIdx: 0 });
  const bat = world.getBattery('blue_1');
  const muzzle = getBatteryMuzzlePos(bat);
  const target = { x: bat.x, z: bat.z - 1400, y: getArtyTerrainHeight(bat.x, bat.z - 1400) };
  const aim = solveWindlessAimPoint(bat, target.x, target.z, 'he');
  assert.equal(aim.valid, true);
  assert.ok(aim.dist < ARTY_MAX_GUN_RANGE);

  const arcWind = sampleBallisticArc(muzzle, aim.azimuthDeg, aim.elevationDeg, aim.speed, world.wind);
  const arcNoWind = sampleBallisticArc(muzzle, aim.azimuthDeg, aim.elevationDeg, aim.speed, null);
  assert.ok(arcWind.impact.x - arcNoWind.impact.x > 5, 'steady wind must drift shell east');

  bat.azimuthDeg = aim.azimuthDeg; bat.elevationDeg = aim.elevationDeg; bat.charge = aim.charge; bat.ammoId = 'he';
  world.fireBattery('blue_1', 2);
  for (let i = 0; i < 1000 && !bat.lastImpact; i++) world.step({}, ARTY_SIM_DT);
  assert.ok(bat.lastImpact);
  const err = Math.hypot(bat.lastImpact.x - arcWind.impact.x, bat.lastImpact.z - arcWind.impact.z);
  assert.ok(err < 2.5, `Verlet wind shell must match analytical arc (err=${err.toFixed(2)}m)`);

  const corr = computeSpotterCorrection(bat, bat.lastImpact, target, ARTY_NOTCH_METERS, 'he', aim.charge);
  assert.ok(corr && corr.summaryText.length > 0);
  const gAim = computeGunRelativeAim(bat, gridToWorld(3, 4), 4, 0, 'he');
  assert.equal(Math.round(Math.hypot(gAim.x - computeGunRelativeAim(bat, gridToWorld(3, 4), 0, 0, 'he').x, gAim.z - computeGunRelativeAim(bat, gridToWorld(3, 4), 0, 0, 'he').z)), 200);
  assert.ok(ARTY_WIND_DRIFT_COEFF > 0);
});

test('ARTY 5-man spotter infantry: formation (compact vs dispersed), order movement, anti-tank cover, and infantry combat', () => {
  const world = new ArtyWorld({ wind: { id: 'calm', label: '無風', vx: 0, vz: 0, speed: 0 } });
  const sq = world.getSquad('blue_1');
  assert.equal(sq.members.length, ARTY_SQUAD_SIZE);
  assert.equal(sq.aliveCount, 5);

  // Move other units out of the way for clean tests
  for (const t of world.tanks) { t.pos.x = 880; t.pos.z = t.team === 'blue' ? 880 : -880; }
  for (const s of world.squads) {
    if (s.id !== sq.id) { s.x = -880; s.z = s.team === 'blue' ? 880 : -880; s.orderTarget = null; }
  }

  // Test orderSquad movement
  sq.x = 0; sq.z = 500;
  world.orderSquad('blue_1', 0, 380);
  for (let i = 0; i < 600; i++) world.step({}, ARTY_SIM_DT);
  assert.ok(sq.z < 420, `ordered squad must advance toward orderTarget (z=${sq.z.toFixed(1)})`);

  // Test formation spread: compact vs dispersed (stationary with members synced)
  sq.x = 0; sq.z = 480; sq.orderTarget = null;
  for (const m of sq.members) { m.x = sq.x; m.z = sq.z; m.y = getArtyTerrainHeight(m.x, m.z); }
  const measureSpread = (form) => {
    world.setSquadFormation('blue_1', form);
    for (let i = 0; i < 400; i++) world.step({}, ARTY_SIM_DT);
    const maxD = Math.max(...sq.members.map((m) => Math.hypot(m.x - sq.x, m.z - sq.z)));
    return maxD;
  };
  const compactR = measureSpread('compact');
  const dispR = measureSpread('dispersed');
  assert.ok(dispR > compactR * 2.5, `dispersed radius (${dispR.toFixed(1)}) must be > 2.5x compact (${compactR.toFixed(1)})`);

  // Test anti-tank cover behavior: NO AT weapon, hides behind building, keeps spotting tank!
  const bldg = ARTY_BUILDINGS.find((b) => b.id === 'op_s2'); // wall at (0, 310)
  sq.x = bldg.x; sq.z = bldg.z + 20; sq.orderTarget = null;
  for (const m of sq.members) { m.x = sq.x; m.z = sq.z; m.y = getArtyTerrainHeight(m.x, m.z); m.alive = true; m.hp = m.maxHp; }
  const enemyTank = world.tanks.find((t) => t.team === 'red');
  enemyTank.pos.x = bldg.x; enemyTank.pos.z = bldg.z - 80; enemyTank.pos.y = getArtyTerrainHeight(enemyTank.pos.x, enemyTank.pos.z);
  const tankHpBefore = enemyTank.hp;
  for (let i = 0; i < 120; i++) world.step({}, ARTY_SIM_DT);
  assert.equal(sq.state, 'taking_cover', `squad near hostile tank must take cover (got ${sq.state})`);
  assert.ok(sq.members.every((m) => m.crouched), 'sheltered squad must crouch');
  assert.equal(enemyTank.hp, tankHpBefore, 'spotter infantry must deal 0 damage to tank');
  assert.equal(isSpottedForArtillery(world, 'blue', enemyTank.pos.x, enemyTank.pos.z), true, 'covered spotter must still spot tank for artillery');

  // Test squad-vs-squad infantry combat attrition
  const redSq = world.getSquad('red_1');
  enemyTank.pos.x = 880; enemyTank.pos.z = -880;
  sq.x = 0; sq.z = 180; sq.orderTarget = null;
  redSq.x = 0; redSq.z = 120; redSq.orderTarget = null;
  for (const m of sq.members) { m.x = sq.x; m.z = sq.z; m.y = getArtyTerrainHeight(m.x, m.z); m.alive = true; m.hp = m.maxHp; }
  for (const m of redSq.members) { m.x = redSq.x; m.z = redSq.z; m.y = getArtyTerrainHeight(m.x, m.z); m.alive = true; m.hp = m.maxHp; }
  for (let i = 0; i < 600; i++) world.step({}, ARTY_SIM_DT);
  assert.ok(sq.aliveCount < 5 || redSq.aliveCount < 5, `opposing squads must suffer attrition (blue=${sq.aliveCount}, red=${redSq.aliveCount})`);
});

test('ARTY infantry is sole artillery spotter: wiping squad blinds artillery, respawns at moved battery position', () => {
  const world = new ArtyWorld({ wind: { id: 'calm', label: '無風', vx: 0, vz: 0, speed: 0 } });
  const b1 = world.getBattery('blue_1');
  const sq1 = world.getSquad('blue_1');
  const sq2 = world.getSquad('blue_2');
  const enemyTank = world.tanks.find((t) => t.team === 'red');

  // Keep blue_2 squad far away, put blue_t1 tank right next to enemyTank (to prove tanks DO NOT spot for artillery!)
  sq2.x = -880; sq2.z = 880;
  for (const m of sq2.members) { m.x = -880; m.z = 880; m.y = getArtyTerrainHeight(-880, 880); }
  const blueTank = world.getTank('blue_t1');
  blueTank.pos.x = 0; blueTank.pos.z = 210;
  enemyTank.pos.x = 0; enemyTank.pos.z = 250; enemyTank.pos.y = getArtyTerrainHeight(0, 250);

  // Move sq1 close -> spots enemyTank
  sq1.x = 0; sq1.z = 300;
  for (const m of sq1.members) { m.x = 0; m.z = 300; m.y = getArtyTerrainHeight(0, 300); }
  assert.equal(isSpottedForArtillery(world, 'blue', enemyTank.pos.x, enemyTank.pos.z), true);

  // Wipe out sq1 with enemy tank coax/HE -> immediately blinds blue artillery despite friendly tank right beside it!
  for (const m of sq1.members) {
    world._damageInfantryMember(sq1, m, 999, '赤戦車', 'red', '同軸機銃', null, enemyTank);
  }
  assert.equal(sq1.aliveCount, 0);
  assert.equal(isSpottedForArtillery(world, 'blue', enemyTank.pos.x, enemyTank.pos.z), false, 'wiping spotter squad must blind artillery even when friendly tank is nearby');

  // Move blue_1 battery while squad is dead -> squad must respawn at battery's NEW location!
  b1.x = -120; b1.z = 520; b1.y = getArtyTerrainHeight(-120, 520);
  for (let i = 0; i < Math.ceil((ARTY_SQUAD_RESPAWN_SEC + 0.5) / ARTY_SIM_DT); i++) world.step({}, ARTY_SIM_DT);
  assert.equal(sq1.aliveCount, 5, 'squad must respawn with 5 soldiers after cooldown');
  assert.ok(Math.hypot(sq1.x - b1.x, sq1.z - b1.z) < 5, `squad must respawn directly at parent battery location (sq=${sq1.x},${sq1.z} vs bat=${b1.x},${b1.z})`);
});

test('ARTY stowed WASD towing, manual breech workflow, building collapse, and 40s combined-arms skirmish', () => {
  const world = new ArtyWorld({ wind: { id: 'calm', label: '無風', vx: 0, vz: 0, speed: 0 } });
  const b1 = world.getBattery('blue_1');
  world.setBatteryManualBreech('blue_1', true);
  assert.equal(b1.breechState, 'empty');
  assert.equal(world.fireBattery('blue_1'), null);
  assert.equal(world.loadBattery('blue_1', 'he', 2), true);
  for (let i = 0; i < 600 && b1.breechState !== 'loaded'; i++) world.step({}, ARTY_SIM_DT);
  assert.equal(b1.breechState, 'loaded');

  // Fire HE directly at central house b_h3 -> damages/collapses building!
  const house = ARTY_BUILDINGS.find((b) => b.id === 'b_h3');
  const sol = solveWindlessAimPoint(b1, house.x, house.z, 'he');
  b1.azimuthDeg = sol.azimuthDeg; b1.elevationDeg = sol.elevationDeg; b1.charge = sol.charge;
  world.fireBattery('blue_1');
  assert.equal(b1.breechState, 'empty');
  for (let i = 0; i < 600 && !b1.lastImpact; i++) world.step({}, ARTY_SIM_DT);
  assert.ok(world.buildingStates[house.id].hp < world.buildingStates[house.id].maxHp, 'artillery HE must damage buildings');

  // Stow & drive continuously via WASD (driveX/driveZ)
  assert.equal(world.toggleBatteryDeploy('blue_1'), true);
  for (let i = 0; i < Math.ceil((ARTY_DEPLOY_TRANSITION_SEC + 0.2) / ARTY_SIM_DT); i++) world.step({}, ARTY_SIM_DT);
  const startZ = b1.z;
  b1.lastFirePos = { x: b1.x, z: b1.z };
  b1.exposure = 100; b1.revealTimer = 15;
  const moveSteps = Math.ceil(((ARTY_MOVE_CLEAR_DIST + 20) / ARTY_TOW_SPEED) / ARTY_SIM_DT);
  for (let i = 0; i < moveSteps; i++) world.step({ blue_1: { driveX: 0, driveZ: -1 } }, ARTY_SIM_DT);
  assert.ok(b1.z < startZ - ARTY_MOVE_CLEAR_DIST, 'stowed battery must drive north smoothly via WASD');
  assert.equal(b1.revealTimer, 0, 'towing >= 120m must clear revealTimer');

  // Verify TANK drivetrain/hatch/ammo actions inside ArtyWorld
  const pt = world.getTank('blue_t1');
  assert.equal(pt.hatchOpen, false);
  world.step({}, ARTY_SIM_DT, { blue_t1: { toggleHatch: true, toggleAmmo: true, gearStepUp: true } });
  assert.equal(pt.hatchOpen, true, 'toggleHatch must open commander hatch');
  assert.equal(pt.ammoType, 'he', 'toggleAmmo must switch AP -> HE');
  assert.equal(pt.gearNotch, 1, 'gearStepUp must increment cruise gear notch');
  world.step({}, ARTY_SIM_DT, { blue_t1: { gearNeutral: true } });
  assert.equal(pt.gearNotch, 0, 'gearNeutral must return gear notch to 0');

  // 40s full combined-arms AI skirmish stability check (4 howitzers + 4x5 squads + 10 WW2 tanks)
  const w2 = new ArtyWorld();
  for (let i = 0; i < 2400 && !w2.ended; i++) {
    const inputs = {};
    for (const b of w2.batteries) inputs[b.id] = computeArtyAiInput(b.id, w2, ARTY_SIM_DT);
    const tInputs = {};
    for (const t of w2.tanks) tInputs[t.id] = computeTankUnitAiInput(t.id, w2);
    w2.step(inputs, ARTY_SIM_DT, tInputs);
  }
  for (const t of w2.tanks) assert.ok(Number.isFinite(t.pos.x) && Number.isFinite(t.pos.y) && Number.isFinite(t.pos.z));
  for (const s of w2.squads) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));
  for (const b of w2.batteries) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z));
});

test('ARTY frontend imports, exports, role UI, and server HTTP 200', async () => {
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
  const artyHtml = fs.readFileSync(path.join(rootDir, 'public/arty.html'), 'utf8');
  for (const id of [
    'btn-role-watch', 'btn-role-arty', 'btn-role-tank',
    'btn-squad-order', 'btn-squad-form', 'arty-squad-status',
    'btn-arty-load', 'btn-arty-fire', 'btn-deploy',
    'arty-tank-bar', 'tank-touch-layer', 'tt-fire', 'tt-scope', 'tt-ammo', 'tt-mg',
    'btn-map-mode-aim', 'btn-map-mode-squad', 'btn-map-squad-form',
  ]) {
    assert.ok(artyHtml.includes(`id="${id}"`), `arty.html must include #${id}`);
  }
  const mainSrc = fs.readFileSync(path.join(rootDir, 'public/js/arty/artyMain.js'), 'utf8');
  assert.ok(mainSrc.includes("import { TankHud } from '../tank/tankHud.js';"), 'artyMain must reuse authentic TankHud');
  assert.ok(mainSrc.includes("import { TankAudio } from '../tank/tankAudio.js';"), 'artyMain must reuse authentic TankAudio');
  assert.ok(mainSrc.includes("from '../../games/tank/tankDriveControl.js'"), 'artyMain must reuse tankDriveControl');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-arty-'));
  const gs = await createGameServer({
    port: 0, enableSdl: false, enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'), lanAdvertise: false,
  });
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/arty.html', '/games/arty/ArtyWorld.js', '/games/arty/artyMap.js', '/js/tank/tankMesh.js', '/js/army/armyMesh.js']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
    }
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

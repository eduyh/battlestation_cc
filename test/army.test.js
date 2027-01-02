import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index.js';
import { loadConfig, sanitizeConfig, saveConfig } from '../server/config.js';
import { createAutoAimState, stepArmyAutoAim } from '../games/army/armyAimAssist.js';
import { computeArmyAiInput, pickOfficerRallyTarget, pickRiflemanGroupTarget, routeAcrossCanal } from '../games/army/ArmyAi.js';
import { animateSoldierRig, createFirstPersonWeapon, createSoldierMesh } from '../docs/js/army/armyMesh.js';
import { ARMY_CLASSES, ARMY_CLASS_ORDER, ARMY_FACTIONS, getArmyClassCap, getArmyWeaponSpec, normalizeArmyClass } from '../games/army/armyClasses.js';
import {
  ARMY_BRIDGES,
  ARMY_CANAL,
  ARMY_COVERS,
  ARMY_FLAGS,
  ARMY_MAP_LIST,
  ARMY_MAPS,
  ARMY_SANDBAG_BUILD_SEC,
  ARMY_SANDBAG_MAX_PER_SOLDIER,
  ARMY_SANDBAG_MAX_PER_TEAM,
  ARMY_SMOKE_DURATION_SEC,
  ARMY_SMOKE_MAX_PER_TEAM,
  ARMY_SMOKE_POP_DELAY_SEC,
  ARMY_TREES,
  ARMY_TRENCH_DIG_SEC,
  ARMY_TRENCH_MAX_PER_SOLDIER,
  ARMY_TRENCH_MAX_PER_TEAM,
  ARMY_TRENCH_PIT_DROP,
  getArmyGroundHeight,
  getArmyMap,
  getArmySmokeDensityAt,
  getArmyTerrainBaseHeight,
  getArmyTrenchPitOffset,
  getBridgeDeckY,
  hasArmyLineOfSight,
  isLineBlockedByArmySmoke,
  isOnArmyBridge,
  normalizeArmyMapId,
  raycastArmyCover,
  raycastArmyMortarTarget,
  resolveSoldierCollision,
  validateArmySandbagSite,
  validateArmyTrenchSite,
} from '../games/army/armyTerrain.js';
import {
  ARMY_BB_SPECS,
  ARMY_LEAN_MAX_OFFSET,
  ARMY_MAX_HUMAN_PER_TEAM,
  ARMY_MAX_PER_TEAM,
  ARMY_MORTAR_AI_COOLDOWN_SEC,
  ARMY_MORTAR_COOLDOWN_SEC,
  ARMY_MORTAR_SHELL_COUNT,
  ARMY_PEEK_MAX_RISE,
  ARMY_REGEN_DELAY_SEC,
  ARMY_SIM_DT,
  ArmyWorld,
  DEFAULT_ARMY_RULES,
  buildArmyRoster,
  getArmyBbSpec,
  getEyeHeight,
  getSoldierAdsOrigin,
  getSoldierPoseOffset,
  raycastSoldierHit,
} from '../games/army/ArmyWorld.js';

test('ARMY defines 4 classes (officer/rifleman/sniper/gunner) x 2 factions with historical weapons', () => {
  assert.deepEqual([...ARMY_CLASS_ORDER], ['officer', 'rifleman', 'sniper', 'gunner']);
  assert.equal(ARMY_CLASSES.officer.name, 'オフィサー');
  assert.equal(ARMY_CLASSES.rifleman.name, 'ライフルマン');
  assert.equal(ARMY_CLASSES.sniper.name, 'スナイパー');
  assert.equal(ARMY_CLASSES.gunner.name, 'ガンナー');
  assert.equal(ARMY_FACTIONS.blue.name, 'Allies');
  assert.equal(ARMY_FACTIONS.red.name, 'Axis');
  assert.equal(getArmyWeaponSpec('blue', 'officer').id, 'thompson');
  assert.equal(getArmyWeaponSpec('red', 'officer').id, 'mp40');
  assert.equal(getArmyWeaponSpec('blue', 'rifleman').id, 'm1_garand');
  assert.equal(getArmyWeaponSpec('blue', 'rifleman').pingOnEmpty, true);
  assert.equal(getArmyWeaponSpec('red', 'rifleman').id, 'g43');
  assert.equal(getArmyWeaponSpec('blue', 'sniper').id, 'm1903');
  assert.equal(getArmyWeaponSpec('blue', 'sniper').scope, true);
  assert.equal(getArmyWeaponSpec('red', 'sniper').id, 'kar98k');
  assert.equal(getArmyWeaponSpec('red', 'sniper').scope, true);
  assert.equal(getArmyWeaponSpec('blue', 'gunner').id, 'bar');
  assert.equal(getArmyWeaponSpec('blue', 'gunner').magSize, 20);
  assert.equal(getArmyWeaponSpec('red', 'gunner').id, 'mg34');
  assert.equal(getArmyWeaponSpec('red', 'gunner').magSize, 50);
  assert.ok(getArmyWeaponSpec('blue', 'gunner').bipodCrouchMult < 0.55);
  assert.ok(getArmyWeaponSpec('red', 'gunner').bipodCrouchMult < 0.55);
  assert.equal(getArmyWeaponSpec('blue', 'gunner').coverDmgMult, 1.35);
  assert.equal(getArmyWeaponSpec('red', 'gunner').coverDmgMult, 1.35);
  // Heavier WW2 reload durations
  assert.equal(getArmyWeaponSpec('blue', 'officer').reloadSec, 3.5);
  assert.equal(getArmyWeaponSpec('red', 'officer').reloadSec, 3.6);
  assert.equal(getArmyWeaponSpec('blue', 'rifleman').reloadSec, 3.0);
  assert.equal(getArmyWeaponSpec('red', 'rifleman').reloadSec, 3.4);
  assert.equal(getArmyWeaponSpec('blue', 'sniper').reloadSec, 4.6);
  assert.equal(getArmyWeaponSpec('red', 'sniper').reloadSec, 4.6);
  assert.equal(getArmyWeaponSpec('blue', 'gunner').reloadSec, 4.2);
  assert.equal(getArmyWeaponSpec('red', 'gunner').reloadSec, 6.0);
  // Legacy class aliases resolve seamlessly
  assert.equal(normalizeArmyClass('assault'), 'officer');
  assert.equal(normalizeArmyClass('scout'), 'sniper');
  for (const cid of ARMY_CLASS_ORDER) {
    assert.ok(ARMY_CLASSES[cid]);
  }
});

test('ARMY Ramelle Bridge terrain supports 3 bridges, canal blocking, and half-open pillbox rear entry', () => {
  assert.equal(ARMY_BRIDGES.length, 3);
  assert.equal(ARMY_FLAGS.length, 5);
  assert.deepEqual(ARMY_FLAGS.map((f) => f.id), ['A', 'B', 'C', 'D', 'E']);

  // Off-bridge canal bank blocks wading
  const bankPos = { x: 2, y: 0, z: 32 };
  resolveSoldierCollision(bankPos, 0.45);
  assert.ok(Math.abs(bankPos.x) >= ARMY_CANAL.halfWidth + 0.44, `expected bank push-out, got x=${bankPos.x}`);

  // Bridge deck lets soldiers cross x = 0 cleanly
  const brPos = { x: 0, y: 0, z: 0 };
  assert.equal(isOnArmyBridge(brPos.x, brPos.z), true);
  resolveSoldierCollision(brPos, 0.45);
  assert.equal(brPos.x, 0);
  assert.ok(brPos.y > 1.0, `expected elevated bridge deck height, got y=${brPos.y}`);

  // Contoured smooth bridge approaches (no sudden vertical cliff at ramp entrances)
  for (const b of ARMY_BRIDGES) {
    const halfL = b.length * 0.5;
    let prevY = getArmyGroundHeight(b.x - halfL - 1.0, b.z);
    let maxStep = 0;
    let peakY = prevY;
    for (let x = b.x - halfL - 0.75; x <= b.x + halfL + 1.0; x += 0.25) {
      const y = getArmyGroundHeight(x, b.z);
      const dy = Math.abs(y - prevY);
      if (dy > maxStep) maxStep = dy;
      if (y > peakY) peakY = y;
      prevY = y;
    }
    assert.ok(Math.abs(peakY - b.deckY) < 0.01, `${b.id} peak should reach ${b.deckY}, got ${peakY}`);
    assert.ok(maxStep < 0.10, `${b.id} ramp should be smooth (maxStep < 0.10m per 0.25m), got ${maxStep.toFixed(4)}`);
    assert.equal(getBridgeDeckY(b, b.x - halfL), 0);
    assert.equal(getBridgeDeckY(b, b.x + halfL), 0);
  }

  // Bridge side parapet push-out keeps soldiers off stone wing-walls and inside railings
  const outParapet = { x: -12, y: 0, z: -7.45 };
  resolveSoldierCollision(outParapet, 0.45);
  assert.ok(outParapet.z <= -7.70, `expected outside parapet push-out (z <= -7.70), got z=${outParapet.z}`);
  const inParapet = { x: 0, y: 0, z: -6.9 };
  resolveSoldierCollision(inParapet, 0.45);
  assert.ok(inParapet.z >= -6.22, `expected inside parapet push-in (z >= -6.22), got z=${inParapet.z}`);

  // U-shaped west pillbox (-23, -18) has open rear (west side) and low front lip (east side)
  const inside = { x: -23, y: 0, z: -18 };
  resolveSoldierCollision(inside, 0.45);
  assert.equal(inside.x, -23);
  assert.equal(inside.z, -18);

  // Standing eye (1.58m) shoots cleanly over front lip (1.18m); crouching eye (1.00m) is shielded!
  const standHit = raycastArmyCover({ x: -23, y: getEyeHeight(false), z: -18 }, { x: -10, y: getEyeHeight(false), z: -18 });
  const crouchHit = raycastArmyCover({ x: -23, y: getEyeHeight(true), z: -18 }, { x: -10, y: getEyeHeight(true), z: -18 });
  assert.equal(standHit, null, 'standing should fire cleanly over pillbox front lip');
  assert.ok(crouchHit && crouchHit.cover.id === 'pb_w_front', 'crouching should be shielded by pillbox front lip');
});

test('ARMY cover crouch shielding, headshots, M1 Garand empty ping, HP regen, and destructible sandbags', () => {
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'Allies-1' },
      { team: 'red', classId: 'scout', controller: 'human', name: 'Axis-1' },
    ],
  });
  const us = world.getSoldier(1);
  const ger = world.getSoldier(2);

  // 1. Place low sandbag sb_w1 (-16, -2.5) between soldiers; crouching blocks shot, standing hits
  us.pos = { x: -19, y: 0, z: -2.5 };
  ger.pos = { x: -12, y: 0, z: -2.5 };
  us.yaw = -Math.PI / 2;
  ger.yaw = Math.PI / 2;
  us.crouching = true;
  ger.crouching = true;
  us.pitch = 0;
  ger.fireCooldown = 0;
  ger.ads = true;
  world.fireWeapon(ger);
  assert.equal(us.hp, us.maxHp, 'crouching soldier should be protected by low sandbag');

  // Standing unobstructed headshot kills in 1 shot with M1 Garand / Kar98k
  us.pos = { x: -50, y: 0, z: 56 };
  ger.pos = { x: -30, y: 0, z: 56 };
  us.crouching = false;
  ger.crouching = false;
  ger.hp = ger.maxHp;
  us.yaw = -Math.PI / 2;
  us.pitch = -0.002;
  us.fireCooldown = 0;
  us.ads = true;
  us.bloom = 0;
  world.fireWeapon(us);
  assert.equal(ger.alive, false, 'M1 Garand standing headshot should kill in 1 shot');
  assert.equal(us.headshots, 1);

  // 2. Empty M1 Garand magazine triggers auto-reload with iconic ping: true
  us.ammo = 1;
  us.fireCooldown = 0;
  us.reloadTimer = 0;
  world.events = [];
  world.fireWeapon(us);
  const rldEv = world.events.find((e) => e.type === 'reload');
  assert.ok(rldEv && rldEv.ping === true, 'M1 Garand should emit ping: true on last round');

  // 3. Health regeneration starts after ARMY_REGEN_DELAY_SEC
  us.hp = 50;
  us.timeSinceDamaged = ARMY_REGEN_DELAY_SEC + 0.1;
  world.step({}, 0.5);
  assert.ok(us.hp > 50, `expected HP regen after delay, got ${us.hp}`);

  // 4. Destructible sandbag breaks when HP reaches 0
  const sb = ARMY_COVERS.find((c) => c.id === 'sb_b1');
  world.damageCover(sb, sb.maxHp + 10, us.id);
  assert.equal(world.coverStates.get(sb.id), 0);
});

test('ARMY 6v6 squad AI runs stably for 25s, fires, crosses bridges, and captures flags', () => {
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'ai', aiSkill: 'normal' },
      { team: 'blue', classId: 'assault', controller: 'ai', aiSkill: 'normal' },
      { team: 'blue', classId: 'scout', controller: 'ai', aiSkill: 'normal' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', aiSkill: 'normal' },
      { team: 'blue', classId: 'assault', controller: 'ai', aiSkill: 'normal' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', aiSkill: 'normal' },
      { team: 'red', classId: 'rifleman', controller: 'ai', aiSkill: 'normal' },
      { team: 'red', classId: 'assault', controller: 'ai', aiSkill: 'normal' },
      { team: 'red', classId: 'scout', controller: 'ai', aiSkill: 'normal' },
      { team: 'red', classId: 'rifleman', controller: 'ai', aiSkill: 'normal' },
      { team: 'red', classId: 'assault', controller: 'ai', aiSkill: 'normal' },
      { team: 'red', classId: 'rifleman', controller: 'ai', aiSkill: 'normal' },
    ],
  });

  let totalShots = 0;
  let totalHits = 0;
  for (let i = 0; i < 60 * 45; i++) {
    const inputs = {};
    for (const s of world.soldiers) inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
    world.step(inputs, ARMY_SIM_DT);
    for (const ev of world.events) {
      if (ev.type === 'shot') totalShots++;
      if (ev.type === 'hit') totalHits++;
    }
    world.events = [];
  }

  assert.ok(world.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.z) && Number.isFinite(s.pos.y)));
  assert.ok(totalShots >= 10, `expected lively firefight (>=10 shots), got ${totalShots}`);
  assert.ok(totalHits >= 1, `expected AI hits in 45s skirmish, got ${totalHits}`);
  assert.ok(world.flags.some((f) => f.owner !== null || Math.abs(f.progress) > 0.25), 'expected flag capture progress');
});

test('ARMY frontend modules use ../../games/army/ relative imports (never ../../../games/)', () => {
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'js', 'army');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 6);
  for (const file of files) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.ok(!src.includes('../../../games/'), `${file} has broken ../../../games/ import`);
    if (src.includes('games/army/')) {
      assert.ok(src.includes('../../games/army/'), `${file} should use ../../games/army/`);
    }
  }
});

test('ARMY roster supports up to 12v12 humans plus AI filler up to 16v16 (32 total)', () => {
  assert.equal(ARMY_MAX_HUMAN_PER_TEAM, 12);
  assert.equal(ARMY_MAX_PER_TEAM, 16);

  const fullMixed = buildArmyRoster({ perTeam: 16, humanBlue: 12, humanRed: 12, aiFill: true });
  assert.equal(fullMixed.length, 32);
  assert.equal(fullMixed.filter((r) => r.controller === 'human').length, 24);
  assert.equal(fullMixed.filter((r) => r.controller === 'ai').length, 8);
  assert.equal(fullMixed.filter((r) => r.team === 'blue' && r.controller === 'human').length, 12);
  assert.equal(fullMixed.filter((r) => r.team === 'red' && r.controller === 'ai').length, 4);

  // Clamps excess human counts and perTeam cleanly
  const clamped = buildArmyRoster({ perTeam: 99, humanBlue: 20, humanRed: 18, aiFill: true });
  assert.equal(clamped.length, 32);
  assert.equal(clamped.filter((r) => r.controller === 'human').length, 24);
  assert.equal(clamped.filter((r) => r.controller === 'ai').length, 8);
});

test('ARMY 16v16 (32-soldier) AI skirmish runs stably for 25s with staggered LOS and separation', () => {
  const world = new ArmyWorld({ perTeam: 16, humanBlue: 0, humanRed: 0, aiFill: true });
  assert.equal(world.soldiers.length, 32);
  assert.equal(world.startTickets, 300);

  let totalShots = 0;
  let totalHits = 0;
  const t0 = performance.now();
  for (let i = 0; i < 60 * 25; i++) {
    const inputs = {};
    for (const s of world.soldiers) inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
    world.step(inputs, ARMY_SIM_DT);
    for (const ev of world.events) {
      if (ev.type === 'shot') totalShots++;
      if (ev.type === 'hit') totalHits++;
    }
    world.events = [];
  }
  const elapsedMs = performance.now() - t0;

  assert.ok(world.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.z) && Number.isFinite(s.pos.y)));
  assert.ok(totalShots >= 40, `expected lively 16v16 firefight (>=40 shots), got ${totalShots}`);
  assert.ok(totalHits >= 5, `expected multiple hits in 25s 16v16 skirmish, got ${totalHits}`);
  assert.ok(world.flags.some((f) => f.owner !== null || Math.abs(f.progress) > 0.25), 'expected flag capture progress');
  assert.ok(elapsedMs < 3500, `expected fast 16v16 sim (<3500ms), got ${elapsedMs.toFixed(1)}ms`);
});

test('ARMY AI spectator mode toggles soldier controller and exposes spectator UI controls', () => {
  const world = new ArmyWorld({ perTeam: 6, humanBlue: 1, humanRed: 0, aiFill: true });
  assert.equal(world.getSoldier(1).controller, 'human');
  assert.equal(world.setSoldierController(1, 'ai'), true);
  assert.equal(world.getSoldier(1).controller, 'ai');
  assert.ok(world.soldiers.every((s) => s.controller === 'ai'));
  assert.equal(world.setSoldierController(1, 'human'), true);
  assert.equal(world.getSoldier(1).controller, 'human');
  assert.equal(world.setSoldierController(999, 'ai'), false);

  const htmlPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'army-fps.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(html.includes('id="btn-spectate-toggle"'));
  assert.ok(html.includes('id="army-spectate-bar"'));
  assert.ok(html.includes('id="army-size-select"'));
  assert.ok(html.includes('data-spec-cam="overview"'));
  assert.ok(html.includes('data-spec-cam="tps"'));
  assert.ok(html.includes('data-spec-cam="fps"'));
  assert.ok(html.includes('id="atmo-blur-layer"'));
  assert.ok(html.includes('id="btn-atmo-toggle"'));
  assert.ok(html.includes('.blur-scope'));
  assert.ok(html.includes('.blur-ads'));
});

test('ARMY unified occlusion blocks bridge parapets, decks, terrain, and tree trunks; AI never fires through cover', () => {
  // 1. Main stone bridge parapet blocks shots across z = ±7m at y = 1.6m
  const parapetHit = raycastArmyCover({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -12 });
  assert.ok(parapetHit && parapetHit.kind === 'bridge', `expected bridge parapet hit, got ${JSON.stringify(parapetHit)}`);

  // 2. Main stone bridge deck blocks upward/downward shots passing through deck
  const deckHit = raycastArmyCover({ x: 0, y: -0.2, z: 0 }, { x: 0, y: 2.5, z: 0 });
  assert.ok(deckHit && deckHit.kind === 'bridge', `expected bridge deck hit, got ${JSON.stringify(deckHit)}`);

  // 3. Solid tree trunk blocks LOS
  const tr = ARMY_TREES[0];
  const trY = getArmyTerrainBaseHeight(tr.x, tr.z) + 1.4;
  const treeHit = raycastArmyCover({ x: tr.x - 4, y: trY, z: tr.z }, { x: tr.x + 4, y: trY, z: tr.z });
  assert.ok(treeHit && treeHit.kind === 'tree', `expected tree trunk hit, got ${JSON.stringify(treeHit)}`);

  // 4. Terrain blocks downward shot diving underground
  const terrHit = raycastArmyCover({ x: -80, y: 1.4, z: 80 }, { x: -80, y: -3.0, z: 95 });
  assert.ok(terrHit && terrHit.kind === 'terrain', `expected terrain occlusion hit, got ${JSON.stringify(terrHit)}`);

  // 5. AI scout behind solid house w_h1 (-46, -42) never fires through it
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'Allies-1' },
      { team: 'red', classId: 'scout', controller: 'ai', name: 'Axis-Scout' },
    ],
  });
  const allies = world.getSoldier(1);
  const scout = world.getSoldier(2);
  allies.pos = { x: -46, y: 0, z: -60 };
  scout.pos = { x: -46, y: 0, z: -24 };
  scout.yaw = 0; // looking north through house w_h1
  const blockedInp = computeArmyAiInput(scout, world, ARMY_SIM_DT);
  assert.equal(blockedInp.fire, false, 'AI scout must not fire through solid house');

  // 6. AI scout behind 1.12m sandbag sb_w1 (-16, -2.5) stays standing (does not crouch into sandbag!) when target is >26m away
  allies.pos = { x: -48, y: 0, z: -2.5 };
  scout.pos = { x: -12, y: 0, z: -2.5 };
  scout.yaw = Math.PI / 2;
  scout.aiState.lastScanTick = -999;
  scout.aiState.targetId = null;
  scout.reloadTimer = 0;
  scout.hp = scout.maxHp;
  const standOrigin = getSoldierAdsOrigin({ pos: scout.pos, crouching: false });
  const crouchOrigin = getSoldierAdsOrigin({ pos: scout.pos, crouching: true });
  assert.equal(hasArmyLineOfSight(standOrigin, { x: -48, y: 1.28, z: -2.5 }, world.coverStates), true);
  assert.equal(hasArmyLineOfSight(crouchOrigin, { x: -48, y: 1.28, z: -2.5 }, world.coverStates), false);
  const coverInp = computeArmyAiInput(scout, world, ARMY_SIM_DT);
  assert.equal(coverInp.crouch, false, 'AI scout should stay standing when crouching would be blocked by 1.12m sandbag');
});

test('ARMY 2-stage progressive Auto-Aim locks body first, climbs to headshot, and respects LOS occlusion', () => {
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'Allies-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'Axis-1' },
    ],
  });
  const self = world.getSoldier(1);
  const enemy = world.getSoldier(2);
  // Open unobstructed lane (z = 56)
  self.pos = { x: -50, y: 0, z: 56 };
  enemy.pos = { x: -30, y: 0, z: 56 };
  enemy.crouching = false;

  let yaw = -Math.PI / 2 + 0.04;
  let pitch = -0.02;

  // TPS non-ADS: Auto-Aim never engages
  const tpsSt = createAutoAimState();
  const tpsRes = stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: yaw, aimPitch: pitch, ads: false, isFps: false, dt: 1 / 60, state: tpsSt });
  assert.equal(tpsSt.targetId, null, 'Auto-Aim must not engage in TPS non-ADS');
  assert.equal(tpsRes.yaw, yaw);
  assert.equal(tpsRes.pitch, pitch);

  // FPS non-ADS: Auto-Aim must also stay strictly OFF (ADS-only in both TPS and FPS)
  const fpsSt = createAutoAimState();
  const fpsRes = stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: yaw, aimPitch: pitch, ads: false, isFps: true, dt: 1 / 60, state: fpsSt });
  assert.equal(fpsSt.targetId, null, 'Auto-Aim must not engage in FPS non-ADS');
  assert.equal(fpsSt.mode, 'off');
  assert.equal(fpsRes.yaw, yaw);
  assert.equal(fpsRes.pitch, pitch);

  // Pressing ADS while sprinting immediately cancels sprint and enters ADS
  self.sprinting = true;
  self.ads = false;
  world.step({ 1: { moveFwd: 1, sprint: true, ads: true } }, ARMY_SIM_DT);
  assert.equal(self.sprinting, false, 'ADS must cancel sprint');
  assert.equal(self.ads, true, 'ADS must activate even when sprint is held');

  // Sprinting forward while crouched automatically stands up and sprints
  self.crouching = true;
  self.sprinting = false;
  self.ads = false;
  world.step({ 1: { moveFwd: 1, crouch: true, sprint: true } }, ARMY_SIM_DT);
  assert.equal(self.crouching, false, 'Sprinting forward from crouch must stand up');
  assert.equal(self.sprinting, true, 'Sprinting forward from crouch must enter sprint');

  // Firing or ADS still blocks sprint-stand
  self.crouching = true;
  self.sprinting = false;
  world.step({ 1: { moveFwd: 1, crouch: true, sprint: true, ads: true } }, ARMY_SIM_DT);
  assert.equal(self.crouching, true, 'ADS must keep soldier crouched instead of sprint-standing');
  assert.equal(self.sprinting, false, 'ADS must block sprint from crouch');
  const armyMainSrc = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'js', 'army', 'armyMain.js'), 'utf8');
  assert.ok(armyMainSrc.includes('if (crouchToggle && (kbSprint || padSprint) && totalFwd > 0.35'), 'armyMain must clear crouchToggle when explicitly sprinting forward');
  self.crouching = false;
  self.ads = false;

  const st = createAutoAimState();

  // Stage 1: initial lock stays on BODY (1.16m -> pitch ~ -0.021 rad from 1.58m eye at 20m)
  for (let i = 0; i < 18; i++) {
    const res = stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: yaw, aimPitch: pitch, ads: true, dt: 1 / 60, state: st });
    yaw = res.yaw;
    pitch = res.pitch;
  }
  assert.equal(st.targetId, enemy.id);
  assert.equal(st.stage, 'body', `expected body stage early, got ${st.stage}`);
  assert.ok(pitch < -0.015, `expected pitch aimed at chest (~-0.021), got ${pitch}`);

  // Intermediate check at 1.00s (60 frames total): still solidly on body
  for (let i = 0; i < 42; i++) {
    const res = stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: yaw, aimPitch: pitch, ads: true, dt: 1 / 60, state: st });
    yaw = res.yaw;
    pitch = res.pitch;
  }
  assert.equal(st.stage, 'body', `expected body stage at 1.0s, got ${st.stage}`);
  assert.ok(st.headProgress < 0.05, `expected no climb at 1.0s, got headProgress=${st.headProgress.toFixed(3)}`);

  // Intermediate check at 2.00s (120 frames total): climbing slowly, not yet HS
  for (let i = 0; i < 60; i++) {
    const res = stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: yaw, aimPitch: pitch, ads: true, dt: 1 / 60, state: st });
    yaw = res.yaw;
    pitch = res.pitch;
  }
  assert.notEqual(st.stage, 'head', `expected still climbing at 2.0s, got ${st.stage}`);
  assert.ok(st.headProgress < 0.70, `expected slow climb at 2.0s, got headProgress=${st.headProgress.toFixed(3)}`);

  // Stage 2: holding aim over ~3.5s (210 frames total) smoothly reaches HEADSHOT (1.54m -> pitch ~ -0.002 rad)
  for (let i = 0; i < 90; i++) {
    const res = stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: yaw, aimPitch: pitch, ads: true, dt: 1 / 60, state: st });
    yaw = res.yaw;
    pitch = res.pitch;
  }
  assert.equal(st.stage, 'head', `expected head stage after holding aim, got ${st.stage}`);
  assert.ok(st.headProgress > 0.95);
  assert.ok(pitch > -0.007 && pitch < 0.005, `expected pitch aimed at head (~-0.002), got ${pitch}`);

  // Auto-Aim indicator uses converging corner brackets instead of circular reload-like rings
  const armyHudSrc = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'js', 'army', 'armyHud.js'), 'utf8');
  const aaFnStart = armyHudSrc.indexOf('_drawAutoAimIndicator(ctx, cx, cy, st, useScope)');
  const aaFnEnd = armyHudSrc.indexOf('_drawSniperScope(', aaFnStart);
  const aaFnSrc = armyHudSrc.slice(aaFnStart, aaFnEnd);
  assert.ok(aaFnSrc.includes('maxB - (maxB - minB) * p') && !aaFnSrc.includes('ctx.arc('), 'Auto-Aim indicator must use converging corner brackets without ctx.arc rings');

  // Strictly refuses to lock through solid house w_h1 (-46, -42)
  self.pos = { x: -46, y: 0, z: -24 };
  enemy.pos = { x: -46, y: 0, z: -60 };
  const blockedSt = createAutoAimState();
  stepArmyAutoAim({ self, soldiers: world.soldiers, coverStates: world.coverStates, aimYaw: 0, aimPitch: 0, ads: true, dt: 1 / 60, state: blockedSt });
  assert.equal(blockedSt.targetId, null, 'Auto-Aim must not lock through solid cover');

  const html = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'army-fps.html'), 'utf8');
  assert.ok(html.includes('id="btn-autoaim-toggle"'));
  assert.ok(html.includes('id="army-debug-bar"'));
  assert.ok(html.includes('id="btn-debug-toggle"'));
  assert.ok(html.includes('id="dbg-stats"'));
  const lobbyHtml = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'army.html'), 'utf8');
  assert.ok(lobbyHtml.includes('id="q-army-debug"'), 'army.html must expose quick launch debug checkbox');
  assert.ok(lobbyHtml.includes("sp.set('debug',"), 'army.html must forward debug query param');
});

test('ARMY bolt-action snipers use 3s cycle with un-scoped boltTimer, and AI has reaction delay', () => {
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'scout', controller: 'human', name: 'Allies-Sniper' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'Axis-Target' },
    ],
  });
  const sniper = world.getSoldier(1);
  const target = world.getSoldier(2);
  sniper.pos = { x: -50, y: 0, z: 56 };
  target.pos = { x: -30, y: 0, z: 56 };
  sniper.yaw = -Math.PI / 2;
  sniper.pitch = 0;
  sniper.ads = true;

  // Firing bolt-action rifle sets 3.0s fireCooldown & 1.0s post-shot follow-through (boltDelayTimer) while keeping scope/ADS up
  assert.equal(world.fireWeapon(sniper), true);
  assert.ok(Math.abs(sniper.fireCooldown - 3.0) < 0.01, `expected 3.0s cooldown, got ${sniper.fireCooldown}`);
  assert.ok(Math.abs(sniper.boltDelayTimer - 1.0) < 0.01, `expected 1.0s boltDelayTimer, got ${sniper.boltDelayTimer}`);
  assert.equal(sniper.boltTimer, 0, 'boltTimer must wait for 1.0s follow-through');
  assert.equal(sniper.ads, true, 'ADS/scope must remain up during 1.0s follow-through');

  // During 1.0s follow-through, reticle stays up and double-fire is blocked
  world.step({ 1: { ads: true, fire: true } }, 0.5);
  assert.ok(Math.abs(sniper.boltDelayTimer - 0.5) < 0.02, `expected ~0.5s boltDelayTimer, got ${sniper.boltDelayTimer}`);
  assert.equal(sniper.boltTimer, 0);
  assert.equal(sniper.ads, true, 'ADS/scope must stay on during follow-through');
  assert.equal(sniper.ammo, 4, 'Must not fire during follow-through');

  // After 1.0s follow-through expires, boltTimer starts (2.0s) and un-scopes
  world.step({ 1: { ads: true, fire: true } }, 0.5);
  assert.equal(sniper.boltDelayTimer, 0);
  assert.ok(Math.abs(sniper.boltTimer - 2.0) < 0.02, `expected ~2.0s boltTimer, got ${sniper.boltTimer}`);
  assert.equal(sniper.ads, false, 'ADS must drop when bolt cycle begins');

  // Cannot re-ADS or fire while cycling bolt
  world.step({ 1: { ads: true, fire: true } }, 0.5);
  assert.equal(sniper.ads, false, 'ADS must stay off while boltTimer > 0');
  assert.equal(sniper.ammo, 4, 'Must not fire during bolt cycle');

  // After boltTimer expires, ADS returns cleanly
  world.step({ 1: { ads: true, fire: false } }, 1.6);
  assert.equal(sniper.boltTimer, 0);
  assert.equal(sniper.ads, true, 'ADS must re-engage after bolt cycle');

  // AI newly spotting an enemy waits through reaction delay (acquireTimer > 0) before firing
  sniper.pos = { x: -50, y: 0, z: 56 };
  target.pos = { x: -30, y: 0, z: 56 };
  sniper.alive = true;
  target.alive = true;
  target.yaw = Math.PI / 2;
  target.aiState.lastScanTick = -999;
  target.aiState.targetId = null;
  target.aiState.lastEnemyId = null;
  target.aiState.acquireTimer = 0;
  const aiInp = computeArmyAiInput(target, world, ARMY_SIM_DT);
  assert.ok(target.aiState.acquireTimer > 0.3, `expected reaction delay, got ${target.aiState.acquireTimer}`);
  assert.equal(aiInp.fire, false, 'AI must not snap-fire on tick 0 of spotting');

  // AI scout always uses ADS/scope even at close range (10m) when boltTimer === 0
  sniper.pos = { x: -40, y: 0, z: 56 };
  target.pos = { x: -30, y: 0, z: 56 };
  sniper.yaw = -Math.PI / 2;
  sniper.boltDelayTimer = 0;
  sniper.boltTimer = 0;
  sniper.reloadTimer = 0;
  sniper.aiState.lastScanTick = -999;
  sniper.aiState.targetId = null;
  const closeScoutInp = computeArmyAiInput(sniper, world, ARMY_SIM_DT);
  assert.equal(closeScoutInp.ads, true, 'AI scout must always ADS/scope even at close range (10m)');
});

test('ARMY soldier rig animates natural walk, alternating crouch-walk, backward gait, and smooth stance blend', () => {
  const sampleRig = (soldierState, frames = 90) => {
    const rig = createSoldierMesh('blue', 'rifleman');
    for (let i = 0; i < 40; i++) animateSoldierRig(rig, soldierState, 1 / 60);
    let lMin = Infinity, lMax = -Infinity, rMin = Infinity, rMax = -Infinity;
    let lkMax = -Infinity, rkMax = -Infinity, yMax = -Infinity, yMin = Infinity;
    const p0 = rig.animState.phase;
    for (let i = 0; i < frames; i++) {
      animateSoldierRig(rig, soldierState, 1 / 60);
      lMin = Math.min(lMin, rig.leftLeg.rotation.x);
      lMax = Math.max(lMax, rig.leftLeg.rotation.x);
      rMin = Math.min(rMin, rig.rightLeg.rotation.x);
      rMax = Math.max(rMax, rig.rightLeg.rotation.x);
      lkMax = Math.max(lkMax, rig.leftKnee.rotation.x);
      rkMax = Math.max(rkMax, rig.rightKnee.rotation.x);
      yMin = Math.min(yMin, rig.bodyPivot.position.y);
      yMax = Math.max(yMax, rig.bodyPivot.position.y);
    }
    return { lRange: lMax - lMin, rRange: rMax - rMin, lkMax, rkMax, yMin, yMax, dPhase: rig.animState.phase - p0 };
  };

  // Standing walk & sprint: anatomical backward knee bend & grounded pelvis
  const walk = sampleRig({ id: 1, alive: true, crouching: false, sprinting: false, ads: false, yaw: 0, pitch: 0, vel: [0, 0, -5.2] });
  assert.ok(walk.lRange > 0.7 && walk.rRange > 0.7, `expected full walk stride, got L=${walk.lRange} R=${walk.rRange}`);
  assert.ok(walk.lkMax <= 0 && walk.rkMax <= 0, `knees must bend anatomically (<= 0), got ${walk.lkMax}, ${walk.rkMax}`);
  assert.ok(walk.yMax <= 0.01, `pelvis must stay grounded, got max y=${walk.yMax}`);

  // Crouch-walk: both legs actively alternate (no frozen sliding pose!)
  const crouchWalk = sampleRig({ id: 1, alive: true, crouching: true, sprinting: false, ads: false, yaw: 0, pitch: 0, vel: [0, 0, -2.9] });
  assert.ok(crouchWalk.lRange > 0.6 && crouchWalk.rRange > 0.6, `crouch-walk must actively stride both legs, got L=${crouchWalk.lRange} R=${crouchWalk.rRange}`);
  assert.ok(crouchWalk.lkMax <= 0 && crouchWalk.rkMax <= 0);
  assert.ok(crouchWalk.yMax < -0.18, `crouch-walk pelvis must stay low, got ${crouchWalk.yMax}`);

  // Backward walk reverses gait phase direction
  const backWalk = sampleRig({ id: 1, alive: true, crouching: false, sprinting: false, ads: false, yaw: 0, pitch: 0, vel: [0, 0, 4.0] });
  assert.ok(backWalk.dPhase < 0, `backward walk must reverse phase, got dPhase=${backWalk.dPhase}`);

  // Smooth stand -> crouch transition (no instant 1-frame snap)
  const tr = createSoldierMesh('blue', 'rifleman');
  const standS = { id: 2, alive: true, crouching: false, sprinting: false, ads: false, yaw: 0, pitch: 0, vel: [0, 0, 0] };
  animateSoldierRig(tr, standS, 1 / 60);
  const crouchS = { ...standS, crouching: true };
  animateSoldierRig(tr, crouchS, 1 / 60);
  assert.ok(tr.bodyPivot.position.y < -0.01 && tr.bodyPivot.position.y > -0.15, `expected smooth 1-frame crouch blend, got ${tr.bodyPivot.position.y}`);
  for (let i = 0; i < 24; i++) animateSoldierRig(tr, crouchS, 1 / 60);
  assert.ok(tr.bodyPivot.position.y < -0.28, `expected settled crouch below -0.28m, got ${tr.bodyPivot.position.y}`);
});

test('ARMY fatal shot records hit direction and triggers 3-phase directional collapse without sinking', () => {
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'Allies-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'Axis-1' },
    ],
  });
  const shooter = world.getSoldier(1);
  const victim = world.getSoldier(2);
  shooter.pos = { x: -50, y: 0, z: 56 };
  victim.pos = { x: -30, y: 0, z: 56 };
  shooter.yaw = -Math.PI / 2; // shooting +X
  shooter.pitch = -0.002;
  victim.yaw = Math.PI / 2;   // facing -X (straight toward shooter)
  shooter.ads = true;
  shooter.bloom = 0;
  shooter.fireCooldown = 0;
  world.fireWeapon(shooter);
  assert.equal(victim.alive, false);
  const snapVictim = world.consumeSnapshot().soldiers.find((s) => s.id === 2);
  assert.ok(snapVictim.deathHitFwd < -0.5, `head-on shot should record negative deathHitFwd, got ${snapVictim.deathHitFwd}`);
  assert.equal(snapVictim.deathHeadshot, true);

  const scenarios = [
    { label: 'back', startCrouch: false, dead: { id: 1, alive: false, deathHitFwd: -0.95, deathHitRight: 0.1, deathHeadshot: false, deathStyle: 1 } },
    { label: 'front', startCrouch: false, dead: { id: 2, alive: false, deathHitFwd: 0.92, deathHitRight: -0.1, deathHeadshot: false, deathStyle: 1 } },
    { label: 'side', startCrouch: false, dead: { id: 3, alive: false, deathHitFwd: 0.0, deathHitRight: 0.95, deathHeadshot: false, deathStyle: 1 } },
    { label: 'crouch_dead', startCrouch: true, dead: { id: 4, alive: false, deathHitFwd: -0.9, deathHitRight: 0, deathHeadshot: true, deathStyle: 2 } },
  ];

  for (const sc of scenarios) {
    const rig = createSoldierMesh('red', 'rifleman');
    const live = { id: sc.dead.id, alive: true, crouching: sc.startCrouch, sprinting: false, ads: false, yaw: 0, pitch: 0, vel: [0, 0, 0] };
    for (let i = 0; i < 30; i++) animateSoldierRig(rig, live, 1 / 60);
    let midY = 0;
    let settledY = 0;
    for (let f = 1; f <= 60; f++) {
      animateSoldierRig(rig, sc.dead, 1 / 60);
      const rx = rig.bodyPivot.rotation.x;
      const rz = rig.bodyPivot.rotation.z;
      const worldPelvisY = rig.bodyPivot.position.y + rig.spec.waistY * Math.cos(rx) * Math.cos(rz);
      assert.ok(worldPelvisY >= 0.10 && worldPelvisY <= 0.92, `${sc.label} frame ${f}: pelvisY out of range (${worldPelvisY.toFixed(3)})`);
      assert.ok(rig.leftKnee.rotation.x <= 0 && rig.rightKnee.rotation.x <= 0, `${sc.label} frame ${f}: knee sign invalid`);
      if (f === 9) midY = worldPelvisY;       // t = 0.15s: mid-buckle
      if (f === 57) settledY = worldPelvisY;  // t = 0.95s: settled on ground
    }
    assert.ok(settledY < midY - 0.15, `${sc.label}: expected progressive drop (mid=${midY.toFixed(3)} -> settled=${settledY.toFixed(3)})`);
    assert.ok(settledY >= 0.12 && settledY <= 0.22, `${sc.label}: expected ground settle [0.12, 0.22], got ${settledY.toFixed(3)}`);
  }
});

test('ARMY config.js persists activeTitle army and all army* server rules cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-cfg-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const saved = saveConfig({
      activeTitle: 'army',
      armyPreset: '16v16',
      armyAiFill: false,
      armyAllowAutoAim: false,
      armyAllowTps: false,
      armyMatchTimeSec: 600,
      armySpectatorMode: 'tps',
    }, cfgPath);
    assert.equal(saved.activeTitle, 'army');
    assert.equal(saved.armyPreset, '16v16');
    assert.equal(saved.armyAiFill, false);
    assert.equal(saved.armyAllowAutoAim, false);
    assert.equal(saved.armyAllowTps, false);
    assert.equal(saved.armyMatchTimeSec, 600);
    assert.equal(saved.armySpectatorMode, 'tps');
    const loaded = loadConfig(cfgPath);
    assert.equal(loaded.activeTitle, 'army');
    assert.equal(loaded.armyPreset, '16v16');
    assert.equal(sanitizeConfig({ armyPreset: '99v99', armySpectatorMode: 'invalid' }, loaded).armyPreset, '16v16');
    assert.equal(sanitizeConfig({ armyPreset: '99v99', armySpectatorMode: 'invalid' }, loaded).armySpectatorMode, 'tps');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP serves /army, /army-fps.html, and /games/army/ArmyWorld.js with expected lobby/host UI', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-http-'));
  const gs = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'),
    lanAdvertise: false,
  });
  try {
    for (const p of ['/army', '/army-fps.html', '/games/army/ArmyWorld.js']) {
      const res = await fetch(`http://127.0.0.1:${gs.port}${p}`);
      assert.equal(res.status, 200, `expected 200 for ${p}`);
    }
    const html = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'army.html'), 'utf8');
    assert.ok(!/<details class="quick-accordion" id="army-quick-accordion" open/.test(html), 'Quick Launch must start collapsed');
    assert.ok(!/<details class="quick-accordion" id="army-controls-accordion" open/.test(html), 'Controls guide must start collapsed');
    assert.ok(html.includes('サーバに関する設定'));
    assert.ok(html.includes('ゲームに関する設定'));
    assert.ok(html.includes('詳細設定（全クライアント強制）'));
    assert.ok(html.includes('id="btn-server-end"'));
    assert.ok(html.includes('id="btn-server-return-lobby"'));
    assert.ok(html.includes('id="q-army-team"'));
    assert.ok(html.includes('id="q-army-class"'));
    assert.ok(html.includes('id="q-army-size"'));
    assert.ok(html.includes('id="q-army-autoaim"'));
    assert.ok(html.includes('id="q-btn-mobile"'));
    assert.ok(!html.includes('32人・AI賑やかし'), '16v16 dropdown must not include AI賑やかし commentary');

    // Unified connect-first matching gate across WING, TANK, and ARMY
    const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
    for (const page of ['wing.html', 'tank.html', 'army.html']) {
      const pHtml = fs.readFileSync(path.join(pubDir, page), 'utf8');
      assert.ok(pHtml.includes('class="card lan-only-section hidden-view" id="section-matching"'), `${page}: #section-matching must start hidden`);
      assert.ok(pHtml.includes('id="match-connected-server-bar"'), `${page}: missing connected server bar`);
      assert.ok(pHtml.includes('id="match-connected-server-name"'), `${page}: missing connected server name`);
      assert.ok(pHtml.includes('id="btn-disconnect-server"'), `${page}: missing disconnect button`);
      assert.ok(pHtml.includes('選択サーバへ接続'), `${page}: button must be labeled 選択サーバへ接続`);
      assert.ok(pHtml.includes("activeTitleChanged"), `${page}: must handle activeTitleChanged`);
    }
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket ARMY LAN multiplayer runs end-to-end with auto-balancing, rules, host controls, and disconnect release', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-ws-'));
  const gs = await createGameServer({
    port: 0,
    enableSdl: false,
    enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'),
    lanAdvertise: false,
  });
  const makeClient = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`);
    const msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    const waitFor = async (pred, label) => {
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline) {
        const hit = msgs.find(pred);
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error(`timeout waiting for ${label}`);
    };
    return { ws, msgs, waitFor };
  };

  const host = await makeClient();
  const p1 = await makeClient();
  const p2 = await makeClient();
  try {
    host.ws.send(JSON.stringify({ type: 'setActiveTitle', title: 'army' }));
    const switched = await host.waitFor((m) => m.type === 'activeTitleChanged', 'activeTitleChanged');
    assert.equal(switched.activeTitle, 'army');
    const info = await (await fetch(`http://127.0.0.1:${gs.port}/api/info`)).json();
    assert.equal(info.activeTitle, 'army');
    assert.equal(info.capabilities.armyMulti, true);

    // Join 2 players -> auto-balanced across Allies (blue) and Axis (red)
    p1.ws.send(JSON.stringify({ type: 'armyJoinLobby', name: 'ALLY-1', classId: 'officer', ready: true }));
    const j1 = await p1.waitFor((m) => m.type === 'armyLobbyJoined', 'p1 join');
    p2.ws.send(JSON.stringify({ type: 'armyJoinLobby', name: 'AXIS-1', classId: 'gunner', ready: true }));
    const j2 = await p2.waitFor((m) => m.type === 'armyLobbyJoined', 'p2 join');
    assert.notEqual(j1.team, j2.team, 'players should auto-balance across Allies and Axis');
    assert.equal(j1.classId, 'officer');
    assert.equal(j2.classId, 'gunner');

    // Host updates rules and launches match
    host.ws.send(JSON.stringify({ type: 'armyHello', role: 'spectator', name: 'HOST' }));
    host.ws.send(JSON.stringify({ type: 'updateConfig', config: { armyAllowAutoAim: false, armyAllowTps: false } }));
    host.ws.send(JSON.stringify({ type: 'armyLaunchMatch', spectatorMode: 'overview' }));
    await p1.waitFor((m) => m.type === 'armyMatchStarted', 'p1 start');
    await p2.waitFor((m) => m.type === 'armyMatchStarted', 'p2 start');

    // Players enter game and send live movement + ADS inputs
    p1.ws.send(JSON.stringify({ type: 'armyHello', role: 'player', slotId: j1.slotId, name: 'ALLY-1' }));
    p2.ws.send(JSON.stringify({ type: 'armyHello', role: 'player', slotId: j2.slotId, name: 'AXIS-1' }));
    const initState = await p1.waitFor((m) => m.type === 'armyState', 'initial armyState');
    const s1Init = initState.soldiers.find((s) => s.id === j1.slotId);
    assert.equal(initState.rules.allowAutoAim, false);
    assert.equal(initState.rules.allowTps, false);

    p1.ws.send(JSON.stringify({
      type: 'armyInput',
      slotId: j1.slotId,
      moveFwd: 1,
      aimYaw: s1Init.yaw,
      aimPitch: 0,
      ads: true,
    }));
    const movedState = await p1.waitFor((m) => {
      if (m.type !== 'armyState') return false;
      const cur = m.soldiers.find((s) => s.id === j1.slotId);
      return cur && cur.ads && Math.hypot(cur.pos[0] - s1Init.pos[0], cur.pos[2] - s1Init.pos[2]) > 0.2;
    }, 'p1 moved state');
    assert.ok(movedState);

    // Non-host player is denied reset/end/return-to-lobby
    p1.ws.send(JSON.stringify({ type: 'armyResetMatch' }));
    await p1.waitFor((m) => m.type === 'armyRematchDenied', 'p1 reset denied');
    p1.ws.send(JSON.stringify({ type: 'armyEndMatch' }));
    p1.ws.send(JSON.stringify({ type: 'armyReturnToLobby' }));
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(p1.msgs.filter((m) => m.type === 'armyRematchDenied').length >= 3);

    // Host ends match cleanly -> host_ended
    host.ws.send(JSON.stringify({ type: 'armyEndMatch' }));
    const ended = await host.waitFor((m) => m.type === 'armyMatchEnded', 'host_ended');
    assert.equal(ended.endReason, 'host_ended');

    // Host returns everyone to lobby
    host.ws.send(JSON.stringify({ type: 'armyReturnToLobby' }));
    await p1.waitFor((m) => m.type === 'armyReturnToLobby', 'p1 return lobby');

    // Disconnect releases slot back to AI
    p2.ws.close();
    await new Promise((r) => setTimeout(r, 120));
    const afterDc = [...host.msgs].reverse().find((m) => m.type === 'armyLobbyState');
    const released = afterDc?.soldiers?.find((s) => s.id === j2.slotId);
    assert.equal(released?.controller, 'ai', 'disconnected player slot must release back to AI');
  } finally {
    host.ws.close();
    p1.ws.close();
    p2.ws.close();
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ARMY per-team class caps (1 for 6v6, 2 for 8v8/12v12, 3 for 16v16), FCFS respawn, and hybrid AI yield/reserve', () => {
  assert.equal(getArmyClassCap(6, 'officer'), 1);
  assert.equal(getArmyClassCap(8, 'officer'), 2);
  assert.equal(getArmyClassCap(8, 'sniper'), 2);
  assert.equal(getArmyClassCap(8, 'gunner'), 2);
  assert.equal(getArmyClassCap(12, 'officer'), 2);
  assert.equal(getArmyClassCap(12, 'sniper'), 2);
  assert.equal(getArmyClassCap(12, 'gunner'), 2);
  assert.equal(getArmyClassCap(16, 'officer'), 3);
  assert.equal(getArmyClassCap(16, 'sniper'), 3);
  assert.equal(getArmyClassCap(16, 'gunner'), 3);
  assert.equal(getArmyClassCap(6, 'rifleman'), Infinity);
  assert.equal(getArmyClassCap(16, 'rifleman'), Infinity);

  // AI-only teams (0 humans) can fill specialists up to full cap
  for (const [perTeam, expectedMax] of [[6, 1], [8, 2], [12, 2], [16, 3]]) {
    const roster = buildArmyRoster({ perTeam, humanBlue: 0, humanRed: 0, aiFill: true });
    for (const team of ['blue', 'red']) {
      for (const cid of ['officer', 'sniper', 'gunner']) {
        const cnt = roster.filter((r) => r.team === team && r.classId === cid).length;
        if (perTeam === 6 || perTeam === 12) {
          assert.equal(cnt, expectedMax, `perTeam=${perTeam} ${team} ${cid} should be ${expectedMax}, got ${cnt}`);
        } else {
          assert.ok(cnt >= 1 && cnt <= expectedMax, `perTeam=${perTeam} ${team} ${cid} should be in [1, ${expectedMax}], got ${cnt}`);
        }
      }
    }
  }

  // Hybrid rule in buildArmyRoster:
  // - 6v6 (cap=1) still fields 1 specialist of each alongside the human (AI yields when human wants it)
  // - 8v8 / 12v12 / 16v16 (cap>=2) reserve at least 1 slot open per specialist class from AI
  const r6Human = buildArmyRoster({ perTeam: 6, humanBlue: 1, humanRed: 0, aiFill: true });
  for (const cid of ['officer', 'sniper', 'gunner']) {
    assert.equal(r6Human.filter((r) => r.team === 'blue' && r.classId === cid).length, 1, `6v6 human team should keep 1 ${cid} in squad`);
  }
  for (const [perTeam, cap] of [[8, 2], [12, 2], [16, 3]]) {
    const roster = buildArmyRoster({ perTeam, humanBlue: 1, humanRed: 0, aiFill: true });
    for (const cid of ['officer', 'sniper', 'gunner']) {
      const cnt = roster.filter((r) => r.team === 'blue' && r.classId === cid).length;
      assert.ok(cnt <= cap - 1, `human blue team perTeam=${perTeam} ${cid} should leave >=1 slot open (<= ${cap - 1}), got ${cnt}`);
    }
  }

  // 6v6 (cap=1): AI can hold sniper when human is rifleman, AND yields immediately when human switches or respawns as sniper
  const w6Yield = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'P1' },
      { team: 'blue', classId: 'sniper', controller: 'ai', name: 'AI-Sniper' },
      { team: 'blue', classId: 'gunner', controller: 'ai', name: 'AI-Gunner' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  assert.equal(w6Yield.getSoldier(2).classId, 'sniper', '6v6 AI sniper spawns when human is rifleman');
  assert.equal(w6Yield.getSoldier(3).classId, 'gunner', '6v6 AI gunner spawns when human is rifleman');
  assert.equal(w6Yield.setSoldierClass(1, 'sniper', true), true, 'human switching to AI-held sniper succeeds');
  assert.equal(w6Yield.getSoldier(1).classId, 'sniper');
  assert.equal(w6Yield.getSoldier(2).classId, 'rifleman', 'AI sniper yields to rifleman');
  // Also verify on respawn: human respawning as AI-held gunner takes it from AI
  w6Yield.getSoldier(1).alive = false;
  w6Yield.setSoldierClass(1, 'gunner', false);
  w6Yield.spawnSoldier(w6Yield.getSoldier(1), 0);
  assert.equal(w6Yield.getSoldier(1).classId, 'gunner');
  assert.equal(w6Yield.getSoldier(3).classId, 'rifleman', 'AI gunner yields on human respawn');

  // FCFS between humans (6v6 cap=1): when officer dies and teammate #2 respawns first requesting officer, #2 gets it and #1 falls back to rifleman
  const w6 = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'officer', controller: 'human', name: 'P1' },
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'P2' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'AI-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  const p1 = w6.getSoldier(1);
  const p2 = w6.getSoldier(2);
  const ai6 = w6.getSoldier(3);
  assert.equal(p1.classId, 'officer');
  assert.equal(p2.classId, 'rifleman');
  assert.equal(w6.setSoldierClass(p2.id, 'officer', true), false, 'live immediate switch must reject when cap full of humans');

  // When human officer is alive (1/1), AI requesting officer falls back to rifleman
  ai6.alive = false;
  ai6.nextClassId = 'officer';
  w6.spawnSoldier(ai6, 2);
  assert.equal(ai6.classId, 'rifleman', '6v6 AI must not exceed cap when human holds officer');

  p1.alive = false;
  p2.alive = false;
  w6.setSoldierClass(p2.id, 'officer', false);
  w6.spawnSoldier(p2, 1);
  assert.equal(p2.classId, 'officer', 'first respawner claims open officer slot');
  w6.spawnSoldier(p1, 0);
  assert.equal(p1.classId, 'rifleman', 'second respawner falls back to rifleman');
  assert.equal(p1.nextClassId, 'rifleman');

  // 12v12 (cap=2, AI cap=1): up to 2 humans can hold sniper; AI yields when humans claim all slots
  const w12 = new ArmyWorld({
    perTeam: 12,
    roster: [
      { team: 'blue', classId: 'sniper', controller: 'human', name: 'H1' },
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'H2' },
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'H3' },
      { team: 'blue', classId: 'sniper', controller: 'ai', name: 'AI-S' },
      { team: 'red', classId: 'sniper', controller: 'ai', name: 'RED-S1' },
      { team: 'red', classId: 'sniper', controller: 'ai', name: 'RED-S2' },
    ],
  });
  assert.equal(w12.getSoldier(1).classId, 'sniper');
  assert.equal(w12.getSoldier(4).classId, 'rifleman', 'AI on human team leaves 2nd slot open when 1 human sniper is alive');
  assert.equal(w12.setSoldierClass(2, 'sniper', true), true, '2nd human takes reserved slot');
  assert.equal(w12.setSoldierClass(3, 'sniper', true), false, '3rd human sniper must be rejected when 12v12 cap=2 is full');
  // Red team has 0 humans -> AI can fill up to full cap=2
  assert.equal(w12.getSoldier(5).classId, 'sniper');
  assert.equal(w12.getSoldier(6).classId, 'sniper');

  // 12v12: when 1 AI holds gunner (0 humans holding it), a 2nd AI requesting gunner falls back to rifleman leaving >=1 slot open
  const w12Res = new ArmyWorld({
    perTeam: 12,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'HR1' },
      { team: 'blue', classId: 'gunner', controller: 'ai', name: 'AI-G1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'AI-G2' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  assert.equal(w12Res.getSoldier(2).classId, 'gunner');
  const aiG2 = w12Res.getSoldier(3);
  aiG2.alive = false;
  aiG2.nextClassId = 'gunner';
  w12Res.spawnSoldier(aiG2, 2);
  assert.equal(aiG2.classId, 'rifleman', '12v12 AI must leave >=1 gunner slot open for humans');

  // 16v16 (cap=3, AI cap=2): when 2 specialists are alive, a 3rd AI respawns as rifleman leaving 1 slot open
  const w16 = new ArmyWorld({
    perTeam: 16,
    roster: [
      { team: 'blue', classId: 'gunner', controller: 'human', name: 'H1' },
      { team: 'blue', classId: 'gunner', controller: 'ai', name: 'AI-1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'AI-2' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  assert.equal(w16.getSoldier(1).classId, 'gunner');
  assert.equal(w16.getSoldier(2).classId, 'gunner');
  const ai16 = w16.getSoldier(3);
  ai16.alive = false;
  ai16.nextClassId = 'gunner';
  w16.spawnSoldier(ai16, 2);
  assert.equal(ai16.classId, 'rifleman', '16v16 AI must leave 3rd gunner slot open for humans');
});

test('ARMY officer mortar barrage (no smoke warning ring, 3 shells, 30s cooldown, cover break, explosive FF toggle)', () => {
  assert.equal(ARMY_MORTAR_COOLDOWN_SEC, 30);
  assert.equal(ARMY_MORTAR_AI_COOLDOWN_SEC, 30);
  // Invalid sky & too-close checks
  const skyTarget = raycastArmyMortarTarget({ x: 0, y: 1.58, z: 0 }, { x: 0, y: 0.4, z: -0.9 });
  assert.equal(skyTarget.valid, false);
  assert.equal(skyTarget.reason, 'sky');
  const closeTarget = raycastArmyMortarTarget({ x: 0, y: 1.58, z: 0 }, { x: 0, y: -0.5, z: -0.866 });
  assert.equal(closeTarget.valid, false);
  assert.equal(closeTarget.reason, 'too_close');

  const mkWorld = (explosiveFriendlyFire) => new ArmyWorld({
    perTeam: 12,
    rules: { explosiveFriendlyFire },
    roster: [
      { team: 'blue', classId: 'officer', controller: 'human', name: 'OFF-1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'ALLY-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'ENEMY-1' },
    ],
  });

  for (const eff of [true, false]) {
    const world = mkWorld(eff);
    const off = world.getSoldier(1);
    const ally = world.getSoldier(2);
    const enemy = world.getSoldier(3);
    off.pos = { x: -80, y: getArmyGroundHeight(-80, 56), z: 56 };
    off.yaw = -Math.PI / 2;
    off.pitch = -0.052; // hits ground ~30m east around (-50, 56)
    const tgt = raycastArmyMortarTarget(getSoldierAdsOrigin(off), { x: Math.cos(-0.052), y: Math.sin(-0.052), z: 0 }, world.coverStates);
    assert.equal(tgt.valid, true, `expected valid ground target, got ${JSON.stringify(tgt)}`);

    // Non-officer cannot call mortar
    assert.equal(world.callMortarStrike(enemy, Math.PI / 2, -0.052), false);

    // Place ally & enemy right inside impact zone and sandbag sb_b1 next to it
    ally.pos = { x: tgt.x + 0.5, y: getArmyGroundHeight(tgt.x + 0.5, tgt.z), z: tgt.z };
    enemy.pos = { x: tgt.x - 0.5, y: getArmyGroundHeight(tgt.x - 0.5, tgt.z), z: tgt.z };
    world.events = [];
    assert.equal(world.callMortarStrike(off, off.yaw, off.pitch), true);
    assert.equal(world.mortarShells.length, ARMY_MORTAR_SHELL_COUNT);
    assert.equal(off.mortarCooldown, ARMY_MORTAR_COOLDOWN_SEC);
    assert.ok(world.events.some((e) => e.type === 'mortarCall'));

    // Initially shells are silent (not yet in warning snapshot)
    assert.equal(world.consumeSnapshot().mortars.length, 0);

    // Cooldown persists across respawn
    off.alive = false;
    world.spawnSoldier(off, 0);
    assert.ok(off.mortarCooldown > ARMY_MORTAR_COOLDOWN_SEC - 1, 'mortarCooldown must persist across respawn');

    // Step through full barrage (5.5s) collecting whistles & impacts
    let whistles = 0;
    let impacts = 0;
    let sawWarnSnap = false;
    for (let i = 0; i < 60 * 5.5; i++) {
      world.step({}, ARMY_SIM_DT);
      const snap = world.consumeSnapshot();
      if (snap.mortars.length > 0) sawWarnSnap = true;
      for (const ev of snap.events) {
        if (ev.type === 'mortarWhistle') whistles++;
        if (ev.type === 'mortarImpact') impacts++;
      }
    }
    assert.equal(sawWarnSnap, true, 'warning shells must appear in snapshot');
    assert.equal(whistles, ARMY_MORTAR_SHELL_COUNT);
    assert.equal(impacts, ARMY_MORTAR_SHELL_COUNT);
    assert.ok(enemy.deaths >= 1, `expected enemy hit/killed by barrage (eff=${eff})`);
    if (eff) {
      assert.ok(ally.deaths >= 1 || ally.hp < ally.maxHp, 'explosiveFriendlyFire=true must damage ally');
      assert.equal(off.kills, 1, 'teamkill must not inflate officer kill count');
    } else {
      assert.equal(ally.deaths, 0, 'explosiveFriendlyFire=false must protect ally from death');
      assert.equal(ally.hp, ally.maxHp, 'explosiveFriendlyFire=false must deal 0 dmg to ally');
    }
  }

  // Mortar destroys destructible sandbag in 1 blast
  const w2 = mkWorld(true);
  const sb = ARMY_COVERS.find((c) => c.id === 'sb_b1');
  w2.mortarShells.push({
    id: 99,
    ownerId: 1,
    ownerName: 'OFF-1',
    team: 'blue',
    x: sb.x,
    y: getArmyGroundHeight(sb.x, sb.z),
    z: sb.z,
    timer: 0.01,
    totalDelay: 2.5,
    warnSec: 0.95,
    warnSent: true,
    radius: 6.5,
  });
  w2._stepMortars(0.05);
  assert.equal(w2.coverStates.get(sb.id), 0, 'mortar blast must destroy sandbag in 1 hit');

  // Config persistence & UI controls
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-eff-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    assert.equal(loadConfig(cfgPath).armyExplosiveFriendlyFire, false);
    const saved = saveConfig({ armyExplosiveFriendlyFire: true }, cfgPath);
    assert.equal(saved.armyExplosiveFriendlyFire, true);
    assert.equal(loadConfig(cfgPath).armyExplosiveFriendlyFire, true);
    saveConfig({ armyExplosiveFriendlyFire: false }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyExplosiveFriendlyFire, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(pubDir, 'js', 'army', 'armyRenderer.js'), 'utf8');
  assert.ok(lobbyHtml.includes('id="q-army-explosive-ff"'));
  assert.ok(lobbyHtml.includes('id="cfg-explosive-ff"'));
  assert.ok(fpsHtml.includes('id="at-bino"'));
  assert.ok(rendererSrc.includes('getArmyGroundHeight'), 'mortar rings must conform to terrain/bridge height');
  assert.ok(rendererSrc.includes('_updateConformedRing') && rendererSrc.includes('_updateConformedBand'), 'mortar warning rings must use ankle-height conformed ribbons');
  assert.ok(rendererSrc.includes('explosionClouds') && rendererSrc.includes('blastRings') && rendererSrc.includes('_blastSmokeTex'), 'mortar impact must render blast-radius smoke and shockwave');
});

test('ARMY AI gunners always follow officers; riflemen rally on respawn unless >=4 AI nearby or interrupted by combat/damage', () => {
  const world = new ArmyWorld({
    perTeam: 12,
    roster: [
      { team: 'blue', classId: 'officer', controller: 'human', name: 'OFF' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R1' },
      { team: 'blue', classId: 'gunner', controller: 'ai', name: 'G1' },
      { team: 'blue', classId: 'sniper', controller: 'ai', name: 'S1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C2' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C3' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C4' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  const off = world.getSoldier(1);
  const r1 = world.getSoldier(2);
  const g1 = world.getSoldier(3);
  const s1 = world.getSoldier(4);
  const crowd = [world.getSoldier(5), world.getSoldier(6), world.getSoldier(7), world.getSoldier(8)];
  const enemy = world.getSoldier(9);

  // Place officer on open west meadow lane, enemy far away east
  off.pos = { x: -42, y: getArmyGroundHeight(-42, 56), z: 56 };
  r1.pos = { x: -74, y: getArmyGroundHeight(-74, 54), z: 54 };
  g1.pos = { x: -74, y: getArmyGroundHeight(-74, 58), z: 58 };
  s1.pos = { x: -74, y: getArmyGroundHeight(-74, 56), z: 56 };
  crowd.forEach((c) => {
    c.pos = { x: -110, y: getArmyGroundHeight(-110, 0), z: 0 };
    c.aiState.rallyOnSpawn = false;
  });
  enemy.pos = { x: 108, y: getArmyGroundHeight(108, 0), z: 0 };

  // Newly respawned rifleman sets rallyOnSpawn = true; sniper never rallies
  assert.equal(r1.aiState.rallyOnSpawn, true, 'spawned rifleman must enable rallyOnSpawn');
  assert.equal(s1.aiState.rallyOnSpawn, false, 'sniper must not enable rallyOnSpawn');
  assert.equal(pickOfficerRallyTarget(s1, world), null, 'sniper must not rally to officer');
  assert.ok(pickOfficerRallyTarget(r1, world) !== null, 'rifleman rallies when <4 other AI near officer');
  assert.ok(pickOfficerRallyTarget(g1, world) !== null, 'gunner always rallies to officer');

  // When >=4 other AI are within 18m of the officer:
  // - rifleman ignores rally constraint (returns null)
  // - gunner STILL follows the officer unconditionally
  crowd.forEach((c, i) => {
    c.pos = { x: off.pos.x - 6 + i * 2, y: off.pos.y, z: off.pos.z + 4 };
  });
  assert.equal(pickOfficerRallyTarget(r1, world), null, 'rifleman ignores rally when >=4 other AI near officer');
  assert.ok(pickOfficerRallyTarget(g1, world) !== null, 'gunner still follows officer even with >=4 AI nearby');

  // Move gunner >105m away -> still follows officer (no distance cap)
  g1.pos = { x: 68, y: getArmyGroundHeight(68, 56), z: 56 };
  assert.ok(pickOfficerRallyTarget(g1, world) !== null, 'gunner always follows officer regardless of distance');

  // Taking damage while rallying clears rifleman rallyOnSpawn immediately
  crowd.forEach((c) => { c.pos = { x: -110, y: 0, z: 0 }; });
  r1.pos = { x: -74, y: getArmyGroundHeight(-74, 54), z: 54 };
  r1.aiState.rallyOnSpawn = true;
  r1.timeSinceDamaged = 0.1;
  computeArmyAiInput(r1, world, ARMY_SIM_DT);
  assert.equal(r1.aiState.rallyOnSpawn, false, 'taking damage clears rifleman rallyOnSpawn');
  assert.equal(pickOfficerRallyTarget(r1, world), null);

  // Spotting an enemy while rallying clears rifleman rallyOnSpawn immediately
  r1.pos = { x: -60, y: getArmyGroundHeight(-60, 56), z: 56 };
  r1.timeSinceDamaged = 99;
  r1.aiState.rallyOnSpawn = true;
  r1.aiState.lastScanTick = -999;
  enemy.pos = { x: -40, y: getArmyGroundHeight(-40, 56), z: 56 };
  computeArmyAiInput(r1, world, ARMY_SIM_DT);
  assert.equal(r1.aiState.rallyOnSpawn, false, 'spotting an enemy clears rifleman rallyOnSpawn');

  // Full 8s movement verification: fresh rifleman + gunner converge near officer while sniper heads to flag
  enemy.pos = { x: 108, y: getArmyGroundHeight(108, 0), z: 0 };
  r1.pos = { x: -74, y: getArmyGroundHeight(-74, 54), z: 54 };
  r1.aiState.rallyOnSpawn = true;
  r1.aiState.lastScanTick = -999;
  r1.aiState.targetId = null;
  g1.pos = { x: -74, y: getArmyGroundHeight(-74, 58), z: 58 };
  s1.pos = { x: -74, y: getArmyGroundHeight(-74, 56), z: 56 };
  for (let i = 0; i < 60 * 8; i++) {
    const inputs = { 1: {} };
    for (const s of world.soldiers) {
      if (s.controller === 'ai') inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
    }
    world.step(inputs, ARMY_SIM_DT);
  }
  const dR1 = Math.hypot(r1.pos.x - off.pos.x, r1.pos.z - off.pos.z);
  const dG1 = Math.hypot(g1.pos.x - off.pos.x, g1.pos.z - off.pos.z);
  const mutual = Math.hypot(r1.pos.x - g1.pos.x, r1.pos.z - g1.pos.z);
  const dS1 = Math.hypot(s1.pos.x - off.pos.x, s1.pos.z - off.pos.z);
  assert.ok(dR1 >= 4.0 && dR1 <= 14.5, `rifleman should settle loosely near officer (4..14.5m), got ${dR1.toFixed(2)}m`);
  assert.ok(dG1 >= 4.0 && dG1 <= 14.5, `gunner should settle loosely near officer (4..14.5m), got ${dG1.toFixed(2)}m`);
  assert.ok(mutual >= 4.0, `followers should stay spaced out (>=4.0m), got ${mutual.toFixed(2)}m`);
  assert.ok(dS1 > 20, `sniper should head toward Conquest flag instead of officer, got ${dS1.toFixed(2)}m`);
});

test('ARMY overflow AI riflemen form loose fireteams and advance together instead of trickling solo', () => {
  const world = new ArmyWorld({
    perTeam: 12,
    roster: [
      { team: 'blue', classId: 'officer', controller: 'human', name: 'OFF' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C2' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C3' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'C4' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R2' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R3' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R4' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R5' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  const off = world.getSoldier(1);
  const crowd = [2, 3, 4, 5].map((id) => world.getSoldier(id));
  const [r1, r2, r3, r4, r5] = [6, 7, 8, 9, 10].map((id) => world.getSoldier(id));
  const enemy = world.getSoldier(11);

  // Crowd the Officer with 4 AI so all overflow Riflemen bypass Officer rallying
  off.pos = { x: -18, y: getArmyGroundHeight(-18, -56), z: -56 };
  crowd.forEach((c, i) => {
    c.pos = { x: off.pos.x + (i % 2 === 0 ? -2 : 2), y: off.pos.y, z: off.pos.z + (i < 2 ? -2 : 2) };
    c.aiState.rallyOnSpawn = false;
  });
  enemy.pos = { x: 112, y: getArmyGroundHeight(112, 0), z: 0 };

  // Place R1..R5 staggered westward on open meadow (far from Officer)
  const xs = [-55, -72, -88, -100, -106];
  [r1, r2, r3, r4, r5].forEach((r, i) => {
    r.pos = { x: xs[i], y: getArmyGroundHeight(xs[i], 56), z: 56 };
    r.aiState.rallyOnSpawn = true;
    assert.equal(pickOfficerRallyTarget(r, world), null, `R${i + 1} should overflow officer rally`);
  });

  // Fireteam cap = 4 (R1 leader with waitForSquad=true, R2..R4 wingmen, R5 outside Fireteam 1)
  const g1 = pickRiflemanGroupTarget(r1, world);
  const g2 = pickRiflemanGroupTarget(r2, world);
  const g3 = pickRiflemanGroupTarget(r3, world);
  const g4 = pickRiflemanGroupTarget(r4, world);
  const g5 = pickRiflemanGroupTarget(r5, world);
  assert.equal(g1?.role, 'leader');
  assert.equal(g1?.waitForSquad, true, 'leader should pace itself while nearby wingmen catch up');
  assert.equal(g1?.members?.length, 4);
  assert.equal(g2?.role, 'wingman');
  assert.equal(g2?.leader?.id, r1.id);
  assert.equal(g3?.leader?.id, r1.id);
  assert.equal(g4?.leader?.id, r1.id);
  assert.ok(!g5 || g5.leader?.id !== r1.id, '5th rifleman must not crowd into full 4-man fireteam');

  // Step 8s: R1 paces while R2 & R3 sprint to regroup in loose skirmish wedge advancing east together
  const r1StartX = r1.pos.x;
  for (let i = 0; i < 60 * 8; i++) {
    const inputs = { 1: {} };
    for (const s of [r1, r2, r3, r4, r5]) {
      inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
    }
    world.step(inputs, ARMY_SIM_DT);
  }
  const d12 = Math.hypot(r2.pos.x - r1.pos.x, r2.pos.z - r1.pos.z);
  const d13 = Math.hypot(r3.pos.x - r1.pos.x, r3.pos.z - r1.pos.z);
  const d23 = Math.hypot(r2.pos.x - r3.pos.x, r2.pos.z - r3.pos.z);
  assert.ok(r1.pos.x > r1StartX + 5, `fireteam leader should keep advancing east, start=${r1StartX} end=${r1.pos.x.toFixed(2)}`);
  assert.ok(d12 <= 13.5, `wingman R2 should catch up to leader (<=13.5m), got ${d12.toFixed(2)}m`);
  assert.ok(d13 <= 13.5, `wingman R3 should catch up to leader (<=13.5m), got ${d13.toFixed(2)}m`);
  assert.ok(d23 >= 3.0, `wingmen should stay spaced out (>=3.0m), got ${d23.toFixed(2)}m`);
});

test('ARMY AI skill tiers (rookie / normal / veteran) scale hit accuracy cleanly and propagate via rules/config', () => {
  const measure30m = (aiSkill) => {
    const w = new ArmyWorld({
      roster: [
        { team: 'blue', classId: 'rifleman', controller: 'ai', aiSkill, name: 'SHOOTER' },
        { team: 'red', classId: 'rifleman', controller: 'human', name: 'TARGET' },
      ],
    });
    const a = w.getSoldier(1);
    const b = w.getSoldier(2);
    a.pos = { x: -60, y: 0, z: 56 };
    b.pos = { x: -30, y: 0, z: 56 };
    a.yaw = -Math.PI / 2;
    a.pitch = -0.015;
    a.ads = true;
    const N = 300;
    for (let i = 0; i < N; i++) {
      b.hp = 9999;
      b.alive = true;
      a.ammo = 8;
      a.fireCooldown = 0;
      a.reloadTimer = 0;
      a.bloom = 0;
      w.fireWeapon(a);
    }
    return a.shotsHit / N;
  };

  const rookieAcc = measure30m('rookie');
  const normalAcc = measure30m('normal');
  const veteranAcc = measure30m('veteran');
  assert.ok(rookieAcc < 0.30, `rookie 30m accuracy should be <30%, got ${(rookieAcc * 100).toFixed(1)}%`);
  assert.ok(normalAcc >= 0.35 && normalAcc <= 0.65, `normal 30m accuracy should be ~50% (35-65%), got ${(normalAcc * 100).toFixed(1)}%`);
  assert.ok(veteranAcc > 0.55, `veteran 30m accuracy should be >55%, got ${(veteranAcc * 100).toFixed(1)}%`);
  assert.ok(rookieAcc < normalAcc && normalAcc < veteranAcc, `expected rookie < normal < veteran, got ${rookieAcc}/${normalAcc}/${veteranAcc}`);

  // setRules({ aiSkill }) updates all AI soldiers globally
  const wr = new ArmyWorld({ perTeam: 6, humanBlue: 1, humanRed: 0, aiFill: true, rules: { aiSkill: 'veteran' } });
  assert.ok(wr.soldiers.filter((s) => s.controller === 'ai').every((s) => s.aiSkill === 'veteran'));
  wr.setRules({ aiSkill: 'rookie' });
  assert.equal(wr.rules.aiSkill, 'rookie');
  assert.ok(wr.soldiers.filter((s) => s.controller === 'ai').every((s) => s.aiSkill === 'rookie'));

  // Config persistence & UI selectors
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-skill-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    assert.equal(loadConfig(cfgPath).armyAiSkill, 'rookie');
    saveConfig({ armyAiSkill: 'normal' }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyAiSkill, 'normal');
    saveConfig({ armyAiSkill: 'veteran' }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyAiSkill, 'veteran');
    assert.equal(sanitizeConfig({ armyAiSkill: 'godlike' }, loadConfig(cfgPath)).armyAiSkill, 'veteran');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  assert.ok(lobbyHtml.includes('id="q-army-ai-skill"'));
  assert.ok(lobbyHtml.includes('id="cfg-ai-skill"'));
});

test('ARMY outer bridge aprons allow side entry and AI routes cleanly around bridge parapets', () => {
  // Stepping laterally onto br_main outer apron (x = -13.5, z = -7.3 -> -5.5) succeeds without parapet push-out
  const mainApron = { x: -13.5, y: 0, z: -5.5 };
  resolveSoldierCollision(mainApron, 0.45);
  assert.equal(mainApron.z, -5.5, 'br_main outer apron must be walkable from the side');
  assert.ok(mainApron.y > 0.05);
  const northApron = { x: -12.6, y: 0, z: -68.0 };
  resolveSoldierCollision(northApron, 0.45);
  assert.equal(northApron.z, -68.0, 'br_north outer apron must be walkable from the side');
  assert.ok(northApron.y > 0.05);
  // Entering bridge edge laterally on apron (just inside railHalfL=12.4 boundary) is unobstructed
  const sideStep = { x: -13.5, y: 0, z: -7.1 };
  resolveSoldierCollision(sideStep, 0.45);
  assert.equal(sideStep.z, -7.1, 'side entry on br_main outer apron must not be blocked');

  // Elevated parapet (x = -12.0, z = -7.45) still blocks cleanly
  const parapetBlocked = { x: -12.0, y: 0, z: -7.45 };
  resolveSoldierCollision(parapetBlocked, 0.45);
  assert.ok(parapetBlocked.z <= -7.70, `elevated parapet must still block, got z=${parapetBlocked.z}`);

  // routeAcrossCanal steps outward first when tucked beside parapet trying to reach Flag B or east bank
  const wpFlagB = routeAcrossCanal({ x: -12.0, z: -8.8 }, { x: 0, z: 0 }, 1);
  assert.ok(wpFlagB.x <= -14.5, `tucked AI must step outward first to clear parapet, got x=${wpFlagB.x}`);

  // Moving N->S along west riverbank clears br_main wing-wall smoothly
  const wpBank = routeAcrossCanal({ x: -12.2, z: -16 }, { x: -12.2, z: 16 }, 1);
  assert.ok(wpBank.x <= -14.5, `riverbank N->S move must route around br_main apron, got x=${wpBank.x}`);

  // routeAcrossCanal picks matching bridge for north (D) & south (E) bridge flags
  const wpFlagD = routeAcrossCanal({ x: -24, z: -55 }, { x: 0, z: -68 }, 1);
  assert.ok(Math.abs(wpFlagD.z - (-68)) < 1, `targeting Flag D must approach north footbridge, got z=${wpFlagD.z}`);
  const wpFlagE = routeAcrossCanal({ x: -24, z: 55 }, { x: 0, z: 68 }, 1);
  assert.ok(Math.abs(wpFlagE.z - 68) < 1, `targeting Flag E must approach south footbridge, got z=${wpFlagE.z}`);

  // _pickSpawnAnchor distributes spawns across tied safe bridge flags (B/D/E)
  const spWorld = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'B1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'R1' },
    ],
  });
  spWorld.soldiers.forEach((sol) => { sol.pos = { x: sol.team === 'blue' ? -100 : 100, y: 0, z: 0 }; });
  for (const id of ['B', 'D', 'E']) {
    const fl = spWorld.flags.find((f) => f.id === id);
    fl.owner = 'blue'; fl.progress = 1; fl.contested = false;
  }
  const picked = new Set([0, 1, 2].map((seed) => spWorld._pickSpawnAnchor('blue', seed).id));
  assert.deepEqual([...picked].sort(), ['B', 'D', 'E']);

  // Actual 5s AI simulation: AI tucked beside br_main north parapet reaches Flag B cleanly
  const world = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'R1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  for (const id of ['D', 'E']) {
    const fl = world.flags.find((f) => f.id === id);
    fl.owner = 'blue'; fl.progress = 1; fl.contested = false;
  }
  const s = world.getSoldier(1);
  s.pos = { x: -12.0, y: getArmyGroundHeight(-12.0, -8.8), z: -8.8 };
  s.aiState.rallyOnSpawn = false;
  world.getSoldier(2).pos = { x: 108, y: getArmyGroundHeight(108, 0), z: 0 };
  for (let i = 0; i < 60 * 5; i++) {
    world.step({ 1: computeArmyAiInput(s, world, ARMY_SIM_DT), 2: {} }, ARMY_SIM_DT);
  }
  assert.ok(s.pos.x > -10 && Math.abs(s.pos.z) < 6.5, `AI tucked beside parapet should cross onto br_main, got (${s.pos.x.toFixed(1)}, ${s.pos.z.toFixed(1)})`);
});

test('ARMY SFX bundle contains all 23 trimmed MP3 assets referenced by armyAudio.js', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const sfxDir = path.join(rootDir, 'public', 'sfx', 'army');
  const audioSrc = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyAudio.js'), 'utf8');
  const expected = [
    'shot_garand', 'shot_g43', 'shot_thompson', 'shot_mp40', 'shot_sniper', 'shot_bar', 'shot_mg34',
    'garand_ping', 'bolt_cycle', 'reload', 'reload_mg',
    'mortar_call', 'mortar_whistle', 'mortar_explosion', 'heavy_explosion',
    'hit_body', 'hit_head', 'hit_self', 'kill_confirm',
    'cover_break', 'flag_capture_ally', 'flag_capture_enemy', 'bino_toggle',
  ];
  for (const name of expected) {
    const filePath = path.join(sfxDir, `${name}.mp3`);
    assert.ok(fs.existsSync(filePath), `missing public/sfx/army/${name}.mp3`);
    assert.ok(fs.statSync(filePath).size > 1000, `public/sfx/army/${name}.mp3 looks empty`);
    assert.ok(audioSrc.includes(`./sfx/army/${name}.mp3`), `armyAudio.js missing reference to ${name}.mp3`);
  }
  assert.ok(audioSrc.includes('_prefetchSamples'), 'armyAudio.js must prefetch samples before unlock');
  assert.ok(audioSrc.includes('_samplesLoading'), 'armyAudio.js must suppress fallback while samples decode');
  assert.ok(!audioSrc.includes("'sawtooth'"), 'armyAudio.js must not use harsh sawtooth fallback oscillators');
  assert.ok(!audioSrc.includes("'square'"), 'armyAudio.js must not use harsh square fallback oscillators');
});

test('ARMY removes obsolete preview page and keeps in-game UI and debug bar current', () => {
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  assert.equal(fs.existsSync(path.join(pubDir, 'army-char-preview.html')), false, 'army-char-preview.html should be removed');
  for (const name of ['index.html', 'army.html', 'army-fps.html']) {
    const html = fs.readFileSync(path.join(pubDir, name), 'utf8');
    assert.ok(!html.includes('army-char-preview.html'), `${name} must not link to army-char-preview.html`);
  }
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  assert.ok(fpsHtml.includes('id="dbg-ai-skill"'));
  assert.ok(fpsHtml.includes('id="dbg-explosive-ff"'));
  assert.ok(fpsHtml.includes('id="dbg-mortar-ready"'));
  assert.ok(fpsHtml.includes('id="at-crouch">しゃがみ<'));
});

test('ARMY sniper field trench digging (pit drop, crouch cover, mortar collapse, caps, and AI snipers digging)', () => {
  // 1. Bridge & canal placement rejection + updated sniper caps
  assert.equal(ARMY_TRENCH_MAX_PER_SOLDIER, 1);
  assert.equal(ARMY_TRENCH_MAX_PER_TEAM, 3);
  assert.equal(validateArmyTrenchSite({ x: 0, z: 0 }, -Math.PI / 2).valid, false, 'must reject digging on main bridge');
  assert.equal(validateArmyTrenchSite({ x: -12, z: -25 }, -Math.PI / 2).valid, false, 'must reject digging beside canal water');

  // 2. Human Sniper digs a trench in open meadow (-35, -35), drops into pit, and parapet blocks crouch LOS while standing clears
  //    Rifleman is rejected from digging trenches
  const world = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'sniper', controller: 'human', name: 'DIG-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'RED-1' },
    ],
  });
  const digger = world.getSoldier(1);
  const enemy = world.getSoldier(2);
  digger.pos = { x: -35, y: getArmyGroundHeight(-35, -35), z: -35 };
  digger.yaw = -Math.PI / 2; // facing east (+X)
  enemy.pos = { x: -24, y: getArmyGroundHeight(-24, -35), z: -35 };
  const baseY = getArmyTerrainBaseHeight(-35, -35);

  assert.equal(world.startDigTrench(enemy), false, 'rifleman must not dig sniper foxhole trench');
  assert.equal(world.startDigTrench(digger), true);
  assert.ok(digger.digTimer > 0);
  for (let i = 0; i < Math.ceil(ARMY_TRENCH_DIG_SEC * 60) + 5; i++) {
    world.step({ 1: { aimYaw: -Math.PI / 2, moveFwd: 0, moveRight: 0, crouch: true }, 2: {} }, ARMY_SIM_DT);
  }
  assert.equal(world.trenches.length, 1, 'trench must be created after dig completes');
  assert.ok(getArmyTrenchPitOffset(digger.pos.x, digger.pos.z, world.trenches) <= -ARMY_TRENCH_PIT_DROP + 0.02, 'soldier inside pit must sink down');
  assert.ok(digger.pos.y <= baseY - ARMY_TRENCH_PIT_DROP + 0.02, 'resolveSoldierCollision must apply pit drop');

  // Front berm shields crouched soldier inside pit, while standing soldier shoots cleanly over it
  const enemyChest = { x: -24, y: getArmyTerrainBaseHeight(-24, -35) + 1.12, z: -35 };
  const crouchEye = { x: digger.pos.x, y: digger.pos.y + 1.00, z: digger.pos.z };
  const standEye = { x: digger.pos.x, y: digger.pos.y + 1.58, z: digger.pos.z };
  assert.equal(hasArmyLineOfSight(crouchEye, enemyChest, world.coverStates, world.trenches), false, 'crouching in trench must be blocked by front berm');
  assert.equal(hasArmyLineOfSight(standEye, enemyChest, world.coverStates, world.trenches), true, 'standing in trench must fire over front berm');

  // 3. Per-soldier cap (1) auto-evicts oldest trench
  const firstId = world.trenches[0].id;
  digger.trenchCooldown = 0;
  digger.pos = { x: -35, y: getArmyGroundHeight(-35, -31), z: -31 };
  assert.equal(world.startDigTrench(digger), true);
  for (let i = 0; i < Math.ceil(ARMY_TRENCH_DIG_SEC * 60) + 5; i++) world.step({ 1: { aimYaw: -Math.PI / 2, crouch: true }, 2: {} }, ARMY_SIM_DT);
  assert.equal(world.trenches.length, ARMY_TRENCH_MAX_PER_SOLDIER, 'per-soldier cap (1) must evict oldest trench');
  assert.notEqual(world.trenches[0].id, firstId, 'new trench must replace oldest');

  // 4. Mortar blast destroys trench in 1 hit
  const targetTr = world.trenches[0];
  world.mortarShells.push({
    id: 777, ownerId: 2, ownerName: 'RED-1', team: 'red',
    x: targetTr.x, y: targetTr.y, z: targetTr.z,
    timer: 0.01, totalDelay: 2.5, warnSec: 1.25, warnSent: true, radius: 6.5,
  });
  world._stepMortars(0.05);
  assert.equal(world.trenches.some((t) => t.id === targetTr.id), false, 'mortar shell must collapse trench in 1 hit');

  // 5. Existing AI skirmish stays stable with sniper trenches and caps respected
  const aiWorld = new ArmyWorld({ perTeam: 12, humanBlue: 0, humanRed: 0, aiFill: true });
  for (let i = 0; i < 60 * 10; i++) {
    const inputs = {};
    for (const s of aiWorld.soldiers) inputs[s.id] = computeArmyAiInput(s, aiWorld, ARMY_SIM_DT);
    aiWorld.step(inputs, ARMY_SIM_DT);
    aiWorld.events = [];
  }
  assert.ok(aiWorld.trenches.filter((t) => t.team === 'blue').length <= ARMY_TRENCH_MAX_PER_TEAM);
  assert.ok(aiWorld.trenches.filter((t) => t.team === 'red').length <= ARMY_TRENCH_MAX_PER_TEAM);
  assert.ok(aiWorld.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z)));
});

test('ARMY rifleman deployable sandbags (bridge placement, crouch cover, 1p=2 & team=10 caps, mortar break, and AI placing)', () => {
  // 1. Allowed on main stone bridge, rejected in canal water & hugging bridge parapet
  assert.equal(validateArmySandbagSite({ x: -7, z: 0 }, -Math.PI / 2).valid, true, 'sandbag must be allowed on main stone bridge');
  assert.equal(validateArmySandbagSite({ x: -11.5, z: -25 }, -Math.PI / 2).valid, false, 'sandbag must be rejected over canal water');
  assert.equal(validateArmySandbagSite({ x: -7, z: -5.8 }, -Math.PI / 2).valid, false, 'sandbag must be rejected near bridge parapet');

  // 2. Human Rifleman places sandbag on main bridge; crouch shields front LOS while standing shoots over
  const world = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'SB-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'RED-1' },
    ],
  });
  const builder = world.getSoldier(1);
  const enemy = world.getSoldier(2);
  builder.pos = { x: -7.5, y: getArmyGroundHeight(-7.5, 0), z: 0 };
  builder.yaw = -Math.PI / 2;
  enemy.pos = { x: 8, y: getArmyGroundHeight(8, 0), z: 0 };

  assert.equal(world.startPlaceSandbag(builder), true);
  assert.ok(builder.buildTimer > 0);
  for (let i = 0; i < Math.ceil(ARMY_SANDBAG_BUILD_SEC * 60) + 5; i++) {
    world.step({ 1: { aimYaw: -Math.PI / 2, crouch: true }, 2: {} }, ARMY_SIM_DT);
  }
  assert.equal(world.sandbags.length, 1, 'sandbag must be created after build completes');

  const enemyChest = { x: 8, y: getArmyGroundHeight(8, 0) + 1.12, z: 0 };
  const crouchEye = { x: builder.pos.x, y: builder.pos.y + 1.00, z: builder.pos.z };
  const standEye = { x: builder.pos.x, y: builder.pos.y + 1.58, z: builder.pos.z };
  assert.equal(hasArmyLineOfSight(crouchEye, enemyChest, world.coverStates, world.trenches, world.sandbags), false, 'crouching behind bridge sandbag must block LOS');
  assert.equal(hasArmyLineOfSight(standEye, enemyChest, world.coverStates, world.trenches, world.sandbags), true, 'standing behind bridge sandbag must clear LOS');

  // 3. Per-soldier cap (4) auto-evicts oldest sandbag when placing 5th
  assert.equal(ARMY_SANDBAG_MAX_PER_SOLDIER, 4);
  assert.equal(ARMY_SANDBAG_MAX_PER_TEAM, 24);
  for (let k = 0; k < 4; k++) {
    builder.sandbagCooldown = 0;
    builder.pos = { x: -35, y: getArmyGroundHeight(-35, -35 + k * 4.5), z: -35 + k * 4.5 };
    assert.equal(world.startPlaceSandbag(builder), true);
    for (let i = 0; i < Math.ceil(ARMY_SANDBAG_BUILD_SEC * 60) + 5; i++) world.step({ 1: { aimYaw: -Math.PI / 2, crouch: true }, 2: {} }, ARMY_SIM_DT);
  }
  assert.equal(world.sandbags.length, ARMY_SANDBAG_MAX_PER_SOLDIER, 'per-soldier sandbag cap must stay at 4');

  // Verify new non-destructible barricades & InstancedMesh sandbag renderer
  assert.ok(ARMY_COVERS.some((c) => c.id === 'bar_b_nw' && c.kind === 'barricade' && !c.destructible));
  assert.ok(ARMY_COVERS.some((c) => c.id === 'bar_b_se' && c.kind === 'barricade' && !c.destructible));
  const rendererSrc = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'js', 'army', 'armyRenderer.js'), 'utf8');
  assert.ok(rendererSrc.includes('_sandbagInstanced'), 'armyRenderer.js must batch dynamic sandbags into InstancedMesh');

  // 4. Per-team cap (10) evicts oldest AI sandbag when human places the 11th
  const teamWorld = new ArmyWorld({
    perTeam: 12,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'HUM-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'RED-1' },
    ],
  });
  const hum = teamWorld.getSoldier(1);
  for (let i = 0; i < ARMY_SANDBAG_MAX_PER_TEAM; i++) {
    teamWorld.sandbags.push({
      id: 100 + i, ownerId: 99 + i, ownerIsHuman: false, team: 'blue',
      x: -40 - i * 4, y: 0, z: -40, fx: 1, fz: 0, yaw: -Math.PI / 2, hp: 150, maxHp: 150,
    });
  }
  hum.pos = { x: -30, y: getArmyGroundHeight(-30, -30), z: -30 };
  hum.yaw = -Math.PI / 2;
  assert.equal(teamWorld.startPlaceSandbag(hum), true);
  for (let i = 0; i < Math.ceil(ARMY_SANDBAG_BUILD_SEC * 60) + 5; i++) teamWorld.step({ 1: { aimYaw: -Math.PI / 2, crouch: true }, 2: {} }, ARMY_SIM_DT);
  assert.equal(teamWorld.sandbags.filter((b) => b.team === 'blue').length, ARMY_SANDBAG_MAX_PER_TEAM, 'team sandbag cap must stay at 10');
  assert.equal(teamWorld.sandbags.some((b) => b.id === 100), false, 'oldest AI sandbag must be evicted for human sandbag');

  // 5. Mortar destroys dynamic sandbag in 1 hit
  const targetSb = world.sandbags[0];
  world.mortarShells.push({
    id: 888, ownerId: 2, ownerName: 'RED-1', team: 'red',
    x: targetSb.x, y: targetSb.y, z: targetSb.z,
    timer: 0.01, totalDelay: 2.5, warnSec: 1.25, warnSent: true, radius: 6.5,
  });
  world._stepMortars(0.05);
  assert.equal(world.sandbags.some((b) => b.id === targetSb.id), false, 'mortar shell must destroy dynamic sandbag in 1 hit');

  // 6. AI riflemen organically place sandbags in a 22s 12v12 skirmish within caps
  const aiWorld = new ArmyWorld({ perTeam: 12, humanBlue: 0, humanRed: 0, aiFill: true });
  let builtEvents = 0;
  for (let i = 0; i < 60 * 22; i++) {
    const inputs = {};
    for (const s of aiWorld.soldiers) inputs[s.id] = computeArmyAiInput(s, aiWorld, ARMY_SIM_DT);
    aiWorld.step(inputs, ARMY_SIM_DT);
    for (const ev of aiWorld.events) {
      if (ev.type === 'sandbagBuilt') builtEvents++;
    }
    aiWorld.events = [];
  }
  assert.ok(builtEvents >= 1, `expected AI riflemen to place at least 1 sandbag in 22s skirmish, got ${builtEvents}`);
  assert.ok(aiWorld.sandbags.filter((b) => b.team === 'blue').length <= ARMY_SANDBAG_MAX_PER_TEAM);
  assert.ok(aiWorld.sandbags.filter((b) => b.team === 'red').length <= ARMY_SANDBAG_MAX_PER_TEAM);
  assert.ok(aiWorld.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z)));
});

test('ARMY safe-flag spawn fallback, majority flag capture, and AI mid-game sandbag recycling', () => {
  const world = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'B1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'B2' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'B3' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'R1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'R2' },
    ],
  });
  const flagC = world.flags.find((f) => f.id === 'C');
  flagC.owner = 'red';
  flagC.progress = -1;
  flagC.contested = false;

  // Safe spawn check: with no Allies near C, Axis spawns cleanly outside C's capture radius
  world.soldiers.forEach((s) => { s.pos = { x: s.team === 'blue' ? -100 : 100, y: 0, z: 0 }; });
  const r1 = world.getSoldier(4);
  assert.equal(world._pickSpawnAnchor('red').id, 'C');
  world.spawnSoldier(r1, 0);
  assert.ok(Math.hypot(r1.pos.x - flagC.x, r1.pos.z - flagC.z) > flagC.radius, 'flag spawn must stay outside capture radius');

  // Attacked flag fallback: when Allies approach C, Axis falls back to HQ instead of spawning onto C
  const b1 = world.getSoldier(1);
  b1.pos = { x: flagC.x - 4, y: 0, z: flagC.z };
  assert.equal(world._pickSpawnAnchor('red').team, 'red', 'attacked flag must fall back to HQ');

  // Majority capture: 3 Allies vs 1 Axis still advances progress toward Allies; 1v1 stays stalled
  const b2 = world.getSoldier(2);
  const b3 = world.getSoldier(3);
  b2.pos = { x: flagC.x - 2, y: 0, z: flagC.z };
  b3.pos = { x: flagC.x + 1, y: 0, z: flagC.z };
  r1.pos = { x: flagC.x + 2, y: 0, z: flagC.z };
  const beforeProg = flagC.progress;
  world._stepFlags(1.0);
  assert.equal(flagC.contested, true);
  assert.ok(flagC.progress > beforeProg + 0.1, '3v1 majority must advance flag capture toward Allies');

  // 1v1 stalls cleanly
  b2.pos = { x: -100, y: 0, z: 0 };
  b3.pos = { x: -100, y: 0, z: 0 };
  const stallProg = flagC.progress;
  world._stepFlags(1.0);
  assert.equal(flagC.progress, stallProg, '1v1 equal count must stall flag capture');

  // AI mid-game sandbag recycling: 8 old rear AI blue bags at x=-70 must NOT stop an AI rifleman pushing x=+35
  const recWorld = new ArmyWorld({
    perTeam: 12,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'B-PUSH' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'R-DEF' },
    ],
  });
  for (let i = 0; i < 8; i++) {
    recWorld.sandbags.push({
      id: 200 + i, ownerId: 50 + i, ownerIsHuman: false, team: 'blue',
      x: -70 - i * 3, y: 0, z: -30, fx: 1, fz: 0, yaw: -Math.PI / 2, hp: 150, maxHp: 150,
    });
  }
  const pusher = recWorld.getSoldier(1);
  const def = recWorld.getSoldier(2);
  pusher.pos = { x: 35, y: 0, z: -8 };
  pusher.sandbagCooldown = 0;
  pusher.buildTimer = 0;
  pusher.reloadTimer = 0;
  pusher.timeSinceDamaged = 0.5;
  def.pos = { x: 60, y: 0, z: -8 };
  // Align staggered scan tick: (tick + id * 7) % 15 === 0
  recWorld.tick = 8;
  const aiInp = computeArmyAiInput(pusher, recWorld, ARMY_SIM_DT);
  assert.equal(aiInp.placeSandbag, true, 'AI pushing mid-game must recycle rear sandbag onto frontline');

  // AI never evicts human-built sandbags when all 10 team slots are human-owned
  recWorld.sandbags = [];
  for (let i = 0; i < ARMY_SANDBAG_MAX_PER_TEAM; i++) {
    recWorld.sandbags.push({
      id: 300 + i, ownerId: 80 + i, ownerIsHuman: true, team: 'blue',
      x: -40 - i * 4, y: 0, z: -40, fx: 1, fz: 0, yaw: -Math.PI / 2, hp: 150, maxHp: 150,
    });
  }
  pusher.buildPlan = { x: 36.35, y: 0, z: -8, fx: 1, fz: 0, yaw: -Math.PI / 2 };
  assert.equal(recWorld._completePlaceSandbag(pusher), false, 'AI must not evict human-owned sandbags');
  assert.equal(recWorld.sandbags.every((b) => b.ownerIsHuman), true);
});

test('ARMY ends match cleanly at 0 tickets, halts post-match combat, and styles #army-result-overlay', () => {
  const world = new ArmyWorld({ perTeam: 6, humanBlue: 0, humanRed: 0, aiFill: true });
  world.tickets.red = 0;
  world.mortarShells.push({
    id: 901, ownerId: 1, ownerName: 'OFF-1', team: 'blue',
    x: 0, y: 0, z: 0, timer: 0.01, totalDelay: 2.5, warnSec: 1.25, warnSent: true, radius: 6.5,
  });
  world.step({}, ARMY_SIM_DT);
  assert.equal(world.matchEnded, true);
  assert.equal(world.matchResult?.winner, 'blue');
  assert.equal(world.matchResult?.endReason, 'tickets');
  assert.equal(world.mortarShells.length, 0, 'in-flight mortars must clear on match end');

  // Subsequent steps freeze movement & prevent post-match explosions/combat
  const s1 = world.getSoldier(1);
  const startX = s1.pos.x;
  const startZ = s1.pos.z;
  const startElapsed = world.matchElapsed;
  world.step({ 1: { moveFwd: 1, fire: true } }, ARMY_SIM_DT);
  assert.equal(s1.pos.x, startX);
  assert.equal(s1.pos.z, startZ);
  assert.equal(world.matchElapsed, startElapsed);

  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const css = fs.readFileSync(path.join(pubDir, 'css', 'style.css'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  assert.ok(css.includes('#army-result-overlay'), 'style.css must style #army-result-overlay as a modal overlay');
  assert.ok(css.includes('#army-result-overlay.hidden'), 'style.css must hide #army-result-overlay.hidden');
  assert.ok(css.includes('#army-result-sub'), 'style.css must style #army-result-sub');
  assert.ok(fpsHtml.includes('href="./army.html" id="army-back-link">← ロビー</a>'), 'top bar must return to army.html lobby');
  assert.ok(fpsHtml.includes('href="./army.html" id="army-result-back-link"') && fpsHtml.includes('ロビーへ戻る'), 'result overlay must return to army.html lobby');
  assert.ok(!fpsHtml.includes('ポータルへ戻る'), 'army-fps.html must not show ポータルへ戻る');
});

test('ARMY defaults Auto-Aim and overhead soldier markers to ON with toggles and config persistence', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-markers-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const def = loadConfig(cfgPath);
    assert.equal(def.armyAllowAutoAim, true);
    assert.equal(def.armyShowMarkers, true);
    saveConfig({ armyShowMarkers: false }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyShowMarkers, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const world = new ArmyWorld({ perTeam: 6, humanBlue: 0, humanRed: 0, aiFill: true });
  assert.equal(world.rules.allowAutoAim, true);
  assert.equal(world.rules.showMarkers, true);
  world.setRules({ showMarkers: false });
  assert.equal(world.consumeSnapshot().rules.showMarkers, false);

  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(pubDir, 'js', 'army', 'armyMain.js'), 'utf8');
  const hudSrc = fs.readFileSync(path.join(pubDir, 'js', 'army', 'armyHud.js'), 'utf8');
  assert.ok(lobbyHtml.includes('id="q-army-autoaim" checked'));
  assert.ok(lobbyHtml.includes('id="q-army-markers" checked'));
  assert.ok(lobbyHtml.includes('id="cfg-show-markers" type="checkbox" checked'));
  assert.ok(fpsHtml.includes('id="btn-markers-toggle"'));
  assert.ok(mainSrc.includes("const initialAutoAim = autoAimParam !== '0'"));
  assert.ok(mainSrc.includes("const initialShowMarkers = params.get('markers') !== '0'"));
  assert.ok(hudSrc.includes('if (showMarkers) this._drawSoldierMarkers'));
  assert.ok(fpsHtml.includes('.blur-bino'), 'army-fps.html must define dedicated binocular rim blur');
  assert.ok(hudSrc.includes('_traceBinoUnionPath'), 'armyHud.js must trace figure-8 union path for binoculars');
});

test('ARMY AI steers around bridge-entrance sandbags, routes cleanly off bridges, and captures adjacent flags', () => {
  // 1. Officer starting directly behind sb_w1 (-16, -2.5) steers around it and enters Flag B within 6s
  const brWorld = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'officer', controller: 'ai', name: 'OFF' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  for (const id of ['A', 'C', 'D', 'E']) {
    const fl = brWorld.flags.find((f) => f.id === id);
    fl.owner = id === 'C' ? 'red' : 'blue';
    fl.progress = id === 'C' ? -1 : 1;
  }
  const off = brWorld.getSoldier(1);
  off.pos = { x: -18.0, y: getArmyGroundHeight(-18.0, -2.5), z: -2.5 };
  off.yaw = -Math.PI / 2;
  brWorld.getSoldier(2).pos = { x: 108, y: getArmyGroundHeight(108, 0), z: 0 };
  let enteredB = false;
  for (let i = 0; i < 60 * 6; i++) {
    brWorld.step({ 1: computeArmyAiInput(off, brWorld, ARMY_SIM_DT), 2: {} }, ARMY_SIM_DT);
    if (Math.hypot(off.pos.x, off.pos.z) <= 12) enteredB = true;
  }
  assert.ok(enteredB, `officer behind sb_w1 should steer around it and enter Flag B within 6s, ended at (${off.pos.x.toFixed(1)}, ${off.pos.z.toFixed(1)})`);

  // 2. routeAcrossCanal exits br_main cleanly toward Flag D, and approaches br_north ramp when targeting (-4.0, -67.0)
  const exitWp = routeAcrossCanal({ x: 0, z: 0 }, { x: 0, z: -68 }, 1);
  assert.equal(exitWp.z, 0, `exiting br_main toward Flag D must keep z=0, got z=${exitWp.z}`);
  assert.ok(Math.abs(exitWp.x) >= 14, `exiting br_main must clear bridge rail, got x=${exitWp.x}`);
  const northRampWp = routeAcrossCanal({ x: -18, z: -60 }, { x: -4.0, z: -67.0 }, 1);
  assert.ok(Math.abs(northRampWp.z - (-68)) < 1 && northRampWp.x <= -13, `approaching br_north from NW must target ramp, got (${northRampWp.x.toFixed(1)}, ${northRampWp.z.toFixed(1)})`);

  // 3. Escort/wingman standing ~15m outside uncaptured Flag A steps inside and advances capture progress
  const capWorld = new ArmyWorld({
    roster: [
      { team: 'blue', classId: 'officer', controller: 'human', name: 'OFF' },
      { team: 'blue', classId: 'gunner', controller: 'ai', name: 'G1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  const humanOff = capWorld.getSoldier(1);
  const gunner = capWorld.getSoldier(2);
  const flagA = capWorld.flags.find((f) => f.id === 'A');
  humanOff.pos = { x: -86, y: getArmyGroundHeight(-86, -8), z: -8 };
  gunner.pos = { x: flagA.x - 15, y: getArmyGroundHeight(flagA.x - 15, flagA.z), z: flagA.z };
  capWorld.getSoldier(3).pos = { x: 108, y: getArmyGroundHeight(108, 0), z: 0 };
  for (let i = 0; i < 60 * 5; i++) {
    capWorld.step({ 1: {}, 2: computeArmyAiInput(gunner, capWorld, ARMY_SIM_DT), 3: {} }, ARMY_SIM_DT);
  }
  assert.ok(flagA.progress > 0.1, `gunner escort near uncaptured Flag A should step inside and capture, progress=${flagA.progress.toFixed(2)}`);

  // 4. 16v16 AI skirmish over 45s actively contests/captures at least one bridge flag (B, D, or E)
  const skWorld = new ArmyWorld({ matchTimeSec: 600 });
  const roster = [];
  for (let i = 0; i < 32; i++) {
    roster.push({ team: i % 2 === 0 ? 'blue' : 'red', controller: 'ai', classId: i < 4 ? 'officer' : (i < 8 ? 'sniper' : (i < 12 ? 'gunner' : 'rifleman')) });
  }
  skWorld.applyCustomRoster(roster);
  const bridgeActivity = new Set();
  for (let t = 0; t < 60 * 45; t++) {
    const inputs = {};
    for (const s of skWorld.soldiers) {
      if (s.alive) inputs[s.id] = computeArmyAiInput(s, skWorld, ARMY_SIM_DT);
    }
    skWorld.step(inputs, ARMY_SIM_DT);
    for (const id of ['B', 'D', 'E']) {
      const f = skWorld.flags.find((fl) => fl.id === id);
      if (f && (f.owner !== null || f.contested || Math.abs(f.progress) > 0.05)) bridgeActivity.add(id);
    }
  }
  assert.ok(bridgeActivity.size >= 1, `16v16 skirmish should contest/capture at least one bridge flag (B/D/E) within 45s`);
});

test('ARMY gunner tactical smoke grenades (fuse, bloom, cap, LOS/Auto-Aim block, bullet pass-through, UI wiring)', () => {
  const world = new ArmyWorld({
    perTeam: 6,
    roster: [
      { team: 'blue', classId: 'gunner', controller: 'human', name: 'GUN-1' },
      { team: 'blue', classId: 'rifleman', controller: 'ai', name: 'RIF-1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'ENEMY-1' },
    ],
  });
  const gunner = world.getSoldier(1);
  const allyRifle = world.getSoldier(2);
  const enemy = world.getSoldier(3);
  gunner.pos = { x: -70, y: getArmyGroundHeight(-70, 56), z: 56 };
  gunner.yaw = -Math.PI / 2;
  gunner.pitch = 0;
  allyRifle.pos = { x: -80, y: getArmyGroundHeight(-80, 56), z: 56 };
  enemy.pos = { x: -30, y: getArmyGroundHeight(-30, 56), z: 56 };

  // Only gunner can throw smoke
  assert.equal(world.throwSmoke(allyRifle, -Math.PI / 2, 0), false, 'non-gunner must not throw smoke');
  assert.equal(world.throwSmoke(gunner, -Math.PI / 2, 0), true, 'gunner must throw smoke');
  assert.equal(world.smokeClouds.length, 1);
  assert.equal(world.consumeSnapshot().smokeClouds.length, 0, 'fusing smoke must not appear active before pop delay');

  // Fuse pops after 0.75s and blooms toward density 1.0
  for (let i = 0; i < Math.ceil((ARMY_SMOKE_POP_DELAY_SEC + 2.0) * 60); i++) {
    world.step({}, ARMY_SIM_DT);
  }
  const snap = world.consumeSnapshot();
  assert.equal(snap.smokeClouds.length, 1, 'smoke must be active after pop delay');
  const cloud = snap.smokeClouds[0];
  assert.ok(cloud.density > 0.9, `expected near-full density after bloom, got ${cloud.density}`);

  // Density at center > 0.5, outside === 0
  assert.ok(getArmySmokeDensityAt({ x: cloud.x, y: cloud.y + 1.5, z: cloud.z }, snap.smokeClouds) > 0.5);
  assert.equal(getArmySmokeDensityAt({ x: cloud.x + 25, y: 1.5, z: cloud.z }, snap.smokeClouds), 0);

  // LOS helper & Auto-Aim are blocked by smoke, while bullets still pass through
  const pFrom = { x: -70, y: getArmyGroundHeight(-70, 56) + 1.58, z: 56 };
  const pTo = { x: -30, y: getArmyGroundHeight(-30, 56) + 1.16, z: 56 };
  assert.equal(isLineBlockedByArmySmoke(pFrom, pTo, snap.smokeClouds), true, 'smoke cloud must block sightline');
  const aaSt = createAutoAimState();
  stepArmyAutoAim({
    self: gunner,
    soldiers: [gunner, enemy],
    smokeClouds: snap.smokeClouds,
    aimYaw: -Math.PI / 2,
    aimPitch: 0,
    ads: true,
    dt: ARMY_SIM_DT,
    state: aaSt,
  });
  assert.equal(aaSt.targetId, null, 'Auto-Aim must not lock through smoke');

  // Bullets still penetrate smoke clouds
  gunner.yaw = -Math.PI / 2;
  gunner.pitch = 0;
  gunner.ads = true;
  gunner.ammo = 20;
  gunner.fireCooldown = 0;
  const prevHp = enemy.hp;
  let scoredHit = false;
  for (let i = 0; i < 20; i++) {
    gunner.fireCooldown = 0;
    gunner.bloom = 0;
    enemy.hp = prevHp;
    enemy.alive = true;
    world.fireWeapon(gunner);
    if (enemy.hp < prevHp) { scoredHit = true; break; }
  }
  assert.equal(scoredHit, true, 'bullets fired through smoke must still hit target');

  // Team cap (3) evicts oldest cloud
  for (let i = 0; i < 4; i++) {
    gunner.smokeCooldown = 0;
    world.throwSmoke(gunner, -Math.PI / 2, 0);
  }
  assert.equal(world.smokeClouds.filter((c) => c.team === 'blue').length, ARMY_SMOKE_MAX_PER_TEAM, 'team smoke cap must stay at 3');

  // Smoke expires cleanly after duration
  for (let i = 0; i < Math.ceil((ARMY_SMOKE_POP_DELAY_SEC + ARMY_SMOKE_DURATION_SEC + 0.5) * 60); i++) {
    world.step({}, ARMY_SIM_DT);
  }
  assert.equal(world.smokeClouds.length, 0, 'smoke clouds must expire after duration');

  // Wiring checks
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const transportSrc = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyLocalTransport.js'), 'utf8');
  const serverSrc = fs.readFileSync(path.join(rootDir, 'server', 'index.js'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(rootDir, 'public', 'army-fps.html'), 'utf8');
  const lobbyHtml = fs.readFileSync(path.join(rootDir, 'public', 'army.html'), 'utf8');
  assert.ok(transportSrc.includes('throwSmoke'), 'armyLocalTransport.js must forward throwSmoke');
  assert.ok(serverSrc.includes('throwSmoke'), 'server/index.js must forward throwSmoke');
  assert.ok(fpsHtml.includes('双眼鏡/土嚢/塹壕/煙幕'), 'army-fps.html hint must list all 4 class skills');
  assert.ok(lobbyHtml.includes('タコツボ掘り') && lobbyHtml.includes('スモーク弾'), 'army.html controls must list sniper & gunner skills');
});

test('ARMY multi-map registry supports arnhem_station with shallow walk-over ditches, craters, AI skirmish, and config persistence', () => {
  assert.ok(ARMY_MAP_LIST.length >= 7);
  assert.deepEqual(ARMY_MAP_LIST.map((m) => m.id), [
    'ramelle_bridge',
    'arnhem_station',
    'normandy_beach',
    'bunker_maze',
    'abbey_courtyard',
    'bocage_crossroads',
    'toy_sandbox',
  ]);
  assert.equal(normalizeArmyMapId('unknown_map'), 'ramelle_bridge');
  assert.equal(normalizeArmyMapId('arnhem_station'), 'arnhem_station');
  assert.equal(ARMY_MAPS.ramelle_bridge.name, '運河にかかる橋');
  assert.equal(ARMY_MAPS.ramelle_bridge.shortName, '運河にかかる橋');
  assert.equal(ARMY_MAPS.arnhem_station.name, '廃墟の駅前広場');
  assert.equal(ARMY_MAPS.arnhem_station.shortName, '廃墟の駅前広場');
  assert.ok(!ARMY_MAPS.ramelle_bridge.name.includes('（') && !ARMY_MAPS.arnhem_station.name.includes('（'), 'map names must not contain parentheticals');

  const map = getArmyMap('arnhem_station');
  assert.equal(map.hasCanal, false);
  assert.equal(map.bridges.length, 0);
  assert.equal(map.flags.length, 5);
  assert.equal(map.craters.length, 8);
  assert.equal(map.ditchLines.length, 8);

  // Crater depression & rim elevation
  const cr0 = map.craters[0];
  assert.ok(getArmyTerrainBaseHeight(cr0.x, cr0.z, 'arnhem_station') <= -0.45, 'crater center must dip <= -0.45m');
  assert.ok(getArmyTerrainBaseHeight(cr0.x + cr0.r + 1.1, cr0.z, 'arnhem_station') >= 0.18, 'crater rim must rise >= 0.18m');

  // Shallow walk-over defense ditch (-24, -10): dip, rim, crouch cover vs standing shot, and jump-free walk out
  const ditchY = getArmyGroundHeight(-24, -10, null, 'arnhem_station');
  assert.ok(ditchY <= -0.55, `ditch floor should dip <= -0.55m, got ${ditchY}`);
  const rimY = getArmyTerrainBaseHeight(-21.25, -10, 'arnhem_station');
  assert.ok(rimY >= 0.35, `ditch rim should rise >= 0.35m, got ${rimY}`);
  const crouchEye = { x: -24, y: ditchY + 1.00, z: -10 };
  const standEye = { x: -24, y: ditchY + 1.58, z: -10 };
  const plazaTarget = { x: 0, y: 1.12, z: -10 };
  assert.equal(hasArmyLineOfSight(crouchEye, plazaTarget, null, null, null, 'arnhem_station'), false, 'crouching inside shallow ditch must be shielded by rim');
  assert.equal(hasArmyLineOfSight(standEye, plazaTarget, null, null, null, 'arnhem_station'), true, 'standing inside shallow ditch must fire over rim');
  const walkPos = { x: -24, y: ditchY, z: -10 };
  for (let i = 0; i < 60; i++) {
    walkPos.x += 0.12;
    resolveSoldierCollision(walkPos, 0.45, null, null, null, 'arnhem_station');
  }
  assert.ok(walkPos.x > -18, `soldier must walk straight out of shallow ditch without jumping, ended x=${walkPos.x.toFixed(2)}`);

  // Central plaza corner buildings surround B and break long diagonal sightlines
  for (const id of ['a_plaza_nw', 'a_plaza_ne', 'a_plaza_sw', 'a_plaza_se', 'a_alley_w1', 'a_alley_e1', 'a_flank_nw', 'a_flank_se']) {
    assert.ok(map.coverById[id], `expected plaza/alley cover ${id}`);
  }
  assert.equal(
    hasArmyLineOfSight({ x: -35, y: 1.58, z: -35 }, { x: 35, y: 1.58, z: 35 }, null, null, null, 'arnhem_station'),
    false,
    'cross-plaza diagonal LOS must be blocked by urban buildings',
  );
  // B-D, B-E, and D-E standing sightlines must be blocked across x in {-8, 0, 8}
  for (const xb of [-8, 0, 8]) {
    for (const xt of [-8, 0, 8]) {
      assert.equal(
        hasArmyLineOfSight({ x: xb, y: 1.58, z: 0 }, { x: xt, y: 1.58, z: -64 }, null, null, null, 'arnhem_station'),
        false,
        `B(${xb},0) -> D(${xt},-64) LOS must be blocked`,
      );
      assert.equal(
        hasArmyLineOfSight({ x: xb, y: 1.58, z: 0 }, { x: xt, y: 1.58, z: 64 }, null, null, null, 'arnhem_station'),
        false,
        `B(${xb},0) -> E(${xt},64) LOS must be blocked`,
      );
      assert.equal(
        hasArmyLineOfSight({ x: xb, y: 1.58, z: -64 }, { x: xt, y: 1.58, z: 64 }, null, null, null, 'arnhem_station'),
        false,
        `D(${xb},-64) -> E(${xt},64) LOS must be blocked`,
      );
    }
  }

  // 16v16 AI skirmish on arnhem_station runs stably for 30s, scores hits, and contests/captures flags
  const world = new ArmyWorld({ mapId: 'arnhem_station', matchTimeSec: 600 });
  const roster = [];
  for (let i = 0; i < 32; i++) {
    roster.push({ team: i % 2 === 0 ? 'blue' : 'red', controller: 'ai', classId: i < 4 ? 'officer' : (i < 8 ? 'sniper' : (i < 12 ? 'gunner' : 'rifleman')) });
  }
  world.applyCustomRoster(roster);
  assert.equal(world.mapId, 'arnhem_station');
  let hits = 0;
  let shots = 0;
  const activeFlags = new Set();
  for (let t = 0; t < 60 * 30; t++) {
    const inputs = {};
    for (const s of world.soldiers) {
      if (s.alive) inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
    }
    world.step(inputs, ARMY_SIM_DT);
    for (const f of world.flags) {
      if (f.owner !== null || f.contested || Math.abs(f.progress) > 0.05) activeFlags.add(f.id);
    }
  }
  for (const s of world.soldiers) { shots += s.shotsFired; hits += s.shotsHit; }
  assert.ok(shots > 20, `arnhem_station skirmish should fire shots, got ${shots}`);
  assert.ok(hits > 0, `arnhem_station skirmish should score hits, got ${hits}`);
  assert.ok(activeFlags.size >= 1, 'arnhem_station skirmish should contest/capture at least one flag');
  assert.ok(world.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z)));

  // setMap switches back cleanly
  world.setMap('ramelle_bridge');
  assert.equal(world.mapId, 'ramelle_bridge');
  assert.equal(world.flags.find((f) => f.id === 'B').name, '石造りの橋');

  // Config persistence & UI selectors
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-map-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    assert.equal(loadConfig(cfgPath).armyMap, 'ramelle_bridge');
    saveConfig({ armyMap: 'arnhem_station' }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyMap, 'arnhem_station');
    assert.equal(sanitizeConfig({ armyMap: 'mars_base' }, loadConfig(cfgPath)).armyMap, 'ramelle_bridge');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  assert.ok(lobbyHtml.includes('id="q-army-map"'));
  assert.ok(lobbyHtml.includes('id="cfg-army-map"'));
  assert.ok(fpsHtml.includes('id="army-map-select"'));
  assert.ok(lobbyHtml.includes('運河にかかる橋') && fpsHtml.includes('運河にかかる橋'));
  assert.ok(!lobbyHtml.includes('ラメル橋頭堡') && !fpsHtml.includes('ラメル橋頭堡'));
  assert.ok(!lobbyHtml.includes('（運河・3橋）') && !lobbyHtml.includes('（市街・クレーター壕）'));
});

test('ARMY normandy_beach landing map has gentle beach-to-inland slope, 3 sightline-blocked crank breaches, AI routing, and skirmish stability', () => {
  const map = getArmyMap('normandy_beach');
  assert.equal(map.id, 'normandy_beach');
  assert.equal(map.name, '上陸戦');
  assert.equal(map.shortName, '上陸戦');
  assert.ok(!map.name.includes('（'), 'map name must not contain parentheticals');
  assert.equal(normalizeArmyMapId('normandy_beach'), 'normandy_beach');
  assert.equal(map.hasCanal, false);
  assert.equal(map.flags.length, 5);
  assert.equal(map.seawallCranks.length, 3);
  assert.equal(map.pillboxRoofs.length, 2);

  // Gentle slope between sand beach and elevated green inland plateau
  assert.ok(getArmyTerrainBaseHeight(-60, 0, map) <= 0.05 && getArmyTerrainBaseHeight(-60, 0, map) >= -0.25);
  assert.ok(Math.abs(getArmyTerrainBaseHeight(64, 0, map) - 1.25) < 0.05);
  let maxGrade = 0;
  for (let x = -110; x < 30; x += 1) {
    const dy = Math.abs(getArmyTerrainBaseHeight(x + 1, 80, map) - getArmyTerrainBaseHeight(x, 80, map));
    if (dy > maxGrade) maxGrade = dy;
  }
  assert.ok(maxGrade <= 0.08, `coastal slope must stay gentle (<=0.08), got ${maxGrade.toFixed(4)}`);

  // All 3 narrow crank breaches block direct beach-to-inland standing sightlines
  for (const k of map.seawallCranks) {
    const baseBeachY = getArmyTerrainBaseHeight(-14, k.z, map);
    const baseInlandY = getArmyTerrainBaseHeight(14, k.z, map);
    for (let z1 = k.z - 11; z1 <= k.z + 11; z1 += 2) {
      for (let z2 = k.z - 11; z2 <= k.z + 11; z2 += 2) {
        assert.equal(
          hasArmyLineOfSight({ x: -14, y: baseBeachY + 1.58, z: z1 }, { x: 14, y: baseInlandY + 1.58, z: z2 }, null, null, null, 'normandy_beach'),
          false,
          `crank ${k.id} must block beach(-14,${z1}) -> inland(14,${z2}) LOS`,
        );
      }
    }
  }

  // Walkable Z-crank traversal through all 3 breaches via resolveSoldierCollision
  for (const k of map.seawallCranks) {
    const beachZ = k.z + k.dir * 8.4;
    const inlandZ = k.z - k.dir * 8.4;
    const pos = { x: -10, y: 0, z: beachZ };
    const waypoints = [
      { x: 0, z: beachZ },
      { x: 0, z: inlandZ },
      { x: 10, z: inlandZ },
    ];
    for (const wp of waypoints) {
      for (let step = 0; step < 120; step++) {
        const dx = wp.x - pos.x;
        const dz = wp.z - pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.25) break;
        const mv = Math.min(0.25, d);
        pos.x += (dx / d) * mv;
        pos.z += (dz / d) * mv;
        resolveSoldierCollision(pos, 0.45, null, null, null, 'normandy_beach');
      }
      assert.ok(
        Math.hypot(wp.x - pos.x, wp.z - pos.z) < 0.8,
        `crank ${k.id} waypoint (${wp.x},${wp.z}) must be freely walkable, stopped at (${pos.x.toFixed(2)},${pos.z.toFixed(2)})`,
      );
    }
  }

  // routeAcrossCanal guides AI through cranks when crossing beach <-> inland
  const wpFromBeach = routeAcrossCanal({ x: -30, y: 0, z: -64 }, { x: 40, y: 1.25, z: -64 }, 0, 'normandy_beach');
  assert.ok(Math.abs(wpFromBeach.z - (-55.6)) < 0.5, `expected routing to north crank beach throat (-55.6), got ${wpFromBeach.z}`);
  const wpFromInside = routeAcrossCanal({ x: 0, y: 0.6, z: -55.6 }, { x: 40, y: 1.25, z: -64 }, 0, 'normandy_beach');
  assert.equal(wpFromInside.x, 0);
  assert.ok(Math.abs(wpFromInside.z - (-72.4)) < 0.5, `expected routing north inside crank (-72.4), got ${wpFromInside.z}`);

  // 30s 16v16 AI skirmish on normandy_beach: shots, hits, crossings, and flag activity
  const world = new ArmyWorld({ mapId: 'normandy_beach', matchTimeSec: 600 });
  const roster = [];
  for (let i = 0; i < 32; i++) {
    roster.push({ team: i % 2 === 0 ? 'blue' : 'red', controller: 'ai', classId: i < 4 ? 'officer' : (i < 8 ? 'sniper' : (i < 12 ? 'gunner' : 'rifleman')) });
  }
  world.applyCustomRoster(roster);
  assert.equal(world.mapId, 'normandy_beach');
  let hits = 0;
  let shots = 0;
  const activeFlags = new Set();
  const crossed = new Set();
  const startSide = new Map(world.soldiers.map((s) => [s.id, s.pos.x < 0 ? -1 : 1]));
  for (let t = 0; t < 60 * 30; t++) {
    const inputs = {};
    for (const s of world.soldiers) {
      if (!s.alive) continue;
      inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
      const sideNow = s.pos.x < -1.5 ? -1 : (s.pos.x > 1.5 ? 1 : 0);
      if (sideNow !== 0 && sideNow !== startSide.get(s.id)) crossed.add(s.id);
    }
    world.step(inputs, ARMY_SIM_DT);
    for (const f of world.flags) {
      if (f.owner !== null || f.contested || Math.abs(f.progress) > 0.05) activeFlags.add(f.id);
    }
  }
  for (const s of world.soldiers) { shots += s.shotsFired; hits += s.shotsHit; }
  assert.ok(shots > 20, `normandy_beach skirmish should fire shots, got ${shots}`);
  assert.ok(hits > 0, `normandy_beach skirmish should score hits, got ${hits}`);
  assert.ok(crossed.size >= 1 || activeFlags.size >= 2, `normandy_beach should contest flags/cross seawall (crossed=${crossed.size}, activeFlags=${activeFlags.size})`);
  assert.ok(activeFlags.size >= 1, 'normandy_beach skirmish should contest/capture at least one flag');
  assert.ok(world.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z)));

  // Config persistence & HTML map selectors
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-normandy-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    saveConfig({ armyMap: 'normandy_beach' }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyMap, 'normandy_beach');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  assert.ok(lobbyHtml.includes('value="normandy_beach"') && lobbyHtml.includes('上陸戦'));
  assert.ok(fpsHtml.includes('value="normandy_beach"') && fpsHtml.includes('上陸戦'));
});

test('ARMY bunker_maze concrete labyrinth is compact (11x11, 3 flags) with 100% connected corridors, blocked flag sightlines, BFS AI routing, and skirmish stability', () => {
  const map = getArmyMap('bunker_maze');
  assert.equal(map.id, 'bunker_maze');
  assert.equal(map.name, '（狭）要塞の迷宮');
  assert.equal(map.shortName, '（狭）要塞の迷宮');
  assert.equal(normalizeArmyMapId('bunker_maze'), 'bunker_maze');
  assert.equal(map.flags.length, 3);
  assert.equal(map.boundary, 72);
  assert.equal(map.mapHalf, 78);
  assert.equal(map.hasCanal, false);
  assert.ok(map.mazeNav && map.concreteCoreHalf === 56);

  // 100% connectivity across all 121 (11x11) cells
  const { cols, rows, adj } = map.mazeNav;
  const totalCells = cols * rows;
  const seen = new Uint8Array(totalCells);
  const q = [5 * cols + 5];
  seen[q[0]] = 1;
  for (let qh = 0; qh < q.length; qh++) {
    const cur = q[qh];
    const cc = cur % cols;
    const cr = (cur - cc) / cols;
    const m = adj[cur];
    if ((m & 1) && cr > 0 && !seen[cur - cols]) { seen[cur - cols] = 1; q.push(cur - cols); }
    if ((m & 2) && cc + 1 < cols && !seen[cur + 1]) { seen[cur + 1] = 1; q.push(cur + 1); }
    if ((m & 4) && cr + 1 < rows && !seen[cur + cols]) { seen[cur + cols] = 1; q.push(cur + cols); }
    if ((m & 8) && cc > 0 && !seen[cur - 1]) { seen[cur - 1] = 1; q.push(cur - 1); }
  }
  assert.equal(q.length, totalCells, `all ${totalCells} maze cells must be connected, got ${q.length}`);

  // Zero cover-cover overlaps across the entire maze
  for (let i = 0; i < map.covers.length; i++) {
    const a = map.covers[i];
    const ax0 = a.x - a.w * 0.5;
    const ax1 = a.x + a.w * 0.5;
    const az0 = a.z - a.d * 0.5;
    const az1 = a.z + a.d * 0.5;
    for (let j = i + 1; j < map.covers.length; j++) {
      const b = map.covers[j];
      const bx0 = b.x - b.w * 0.5;
      const bx1 = b.x + b.w * 0.5;
      const bz0 = b.z - b.d * 0.5;
      const bz1 = b.z + b.d * 0.5;
      assert.equal(
        ax0 < bx1 && ax1 > bx0 && az0 < bz1 && az1 > bz0,
        false,
        `maze cover overlap: ${a.id} vs ${b.id}`,
      );
    }
  }

  // Direct center-to-center flag/HQ sightlines blocked
  const pairs = [
    [[-64, 0], [0, 0], 'HQ(blue)<->B'],
    [[64, 0], [0, 0], 'HQ(red)<->B'],
    [[0, -40], [0, 0], 'A<->B'],
    [[0, 0], [0, 40], 'B<->C'],
    [[0, -40], [0, 40], 'A<->C'],
  ];
  for (const [p0, p1, label] of pairs) {
    assert.equal(
      hasArmyLineOfSight({ x: p0[0], y: 1.58, z: p0[1] }, { x: p1[0], y: 1.58, z: p1[1] }, null, null, null, 'bunker_maze'),
      false,
      `${label} straight LOS must be blocked`,
    );
  }

  // Trench digging blocked on concrete fortress floor, allowed outside
  assert.equal(validateArmyTrenchSite({ x: 0, y: 0, z: 0 }, 0, null, null, 'bunker_maze').valid, false);
  assert.equal(validateArmyTrenchSite({ x: -62, y: 0, z: 16 }, 0, null, null, 'bunker_maze').valid, true);

  // BFS routeAcrossCanal walks soldier cleanly from West HQ -> B -> East HQ
  const pos = { x: -64, y: 0, z: 0 };
  for (const goal of [{ x: 0, z: 0 }, { x: 64, z: 0 }]) {
    let reached = false;
    for (let step = 0; step < 1200; step++) {
      if (Math.hypot(goal.x - pos.x, goal.z - pos.z) < 2.2) { reached = true; break; }
      const wp = routeAcrossCanal(pos, goal, 0, 'bunker_maze');
      const dx = wp.x - pos.x;
      const dz = wp.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        const mv = Math.min(0.45, d);
        pos.x += (dx / d) * mv;
        pos.z += (dz / d) * mv;
      }
      resolveSoldierCollision(pos, 0.45, null, null, null, 'bunker_maze');
    }
    assert.equal(reached, true, `BFS walker must reach (${goal.x},${goal.z}), stopped at (${pos.x.toFixed(1)},${pos.z.toFixed(1)})`);
  }

  // 25s 6v6 AI skirmish on compact bunker_maze
  const world = new ArmyWorld({ mapId: 'bunker_maze', perTeam: 6, matchTimeSec: 480 });
  const roster = [];
  for (let i = 0; i < 12; i++) {
    roster.push({ team: i % 2 === 0 ? 'blue' : 'red', controller: 'ai', classId: i < 2 ? 'officer' : (i < 4 ? 'sniper' : (i < 6 ? 'gunner' : 'rifleman')) });
  }
  world.applyCustomRoster(roster);
  assert.equal(world.mapId, 'bunker_maze');
  let hits = 0;
  let shots = 0;
  const activeFlags = new Set();
  for (let t = 0; t < 60 * 25; t++) {
    const inputs = {};
    for (const s of world.soldiers) {
      if (s.alive) inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
    }
    world.step(inputs, ARMY_SIM_DT);
    for (const f of world.flags) {
      if (f.owner !== null || f.contested || Math.abs(f.progress) > 0.05) activeFlags.add(f.id);
    }
  }
  for (const s of world.soldiers) { shots += s.shotsFired; hits += s.shotsHit; }
  assert.ok(shots > 15, `bunker_maze skirmish should fire shots, got ${shots}`);
  assert.ok(hits > 0, `bunker_maze skirmish should score hits, got ${hits}`);
  assert.ok(activeFlags.size >= 1, 'bunker_maze skirmish should contest/capture at least one flag');
  assert.ok(world.soldiers.every((s) => Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z)));

  // Config persistence & HTML selectors
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-army-maze-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    saveConfig({ armyMap: 'bunker_maze' }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyMap, 'bunker_maze');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');
  assert.ok(lobbyHtml.includes('value="bunker_maze"') && lobbyHtml.includes('（狭）要塞の迷宮'));
  assert.ok(fpsHtml.includes('value="bunker_maze"') && fpsHtml.includes('（狭）要塞の迷宮'));
});

test('ARMY 3 compact 6v6 maps (abbey_courtyard, bocage_crossroads, toy_sandbox) have 3 flags, tight bounds, blocked sightlines, and stable 6v6 AI skirmishes', () => {
  const specs = [
    ['abbey_courtyard', '（狭）修道院の中庭'],
    ['bocage_crossroads', '（狭）ボカージュの交差点'],
    ['toy_sandbox', '（狭）箱庭の砂場'],
  ];
  const pubDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const lobbyHtml = fs.readFileSync(path.join(pubDir, 'army.html'), 'utf8');
  const fpsHtml = fs.readFileSync(path.join(pubDir, 'army-fps.html'), 'utf8');

  for (const [mapId, expectedName] of specs) {
    const map = getArmyMap(mapId);
    assert.equal(map.id, mapId);
    assert.equal(map.name, expectedName);
    assert.equal(map.shortName, expectedName);
    assert.ok(map.name.startsWith('（狭）'), `${mapId} name must start with （狭）`);
    assert.equal(normalizeArmyMapId(mapId), mapId);
    assert.equal(map.flags.length, 3, `${mapId} must have 3 flags`);
    assert.ok(map.boundary < 80 && map.mapHalf <= 80, `${mapId} must stay compact for 6v6`);
    assert.ok(lobbyHtml.includes(`value="${mapId}"`) && lobbyHtml.includes(expectedName));
    assert.ok(fpsHtml.includes(`value="${mapId}"`) && fpsHtml.includes(expectedName));

    // Zero cover-cover overlaps
    for (let i = 0; i < map.covers.length; i++) {
      const a = map.covers[i];
      const ax0 = a.x - a.w * 0.5; const ax1 = a.x + a.w * 0.5;
      const az0 = a.z - a.d * 0.5; const az1 = a.z + a.d * 0.5;
      for (let j = i + 1; j < map.covers.length; j++) {
        const b = map.covers[j];
        const bx0 = b.x - b.w * 0.5; const bx1 = b.x + b.w * 0.5;
        const bz0 = b.z - b.d * 0.5; const bz1 = b.z + b.d * 0.5;
        assert.equal(ax0 < bx1 && ax1 > bx0 && az0 < bz1 && az1 > bz0, false, `${mapId} overlap: ${a.id} vs ${b.id}`);
      }
    }

    // Blocked direct HQ<->B, A<->B, and B<->C center sightlines
    const fA = map.flags.find((f) => f.id === 'A');
    const fB = map.flags.find((f) => f.id === 'B');
    const fC = map.flags.find((f) => f.id === 'C');
    const hqB = map.hqs.blue;
    const hqR = map.hqs.red;
    const eyeAt = (p) => ({ x: p.x, y: getArmyTerrainBaseHeight(p.x, p.z, map) + 1.58, z: p.z });
    assert.equal(hasArmyLineOfSight(eyeAt(hqB), eyeAt(fB), null, null, null, map), false, `${mapId} HQ(blue)<->B LOS must be blocked`);
    assert.equal(hasArmyLineOfSight(eyeAt(hqR), eyeAt(fB), null, null, null, map), false, `${mapId} HQ(red)<->B LOS must be blocked`);
    assert.equal(hasArmyLineOfSight(eyeAt(fA), eyeAt(fB), null, null, null, map), false, `${mapId} A<->B LOS must be blocked`);
    assert.equal(hasArmyLineOfSight(eyeAt(fB), eyeAt(fC), null, null, null, map), false, `${mapId} B<->C LOS must be blocked`);

    // 25s 6v6 AI skirmish stability
    const world = new ArmyWorld({ mapId, perTeam: 6, matchTimeSec: 480 });
    const roster = [];
    for (let i = 0; i < 12; i++) {
      roster.push({ team: i % 2 === 0 ? 'blue' : 'red', controller: 'ai', classId: i < 2 ? 'officer' : (i < 4 ? 'sniper' : (i < 6 ? 'gunner' : 'rifleman')) });
    }
    world.applyCustomRoster(roster);
    let shots = 0; let hits = 0;
    const activeFlags = new Set();
    for (let t = 0; t < 60 * 25; t++) {
      const inputs = {};
      for (const s of world.soldiers) {
        if (s.alive) inputs[s.id] = computeArmyAiInput(s, world, ARMY_SIM_DT);
      }
      world.step(inputs, ARMY_SIM_DT);
      for (const f of world.flags) {
        if (f.owner !== null || f.contested || Math.abs(f.progress) > 0.05) activeFlags.add(f.id);
      }
    }
    for (const s of world.soldiers) {
      shots += s.shotsFired;
      hits += s.shotsHit;
      assert.ok(Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z));
      assert.ok(Math.abs(s.pos.x) <= map.boundary + 0.5 && Math.abs(s.pos.z) <= map.boundary + 0.5, `${mapId} soldier left boundary`);
    }
    assert.ok(shots > 15, `${mapId} 6v6 skirmish should fire shots, got ${shots}`);
    assert.ok(hits > 0, `${mapId} 6v6 skirmish should score hits, got ${hits}`);
    assert.ok(activeFlags.size >= 1, `${mapId} 6v6 skirmish should contest/capture at least one flag`);

    // Config persistence
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `bs-army-${mapId}-`));
    try {
      const cfgPath = path.join(tmpDir, 'config.json');
      saveConfig({ armyMap: mapId }, cfgPath);
      assert.equal(loadConfig(cfgPath).armyMap, mapId);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // Shallow roadside ditch crouch cover & jump-free walk-out on bocage_crossroads
  const ditchY = getArmyGroundHeight(-16, -17, null, 'bocage_crossroads');
  assert.ok(ditchY <= -0.55, `bocage ditch floor should dip <= -0.55m, got ${ditchY}`);
  assert.equal(hasArmyLineOfSight({ x: -16, y: ditchY + 1.00, z: -17 }, { x: 0, y: 1.12, z: -17 }, null, null, null, 'bocage_crossroads'), false);
  assert.equal(hasArmyLineOfSight({ x: -16, y: ditchY + 1.58, z: -17 }, { x: 0, y: 1.12, z: -17 }, null, null, null, 'bocage_crossroads'), true);
  const walkPos = { x: -16, y: ditchY, z: -17 };
  for (let i = 0; i < 60; i++) {
    walkPos.x += 0.12;
    resolveSoldierCollision(walkPos, 0.45, null, null, null, 'bocage_crossroads');
  }
  assert.ok(walkPos.x > -11, `soldier must walk straight out of bocage ditch, ended x=${walkPos.x.toFixed(2)}`);

  // Sculpted play-sand mounds under A/C on toy_sandbox
  assert.ok(getArmyTerrainBaseHeight(0, -34, 'toy_sandbox') >= 0.85, 'toy_sandbox north mound should rise >= 0.85m');
  assert.ok(getArmyTerrainBaseHeight(0, 34, 'toy_sandbox') >= 0.85, 'toy_sandbox south mound should rise >= 0.85m');
});

test('ARMY cover peek & lean (crouch ADS auto-popup over sandbag, corner auto-lean, manual Z/X lean, wall-clip guard, and fair hitbox)', () => {
  // 1. Auto-pop-up over low wall wl_a1 (-57, -10, w:1.0, d:8.5, h:1.18) on crouch + ADS
  const w1 = new ArmyWorld({
    mapId: 'ramelle_bridge',
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'P1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  const p = w1.getSoldier(1);
  const e = w1.getSoldier(2);
  p.pos = { x: -58.4, y: getArmyGroundHeight(-58.4, -10, null, 'ramelle_bridge'), z: -10 };
  p.yaw = -Math.PI / 2; // facing east (+X)
  p.pitch = 0;
  e.pos = { x: -53, y: getArmyGroundHeight(-53, -10, null, 'ramelle_bridge'), z: -10 };

  // Without ADS, crouched behind wall: no peek, blocked LOS
  for (let i = 0; i < 30; i++) w1.step({ 1: { crouch: true, ads: false, aimYaw: -Math.PI / 2 } }, ARMY_SIM_DT);
  assert.ok(p.peekUp < 0.05, 'must stay tucked down when not ADS');
  assert.equal(hasArmyLineOfSight(getSoldierAdsOrigin(p), { x: e.pos.x, y: e.pos.y + 1.4, z: e.pos.z }, w1.coverStates, null, null, w1.mapId), false);

  // With crouch + ADS: auto-pop-up rises over 1.18m wall and opens LOS + fair return hitbox
  for (let i = 0; i < 45; i++) w1.step({ 1: { crouch: true, ads: true, aimYaw: -Math.PI / 2 } }, ARMY_SIM_DT);
  assert.ok(p.peekUp > 0.85, `expected auto-popup peekUp > 0.85, got ${p.peekUp}`);
  assert.ok(getSoldierAdsOrigin(p).y > p.pos.y + 1.42, 'ADS origin must rise above 1.18m low wall');
  assert.equal(hasArmyLineOfSight(getSoldierAdsOrigin(p), { x: e.pos.x, y: e.pos.y + 1.4, z: e.pos.z }, w1.coverStates, null, null, w1.mapId), true);
  const peekHit = raycastSoldierHit(
    { x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z },
    { x: p.pos.x, y: getSoldierAdsOrigin(p).y, z: p.pos.z },
    p,
  );
  assert.ok(peekHit && peekHit.headshot, 'enemy must be able to shoot popped-up head fairly');

  // Releasing ADS drops soldier back down behind cover
  for (let i = 0; i < 45; i++) w1.step({ 1: { crouch: true, ads: false, aimYaw: -Math.PI / 2 } }, ARMY_SIM_DT);
  assert.ok(p.peekUp < 0.05, `expected peekUp to drop back < 0.05, got ${p.peekUp}`);

  // 2. Corner auto-lean around tall building a_bd_mid (x:0, z:-28, w:15, d:7.5, h:7.8 => x in [-7.5, 7.5], z in [-31.75, -24.25])
  const w2 = new ArmyWorld({
    mapId: 'arnhem_station',
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'P1' },
      { team: 'red', classId: 'rifleman', controller: 'ai', name: 'E1' },
    ],
  });
  const pc = w2.getSoldier(1);
  // Stand just behind south face right near the east corner (x=7.3, z=-23.5, facing north yaw=0 => right is +X past x=7.5)
  pc.pos = { x: 7.35, y: 0, z: -23.5 };
  pc.yaw = 0; // facing -Z; right = +X
  pc.pitch = 0;
  for (let i = 0; i < 45; i++) w2.step({ 1: { ads: true, aimYaw: 0 } }, ARMY_SIM_DT);
  assert.ok(pc.lean > 0.75, `expected right corner auto-lean > 0.75, got ${pc.lean}`);
  const off = getSoldierPoseOffset(pc);
  assert.ok(off.dx > ARMY_LEAN_MAX_OFFSET * 0.7, 'ADS origin must shift right past corner');
  const leanHit = raycastSoldierHit(
    { x: pc.pos.x + off.dx, y: 1.56, z: -40 },
    { x: pc.pos.x + off.dx, y: 1.56, z: pc.pos.z },
    pc,
  );
  assert.ok(leanHit && leanHit.headshot, 'enemy must be able to hit leaned-out head fairly');

  // 3. No spurious auto-lean in open space or behind thin tree trunk (both sides open)
  pc.pos = { x: 0, y: 0, z: 0 };
  pc.lean = 0;
  pc._autoLeanLatch = 0;
  for (let i = 0; i < 30; i++) w2.step({ 1: { ads: true, aimYaw: 0 } }, ARMY_SIM_DT);
  assert.ok(Math.abs(pc.lean) < 0.05, `must not auto-lean in open space, got ${pc.lean}`);

  // 4. Manual Z/X lean works in open space and respects wall-clip guard
  for (let i = 0; i < 40; i++) w2.step({ 1: { lean: -1, aimYaw: 0 } }, ARMY_SIM_DT);
  assert.ok(pc.lean < -0.75, `manual lean -1 should reach < -0.75, got ${pc.lean}`);
  // Flush against east side of a_bd_mid (wall at x=7.5), leaning left (-1) into wall must stay blocked
  pc.pos = { x: 8.0, y: 0, z: -28 };
  pc.lean = 0;
  for (let i = 0; i < 40; i++) w2.step({ 1: { lean: -1, aimYaw: 0 } }, ARMY_SIM_DT);
  assert.ok(Math.abs(pc.lean) < 0.05, `manual lean into solid wall must be blocked, got ${pc.lean}`);

  // 5. Soldier rig visually tilts torso on lean and rises on crouch peekUp
  const rig = createSoldierMesh('blue', 'rifleman');
  for (let i = 0; i < 20; i++) {
    animateSoldierRig(rig, { id: 1, alive: true, crouching: true, ads: true, lean: 1, peekUp: 0, vel: [0, 0, 0], yaw: 0, pitch: 0 }, 1 / 60);
  }
  const leanRotZ = rig.upperPivot.rotation.z;
  assert.ok(leanRotZ < -0.2, `soldier upper torso must tilt right on lean=+1, got rotZ=${leanRotZ.toFixed(3)}`);
  const lowY = rig.bodyPivot.position.y;
  for (let i = 0; i < 30; i++) {
    animateSoldierRig(rig, { id: 1, alive: true, crouching: true, ads: true, lean: 0, peekUp: 1, vel: [0, 0, 0], yaw: 0, pitch: 0 }, 1 / 60);
  }
  assert.ok(rig.bodyPivot.position.y > lowY + 0.12, `soldier pelvis must rise when peeking out of crouch (${lowY.toFixed(3)} -> ${rig.bodyPivot.position.y.toFixed(3)})`);
});

test('Unified BACK/R3 view-toggle across WING/TANK/ARMY and updated ARMY gamepad bindings', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const wingMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'main.js'), 'utf8');
  const sdlPad = fs.readFileSync(path.join(rootDir, 'server', 'input', 'SdlGamepadProvider.js'), 'utf8');
  const tankMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'tank', 'tankMain.js'), 'utf8');
  const armyMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyMain.js'), 'utf8');

  assert.ok(wingMain.includes('toggleView: Boolean(pad.buttons[8]?.pressed || pad.buttons[11]?.pressed)'), 'WING browser gamepad must use BACK (buttons[8]) and R3 (buttons[11]) for view toggle');
  assert.ok(sdlPad.includes("toggleView: justPressed('back') || justPressed('rightStick')"), 'WING SDL gamepad must use back and rightStick for view toggle');
  assert.ok(tankMain.includes("edge('back', Boolean(pad.buttons[8]?.pressed))") && tankMain.includes("edge('r3', Boolean(pad.buttons[11]?.pressed))"), 'TANK gamepad must use BACK (buttons[8]) and R3 (buttons[11]) for view toggle');
  assert.ok(armyMain.includes("edge('back', Boolean(pad.buttons[8]?.pressed))") && armyMain.includes("edge('r3', Boolean(pad.buttons[11]?.pressed))"), 'ARMY gamepad must use BACK (buttons[8]) and R3 (buttons[11]) for view toggle');
  assert.ok(armyMain.includes('padAdsHold = (pad.buttons[6]?.value || 0) > 0.25'), 'ARMY LT must hold ADS');
  assert.ok(armyMain.includes("edge('y', Boolean(pad.buttons[3]?.pressed))") && armyMain.includes('padAdsToggle = !padAdsToggle'), 'ARMY Y must toggle ADS');
  assert.ok(armyMain.includes('padAds = padAdsHold || padAdsToggle;'), 'ARMY ADS must combine LT hold and Y toggle');
  assert.ok(armyMain.includes('padFire = (pad.buttons[7]?.value || 0) > 0.25;'), 'ARMY RT only must trigger fire/mortar');
  assert.ok(armyMain.includes('padLean = (padRb ? 1 : 0) - (padLb ? 1 : 0);'), 'ARMY LB/RB must trigger left/right lean');
  assert.ok(armyMain.includes('padSprint = Boolean(!respawnPickOpen && pad.buttons[0]?.pressed);'), 'ARMY A (alive) only must hold sprint');
  assert.ok(armyMain.includes("edge('b', Boolean(pad.buttons[1]?.pressed))") && armyMain.includes('triggerClassSkill()'), 'ARMY B must trigger class skill');
  assert.ok(armyMain.includes("edge('x', Boolean(pad.buttons[2]?.pressed))") && armyMain.includes('pendingReload = true'), 'ARMY X must trigger reload');
  assert.ok(armyMain.includes("edge('l3', Boolean(pad.buttons[10]?.pressed))") && armyMain.includes("edge('lbrb', padLb && padRb)") && armyMain.includes('crouchToggle = !crouchToggle'), 'ARMY L3 and LB+RB must toggle crouch');
  assert.ok(armyMain.includes("edge('a', Boolean(pad.buttons[0]?.pressed)) && respawnPickOpen") && armyMain.includes('padClassCursor'), 'ARMY A must confirm class cursor on respawn');

  // Keyboard bindings: Q/E lean, F/B special skill, C/Ctrl crouch, [F] HUD labels
  const armyHud = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyHud.js'), 'utf8');
  assert.ok(armyMain.includes("const kbLean = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);"), 'ARMY Q/E must control manual lean');
  assert.ok(armyMain.includes("if (e.code === 'KeyF' || e.code === 'KeyB') triggerClassSkill();"), 'ARMY F/B must trigger special skill');
  assert.ok(armyMain.includes("e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight'"), 'ARMY C/Ctrl must toggle crouch');
  assert.ok(armyHud.includes('[F]迫撃砲') && armyHud.includes('[F]土嚢') && armyHud.includes('[F]塹壕') && armyHud.includes('[F]スモーク'), 'ARMY HUD must label special skill with [F]');
});

test('ARMY death aftermath (A+B+C+D): kill telemetry, audio lowpass muffle, 2-phase lingering death cam, delayed bottom dock', () => {
  // D: ArmyWorld gun kill event carries killerClassId, killerPos, and dist
  const world = new ArmyWorld({
    mapId: 'ramelle_bridge',
    perTeam: 6,
    aiFill: false,
    roster: [
      { team: 'blue', classId: 'rifleman', controller: 'human', name: 'Killer' },
      { team: 'red', classId: 'rifleman', controller: 'human', name: 'Victim' },
    ],
  });
  const killer = world.getSoldier(1);
  const victim = world.getSoldier(2);
  killer.pos = { x: -50, y: 0, z: 56 };
  victim.pos = { x: -30, y: 0, z: 56 };
  killer.yaw = -Math.PI / 2;
  killer.pitch = 0;
  killer.ads = true;
  victim.crouching = false;
  victim.hp = 10;
  const fired = world.fireWeapon(killer);
  assert.equal(fired, true, 'killer shot should fire');
  const killEv = world.events.find((e) => e.type === 'kill');
  assert.ok(killEv, 'gun kill must emit kill event');
  assert.equal(killEv.killerClassId, 'rifleman');
  assert.ok(Array.isArray(killEv.killerPos) && killEv.killerPos.length === 3, 'kill event must include 3D killerPos');
  assert.equal(killEv.dist, 20, `expected 20m kill distance, got ${killEv.dist}`);

  // A + B + C + D static wiring checks
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const armyAudio = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyAudio.js'), 'utf8');
  const armyRenderer = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyRenderer.js'), 'utf8');
  const armyHtml = fs.readFileSync(path.join(rootDir, 'public', 'army-fps.html'), 'utf8');
  const armyMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyMain.js'), 'utf8');

  assert.ok(armyAudio.includes('createBiquadFilter()') && armyAudio.includes('setDeathMuffle('), 'armyAudio must wire lowpass deathFilter and setDeathMuffle');
  assert.ok(armyRenderer.includes('_deathCamTime') && armyRenderer.includes('_deathCamStartPos') && armyRenderer.includes('deathInfo') && armyRenderer.includes('raycastArmyCover(anchor, desired'), 'armyRenderer must implement 2-phase lingering death cam with killer glance and cover clamp');
  assert.ok(armyHtml.includes('id="death-vignette"') && armyHtml.includes('id="army-death-caption"') && armyHtml.includes('class="respawn-dock"') && armyHtml.includes('#game-container.player-dead'), 'army-fps.html must include vignette, caption, respawn dock, and player-dead desaturation styles');
  assert.ok(armyMain.includes('setDeathMuffle(') && armyMain.includes('player-dead') && armyMain.includes('deathState.elapsed >= 1.75') && armyMain.includes('deathInfo:'), 'armyMain must orchestrate delayed dock, desaturation, audio muffle, and deathInfo');
});

test('ARMY v1.0 mobile touch UI: MENU pill, mobile menu overlay, portrait guard, 2x2 util grid, dead-hide, and BOLT mobile HUD', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const armyHtml = fs.readFileSync(path.join(rootDir, 'public', 'army-fps.html'), 'utf8');
  const armyMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyMain.js'), 'utf8');
  const armyHud = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyHud.js'), 'utf8');

  assert.ok(armyHtml.includes('id="army-touch-menu"') && armyHtml.includes('id="army-mobile-menu"'), 'army-fps.html must include top-left MENU pill and mobile menu overlay');
  assert.ok(armyHtml.includes('class="army-portrait-guard"') && armyHtml.includes('class="at-controls-wrap"'), 'army-fps.html must include portrait guard and controls wrapper');
  assert.ok(armyHtml.includes('grid-template-columns: repeat(2,') && armyHtml.includes('#game-container.touch-mode .army-nav') && armyHtml.includes('#army-touch.dead-hide .at-controls-wrap'), 'army-fps.html must use 2x2 util grid, hide desktop nav in touch mode, and hide controls while dead');
  assert.ok(armyMain.includes("'touch-mode'") && armyMain.includes("'dead-hide'") && armyMain.includes('function resetTouchInput(') && armyMain.includes('function setMobileMenuOpen('), 'armyMain must wire touch-mode, dead-hide, resetTouchInput, and setMobileMenuOpen');
  assert.ok(armyMain.includes('at-stick-mode') && armyMain.includes("binoActive ? '要請' : '射撃'"), 'armyMain must update stick mode badge and binocular fire label');
  assert.ok(armyHud.includes('isTouch ? 186 : 130') && armyHud.includes('BOLT ${self.boltTimer.toFixed(1)}s'), 'armyHud must reserve ticket bar clearance on touch mode and show BOLT status in mobile pill');
});

test('BATTLE STATION v1.0 release hygiene: generic .hidden CSS, portal v1.0 badge, no legacy prototypes, online rule & aftermath sync', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const styleCss = fs.readFileSync(path.join(rootDir, 'public', 'css', 'style.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'public', 'index.html'), 'utf8');
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  const wingHtml = fs.readFileSync(path.join(rootDir, 'public', 'wing.html'), 'utf8');
  const armyLobby = fs.readFileSync(path.join(rootDir, 'public', 'army.html'), 'utf8');
  const armyMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyMain.js'), 'utf8');

  assert.ok(styleCss.includes('.hidden,\n.hidden-view {\n  display: none !important;\n}'), 'style.css must define generic .hidden { display: none !important }');
  assert.ok(indexHtml.includes('portal-tag army">PLAYABLE v1.0') && !indexHtml.includes('PLAYABLE BETA'), 'index.html must show PLAYABLE v1.0 for ARMY');
  assert.ok(readme.includes('BATTLE STATION : ARMY'), 'README.md must document BATTLE STATION : ARMY');
  assert.ok(!wingHtml.includes('Back（-）は空きです'), 'wing.html must not claim BACK button is unused');
  assert.ok(armyLobby.includes("sp.set('map', activeMap)"), 'army.html must forward active map query param on LAN launch');
  assert.ok(armyLobby.includes('空き枠をAI兵士で埋める') && !armyLobby.includes('AI賑やかし補充'), 'army.html must use concise AI fill label');
  assert.ok(
    armyLobby.includes('敵マーカー許可（OFFで非表示）')
      && armyLobby.includes('TPS視点許可（OFFでFPSのみ）')
      && armyLobby.includes('爆発物のフレンドリーファイア（OFFで無ダメ）'),
    'army.html must unify rule labels between quick launch and server mode',
  );
  assert.ok(
    armyLobby.includes('id="q-preset-mobile"')
      && armyLobby.includes('id="q-preset-casual"')
      && armyLobby.includes('id="q-preset-standard"')
      && armyLobby.includes('id="q-preset-sim"')
      && armyLobby.includes('id="rule-preset-mobile"')
      && armyLobby.includes('id="rule-preset-casual"')
      && armyLobby.includes('id="rule-preset-standard"')
      && armyLobby.includes('id="rule-preset-sim"')
      && armyLobby.includes('id="q-army-allow-tps" checked'),
    'army.html must expose all 4 unified presets in quick launch and server mode',
  );
  assert.ok(armyLobby.includes('id="q-army-explosive-ff">') && armyLobby.includes('id="cfg-explosive-ff" type="checkbox">'), 'army.html default mobile preset must leave explosive FF unchecked');
  const cfgSrc = fs.readFileSync(path.join(rootDir, 'server', 'config.js'), 'utf8');
  assert.ok(cfgSrc.includes('armyExplosiveFriendlyFire: false'), 'server/config.js must default armyExplosiveFriendlyFire to false (mobile preset)');
  assert.ok(armyMain.includes("const initialAllowTps = params.get('tps') !== '0';"), 'armyMain must honor tps=0 query param from quick launch');
  assert.ok(armyMain.includes('syncMobileMenuUI();\n  syncMobileToggles();'), 'armyMain applyServerRules must sync mobile menu and toggles');
  assert.ok(armyMain.includes("data.shortLabel") || armyMain.includes('b.dataset.shortLabel'), 'armyMain must support compact mobile respawn labels');
  for (const rel of [
    'public/army-topdown.html',
    'public/js/army/topdownMain.js',
    'public/js/army/fpsMain.js',
    'public/js/army/armyCharPreview.js',
  ]) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), false, `legacy unused file should be removed: ${rel}`);
  }
});

test('Portal hides NAVY card and ARMY binds KeyZ as ADS toggle for Mac trackpad users', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'public', 'index.html'), 'utf8');
  const armyMain = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyMain.js'), 'utf8');
  const armyLobby = fs.readFileSync(path.join(rootDir, 'public', 'army.html'), 'utf8');
  const armyFps = fs.readFileSync(path.join(rootDir, 'public', 'army-fps.html'), 'utf8');

  assert.ok(!indexHtml.includes('navy.html') && !indexHtml.includes('BATTLE STATION : NAVY'), 'index.html must not show NAVY card');
  assert.ok(armyMain.includes("if (e.code === 'KeyZ' && !binoActive)") && armyMain.includes('adsToggle = !adsToggle;'), 'armyMain must bind KeyZ to toggle adsToggle');
  assert.ok(armyMain.includes('(mouseAds || adsToggle || dbgAdsHold)'), 'armyMain mousemove sensitivity must honor adsToggle');
  assert.ok(armyLobby.includes('右クリック（長押し）・Z（切替）'), 'army.html controls table must document Z ADS toggle');
  assert.ok(armyFps.includes('右クリック/ZでADS'), 'army-fps.html hint must document Z ADS toggle');
});

test('ARMY airsoft mode uses physical short-range BB projectiles, 1-hit elimination, and disables all gadgets', () => {
  assert.equal(DEFAULT_ARMY_RULES.airsoftMode, false, 'airsoftMode must default to false');
  assert.ok(ARMY_BB_SPECS.rifleman.maxRange < 60 && getArmyBbSpec('sniper').maxRange === 62);

  // 1. All 4 gadgets return false in airsoftMode
  const gWorld = new ArmyWorld({
    mapId: 'toy_sandbox',
    perTeam: 6,
    humanBlue: 1,
    humanRed: 0,
    rules: { airsoftMode: true },
  });
  const officer = gWorld.soldiers.find((s) => s.team === 'blue' && s.classId === 'officer') || gWorld.soldiers[0];
  gWorld.setSoldierClass(officer.id, 'officer', true);
  assert.equal(gWorld.callMortarStrike(officer, -Math.PI / 2, -0.1), false, 'mortar must be disabled in airsoftMode');
  gWorld.setSoldierClass(officer.id, 'rifleman', true);
  assert.equal(gWorld.startPlaceSandbag(officer), false, 'sandbag must be disabled in airsoftMode');
  gWorld.setSoldierClass(officer.id, 'sniper', true);
  assert.equal(gWorld.startDigTrench(officer), false, 'trench must be disabled in airsoftMode');
  gWorld.setSoldierClass(officer.id, 'gunner', true);
  assert.equal(gWorld.throwSmoke(officer, -Math.PI / 2, 0), false, 'smoke must be disabled in airsoftMode');

  // 2. Clear flat firing lane: 80m shot falls short past maxRange, 20m shot flies physically over multiple ticks and eliminates in 1 hit
  const clearWorld = new ArmyWorld({
    mapId: 'toy_sandbox',
    perTeam: 6,
    humanBlue: 1,
    humanRed: 1,
    rules: { airsoftMode: true },
  });
  const shooter = clearWorld.soldiers.find((s) => s.team === 'blue');
  const target = clearWorld.soldiers.find((s) => s.team === 'red');
  for (const s of clearWorld.soldiers) {
    if (s.id !== shooter.id && s.id !== target.id) s.alive = false;
  }
  clearWorld.setSoldierClass(shooter.id, 'rifleman', true);
  shooter.alive = true;
  shooter.pos = { x: -40, y: getArmyGroundHeight(-40, -28, [], 'toy_sandbox'), z: -28 };
  shooter.vel = { x: 0, y: 0, z: 0 };
  shooter.yaw = -Math.PI / 2;
  shooter.pitch = 0;
  shooter.ads = true;
  shooter.bloom = 0;
  shooter.fireCooldown = 0;

  // Test 80m miss (past rifleman BB maxRange 52m)
  target.alive = true;
  target.hp = target.maxHp;
  target.pos = { x: 40, y: getArmyGroundHeight(40, -28, [], 'toy_sandbox'), z: -28 };
  target.vel = { x: 0, y: 0, z: 0 };
  assert.equal(clearWorld.fireWeapon(shooter), true);
  assert.ok(clearWorld.bbProjectiles.length >= 1, 'BB must be spawned as a physical projectile');
  const shotSnap = clearWorld.consumeSnapshot();
  assert.equal(shotSnap.bbs.length, 1, 'snapshot must expose active bbs');
  assert.equal(shotSnap.events.find((e) => e.type === 'shot')?.airsoft, true);
  for (let i = 0; i < 180; i++) clearWorld._stepBbProjectiles(ARMY_SIM_DT);
  assert.equal(target.alive, true, '80m shot must not hit past BB maxRange');
  assert.equal(target.hp, target.maxHp);
  assert.equal(clearWorld.bbProjectiles.length, 0);

  // Test 20m physical flight + 1-hit elimination
  target.pos = { x: -20, y: getArmyGroundHeight(-20, -28, [], 'toy_sandbox'), z: -28 };
  target.hp = target.maxHp;
  shooter.fireCooldown = 0;
  shooter.bloom = 0;
  assert.equal(clearWorld.fireWeapon(shooter), true);
  assert.equal(target.alive, true, 'BB must NOT be instant hitscan');
  let hitTick = -1;
  for (let i = 1; i <= 60; i++) {
    clearWorld._stepBbProjectiles(ARMY_SIM_DT);
    if (!target.alive) {
      hitTick = i;
      break;
    }
  }
  assert.ok(hitTick >= 5, `BB should take multiple ticks to travel 20m (got hitTick=${hitTick})`);
  const evs = clearWorld.consumeSnapshot().events;
  const hitEv = evs.find((e) => e.type === 'hit');
  const killEv = evs.find((e) => e.type === 'kill');
  assert.equal(hitEv?.airsoft, true);
  assert.equal(hitEv?.killed, true);
  assert.equal(killEv?.airsoft, true);
  assert.ok(killEv?.weaponName.endsWith('[BB]'));

  // 3. 20s bunker_maze AI skirmish creates zero gadgets with finite coords and shots fired
  const skirmish = new ArmyWorld({
    mapId: 'bunker_maze',
    perTeam: 6,
    humanBlue: 0,
    humanRed: 0,
    aiFill: true,
    rules: { airsoftMode: true, aiSkill: 'normal' },
  });
  let totalShots = 0;
  for (let i = 0; i < 1200; i++) {
    const inputs = {};
    for (const s of skirmish.soldiers) {
      if (s.alive) inputs[s.id] = computeArmyAiInput(s, skirmish, ARMY_SIM_DT);
    }
    skirmish.step(inputs, ARMY_SIM_DT);
    for (const e of skirmish.events) {
      if (e.type === 'shot') totalShots++;
    }
    skirmish.events.length = 0;
  }
  assert.equal(skirmish.trenches.length, 0, 'AI must not dig trenches in airsoftMode');
  assert.equal(skirmish.sandbags.length, 0, 'AI must not place sandbags in airsoftMode');
  assert.equal(skirmish.smokeClouds.length, 0, 'AI must not throw smoke in airsoftMode');
  assert.equal(skirmish.mortarShells.length, 0, 'AI must not call mortars in airsoftMode');
  assert.ok(totalShots >= 1, `AI should fire shots in 20s bunker_maze skirmish (got ${totalShots})`);
  for (const s of skirmish.soldiers) {
    assert.ok(Number.isFinite(s.pos.x) && Number.isFinite(s.pos.y) && Number.isFinite(s.pos.z));
  }

  // 4. Config persistence & lobby HTML controls
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-airsoft-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    saveConfig({ armyAirsoftMode: true }, cfgPath);
    assert.equal(loadConfig(cfgPath).armyAirsoftMode, true);
    assert.equal(sanitizeConfig({}).armyAirsoftMode, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const armyLobby = fs.readFileSync(path.join(rootDir, 'public', 'army.html'), 'utf8');
  assert.ok(armyLobby.includes('id="q-army-airsoft"'), 'army.html must include #q-army-airsoft');
  assert.ok(armyLobby.includes('id="cfg-airsoft-mode"'), 'army.html must include #cfg-airsoft-mode');

  // 5. Airsoft fire rates & SMG ballistics (officer 25RPS -5m/s -5m, gunner 15RPS, rifleman semi-auto, sniper unchanged)
  assert.equal(ARMY_BB_SPECS.officer.speed, 69);
  assert.equal(ARMY_BB_SPECS.officer.maxRange, 39);
  assert.equal(ARMY_BB_SPECS.officer.rpm, 1500);
  assert.equal(ARMY_BB_SPECS.officer.semiAuto, false);
  assert.equal(ARMY_BB_SPECS.gunner.rpm, 900);
  assert.equal(ARMY_BB_SPECS.gunner.semiAuto, false);
  assert.equal(ARMY_BB_SPECS.rifleman.semiAuto, true);
  assert.equal(ARMY_BB_SPECS.sniper.speed, 92);
  assert.equal(ARMY_BB_SPECS.sniper.maxRange, 62);

  const countShotsHeld = (classId, team = 'blue', ticks = 60) => {
    const w = new ArmyWorld({
      mapId: 'toy_sandbox',
      perTeam: 6,
      humanBlue: 1,
      humanRed: 0,
      rules: { airsoftMode: true },
    });
    const s = w.soldiers.find((x) => x.team === team);
    for (const o of w.soldiers) {
      if (o.id !== s.id) o.alive = false;
    }
    w.setSoldierClass(s.id, classId, true);
    s.alive = true;
    s.reloadTimer = 0;
    s.fireCooldown = 0;
    s.prevFireHeld = false;
    s.ammo = s.magSize;
    s.shotsFired = 0;
    for (let i = 0; i < ticks; i++) {
      w.step({ [s.id]: { fire: true, aimYaw: s.yaw, aimPitch: 0 } }, ARMY_SIM_DT);
    }
    return { shots: s.shotsFired, cooldown: s.fireCooldown };
  };

  const officerRes = countShotsHeld('officer', 'blue', 60);
  assert.ok(officerRes.shots >= 24 && officerRes.shots <= 26, `officer should fire ~25 RPS (got ${officerRes.shots})`);

  const gunnerRes = countShotsHeld('gunner', 'red', 60);
  assert.ok(gunnerRes.shots >= 14 && gunnerRes.shots <= 16, `gunner should fire ~15 RPS (got ${gunnerRes.shots})`);

  const rifleRes = countShotsHeld('rifleman', 'blue', 60);
  assert.equal(rifleRes.shots, 1, `rifleman should stay strictly semi-auto when fire held (got ${rifleRes.shots})`);

  const sniperRes = countShotsHeld('sniper', 'blue', 1);
  assert.equal(sniperRes.shots, 1);
  assert.ok(Math.abs(sniperRes.cooldown - 3.0) < 0.05, `sniper cooldown should stay 3.0s (got ${sniperRes.cooldown})`);
});

test('ARMY all 8 WW2 firearms (FP and 3P) construct cleanly with distinct silhouettes and finite bounds', () => {
  const teams = ['blue', 'red'];
  const getSignature = (obj) => {
    let verts = 0;
    let minX = Infinity; let maxX = -Infinity;
    let minY = Infinity; let maxY = -Infinity;
    let minZ = Infinity; let maxZ = -Infinity;
    obj.updateMatrixWorld(true);
    obj.traverse((node) => {
      if (!node.isMesh || !node.geometry?.attributes?.position) return;
      const pos = node.geometry.attributes.position;
      verts += pos.count;
      node.geometry.computeBoundingBox();
      const bb = node.geometry.boundingBox;
      assert.ok(bb && Number.isFinite(bb.min.x) && Number.isFinite(bb.max.z), 'geometry bounds must be finite');
      const worldZ0 = bb.min.z + node.position.z;
      const worldZ1 = bb.max.z + node.position.z;
      if (bb.min.x + node.position.x < minX) minX = bb.min.x + node.position.x;
      if (bb.max.x + node.position.x > maxX) maxX = bb.max.x + node.position.x;
      if (bb.min.y + node.position.y < minY) minY = bb.min.y + node.position.y;
      if (bb.max.y + node.position.y > maxY) maxY = bb.max.y + node.position.y;
      if (worldZ0 < minZ) minZ = worldZ0;
      if (worldZ1 > maxZ) maxZ = worldZ1;
    });
    return {
      verts,
      lenZ: Number((maxZ - minZ).toFixed(2)),
      spanX: Number((maxX - minX).toFixed(2)),
      spanY: Number((maxY - minY).toFixed(2)),
      key: `${verts}:${(maxZ - minZ).toFixed(2)}:${(maxX - minX).toFixed(2)}`,
    };
  };

  const allFpKeys = new Set();
  const all3pKeys = new Set();
  const fpByClassTeam = new Map();
  const tpByClassTeam = new Map();

  for (const team of teams) {
    const teamFpKeys = new Set();
    const team3pKeys = new Set();
    for (const classId of ARMY_CLASS_ORDER) {
      const fp = createFirstPersonWeapon(team, classId);
      assert.ok(Number.isFinite(fp.muzzleOffsetZ) && fp.muzzleOffsetZ < -0.45, `${team}:${classId} FP muzzleOffsetZ invalid: ${fp.muzzleOffsetZ}`);
      assert.ok(fp.boltGroup?.isObject3D, `${team}:${classId} FP weapon must expose boltGroup`);
      assert.ok(
        Array.isArray(fp.ejectOffset) && fp.ejectOffset.length === 3 && fp.ejectOffset.every(Number.isFinite),
        `${team}:${classId} FP weapon must expose finite 3-element ejectOffset`,
      );
      if (['thompson', 'bar', 'mp40', 'g43', 'mg34'].includes(fp.weaponId)) {
        assert.ok(fp.magGroup?.isObject3D, `${fp.weaponId} must expose magGroup for reload animation`);
      } else {
        assert.equal(fp.magGroup, null, `${fp.weaponId} internal-clip weapon should set magGroup to null`);
      }
      const fpSig = getSignature(fp.group);
      assert.ok(fpSig.verts > 100, `${team}:${classId} FP weapon should have rich geometry (${fpSig.verts} verts)`);
      teamFpKeys.add(fpSig.key);
      allFpKeys.add(fpSig.key);
      fpByClassTeam.set(`${team}:${classId}`, fpSig);

      const rig = createSoldierMesh(team, classId);
      const tpSig = getSignature(rig.weaponGroup);
      assert.ok(tpSig.verts > 100, `${team}:${classId} 3P weapon should have rich geometry (${tpSig.verts} verts)`);
      team3pKeys.add(tpSig.key);
      all3pKeys.add(tpSig.key);
      tpByClassTeam.set(`${team}:${classId}`, tpSig);
    }
    assert.equal(teamFpKeys.size, 4, `${team} team must have 4 distinct FP weapon silhouettes`);
    assert.equal(team3pKeys.size, 4, `${team} team must have 4 distinct 3P weapon silhouettes`);
  }

  assert.equal(allFpKeys.size, 8, 'all 8 WW2 FP weapons must have distinct geometry signatures');
  assert.equal(all3pKeys.size, 8, 'all 8 WW2 3P weapons must have distinct geometry signatures');
  for (const classId of ARMY_CLASS_ORDER) {
    assert.notEqual(
      fpByClassTeam.get(`blue:${classId}`).key,
      fpByClassTeam.get(`red:${classId}`).key,
      `blue vs red ${classId} FP weapons must differ`,
    );
    assert.notEqual(
      tpByClassTeam.get(`blue:${classId}`).key,
      tpByClassTeam.get(`red:${classId}`).key,
      `blue vs red ${classId} 3P weapons must differ`,
    );
  }
});

test('ARMY visual ADS & scope recoil uses spring-damped weapon kick and gentle capped camera pitch', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const rendererJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyRenderer.js'), 'utf8');
  const hudJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyHud.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyMain.js'), 'utf8');

  assert.ok(rendererJs.includes('this._fpRecPitch') && rendererJs.includes('this._fpRecZ') && rendererJs.includes('this._scopeKickY'), 'armyRenderer must track spring-damped weapon recoil and scope kick');
  assert.ok(rendererJs.includes('this.recoilPitch = Math.min(0.055,'), 'camera recoilPitch must stay gently capped to prevent motion sickness');
  assert.ok(rendererJs.includes('Math.min(adsActive ? 0.075 : 0.12, this._fpRecZ)'), 'ADS weapon kickback must stay safely ahead of camera near plane');
  assert.ok(rendererJs.includes('scopeKickY: this._scopeKickY'), 'render() must return scopeKickY');
  assert.ok(hudJs.includes('scopeKickY = 0') && hudJs.includes('h * 0.5 - scopeKickY'), 'armyHud must apply scopeKickY to sniper scope reticle');
  assert.ok(mainJs.includes('scopeKickY: rendered.scopeKickY || 0') && mainJs.includes('bipodMult:'), 'armyMain must wire stance/airsoft recoil opts and scopeKickY');
});

test('ARMY snapshot exposes weapon bloom and HUD crosshair expands dynamically with firing spread', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const hudJs = fs.readFileSync(path.join(rootDir, 'public', 'js', 'army', 'armyHud.js'), 'utf8');
  assert.ok(hudJs.includes('self.bloom') && hudJs.includes('bloomPx'), 'armyHud _drawCrosshair must expand gap using self.bloom');

  const w = new ArmyWorld({ mapId: 'toy_sandbox', perTeam: 6, humanBlue: 1, humanRed: 0 });
  const s = w.soldiers.find((x) => x.team === 'blue');
  w.setSoldierClass(s.id, 'officer', true);
  s.alive = true;
  s.bloom = 0;
  s.fireCooldown = 0;
  const before = w.consumeSnapshot().soldiers.find((x) => x.id === s.id);
  assert.equal(typeof before.bloom, 'number');
  assert.equal(before.bloom, 0);
  assert.equal(w.fireWeapon(s), true);
  const after = w.consumeSnapshot().soldiers.find((x) => x.id === s.id);
  assert.ok(after.bloom > before.bloom, `bloom must increase after firing (${before.bloom} -> ${after.bloom})`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeSavgAiInput, resetSavgAiMemory } from '../games/savg/SavgAi.js';
import {
  SAVG_COVERS,
  SAVG_FLAGS,
  SAVG_SAFETY_X,
  SAVG_WINDOW_LINTEL,
  SAVG_WINDOW_SILL,
  hasSavgLineOfSight,
} from '../games/savg/savgField.js';
import {
  SAVG_FLAG_HOLD_SEC,
  SAVG_ROUNDS_TO_WIN,
  SAVG_SIM_DT,
  SAVG_WEAPONS,
  SavgWorld,
} from '../games/savg/SavgWorld.js';
import { createGameServer } from '../server/index.js';

test('SAVG plywood CQB covers block LOS accurately including window cutouts', () => {
  const fullWall = SAVG_COVERS.find((c) => c.kind === 'plywood' && c.w > 2);
  const lowWall = SAVG_COVERS.find((c) => c.kind === 'plywood_low' && c.w > 2);
  const winWall = SAVG_COVERS.find((c) => c.kind === 'plywood_window');
  assert.ok(fullWall && lowWall && winWall);

  // Full plywood wall blocks standing & crouching shots
  assert.equal(hasSavgLineOfSight(fullWall.x, 1.55, fullWall.z - 2, fullWall.x, 1.55, fullWall.z + 2), false);
  assert.equal(hasSavgLineOfSight(fullWall.x, 0.95, fullWall.z - 2, fullWall.x, 0.95, fullWall.z + 2), false);

  // Low plywood blocks crouching while allowing standing shots over it
  assert.equal(hasSavgLineOfSight(lowWall.x, 0.85, lowWall.z - 2, lowWall.x, 0.85, lowWall.z + 2), false);
  assert.equal(hasSavgLineOfSight(lowWall.x, 1.55, lowWall.z - 2, lowWall.x, 1.55, lowWall.z + 2), true);

  // Window plywood allows shots through sill..lintel opening, blocks below and above
  const midWinY = (SAVG_WINDOW_SILL + SAVG_WINDOW_LINTEL) * 0.5;
  assert.equal(hasSavgLineOfSight(winWall.x, midWinY, winWall.z - 2, winWall.x, midWinY, winWall.z + 2), true);
  assert.equal(hasSavgLineOfSight(winWall.x, 0.7, winWall.z - 2, winWall.x, 0.7, winWall.z + 2), false);
  assert.equal(hasSavgLineOfSight(winWall.x, 2.08, winWall.z - 2, winWall.x, 2.08, winWall.z + 2), false);
});

test('SAVG hop-up BB flies flat through open corridor and hits plywood cover cleanly', () => {
  const w = new SavgWorld({ perTeam: 2, humanWeaponId: 'm4' });
  const p = w.getPlayer('red_1');
  const winWall = SAVG_COVERS.find((c) => c.kind === 'plywood_window' && c.z > 0);
  // Stand 10m south of window wall and shoot low into plywood sill
  p.x = winWall.x;
  p.z = winWall.z + 10;
  p.yaw = 0;
  p.pitch = -0.07;

  let hitWood = false;
  let maxDist = 0;
  w.step({ red_1: { yaw: 0, pitch: -0.07, fire: true } }, SAVG_SIM_DT);
  assert.ok(w.bbs.length >= 1, 'firing must spawn at least one white BB pellet');
  for (let i = 0; i < 60; i++) {
    w.step({}, SAVG_SIM_DT);
    for (const b of w.bbs) if (b.dist > maxDist) maxDist = b.dist;
    const ev = w.consumeEvents().find((e) => e.type === 'bbImpact' && e.surface === 'wood');
    if (ev) { hitWood = true; break; }
  }
  assert.ok(hitWood, 'BB aimed at plywood sill must trigger wood bbImpact');
  assert.ok(maxDist > 5, 'BB must travel across open CQB range');

  // Verify VSR-10 maxRange exceeds 45m while M4 reaches ~46m
  assert.ok(SAVG_WEAPONS.m4.maxRange >= 40 && SAVG_WEAPONS.vsr10.maxRange >= 50);
});

test('SAVG 1-hit elimination calls HIT!, increments kills, and walks victim off to east safety zone', () => {
  const w = new SavgWorld({ perTeam: 2, humanWeaponId: 'm4' });
  const shooter = w.getPlayer('red_1');
  const victim = w.getPlayer('yel_1');
  // Place shooter & victim in open west lane facing each other at 8m
  shooter.x = -24; shooter.z = 6; shooter.yaw = 0; shooter.pitch = -0.03;
  victim.x = -24; victim.z = -2; victim.yaw = Math.PI;
  // Keep other players safely out of way
  for (const p of w.players) {
    if (p.id !== shooter.id && p.id !== victim.id) {
      p.x = -24;
      p.z = p.team === 'red' ? 35 : -35;
    }
  }

  let hitEvent = null;
  w.step({ red_1: { yaw: 0, pitch: -0.03, fire: true } }, SAVG_SIM_DT);
  for (let i = 0; i < 40 && victim.state === 'alive'; i++) {
    w.step({}, SAVG_SIM_DT);
    const ev = w.consumeEvents().find((e) => e.type === 'hitCall');
    if (ev) hitEvent = ev;
  }
  assert.ok(hitEvent, 'single BB hit must emit hitCall');
  assert.equal(hitEvent.victimId, 'yel_1');
  assert.equal(victim.state, 'hit_exit', 'victim must immediately enter hands-up hit_exit walk-off');
  assert.equal(shooter.kills, 1);
  assert.equal(victim.hitsTaken, 1);

  const startX = victim.x;
  for (let i = 0; i < 180; i++) w.step({}, SAVG_SIM_DT); // 3s walk toward safety
  assert.ok(victim.x > startX + 3.0, `hit victim must walk east toward safety (${startX.toFixed(1)} -> ${victim.x.toFixed(1)} / ${SAVG_SAFETY_X})`);
});

test('SAVG round ends on enemy flag capture and match ends at SAVG_ROUNDS_TO_WIN', () => {
  const w = new SavgWorld({ perTeam: 2 });
  const r1 = w.getPlayer('red_1');
  r1.x = SAVG_FLAGS.yellow.x;
  r1.z = SAVG_FLAGS.yellow.z;
  for (const p of w.players) {
    if (p.id !== 'red_1') { p.x = -25; p.z = p.team === 'red' ? 34 : -34; }
  }

  for (let i = 0; i < Math.ceil((SAVG_FLAG_HOLD_SEC + 0.5) / SAVG_SIM_DT); i++) {
    w.step({}, SAVG_SIM_DT);
  }
  assert.equal(w.roundWins.red, 1, 'holding enemy flag must award round win');
  assert.equal(w.roundWinner, 'red');

  // Verify elimination win & match end threshold
  w.roundWins.red = SAVG_ROUNDS_TO_WIN - 1;
  w.roundPauseTimer = 0;
  for (const p of w.players) if (p.team === 'yellow') p.state = 'out';
  w.step({}, SAVG_SIM_DT);
  assert.equal(w.matchEnded, true);
  assert.equal(w.matchWinner, 'red');
});

test('SAVG 30s 6v6 AI skirmish runs stably with BBs, hits, and finite coordinates', () => {
  resetSavgAiMemory();
  const w = new SavgWorld({ perTeam: 6 });
  let totalHits = 0;
  let totalShots = 0;
  for (let i = 0; i < 1800 && !w.matchEnded; i++) {
    const inputs = {};
    for (const p of w.players) inputs[p.id] = computeSavgAiInput(p.id, w, SAVG_SIM_DT);
    w.step(inputs, SAVG_SIM_DT);
    for (const ev of w.consumeEvents()) {
      if (ev.type === 'bbFire') totalShots++;
      if (ev.type === 'hitCall') totalHits++;
    }
  }
  assert.ok(totalShots >= 10, `AI players must fire BBs (got ${totalShots})`);
  assert.ok(totalHits >= 1, `AI players must score at least 1 hit in 30s CQB skirmish (got ${totalHits})`);
  for (const p of w.players) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
  }
});

test('SAVG high-res textures, imports, HTML IDs, portal card, and HTTP 200', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const fname of ['plywood.jpg', 'ground.jpg', 'drum.jpg', 'tire.jpg', 'camo_red.jpg', 'camo_yellow.jpg', 'cordura.jpg', 'gunmetal.jpg']) {
    const p = path.join(rootDir, 'public/textures/savg', fname);
    assert.ok(fs.existsSync(p), `missing texture ${fname}`);
    assert.ok(fs.statSync(p).size > 10_000, `texture ${fname} unexpectedly small`);
  }
  const texSrc = fs.readFileSync(path.join(rootDir, 'public/js/savg/savgTextures.js'), 'utf8');
  assert.ok(texSrc.includes('normalMap') && texSrc.includes('roughnessMap'), 'savgTextures must generate full PBR normalMap and roughnessMap');
  const rendSrc = fs.readFileSync(path.join(rootDir, 'public/js/savg/savgRenderer.js'), 'utf8');
  assert.ok(rendSrc.includes('PMREMGenerator') && rendSrc.includes('this.scene.environment'), 'savgRenderer must configure PMREM outdoor environment lighting');

  for (const rel of [
    'public/js/savg/savgRenderer.js',
    'public/js/savg/savgHud.js',
    'public/js/savg/savgMain.js',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(src.includes('../../games/savg/'), `${rel} must import ../../games/savg/`);
    assert.ok(!src.includes('../../../games/'), `${rel} must never use ../../../games/`);
  }

  const html = fs.readFileSync(path.join(rootDir, 'public/savg.html'), 'utf8');
  for (const id of ['btn-aiwatch', 'btn-view', 'btn-autoaim', 'savg-elim-dock', 'savg-round-banner', 'savg-result-overlay', 't-btn-fire']) {
    assert.ok(html.includes(`id="${id}"`), `savg.html must include #${id}`);
  }
  const portal = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
  assert.ok(!portal.includes('./savg.html'), 'SAVG must remain unlisted from portal');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-savg-'));
  const gs = await createGameServer({
    port: 0, enableSdl: false, enableDiscovery: false,
    configPath: path.join(tmpDir, 'config.json'), lanAdvertise: false,
  });
  try {
    const base = `http://127.0.0.1:${gs.port}`;
    for (const p of ['/savg', '/savg.html', '/games/savg/SavgWorld.js', '/textures/savg/plywood.jpg']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `expected HTTP 200 for ${p}`);
      if (p.endsWith('.jpg')) {
        assert.match(res.headers.get('content-type') || '', /image\/jpeg/);
      }
    }
  } finally {
    await gs.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

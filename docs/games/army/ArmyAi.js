// Squad AI for BATTLE STATION : ARMY (Phase 1)
// Features: Conquest flag routing, canal bridge navigation, LOS gunplay, crouch/strafe cover tactics, unstuck recovery.
import { getArmyWeaponSpec } from './armyClasses.js';
import {
  ARMY_BOUNDARY,
  ARMY_BRIDGES,
  ARMY_CANAL,
  ARMY_COVERS,
  ARMY_MAP_ID,
  ARMY_SANDBAG_MAX_PER_TEAM,
  ARMY_TRENCH_MAX_PER_TEAM,
  getArmyMap,
  getArmySandbagBox,
  getArmyTrenchParapetBox,
  getArmyTrenchPitOffset,
  getBridgeAt,
  getBridgeRailHalfL,
  getMazeNextWaypoint,
  hasArmyLineOfSight,
  isArmyCoverAlive,
  isLineBlockedByArmySmoke,
  isOnArmyBridge,
  validateArmySandbagSite,
  validateArmyTrenchSite,
} from './armyTerrain.js';
import { getArmyBbSpec, getEyeHeight, getSoldierAdsOrigin, wrapAngle } from './ArmyWorld.js';

export const OFFICER_CROWD_RADIUS = 18;
export const OFFICER_CROWD_LIMIT = 4;
const RALLY_SLOTS = Object.freeze([
  Object.freeze({ ang: 0.95, rad: 8.0 }),
  Object.freeze({ ang: -0.95, rad: 8.4 }),
  Object.freeze({ ang: 2.20, rad: 9.6 }),
  Object.freeze({ ang: -2.20, rad: 10.0 }),
]);

function clampRallyPoint(officer, ang, rad, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const limit = (map.boundary ?? ARMY_BOUNDARY) - 4;
  const minX = map.minX != null ? map.minX + 4 : -limit;
  let tx = Math.max(minX, Math.min(limit, officer.pos.x + Math.cos(ang) * rad));
  let tz = Math.max(-limit, Math.min(limit, officer.pos.z + Math.sin(ang) * rad));
  if (map.hasCanal) {
    const br = getBridgeAt(tx, tz, 0.5, map);
    if (br) {
      const maxHalfZ = Math.max(0.9, br.width * 0.5 - 1.35);
      tz = Math.max(br.z - maxHalfZ, Math.min(br.z + maxHalfZ, tz));
    } else if (Math.abs(tx) < ARMY_CANAL.halfWidth + 2.8) {
      tx = (officer.pos.x >= 0 ? 1 : -1) * (ARMY_CANAL.halfWidth + 4.2);
    }
  } else if (map.seawallCranks?.length) {
    const offCrank = map.seawallCranks.find((k) => Math.abs(officer.pos.x) < 7.2 && Math.abs(officer.pos.z - k.z) < 11.2);
    if (offCrank) {
      tx = Math.max(-1.8, Math.min(1.8, tx));
      tz = Math.max(offCrank.z - 8.2, Math.min(offCrank.z + 8.2, tz));
    } else if (Math.abs(tx) < 8.5) {
      tx = (officer.pos.x >= 0 ? 1 : -1) * 9.5;
    }
  } else if (map.mazeNav) {
    const mLim = map.mazeNav.halfSpan - 1;
    if (Math.abs(officer.pos.x) < mLim && Math.abs(officer.pos.z) < mLim) {
      const r = Math.min(3.2, rad);
      tx = Math.max(-(mLim - 1), Math.min(mLim - 1, officer.pos.x + Math.cos(ang) * r));
      tz = Math.max(-(mLim - 1), Math.min(mLim - 1, officer.pos.z + Math.sin(ang) * r));
    }
  }
  return {
    x: tx,
    z: tz,
    officer,
  };
}

export function pickOfficerRallyTarget(soldier, world) {
  if (!soldier || !world || (soldier.classId !== 'rifleman' && soldier.classId !== 'gunner')) return null;
  const officers = world.soldiers
    .filter((x) => x.alive && x.team === soldier.team && x.classId === 'officer')
    .sort((a, b) => (a.controller === 'human' ? 0 : 1) - (b.controller === 'human' ? 0 : 1) || a.id - b.id);
  if (!officers.length) return null;

  // Branch A: AI Gunner ALWAYS escorts an allied Officer (no distance cap, no crowd limit, no flag skip)
  if (soldier.classId === 'gunner') {
    const gunners = world.soldiers
      .filter((x) => x.alive && x.team === soldier.team && x.controller === 'ai' && x.classId === 'gunner')
      .sort((a, b) => a.id - b.id);
    const gIdx = Math.max(0, gunners.findIndex((g) => g.id === soldier.id));
    const myOfficer = officers[gIdx % officers.length];
    const baseAng = myOfficer.team === 'blue' ? 0 : Math.PI;
    const ang = baseAng + (gIdx % 2 === 0 ? 0.85 : -0.85);
    const pt = clampRallyPoint(myOfficer, ang, 7.4, world.mapId);
    return {
      ...pt,
      distToOfficer: Math.hypot(myOfficer.pos.x - soldier.pos.x, myOfficer.pos.z - soldier.pos.z),
    };
  }

  // Branch B: AI Rifleman heads to an allied Officer on respawn until combat/damage interrupts it,
  // ignoring the rally constraint if >= 4 other AI are already around that Officer.
  if (!soldier.aiState?.rallyOnSpawn) return null;

  const countAiNearOfficer = (off) => {
    let count = 0;
    for (const x of world.soldiers) {
      if (!x.alive || x.team !== soldier.team || x.controller !== 'ai' || x.id === soldier.id) continue;
      if (Math.hypot(x.pos.x - off.pos.x, x.pos.z - off.pos.z) <= OFFICER_CROWD_RADIUS) count++;
    }
    return count;
  };

  let myOfficer = null;
  let bestScore = Infinity;
  for (const off of officers) {
    if (countAiNearOfficer(off) >= OFFICER_CROWD_LIMIT) continue;
    const d = Math.hypot(off.pos.x - soldier.pos.x, off.pos.z - soldier.pos.z);
    // Gently prefer human officers so players feel squadmates backing them up
    const score = d - (off.controller === 'human' ? 20 : 0);
    if (score < bestScore) {
      bestScore = score;
      myOfficer = off;
    }
  }
  if (!myOfficer) return null;

  // Use team frontline axis (not officer mouse yaw) so followers don't orbit while officer scans with binoculars
  const slot = RALLY_SLOTS[soldier.id % RALLY_SLOTS.length];
  const baseAng = myOfficer.team === 'blue' ? 0 : Math.PI;
  const jitterAng = ((soldier.id % 5) - 2) * 0.08;
  const pt = clampRallyPoint(myOfficer, baseAng + slot.ang + jitterAng, slot.rad, world.mapId);
  return {
    ...pt,
    distToOfficer: Math.hypot(myOfficer.pos.x - soldier.pos.x, myOfficer.pos.z - soldier.pos.z),
  };
}

export const RIFLEMAN_FIRETEAM_SIZE = 4;
export const RIFLEMAN_GROUP_MAX_DIST = 80;
const FIRETEAM_WEDGE_SLOTS = Object.freeze([
  Object.freeze({ ang: 1.15, rad: 6.2 }),
  Object.freeze({ ang: -1.15, rad: 6.4 }),
  Object.freeze({ ang: 2.55, rad: 7.4 }),
]);

export function pickRiflemanGroupTarget(soldier, world) {
  if (!soldier || !world || !soldier.alive || soldier.controller !== 'ai' || soldier.classId !== 'rifleman') {
    return null;
  }

  // Precompute alive friendly officers and nearby AI counts once per call (avoids O(N^2 * officers))
  const officers = world.soldiers.filter((x) => x.alive && x.team === soldier.team && x.classId === 'officer');
  const aiNearMap = new Map();
  if (officers.length > 0) {
    for (const off of officers) {
      let count = 0;
      for (const x of world.soldiers) {
        if (!x.alive || x.team !== soldier.team || x.controller !== 'ai') continue;
        if (Math.hypot(x.pos.x - off.pos.x, x.pos.z - off.pos.z) <= OFFICER_CROWD_RADIUS) count++;
      }
      aiNearMap.set(off.id, count);
    }
  }
  const hasOpenOfficerRally = (x) => {
    if (!x.aiState?.rallyOnSpawn || officers.length === 0) return false;
    for (const off of officers) {
      const selfNear = Math.hypot(x.pos.x - off.pos.x, x.pos.z - off.pos.z) <= OFFICER_CROWD_RADIUS ? 1 : 0;
      if ((aiNearMap.get(off.id) - selfNear) < OFFICER_CROWD_LIMIT) return true;
    }
    return false;
  };

  // Officer rally always takes priority while not overflowed
  if (hasOpenOfficerRally(soldier)) return null;

  const pool = world.soldiers
    .filter((x) => x.alive && x.team === soldier.team && x.controller === 'ai' && x.classId === 'rifleman' && !hasOpenOfficerRally(x))
    .sort((a, b) => a.id - b.id);
  if (pool.length <= 1) return null;

  const assigned = new Set();
  const teams = [];
  for (const leader of pool) {
    if (assigned.has(leader.id)) continue;
    assigned.add(leader.id);
    const candidates = [];
    for (const other of pool) {
      if (assigned.has(other.id)) continue;
      const d = Math.hypot(other.pos.x - leader.pos.x, other.pos.z - leader.pos.z);
      if (d <= RIFLEMAN_GROUP_MAX_DIST) candidates.push({ s: other, d });
    }
    candidates.sort((a, b) => a.d - b.d || a.s.id - b.s.id);
    const members = [leader];
    for (const c of candidates) {
      if (members.length >= RIFLEMAN_FIRETEAM_SIZE) break;
      assigned.add(c.s.id);
      members.push(c.s);
    }
    teams.push({ leader, members });
  }

  const teamIdx = teams.findIndex((t) => t.members.some((m) => m.id === soldier.id));
  if (teamIdx < 0) return null;
  const myTeam = teams[teamIdx];
  if (myTeam.members.length <= 1) return null;

  const leader = myTeam.leader;
  if (soldier.id === leader.id) {
    const map = getArmyMap(world.mapId);
    const hasBarrier = map.hasCanal || Boolean(map.seawallCranks?.length);
    const lSide = leader.pos.x < ARMY_CANAL.centerX ? -1 : 1;
    const waitForSquad = !map.mazeNav && myTeam.members.some((m) => {
      if (m.id === leader.id) return false;
      if (hasBarrier) {
        const mSide = m.pos.x < ARMY_CANAL.centerX ? -1 : 1;
        if (mSide !== lSide) return false;
      }
      const d = Math.hypot(m.pos.x - leader.pos.x, m.pos.z - leader.pos.z);
      return d >= 14 && d <= 36;
    });
    return { role: 'leader', waitForSquad, members: myTeam.members, teamIdx };
  }

  // Sort wingmen deterministically by id so slots never oscillate/swap as distances converge
  const wingmen = myTeam.members
    .filter((m) => m.id !== leader.id)
    .sort((a, b) => a.id - b.id);
  const wingIdx = wingmen.findIndex((m) => m.id === soldier.id);
  const slot = FIRETEAM_WEDGE_SLOTS[wingIdx % FIRETEAM_WEDGE_SLOTS.length];
  const baseAng = leader.team === 'blue' ? 0 : Math.PI;
  const jitterAng = ((soldier.id % 5) - 2) * 0.06;
  const pt = clampRallyPoint(leader, baseAng + slot.ang + jitterAng, slot.rad, world.mapId);
  return {
    role: 'wingman',
    leader,
    x: pt.x,
    z: pt.z,
    distToLeader: Math.hypot(leader.pos.x - soldier.pos.x, leader.pos.z - soldier.pos.z),
  };
}

function getFlagNavTarget(flag, soldierId = 0, mapId = ARMY_MAP_ID) {
  if (!flag) return { x: 0, z: 0 };
  const map = getArmyMap(mapId);
  const ang = soldierId * 1.37;
  const br = map.hasCanal ? getBridgeAt(flag.x, flag.z, 0.5, map) : null;
  if (br) {
    const maxXOff = Math.min(4.2, flag.radius * 0.4);
    const maxZOff = Math.max(0.8, Math.min(3.0, br.width * 0.5 - 1.55));
    return {
      x: flag.x + Math.cos(ang) * maxXOff,
      z: br.z + Math.sin(ang) * maxZOff,
    };
  }
  const crank = map.seawallCranks?.find((k) => k.flagId === flag.id);
  if (crank) {
    return {
      x: Math.max(-1.8, Math.min(1.8, Math.cos(ang) * 1.4)),
      z: crank.z + Math.max(-4.5, Math.min(4.5, Math.sin(ang) * 4.2)),
    };
  }
  const rad = map.mazeNav ? (2.6 + (soldierId % 3) * 0.7) : (3.2 + (soldierId % 3) * 1.4);
  return {
    x: flag.x + Math.cos(ang) * rad,
    z: flag.z + Math.sin(ang) * rad,
  };
}

function findImmediateCapturableFlag(soldier, world, maxExtraDist = 18, anchorPos = null, anchorMaxDist = Infinity) {
  let best = null;
  let bestDist = Infinity;
  for (const f of world.flags) {
    if (f.owner === soldier.team && !f.contested) continue;
    const d = Math.hypot(f.x - soldier.pos.x, f.z - soldier.pos.z);
    if (d > f.radius + maxExtraDist) continue;
    if (anchorPos && Math.hypot(f.x - anchorPos.x, f.z - anchorPos.z) > anchorMaxDist) continue;
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

function pickBestFlag(soldier, world, fireteamIdx = -1) {
  const flags = world.flags;
  if (!flags.length) return null;
  const laneFlags = flags.length >= 5 ? ['B', 'D', 'E'] : flags.map((f) => f.id);
  const prefId = laneFlags[(fireteamIdx >= 0 ? fireteamIdx : soldier.id) % laneFlags.length];
  let best = null;
  let bestScore = Infinity;
  for (const f of flags) {
    const d = Math.hypot(f.x - soldier.pos.x, f.z - soldier.pos.z);
    const isCapturable = f.owner !== soldier.team || f.contested;
    let bias = 0;
    if (f.owner === soldier.team && !f.contested) bias = 95;
    else if (f.owner === soldier.team && f.contested) bias = -25;
    else if (f.owner === null) bias = -18;
    // Strongly prioritize nearby capturable flags right in front of the soldier
    if (isCapturable && d <= f.radius + 22) bias -= 55;
    // Finish flags already tipping toward our team
    if (f.owner !== soldier.team && (soldier.team === 'blue' ? f.progress > 0.15 : f.progress < -0.15)) {
      bias -= 18;
    }
    // Spread fireteams/soldiers across all 3 bridge lanes (reduced so it never overrides adjacent flags)
    if (f.id === prefId && f.owner !== soldier.team) bias -= 28;
    else if (f.id === prefId && f.contested) bias -= 14;
    // Slight per-soldier diversity so the whole squad doesn't clump on one flag
    const squadBias = ((soldier.id + f.id.charCodeAt(0)) % 3) * 10;
    const score = d + bias + squadBias;
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

function routeThroughCranks(pos, target, soldierId, map) {
  const cranks = map.seawallCranks;
  const findCrank = (p, padX = 7.2, padZ = 11.2) =>
    cranks.find((k) => Math.abs(p.x) < padX && Math.abs(p.z - k.z) < padZ) || null;
  const posCrank = findCrank(pos, 7.2, 11.2);
  const tgtCrank = findCrank(target, 7.2, 11.2);

  // Case A: Currently inside a crank breach
  if (posCrank) {
    const k = posCrank;
    const beachZ = k.z + k.dir * 8.4;
    const inlandZ = k.z - k.dir * 8.4;
    if (tgtCrank && tgtCrank.id === k.id) {
      if (Math.abs(pos.x) > 2.4 && Math.abs(target.x) <= 2.4) {
        const throatZ = pos.x < 0 ? beachZ : inlandZ;
        return { x: 0, z: throatZ };
      }
      return {
        x: Math.max(-2.0, Math.min(2.0, target.x)),
        z: Math.max(k.z - 9.0, Math.min(k.z + 9.0, target.z)),
      };
    }
    const wantInland = target.x >= 0;
    if (wantInland) {
      if (pos.x < -2.4) return { x: 0, z: beachZ };
      if ((pos.z - inlandZ) * k.dir > 2.0) return { x: 0, z: inlandZ };
      return { x: 9.5, z: inlandZ };
    }
    if (pos.x > 2.4) return { x: 0, z: inlandZ };
    if ((pos.z - beachZ) * k.dir < -2.0) return { x: 0, z: beachZ };
    return { x: -9.5, z: beachZ };
  }

  // Case B: Outside the seawall band
  const side = pos.x < 0 ? -1 : 1;
  const targetSide = target.x < 0 ? -1 : 1;
  if (tgtCrank || side !== targetSide) {
    let k = tgtCrank;
    if (!k) {
      let bestCost = Infinity;
      for (let i = 0; i < cranks.length; i++) {
        const c = cranks[i];
        const prefBias = ((soldierId + 1) % cranks.length) === i ? -14 : 0;
        const cost = Math.abs(pos.z - c.z) + Math.abs(target.z - c.z) * 0.45 + prefBias;
        if (cost < bestCost) {
          bestCost = cost;
          k = c;
        }
      }
    }
    const entryZ = side < 0 ? (k.z + k.dir * 8.4) : (k.z - k.dir * 8.4);
    if (Math.abs(pos.z - entryZ) > 1.8) {
      return { x: side * (Math.abs(pos.x) < 9.0 ? 10.5 : 9.2), z: entryZ };
    }
    return { x: 0, z: entryZ };
  }

  // Moving N/S on the same side: stay clear of the seawall band
  if (Math.abs(target.x) < 8.2) {
    return { x: side * 8.5, z: target.z };
  }
  return target;
}

export function routeAcrossCanal(pos, target, soldierId = 0, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  if (map.mazeNav) return getMazeNextWaypoint(pos.x, pos.z, target.x, target.z, soldierId, map);
  if (map.seawallCranks?.length) return routeThroughCranks(pos, target, soldierId, map);
  if (!map.hasCanal) return target;
  const cx = ARMY_CANAL.centerX;
  const clearXFor = (b) => getBridgeRailHalfL(b) + 1.6;
  const posBr = getBridgeAt(pos.x, pos.z, 0.35, map);
  const inPosBridge = Boolean(posBr && Math.abs(pos.x - posBr.x) < getBridgeRailHalfL(posBr) + 0.6);
  const tgtBr = getBridgeAt(target.x, target.z, 0.35, map);
  const inTgtBridge = Boolean(tgtBr && Math.abs(target.x - tgtBr.x) < getBridgeRailHalfL(tgtBr) + 0.6);

  // Case A: Currently on a bridge deck
  if (inPosBridge) {
    if (inTgtBridge && tgtBr.id === posBr.id) {
      const maxHalfZ = Math.max(0.8, posBr.width * 0.5 - 1.45);
      const clampedZ = Math.max(posBr.z - maxHalfZ, Math.min(posBr.z + maxHalfZ, target.z));
      return { x: target.x, z: clampedZ };
    }
    const exitSide = !inTgtBridge
      ? (target.x < cx ? -1 : 1)
      : (Math.abs(pos.x - cx) > 0.5 ? (pos.x < cx ? -1 : 1) : (soldierId % 2 === 0 ? -1 : 1));
    return { x: exitSide * (clearXFor(posBr) + 1.2), z: posBr.z };
  }

  // Case B: Currently on west/east bank
  const bankA = pos.x < cx ? -1 : 1;

  // Subcase B1: Target is on a bridge deck
  if (inTgtBridge) {
    const clearX = clearXFor(tgtBr);
    if (Math.abs(pos.z - tgtBr.z) > tgtBr.width * 0.34) {
      if (Math.abs(pos.x) < clearX && Math.abs(pos.z - tgtBr.z) < tgtBr.width * 0.5 + 3.2) {
        return { x: bankA * (clearX + 3.5), z: pos.z };
      }
      return { x: bankA * (clearX + 1.0), z: tgtBr.z };
    }
    const maxHalfZ = Math.max(0.8, tgtBr.width * 0.5 - 1.45);
    const clampedZ = Math.max(tgtBr.z - maxHalfZ, Math.min(tgtBr.z + maxHalfZ, target.z));
    return { x: target.x, z: clampedZ };
  }

  // Subcase B2: Target is on a bank
  const bankB = target.x < cx ? -1 : 1;
  if (bankA !== bankB) {
    let br = ARMY_BRIDGES[1];
    let bestCost = Infinity;
    for (let i = 0; i < ARMY_BRIDGES.length; i++) {
      const b = ARMY_BRIDGES[i];
      const prefBias = ((soldierId + 1) % ARMY_BRIDGES.length) === i ? -14 : 0;
      const cost = Math.abs(pos.z - b.z) + Math.abs(target.z - b.z) * 0.45 + prefBias;
      if (cost < bestCost) {
        bestCost = cost;
        br = b;
      }
    }
    const clearX = clearXFor(br);
    if (Math.abs(pos.z - br.z) > br.width * 0.34) {
      if (Math.abs(pos.x) < clearX && Math.abs(pos.z - br.z) < br.width * 0.5 + 3.2) {
        return { x: bankA * (clearX + 3.5), z: pos.z };
      }
      return { x: bankA * (clearX + 1.0), z: br.z };
    }
    return { x: bankB * (clearX + 0.6), z: br.z };
  }

  // Moving north/south along the same bank: skirt cleanly around any bridge wing-wall in between
  for (const b of ARMY_BRIDGES) {
    if ((pos.z - b.z) * (target.z - b.z) <= 0) {
      const clearX = clearXFor(b);
      if (Math.min(Math.abs(pos.x), Math.abs(target.x)) < clearX) {
        return { x: bankA * (clearX + 1.5), z: b.z };
      }
    }
  }
  if (Math.abs(target.x - cx) < ARMY_CANAL.halfWidth + 1.0) {
    return { x: bankA * (ARMY_CANAL.halfWidth + 3.0), z: target.z };
  }
  return target;
}

function isPointBlocked2D(px, pz, pad, world) {
  const map = getArmyMap(world?.mapId);
  const bound = map.boundary ?? ARMY_BOUNDARY;
  const minX = map.minX != null ? map.minX + 1 : -(bound - 1);
  if (px < minX || px > bound - 1 || Math.abs(pz) > bound - 1) return true;
  if (map.hasCanal) {
    if (!isOnArmyBridge(px, pz, 0.12, map) && Math.abs(px - ARMY_CANAL.centerX) < ARMY_CANAL.halfWidth + pad) {
      return true;
    }
    for (const b of map.bridges) {
      const isMain = b.id === 'br_main';
      const halfW = b.width * 0.5;
      const railHalfL = getBridgeRailHalfL(b);
      const railInset = isMain ? 0.28 : 0.18;
      const railHalfD = (isMain ? 0.30 : 0.16) + pad;
      const railHalfX = railHalfL + pad;
      for (const s of [-1, 1]) {
        const rz = b.z + s * (halfW - railInset);
        if (Math.abs(px - b.x) < railHalfX && Math.abs(pz - rz) < railHalfD) return true;
      }
    }
  }
  for (const c of map.covers) {
    if (!isArmyCoverAlive(c, world?.coverStates, map)) continue;
    if (Math.abs(px - c.x) < c.w * 0.5 + pad && Math.abs(pz - c.z) < c.d * 0.5 + pad) return true;
  }
  if (Array.isArray(world?.trenches)) {
    for (const tr of world.trenches) {
      if (tr.hp != null && tr.hp <= 0) continue;
      const p = getArmyTrenchParapetBox(tr);
      if (Math.abs(px - p.x) < p.hw + pad && Math.abs(pz - p.z) < p.hd + pad) return true;
    }
  }
  if (Array.isArray(world?.sandbags)) {
    for (const sb of world.sandbags) {
      if (sb.hp != null && sb.hp <= 0) continue;
      const b = getArmySandbagBox(sb);
      if (Math.abs(px - b.x) < b.hw + pad && Math.abs(pz - b.z) < b.hd + pad) return true;
    }
  }
  return false;
}

function steerAroundObstacles(pos, desiredYaw, distNav, world, preferSide = 1) {
  const d1 = Math.min(1.4, distNav * 0.6);
  const d2 = Math.min(2.7, distNav * 0.9);
  const checkLong = distNav > 2.2;
  const dirClear = (yaw) => {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (isPointBlocked2D(pos.x + fx * d1, pos.z + fz * d1, 0.58, world)) return false;
    if (checkLong && isPointBlocked2D(pos.x + fx * d2, pos.z + fz * d2, 0.54, world)) return false;
    return true;
  };
  if (dirClear(desiredYaw)) {
    return { yaw: desiredYaw, steered: false, side: preferSide };
  }
  const baseSide = preferSide >= 0 ? 1 : -1;
  const angles = [0.55, 1.05, 1.55, 2.15];
  for (const ang of angles) {
    for (const side of [baseSide, -baseSide]) {
      const testYaw = wrapAngle(desiredYaw + side * ang);
      if (dirClear(testYaw)) {
        return { yaw: testYaw, steered: true, side };
      }
    }
  }
  return { yaw: wrapAngle(desiredYaw + baseSide * 1.55), steered: true, side: baseSide };
}

export function computeArmyAiInput(soldier, world, dt = 1 / 60) {
  if (!soldier?.alive) return {};
  const st = soldier.aiState;
  const wp = getArmyWeaponSpec(soldier.team, soldier.classId);

  const skill = soldier.aiSkill || 'normal';
  const jitterScale = skill === 'veteran' ? 0.65 : (skill === 'rookie' ? 1.65 : 1.0);
  const fireAngleTol = skill === 'veteran' ? 0.045 : (skill === 'rookie' ? 0.095 : 0.055);
  const burstPauseMult = skill === 'veteran' ? 0.12 : (skill === 'rookie' ? 0.28 : 0.15);
  const isAirsoft = Boolean(world.rules?.airsoftMode);
  const bbSpec = isAirsoft ? getArmyBbSpec(soldier.classId) : null;
  const baseFireRange = soldier.classId === 'sniper' ? 128 : (soldier.classId === 'gunner' ? 96 : (soldier.classId === 'officer' ? 56 : 86));
  const fireRange = isAirsoft ? Math.min(baseFireRange, bbSpec.maxRange * 0.94) : baseFireRange;

  // 1. Staggered 10Hz LOS scan using standing ADS eye (so AI behind 1.12m cover can spot threats and decide stance)
  const standEye = { x: soldier.pos.x, y: soldier.pos.y + getEyeHeight(false), z: soldier.pos.z };
  const crouchEye = { x: soldier.pos.x, y: soldier.pos.y + getEyeHeight(true), z: soldier.pos.z };

  // 0. AI Officer tactical mortar call when >= 2 enemies cluster cleanly away from teammates
  if (
    !isAirsoft
    && soldier.classId === 'officer'
    && (soldier.mortarCooldown || 0) <= 0
    && ((world.tick + soldier.id) % 30 === 0)
    && Array.isArray(world.mortarShells)
    && !world.mortarShells.some((m) => m.team === soldier.team)
  ) {
    for (const e of world.soldiers) {
      if (!e.alive || e.team === soldier.team) continue;
      const dist = Math.hypot(e.pos.x - soldier.pos.x, e.pos.z - soldier.pos.z);
      if (dist < 24 || dist > 135) continue;
      let cluster = 0;
      let friendlyNear = false;
      for (const o of world.soldiers) {
        if (!o.alive) continue;
        const od = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z);
        if (o.team !== soldier.team && od <= 7.5) cluster++;
        if (o.team === soldier.team && od <= 9.5) { friendlyNear = true; break; }
      }
      if (friendlyNear || cluster < 2) continue;
      const tPos = { x: e.pos.x, y: e.pos.y + 0.6, z: e.pos.z };
      if (!hasArmyLineOfSight(standEye, tPos, world.coverStates, world.trenches, world.sandbags, world.mapId)
        || isLineBlockedByArmySmoke(standEye, tPos, world.smokeClouds)) continue;
      const dx = e.pos.x - soldier.pos.x;
      const dz = e.pos.z - soldier.pos.z;
      const dy = e.pos.y - standEye.y;
      return {
        moveFwd: 0,
        moveRight: 0,
        aimYaw: wrapAngle(Math.atan2(-dx, -dz)),
        aimPitch: Math.max(-1.2, Math.min(1.2, Math.atan2(dy, Math.hypot(dx, dz)))),
        sprint: false,
        crouch: true,
        ads: false,
        fire: false,
        reload: false,
        callMortar: true,
      };
    }
  }
  const maxScanR = fireRange + 15;
  const maxScanRSq = maxScanR * maxScanR;
  const doFullScan = st.lastScanTick < 0 || ((world.tick + soldier.id) % 6 === 0);
  let enemy = null;
  let bestDist = Infinity;

  if (doFullScan) {
    let bestDistSq = maxScanRSq;
    for (const other of world.soldiers) {
      if (!other.alive || other.team === soldier.team || other.id === soldier.id) continue;
      const dx = other.pos.x - soldier.pos.x;
      const dz = other.pos.z - soldier.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > bestDistSq) continue;
      const tEye = { x: other.pos.x, y: other.pos.y + (other.crouching ? 0.72 : 1.12), z: other.pos.z };
      if (!hasArmyLineOfSight(standEye, tEye, world.coverStates, world.trenches, world.sandbags, world.mapId)
        || isLineBlockedByArmySmoke(standEye, tEye, world.smokeClouds)) continue;
      bestDistSq = dSq;
      enemy = other;
    }
    if (enemy) bestDist = Math.sqrt(bestDistSq);
    st.targetId = enemy ? enemy.id : null;
    st.targetDist = bestDist;
    st.lastScanTick = world.tick;
  } else if (st.targetId != null) {
    const cached = world.getSoldier(st.targetId);
    if (cached && cached.alive && cached.team !== soldier.team) {
      const d = Math.hypot(cached.pos.x - soldier.pos.x, cached.pos.z - soldier.pos.z);
      if (d <= fireRange + 18) {
        const checkLos = ((world.tick + soldier.id) % 2 === 0);
        const cachedEye = { x: cached.pos.x, y: cached.pos.y + (cached.crouching ? 0.72 : 1.12), z: cached.pos.z };
        const visible = !checkLos || (
          hasArmyLineOfSight(
            standEye,
            cachedEye,
            world.coverStates,
            world.trenches,
            world.sandbags,
            world.mapId,
          )
          && !isLineBlockedByArmySmoke(standEye, cachedEye, world.smokeClouds)
        );
        if (visible) {
          enemy = cached;
          bestDist = d;
          st.targetDist = d;
        } else {
          st.targetId = null;
          st.targetDist = Infinity;
        }
      } else {
        st.targetId = null;
        st.targetDist = Infinity;
      }
    } else {
      st.targetId = null;
      st.targetDist = Infinity;
    }
  }

  // 1b. AI Rifleman deployable sandbag placement (trench digging logic retained in ArmyWorld/armyTerrain)
  const inTrenchPit = getArmyTrenchPitOffset(soldier.pos.x, soldier.pos.z, world.trenches) < -0.05;
  const nearSandbag = Array.isArray(world.sandbags)
    && world.sandbags.some((b) => Math.hypot(b.x - soldier.pos.x, b.z - soldier.pos.z) < 2.2);
  if (soldier.digTimer > 0 && !(enemy && bestDist < 10)) {
    return {
      moveFwd: 0,
      moveRight: 0,
      aimYaw: soldier.digPlan?.yaw ?? soldier.yaw,
      aimPitch: 0.25,
      sprint: false,
      crouch: true,
      ads: false,
      fire: false,
      reload: false,
      digTrench: false,
      placeSandbag: false,
    };
  }
  if (soldier.buildTimer > 0 && !(enemy && bestDist < 10)) {
    return {
      moveFwd: 0,
      moveRight: 0,
      aimYaw: soldier.buildPlan?.yaw ?? soldier.yaw,
      aimPitch: 0.18,
      sprint: false,
      crouch: true,
      ads: false,
      fire: false,
      reload: false,
      placeSandbag: false,
    };
  }
  if (
    !isAirsoft
    && soldier.classId === 'rifleman'
    && soldier.controller === 'ai'
    && (soldier.sandbagCooldown || 0) <= 0
    && (soldier.buildTimer || 0) <= 0
    && (soldier.digTimer || 0) <= 0
    && soldier.reloadTimer <= 0
    && ((world.tick + soldier.id * 7) % 15 === 0)
    && Math.abs(soldier.pos.x) < 92
  ) {
    const teamBags = Array.isArray(world.sandbags)
      ? world.sandbags.filter((b) => b.team === soldier.team)
      : [];
    const aiBags = teamBags.filter((b) => !b.ownerIsHuman);
    const humanBags = teamBags.length - aiBags.length;
    const hasRoom = teamBags.length < ARMY_SANDBAG_MAX_PER_TEAM - 4;
    const canRecycleRearAi = humanBags < ARMY_SANDBAG_MAX_PER_TEAM
      && aiBags.length > 0
      && Math.hypot(aiBags[0].x - soldier.pos.x, aiBags[0].z - soldier.pos.z) > 26;
    const tooCloseToBag = Array.isArray(world.sandbags)
      && world.sandbags.some((b) => Math.hypot(b.x - soldier.pos.x, b.z - soldier.pos.z) < 4.6);
    if ((hasRoom || canRecycleRearAi) && !tooCloseToBag) {
      const underFire = (enemy && bestDist >= 14 && bestDist <= 70) || (soldier.timeSinceDamaged ?? 99) < 4.0;
      const nearForwardOfficer = world.soldiers.some(
        (x) => x.alive && x.team === soldier.team && x.classId === 'officer'
          && Math.abs(x.pos.x) < 72
          && Math.hypot(x.pos.x - soldier.pos.x, x.pos.z - soldier.pos.z) < 18,
      );
      const nearFrontFlag = Array.isArray(world.flags)
        && world.flags.some((f) => (f.contested || f.owner !== soldier.team)
          && Math.hypot(f.x - soldier.pos.x, f.z - soldier.pos.z) < 24);
      const nearMainBridge = Math.abs(soldier.pos.x) < 26 && Math.abs(soldier.pos.z) < 14;
      if (underFire || nearForwardOfficer || nearFrontFlag || nearMainBridge) {
        const frontYaw = enemy
          ? Math.atan2(-(enemy.pos.x - soldier.pos.x), -(enemy.pos.z - soldier.pos.z))
          : (soldier.team === 'blue' ? -Math.PI / 2 : Math.PI / 2);
        const check = validateArmySandbagSite(soldier.pos, frontYaw, world.coverStates, world.trenches, world.sandbags, world.mapId);
        if (check.valid) {
          return {
            moveFwd: 0,
            moveRight: 0,
            aimYaw: check.yaw,
            aimPitch: 0.18,
            sprint: false,
            crouch: true,
            ads: false,
            fire: false,
            reload: false,
            placeSandbag: true,
          };
        }
      }
    }
  }

  // 1c. AI Sniper foxhole / field trench digging on grass flanks
  if (
    !isAirsoft
    && soldier.classId === 'sniper'
    && soldier.controller === 'ai'
    && (soldier.trenchCooldown || 0) <= 0
    && (soldier.digTimer || 0) <= 0
    && soldier.reloadTimer <= 0
    && !inTrenchPit
    && ((world.tick + soldier.id * 7) % 20 === 0)
  ) {
    const teamTrenches = Array.isArray(world.trenches)
      ? world.trenches.filter((tr) => tr.team === soldier.team)
      : [];
    const nearTrench = Array.isArray(world.trenches)
      && world.trenches.some((tr) => Math.hypot(tr.x - soldier.pos.x, tr.z - soldier.pos.z) < 6.0);
    const wantsDig = (enemy && bestDist >= 26 && bestDist <= 135)
      || (Math.abs(soldier.pos.x) > 22 && Math.abs(soldier.pos.x) < 92 && Math.abs(soldier.pos.z) > 18);
    if (teamTrenches.length < ARMY_TRENCH_MAX_PER_TEAM && !nearTrench && wantsDig) {
      const frontYaw = enemy
        ? Math.atan2(-(enemy.pos.x - soldier.pos.x), -(enemy.pos.z - soldier.pos.z))
        : (soldier.team === 'blue' ? -Math.PI / 2 : Math.PI / 2);
      const check = validateArmyTrenchSite(soldier.pos, frontYaw, world.coverStates, world.trenches, world.mapId);
      if (check.valid) {
        return {
          moveFwd: 0,
          moveRight: 0,
          aimYaw: check.yaw,
          aimPitch: 0.25,
          sprint: false,
          crouch: true,
          ads: false,
          fire: false,
          reload: false,
          digTrench: true,
        };
      }
    }
  }

  // 1d. AI Gunner tactical smoke screen throw to cover bridge crossings & retreats
  if (
    !isAirsoft
    && soldier.classId === 'gunner'
    && soldier.controller === 'ai'
    && (soldier.smokeCooldown || 0) <= 0
    && soldier.reloadTimer <= 0
    && enemy
    && bestDist >= 16
    && bestDist <= 85
    && ((world.tick + soldier.id * 11) % 25 === 0)
  ) {
    const hasFriendlySmokeNear = Array.isArray(world.smokeClouds)
      && world.smokeClouds.some((c) => c.team === soldier.team && (
        Math.hypot(c.x - soldier.pos.x, c.z - soldier.pos.z) < 16
        || Math.hypot(c.x - enemy.pos.x, c.z - enemy.pos.z) < 16
      ));
    const nearFrontFlag = Array.isArray(world.flags)
      && world.flags.some((f) => (f.contested || f.owner !== soldier.team)
        && Math.hypot(f.x - soldier.pos.x, f.z - soldier.pos.z) < 26);
    const wantsSmoke = (soldier.timeSinceDamaged ?? 99) < 3.0
      || Math.abs(soldier.pos.x) < 28
      || nearFrontFlag;
    if (!hasFriendlySmokeNear && wantsSmoke) {
      return {
        moveFwd: 0.3,
        moveRight: 0,
        aimYaw: wrapAngle(Math.atan2(-(enemy.pos.x - soldier.pos.x), -(enemy.pos.z - soldier.pos.z))),
        aimPitch: 0,
        sprint: false,
        crouch: false,
        ads: false,
        fire: false,
        reload: false,
        throwSmoke: true,
      };
    }
  }

  // 2. Navigation goal (Gunner always follows Officer; Rifleman rallies on respawn until combat/damage or >=4 AI near Officer)
  if (soldier.classId === 'rifleman' && st.rallyOnSpawn) {
    if (enemy !== null || (soldier.timeSinceDamaged ?? 99) < 1.5) {
      st.rallyOnSpawn = false;
    }
  }
  const rally = pickOfficerRallyTarget(soldier, world);
  if (soldier.classId === 'rifleman' && st.rallyOnSpawn && !rally) {
    st.rallyOnSpawn = false;
  }
  const rifleGroup = rally ? null : pickRiflemanGroupTarget(soldier, world);
  let goalFlag = null;
  let navTarget;
  if (rally) {
    const nearFlag = findImmediateCapturableFlag(
      soldier,
      world,
      12,
      rally.officer.pos,
      soldier.classId === 'gunner' ? 24 : 32,
    );
    if (nearFlag) {
      goalFlag = nearFlag;
      navTarget = getFlagNavTarget(nearFlag, soldier.id, world.mapId);
    } else {
      navTarget = { x: rally.x, z: rally.z };
    }
  } else if (rifleGroup?.role === 'wingman') {
    const nearFlag = findImmediateCapturableFlag(soldier, world, 12, rifleGroup.leader.pos, 32);
    if (nearFlag) {
      goalFlag = nearFlag;
      navTarget = getFlagNavTarget(nearFlag, soldier.id, world.mapId);
    } else {
      navTarget = { x: rifleGroup.x, z: rifleGroup.z };
    }
  } else {
    goalFlag = pickBestFlag(soldier, world, rifleGroup?.role === 'leader' ? rifleGroup.teamIdx : -1);
    navTarget = getFlagNavTarget(goalFlag, soldier.id, world.mapId);
  }
  const wpTarget = routeAcrossCanal(soldier.pos, navTarget, soldier.id, world.mapId);
  const stopDist = (rally && !goalFlag) ? 3.2 : ((rifleGroup?.role === 'wingman' && !goalFlag) ? 2.8 : 2.4);

  const dxNav = wpTarget.x - soldier.pos.x;
  const dzNav = wpTarget.z - soldier.pos.z;
  const distNav = Math.hypot(dxNav, dzNav);
  const baseMoveYaw = Math.atan2(-dxNav, -dzNav);
  let moveYaw = baseMoveYaw;
  if (distNav > stopDist) {
    const steer = steerAroundObstacles(soldier.pos, baseMoveYaw, distNav, world, st.avoidSide || st.sidestepDir || 1);
    moveYaw = steer.yaw;
    if (steer.steered) st.avoidSide = steer.side;
  }

  // Stuck detection (runs whenever trying to advance, including mid-range gunfights)
  const holdingToSnipe = Boolean(enemy && soldier.classId === 'sniper' && bestDist > 30);
  const canCheckStuck = distNav > stopDist + 0.8
    && !holdingToSnipe
    && soldier.reloadTimer <= 0
    && soldier.digTimer <= 0
    && soldier.buildTimer <= 0;
  if (!st.lastPos) st.lastPos = { x: soldier.pos.x, z: soldier.pos.z };
  if (canCheckStuck) {
    st.stuckTimer += dt;
    if (st.stuckTimer >= 0.75) {
      const moved = Math.hypot(soldier.pos.x - st.lastPos.x, soldier.pos.z - st.lastPos.z);
      st.lastPos.x = soldier.pos.x;
      st.lastPos.z = soldier.pos.z;
      st.stuckTimer = 0;
      if (moved < 0.75) {
        st.stuckCount = (st.stuckCount || 0) + 1;
        st.sidestepTimer = 1.15;
        if (st.stuckCount % 2 === 0) {
          st.sidestepDir = st.sidestepDir >= 0 ? -1 : 1;
        } else if (!st.sidestepDir) {
          st.sidestepDir = 1;
        }
        st.avoidSide = st.sidestepDir;
      } else if (moved >= 1.5) {
        st.stuckCount = 0;
      }
    }
  } else {
    st.stuckTimer = 0;
    st.lastPos.x = soldier.pos.x;
    st.lastPos.z = soldier.pos.z;
  }

  let aimYaw = moveYaw;
  let aimPitch = 0;
  let moveFwd = distNav > stopDist ? 1 : 0;
  let moveRight = 0;
  const waitPace = !enemy && rifleGroup?.role === 'leader' && rifleGroup.waitForSquad;
  let sprint = !enemy && !waitPace && distNav > ((rifleGroup?.role === 'wingman' && !goalFlag) ? 12 : ((rally && !goalFlag) ? 16 : 18)) && soldier.reloadTimer <= 0;
  let ads = false;
  let crouch = false;
  let fire = false;
  let reload = soldier.ammo === 0 && soldier.reloadTimer <= 0;

  if (enemy) {
    // Human reaction delay when acquiring a new enemy
    if (enemy.id !== st.lastEnemyId) {
      st.lastEnemyId = enemy.id;
      st.acquireTimer = skill === 'veteran' ? 0.45 : (skill === 'rookie' ? 0.95 : 0.65);
    } else if (st.acquireTimer > 0) {
      st.acquireTimer = Math.max(0, st.acquireTimer - dt);
    }

    const tLead = isAirsoft && bbSpec ? Math.min(0.6, bestDist / bbSpec.speed) : 0;
    const ex = (enemy.pos.x + (enemy.vel?.x || 0) * tLead) - soldier.pos.x;
    const ez = (enemy.pos.z + (enemy.vel?.z || 0) * tLead) - soldier.pos.z;
    // Aim squarely at center-of-mass chest (1.12m standing / 0.72m crouching) so headshots stay rare
    const targetY = enemy.pos.y + (enemy.crouching ? 0.72 : 1.12);
    const aimTargetPos = { x: enemy.pos.x, y: targetY, z: enemy.pos.z };

    const cyclingBolt = soldier.boltTimer > 0;
    ads = (soldier.classId === 'sniper' || bestDist > 12) && !cyclingBolt && soldier.reloadTimer <= 0;
    sprint = false;

    // Only crouch tactically if reloading OR if crouched ADS sightline is clear (never duck into a wall and shoot it!)
    const wantsTacticalCrouch = soldier.hp < 46
      || ((inTrenchPit || nearSandbag) && soldier.hp < 70)
      || (soldier.classId === 'sniper' && bestDist > 26)
      || (soldier.classId === 'gunner' && bestDist > 18);
    if (soldier.reloadTimer > 0) {
      crouch = true;
    } else if (wantsTacticalCrouch) {
      const crouchClear = hasArmyLineOfSight(crouchEye, aimTargetPos, world.coverStates, world.trenches, world.sandbags, world.mapId)
        && !isLineBlockedByArmySmoke(crouchEye, aimTargetPos, world.smokeClouds);
      const standClear = hasArmyLineOfSight(standEye, aimTargetPos, world.coverStates, world.trenches, world.sandbags, world.mapId)
        && !isLineBlockedByArmySmoke(standEye, aimTargetPos, world.smokeClouds);
      crouch = crouchClear || !standClear;
    } else {
      crouch = false;
    }

    const fireEye = { x: soldier.pos.x, y: soldier.pos.y + getEyeHeight(crouch), z: soldier.pos.z };
    const dy = targetY - fireEye.y;
    const horiz = Math.max(0.1, Math.hypot(ex, ez));
    // Gentle human breathing / tracking wobble
    const wobYaw = Math.sin(world.simTime * 1.9 + soldier.id) * 0.008 * jitterScale;
    const wobPitch = Math.cos(world.simTime * 2.3 + soldier.id * 1.7) * 0.006 * jitterScale;
    const exactYaw = wrapAngle(Math.atan2(-ex, -ez) + wobYaw);
    const exactPitch = Math.atan2(dy, horiz) + wobPitch;

    const turnDiff = wrapAngle(exactYaw - soldier.yaw);
    const maxTurn = (skill === 'veteran' ? 6.0 : (skill === 'rookie' ? 3.8 : 4.8)) * dt;
    aimYaw = wrapAngle(soldier.yaw + Math.max(-maxTurn, Math.min(maxTurn, turnDiff)));
    aimPitch = soldier.pitch + (exactPitch - soldier.pitch) * Math.min(1, 9 * dt);

    // Light firefight strafing
    st.strafeTimer -= dt;
    if (st.strafeTimer <= 0) {
      st.strafeTimer = 0.9 + ((soldier.id * 37 + world.tick) % 10) * 0.1;
      st.strafeDir = -st.strafeDir;
    }
    const flagDist = goalFlag ? Math.hypot(goalFlag.x - soldier.pos.x, goalFlag.z - soldier.pos.z) : Infinity;
    const pushingNearbyFlag = Boolean(
      goalFlag
      && (goalFlag.owner !== soldier.team || goalFlag.contested)
      && flagDist > goalFlag.radius - 1.5
      && flagDist < goalFlag.radius + 18
      && soldier.hp >= 35
      && !(soldier.classId === 'sniper' && bestDist > 35),
    );
    if (isAirsoft && bestDist > fireRange * 0.85) {
      moveFwd = 0.85;
      moveRight = st.strafeDir * 0.35;
    } else if (pushingNearbyFlag && !crouch) {
      const rel = wrapAngle(moveYaw - aimYaw);
      moveFwd = Math.cos(rel) * 0.65;
      moveRight = -Math.sin(rel) * 0.65 + st.strafeDir * 0.25;
    } else if (bestDist < 42 && !crouch) {
      moveFwd = bestDist > 22 ? 0.35 : (bestDist < 10 ? -0.4 : 0);
      moveRight = st.strafeDir * 0.65;
    } else if (soldier.classId === 'sniper' && bestDist > 30) {
      moveFwd = 0;
      moveRight = 0;
    } else {
      // Advance gently toward flag while shooting if enemy is far
      const rel = wrapAngle(moveYaw - aimYaw);
      moveFwd = Math.cos(rel) * 0.45;
      moveRight = -Math.sin(rel) * 0.45;
    }

    // Strict pre-fire LOS gate + reaction delay + bolt-cycle lockout
    const fireLineClear = hasArmyLineOfSight(fireEye, aimTargetPos, world.coverStates, world.trenches, world.sandbags, world.mapId)
      && !isLineBlockedByArmySmoke(fireEye, aimTargetPos, world.smokeClouds);
    if (!fireLineClear) {
      fire = false;
      if (!hasArmyLineOfSight(standEye, aimTargetPos, world.coverStates, world.trenches, world.sandbags, world.mapId)
        || isLineBlockedByArmySmoke(standEye, aimTargetPos, world.smokeClouds)) {
        st.targetId = null;
        st.targetDist = Infinity;
      }
    } else if (cyclingBolt || st.acquireTimer > 0) {
      fire = false;
    } else if (st.burstPause > 0) {
      st.burstPause = Math.max(0, st.burstPause - dt);
    } else if (Math.abs(turnDiff) < fireAngleTol && soldier.reloadTimer <= 0 && bestDist <= fireRange) {
      const isSemiAuto = isAirsoft && bbSpec && typeof bbSpec.semiAuto === 'boolean' ? bbSpec.semiAuto : Boolean(wp.semiAuto);
      if (isSemiAuto) {
        // Alternate trigger edges for semi-auto rifles & bolt actions
        fire = !soldier.prevFireHeld && soldier.fireCooldown <= 0;
        if (fire && wp.boltAction) st.burstPause = 0.25 * jitterScale;
      } else {
        fire = true;
        st.burstTimer += dt;
        const maxBurst = soldier.classId === 'gunner'
          ? (0.55 + (soldier.id % 3) * 0.1)
          : (0.35 + (soldier.id % 3) * 0.1);
        if (st.burstTimer > maxBurst) {
          st.burstTimer = 0;
          st.burstPause = (soldier.classId === 'gunner' ? 0.45 : 0.25) + burstPauseMult;
        }
      }
    }
  } else {
    st.lastEnemyId = null;
    st.acquireTimer = 0;
    // Convert desired world direction into soldier-local movement
    aimYaw = wrapAngle(soldier.yaw + Math.max(-5.5 * dt, Math.min(5.5 * dt, wrapAngle(moveYaw - soldier.yaw))));
    const rel = wrapAngle(moveYaw - aimYaw);
    if (distNav > stopDist) {
      moveFwd = Math.cos(rel) * (waitPace ? 0.75 : 1);
      moveRight = -Math.sin(rel) * (waitPace ? 0.75 : 1);
    } else {
      moveFwd = 0;
      moveRight = 0;
    }
    if (soldier.ammo < wp.magSize * 0.45 && soldier.reloadTimer <= 0) {
      reload = true;
    }
  }

  // Apply unstuck sidestep AFTER movement branches so it is never overwritten
  if (st.sidestepTimer > 0) {
    st.sidestepTimer = Math.max(0, st.sidestepTimer - dt);
    if (!enemy) {
      moveRight = st.sidestepDir * 0.95;
      moveFwd = 0.25;
      sprint = false;
    } else {
      moveRight = st.sidestepDir * 0.85;
      moveFwd = 0.25;
      sprint = false;
    }
  }

  return {
    moveFwd,
    moveRight,
    aimYaw,
    aimPitch,
    sprint,
    crouch,
    ads,
    fire,
    reload,
  };
}

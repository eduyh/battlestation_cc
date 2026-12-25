// Shared 1.4 km x 1.4 km WW2 tank battlefield (Node & browser safe)
// Coordinate convention: Three.js right-handed (+X east, +Y up, -Z north)

export const TANK_MAP_HALF = 700;
export const TANK_BOUNDARY = 675;
export const TANK_WATER_LEVEL = 0.0;

export const CAP_ZONES = [
  { id: 'A', name: '北丘陵（A）', x: 0, z: -260, radius: 44 },
  { id: 'B', name: '廃墟村（B）', x: 0, z: 0, radius: 42 },
  { id: 'C', name: '南の森（C）', x: 0, z: 365, radius: 44 },
];

export const REPAIR_BASES = [
  { id: 'blue_base', team: 'blue', name: 'BLUE 帰還基地', x: -520, z: 0, radius: 52 },
  { id: 'red_base', team: 'red', name: 'RED 帰還基地', x: 520, z: 0, radius: 52 },
];

export const BRIDGES = [
  { id: 'bridge_west', x: -145, z: 265, w: 18, l: 74, deckY: 4.4 },
  { id: 'bridge_east', x: 145, z: 265, w: 18, l: 74, deckY: 4.4 },
];

// Deterministic solid stone/brick houses, churches, ruins, barricades, bunkers, hull-down walls, bocage hedgerows, boulders & wrecks
export const BUILDINGS = [
  // Central village (around CAP B: 0, 0) — preserve v1..v8, w1, w2 coordinates
  { id: 'v1', kind: 'house', x: -58, z: -48, w: 20, d: 14, h: 8.5, color: 0x934c3d, roofColor: 0x8c3b29 },
  { id: 'v2', kind: 'house', x: 54, z: -52, w: 18, d: 16, h: 9.0, color: 0xb5a387, roofColor: 0x753224 },
  { id: 'v3', kind: 'house', x: -64, z: 42, w: 22, d: 14, h: 7.5, color: 0x8b4638, roofColor: 0x464c52 },
  { id: 'v4', kind: 'house', x: 60, z: 46, w: 18, d: 18, h: 9.5, color: 0xa69478, roofColor: 0x8c3b29 },
  { id: 'v5', kind: 'ruin', x: -24, z: -76, w: 16, d: 12, h: 6.0, color: 0x8c5345 },
  { id: 'v6', kind: 'ruin', x: 26, z: 74, w: 20, d: 12, h: 6.5, color: 0x8a7f70 },
  { id: 'v7', kind: 'house', x: -102, z: -4, w: 14, d: 24, h: 7.0, color: 0x9c5545, roofColor: 0x753224 },
  { id: 'v8', kind: 'house', x: 102, z: 6, w: 14, d: 24, h: 7.0, color: 0x8a7f70, roofColor: 0x464c52 },
  // Tall Polish red-brick village church landmark (~33m total with spire)
  { id: 'tower1', kind: 'church', x: 28, z: -48, w: 12, d: 12, h: 21.5, color: 0x9b5342, roofColor: 0x464c52 },
  // Village outer ring & suburbs (Polish red-brick & ochre mix)
  { id: 'v9', kind: 'house', x: -96, z: -64, w: 18, d: 14, h: 8.5, color: 0x934c3d, roofColor: 0x8c3b29 },
  { id: 'v10', kind: 'house', x: 96, z: -64, w: 18, d: 14, h: 8.5, color: 0xb3a084, roofColor: 0x753224 },
  { id: 'v11', kind: 'house', x: -98, z: 62, w: 18, d: 14, h: 8.0, color: 0xa79579, roofColor: 0x464c52 },
  { id: 'v12', kind: 'house', x: 98, z: 62, w: 20, d: 14, h: 8.8, color: 0x8e4839, roofColor: 0x8c3b29 },
  { id: 'v13', kind: 'house', x: -14, z: -112, w: 20, d: 14, h: 8.2, color: 0x964f3f, roofColor: 0x753224 },
  { id: 'v14', kind: 'house', x: 42, z: -108, w: 16, d: 14, h: 7.8, color: 0xaa987d, roofColor: 0x464c52 },
  { id: 'v15', kind: 'house', x: -44, z: 108, w: 18, d: 14, h: 8.2, color: 0x8f493b, roofColor: 0x8c3b29 },
  { id: 'v16', kind: 'house', x: 24, z: 112, w: 18, d: 14, h: 7.6, color: 0xb2a186, roofColor: 0x753224 },
  { id: 'v17', kind: 'ruin', x: -136, z: -84, w: 16, d: 12, h: 6.2, color: 0x8a5244 },
  { id: 'v18', kind: 'ruin', x: 138, z: -84, w: 16, d: 12, h: 6.2, color: 0x857a6c },
  { id: 'v19', kind: 'house', x: 146, z: 48, w: 18, d: 14, h: 8.0, color: 0x944d3e, roofColor: 0x8c3b29 },
  { id: 'v20', kind: 'house', x: -146, z: 72, w: 18, d: 14, h: 7.8, color: 0x934c3d, roofColor: 0x464c52 },
  { id: 'v21', kind: 'house', x: -144, z: -124, w: 18, d: 14, h: 8.2, color: 0x944d3e, roofColor: 0x8c3b29 },
  { id: 'v22', kind: 'house', x: 144, z: -124, w: 18, d: 14, h: 8.2, color: 0xb2a084, roofColor: 0x753224 },
  { id: 'v23', kind: 'house', x: -108, z: 118, w: 18, d: 14, h: 7.8, color: 0x8d4739, roofColor: 0x464c52 },
  { id: 'v24', kind: 'house', x: 108, z: 118, w: 18, d: 14, h: 7.8, color: 0x964f3f, roofColor: 0x8c3b29 },
  { id: 'v25', kind: 'ruin', x: -222, z: -96, w: 16, d: 13, h: 5.8, color: 0x8b5042 },
  { id: 'v26', kind: 'ruin', x: 222, z: -96, w: 16, d: 13, h: 5.8, color: 0x8a7f70 },
  { id: 'v27', kind: 'house', x: -206, z: 96, w: 18, d: 14, h: 7.6, color: 0x934c3d, roofColor: 0x753224 },
  { id: 'v28', kind: 'house', x: 206, z: 96, w: 18, d: 14, h: 7.6, color: 0xa8967a, roofColor: 0x8c3b29 },
  // Low stone cover walls inside village approaches (hull-down cover)
  { id: 'w1', kind: 'wall', x: -22, z: -20, w: 14, d: 3.5, h: 2.3, color: 0x6f685c },
  { id: 'w2', kind: 'wall', x: 22, z: 20, w: 14, d: 3.5, h: 2.3, color: 0x6f685c },
  { id: 'w3', kind: 'wall', x: -38, z: 12, w: 4.0, d: 14, h: 2.1, color: 0x736a5c },
  { id: 'w4', kind: 'wall', x: 38, z: -12, w: 4.0, d: 14, h: 2.1, color: 0x736a5c },
  { id: 'w5', kind: 'wall', x: -16, z: 46, w: 13, d: 3.2, h: 2.2, color: 0x6c6558 },
  { id: 'w6', kind: 'wall', x: 16, z: -46, w: 12, d: 3.2, h: 2.2, color: 0x6c6558 },
  // WW2 street & anti-tank barricades (sandbags + Czech hedgehogs)
  { id: 'bc1', kind: 'barricade', x: -54, z: -6, w: 4.5, d: 14, h: 2.2, color: 0x9c8b6d },
  { id: 'bc2', kind: 'barricade', x: 54, z: 8, w: 4.5, d: 14, h: 2.2, color: 0x9c8b6d },
  { id: 'bc3', kind: 'barricade', x: -8, z: -62, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc4', kind: 'barricade', x: 8, z: 62, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc5', kind: 'barricade', x: -128, z: -42, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc6', kind: 'barricade', x: 128, z: 36, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc7', kind: 'barricade', x: -265, z: 16, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc8', kind: 'barricade', x: 265, z: -16, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc9', kind: 'barricade', x: -145, z: 175, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc10', kind: 'barricade', x: 145, z: 175, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc11', kind: 'barricade', x: -90, z: -175, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc12', kind: 'barricade', x: 90, z: -175, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc13', kind: 'barricade', x: -115, z: 365, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc14', kind: 'barricade', x: 115, z: 365, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc15', kind: 'barricade', x: -74, z: -94, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc16', kind: 'barricade', x: 74, z: -94, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc17', kind: 'barricade', x: -74, z: 94, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc18', kind: 'barricade', x: 74, z: 94, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc19', kind: 'barricade', x: -258, z: -182, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc20', kind: 'barricade', x: 258, z: -182, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc21', kind: 'barricade', x: -186, z: 365, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc22', kind: 'barricade', x: 186, z: 365, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  // Burned-out tank wrecks along village road approaches
  { id: 'wr1', kind: 'wreck', x: -142, z: 24, w: 4.2, d: 6.5, h: 2.3, color: 0x3f332b },
  { id: 'wr2', kind: 'wreck', x: 142, z: -24, w: 4.2, d: 6.5, h: 2.3, color: 0x3f332b },
  { id: 'wr3', kind: 'wreck', x: 12, z: 22, w: 4.0, d: 6.0, h: 2.2, color: 0x3a2f28 },
  { id: 'wr4', kind: 'wreck', x: -88, z: -210, w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b },
  { id: 'wr5', kind: 'wreck', x: 88, z: -210, w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b },
  { id: 'wr6', kind: 'wreck', x: -102, z: 188, w: 4.2, d: 6.4, h: 2.2, color: 0x3a2f28 },
  { id: 'wr7', kind: 'wreck', x: 102, z: 188, w: 4.2, d: 6.4, h: 2.2, color: 0x3a2f28 },

  // Flank farmhouses, chapel & roadside ruins
  { id: 'church2', kind: 'church', x: -252, z: -162, w: 11, d: 11, h: 19.0, color: 0x9f927d, roofColor: 0x464c52 },
  { id: 'f1', kind: 'house', x: -240, z: -135, w: 20, d: 14, h: 7.5, color: 0x934c3d, roofColor: 0x8c3b29 },
  { id: 'f2', kind: 'house', x: 240, z: -135, w: 20, d: 14, h: 7.5, color: 0xb5a387, roofColor: 0x753224 },
  { id: 'f3', kind: 'house', x: -280, z: 145, w: 18, d: 14, h: 7.0, color: 0xa69478, roofColor: 0x464c52 },
  { id: 'f4', kind: 'house', x: 280, z: 145, w: 18, d: 14, h: 7.0, color: 0x8b4638, roofColor: 0x8c3b29 },
  { id: 'f5', kind: 'ruin', x: -350, z: -170, w: 18, d: 14, h: 6.2, color: 0x84796a },
  { id: 'f6', kind: 'ruin', x: 350, z: -170, w: 18, d: 14, h: 6.2, color: 0x8c5345 },
  { id: 'f7', kind: 'house', x: -214, z: -162, w: 18, d: 14, h: 7.8, color: 0x944d3e, roofColor: 0x8c3b29 },
  { id: 'f8', kind: 'house', x: 214, z: -162, w: 18, d: 14, h: 7.8, color: 0x944d3e, roofColor: 0x753224 },
  { id: 'f9', kind: 'house', x: -242, z: 138, w: 18, d: 14, h: 7.6, color: 0x8d4739, roofColor: 0x8c3b29 },
  { id: 'f10', kind: 'house', x: 242, z: 138, w: 18, d: 14, h: 7.6, color: 0xb09e83, roofColor: 0x464c52 },
  { id: 'f11', kind: 'house', x: -315, z: -145, w: 20, d: 14, h: 8.0, color: 0x964f3f, roofColor: 0x753224 },
  { id: 'f12', kind: 'house', x: 315, z: -145, w: 20, d: 14, h: 8.0, color: 0x964f3f, roofColor: 0x8c3b29 },
  { id: 'f13', kind: 'ruin', x: -225, z: 330, w: 16, d: 13, h: 6.0, color: 0x8a4e40 },
  { id: 'f14', kind: 'ruin', x: 225, z: 330, w: 16, d: 13, h: 6.0, color: 0x8a4e40 },
  { id: 'r1', kind: 'ruin', x: -290, z: -48, w: 16, d: 13, h: 5.5, color: 0x867c6e },
  { id: 'r2', kind: 'ruin', x: -290, z: 54, w: 16, d: 12, h: 5.2, color: 0x8a5244 },
  { id: 'r3', kind: 'ruin', x: 290, z: -48, w: 16, d: 13, h: 5.5, color: 0x867c6e },
  { id: 'r4', kind: 'ruin', x: 290, z: 54, w: 16, d: 12, h: 5.2, color: 0x8a5244 },

  // Normandy bocage hedgerows (east & west flanking corridors)
  { id: 'hg1', kind: 'hedge', x: -232, z: -60, w: 5.5, d: 34, h: 2.6, color: 0x345729 },
  { id: 'hg2', kind: 'hedge', x: 232, z: -60, w: 5.5, d: 34, h: 2.6, color: 0x345729 },
  { id: 'hg3', kind: 'hedge', x: -238, z: 68, w: 32, d: 5.5, h: 2.5, color: 0x2f5025 },
  { id: 'hg4', kind: 'hedge', x: 238, z: 68, w: 32, d: 5.5, h: 2.5, color: 0x2f5025 },
  { id: 'hg5', kind: 'hedge', x: -328, z: -102, w: 36, d: 5.8, h: 2.7, color: 0x365b2b },
  { id: 'hg6', kind: 'hedge', x: 328, z: -102, w: 36, d: 5.8, h: 2.7, color: 0x365b2b },
  { id: 'hg7', kind: 'hedge', x: -326, z: 102, w: 32, d: 5.5, h: 2.5, color: 0x2d4d24 },
  { id: 'hg8', kind: 'hedge', x: 326, z: 102, w: 32, d: 5.5, h: 2.5, color: 0x2d4d24 },
  { id: 'hg9', kind: 'hedge', x: -260, z: -220, w: 34, d: 5.5, h: 2.6, color: 0x325427 },
  { id: 'hg10', kind: 'hedge', x: 260, z: -220, w: 34, d: 5.5, h: 2.6, color: 0x325427 },
  { id: 'hg11', kind: 'hedge', x: -315, z: 185, w: 34, d: 5.5, h: 2.6, color: 0x2f5025 },
  { id: 'hg12', kind: 'hedge', x: 315, z: 185, w: 34, d: 5.5, h: 2.6, color: 0x2f5025 },

  // Low anti-tank roadblocks flanking E-W main road
  { id: 'rb1', kind: 'wall', x: -252, z: -22, w: 12, d: 3.4, h: 2.1, color: 0x736a5c },
  { id: 'rb2', kind: 'wall', x: 252, z: 22, w: 12, d: 3.4, h: 2.1, color: 0x736a5c },

  // North ridge (Cap A) boulders & concrete pillbox bunkers
  { id: 'rk1', kind: 'rock', x: -72, z: -245, w: 12, d: 10, h: 4.2, color: 0x6f7375 },
  { id: 'rk2', kind: 'rock', x: 72, z: -245, w: 12, d: 10, h: 4.2, color: 0x6f7375 },
  { id: 'rk3', kind: 'rock', x: -128, z: -288, w: 14, d: 11, h: 4.8, color: 0x676b6e },
  { id: 'rk4', kind: 'rock', x: 128, z: -288, w: 14, d: 11, h: 4.8, color: 0x676b6e },
  { id: 'rk5', kind: 'rock', x: -48, z: -326, w: 11, d: 9, h: 3.8, color: 0x75797b },
  { id: 'rk6', kind: 'rock', x: 48, z: -326, w: 11, d: 9, h: 3.8, color: 0x75797b },
  { id: 'rk7', kind: 'rock', x: -195, z: -238, w: 15, d: 12, h: 5.2, color: 0x63676a },
  { id: 'rk8', kind: 'rock', x: 195, z: -238, w: 15, d: 12, h: 5.2, color: 0x63676a },
  { id: 'bk1', kind: 'bunker', x: -155, z: -185, w: 13, d: 10, h: 3.1, color: 0x767b7e },
  { id: 'bk2', kind: 'bunker', x: 155, z: -185, w: 13, d: 10, h: 3.1, color: 0x767b7e },

  // South bridgeheads & woods (Cap C) bunkers, walls & forest boulders
  { id: 'bk3', kind: 'bunker', x: -188, z: 205, w: 13, d: 10, h: 3.1, color: 0x767b7e },
  { id: 'bk4', kind: 'bunker', x: 188, z: 205, w: 13, d: 10, h: 3.1, color: 0x767b7e },
  { id: 'w7', kind: 'wall', x: -106, z: 322, w: 16, d: 3.6, h: 2.2, color: 0x70695d },
  { id: 'w8', kind: 'wall', x: 106, z: 322, w: 16, d: 3.6, h: 2.2, color: 0x70695d },
  { id: 'rk9', kind: 'rock', x: -78, z: 355, w: 11, d: 9, h: 3.6, color: 0x6c7072 },
  { id: 'rk10', kind: 'rock', x: 78, z: 355, w: 11, d: 9, h: 3.6, color: 0x6c7072 },
  { id: 'rk11', kind: 'rock', x: -56, z: 425, w: 13, d: 10, h: 4.4, color: 0x65696b },
  { id: 'rk12', kind: 'rock', x: 56, z: 425, w: 13, d: 10, h: 4.4, color: 0x65696b },
  { id: 'rk13', kind: 'rock', x: -158, z: -340, w: 13, d: 10, h: 4.6, color: 0x676b6e },
  { id: 'rk14', kind: 'rock', x: 158, z: -340, w: 13, d: 10, h: 4.6, color: 0x676b6e },
  { id: 'rk15', kind: 'rock', x: -248, z: -290, w: 14, d: 11, h: 4.8, color: 0x6d7174 },
  { id: 'rk16', kind: 'rock', x: 248, z: -290, w: 14, d: 11, h: 4.8, color: 0x6d7174 },
  { id: 'rk17', kind: 'rock', x: -155, z: 425, w: 13, d: 10, h: 4.2, color: 0x65696b },
  { id: 'rk18', kind: 'rock', x: 155, z: 425, w: 13, d: 10, h: 4.2, color: 0x65696b },
];

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildTrees() {
  const rng = seededRand(19440606);
  const out = [];
  const tryAdd = (x, z, scale) => {
    if (Math.abs(x) > 640 || Math.abs(z) > 640) return;
    // Keep clear of village center, repair bases, team spawns, bridges, and test lanes
    if (Math.hypot(x, z) < 92) return;
    if (Math.hypot(x + 520, z) < 75 || Math.hypot(x - 520, z) < 75) return;
    if (Math.hypot(x + 375, z) < 52 || Math.hypot(x - 375, z) < 52) return;
    if (x >= -196 && x <= -164 && z >= -135 && z <= 15) return;
    if (x >= -220 && x <= -140 && z >= -18 && z <= 18) return;
    if (x >= -135 && x <= -75 && z >= -30 && z <= 25) return;
    if (Math.abs(z - 265) < 34 && (Math.abs(x + 145) < 28 || Math.abs(x - 145) < 28)) return;
    for (const b of BUILDINGS) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 8 && Math.abs(z - b.z) < b.d * 0.5 + 8) return;
    }
    const kind = rng() < 0.35 ? 'deciduous' : 'pine';
    out.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, s: Number(scale.toFixed(2)), kind });
  };
  // Southern woods around CAP C (dense forest)
  for (let i = 0; i < 155; i++) {
    const x = (rng() - 0.5) * 980;
    const z = 315 + rng() * 285;
    if (Math.hypot(x, z - 365) < 38) continue;
    tryAdd(x, z, 0.85 + rng() * 0.65);
  }
  // North ridge flank & eastern/western pine-birch woods
  for (let i = 0; i < 155; i++) {
    const x = (rng() - 0.5) * 1160;
    const z = -590 + rng() * 780;
    if (Math.hypot(x, z + 260) < 58) continue;
    if (Math.abs(x) < 150 && z > -145 && z < 145) continue;
    tryAdd(x, z, 0.8 + rng() * 0.58);
  }
  // Scattered Polish village-edge & roadside groves
  for (let i = 0; i < 65; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = 115 + rng() * 145;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    tryAdd(x, z, 0.82 + rng() * 0.5);
  }
  return out;
}

export const TREES = buildTrees();

function gauss2(x, z, cx, cz, rx, rz) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure ground height excluding bridges (used for terrain mesh & riverbed).
 */
export function getTankGroundOnlyHeight(x, z) {
  let h = 5.2;

  // Rolling battlefield undulations
  h += Math.sin(x * 0.0065) * Math.cos(z * 0.0055) * 3.8;
  h += Math.sin((x + z) * 0.011) * 1.4;

  // North ridge (CAP A around z = -260) with hull-down flanks
  h += gauss2(x, z, 0, -260, 210, 125) * 20.0;
  h += gauss2(x, z, -240, -320, 175, 130) * 18.0;
  h += gauss2(x, z, 240, -320, 175, 130) * 18.0;

  // Gentle northern backstop hills
  h += gauss2(x, z, -360, -560, 220, 150) * 24.0;
  h += gauss2(x, z, 360, -560, 220, 150) * 24.0;

  // Southern woods gentle plateau (CAP C around z = +365)
  h += gauss2(x, z, 0, 395, 290, 140) * 11.5;

  // Shallow stream channel running west-east near z = +265
  const streamCenterZ = 265 + Math.sin(x * 0.006) * 22;
  const distStream = Math.abs(z - streamCenterZ);
  if (distStream < 54) {
    const carve = 1 - smoothstep(14, 54, distStream);
    h = h * (1 - carve) + (-1.35) * carve;
  }

  // Flatten Central Village square (CAP B around 0, 0)
  const dVillage = Math.hypot(x, z);
  if (dVillage < 155) {
    const flat = 1 - smoothstep(80, 155, dVillage);
    h = h * (1 - flat) + 5.8 * flat;
  }

  // Flatten West & East repair bases
  for (const base of REPAIR_BASES) {
    const db = Math.hypot(x - base.x, z - base.z);
    if (db < 130) {
      const flat = 1 - smoothstep(55, 130, db);
      h = h * (1 - flat) + 6.0 * flat;
    }
  }

  return h;
}

/**
 * Drivable height including raised stone bridges over the south stream.
 */
export function getTankTerrainHeight(x, z) {
  let h = getTankGroundOnlyHeight(x, z);
  for (const br of BRIDGES) {
    const dx = Math.abs(x - br.x);
    const dz = Math.abs(z - br.z);
    if (dx <= br.w * 0.5 && dz <= br.l * 0.5) {
      // Smooth ramp at bridge ends
      const endFade = Math.max(0, Math.min(1, (br.l * 0.5 - dz) / 10));
      const rampH = h + (br.deckY - h) * smoothstep(0, 1, endFade);
      h = Math.max(h, Math.min(br.deckY, rampH + (br.deckY - h) * 0.25));
      if (dz <= br.l * 0.5 - 10) h = Math.max(h, br.deckY);
    }
  }
  return h;
}

export function getTankTerrainNormal(x, z) {
  const eps = 1.6;
  const hL = getTankTerrainHeight(x - eps, z);
  const hR = getTankTerrainHeight(x + eps, z);
  const hD = getTankTerrainHeight(x, z - eps);
  const hU = getTankTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const inv = 1 / Math.hypot(nx, ny, nz);
  return { x: nx * inv, y: ny * inv, z: nz * inv };
}

export function rayIntersectsAabb(p0, p1, box) {
  const minX = box.x - box.w * 0.5;
  const maxX = box.x + box.w * 0.5;
  const baseY = getTankGroundOnlyHeight(box.x, box.z) - 1.5;
  const minY = baseY;
  const maxY = getTankGroundOnlyHeight(box.x, box.z) + box.h;
  const minZ = box.z - box.d * 0.5;
  const maxZ = box.z + box.d * 0.5;

  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let tMin = 0;
  let tMax = 1;

  const slab = (o, d, bMin, bMax) => {
    if (Math.abs(d) < 1e-6) {
      if (o < bMin || o > bMax) return false;
      return true;
    }
    let t1 = (bMin - o) / d;
    let t2 = (bMax - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };

  if (!slab(p0.x, dx, minX, maxX)) return null;
  if (!slab(p0.y, dy, minY, maxY)) return null;
  if (!slab(p0.z, dz, minZ, maxZ)) return null;
  return tMin;
}

export function rayIntersectsSphere(p0, p1, center, radius) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const fz = p0.z - center.z;
  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-6) return Math.hypot(fx, fy, fz) <= radius;
  const t = Math.max(0, Math.min(1, -(fx * dx + fy * dy + fz * dz) / a));
  const cx = p0.x + dx * t - center.x;
  const cy = p0.y + dy * t - center.y;
  const cz = p0.z + dz * t - center.z;
  return cx * cx + cy * cy + cz * cz <= radius * radius;
}

export function raycastTankCover(p0, p1) {
  let bestT = Infinity;
  let hitKind = null;
  for (const b of BUILDINGS) {
    const t = rayIntersectsAabb(p0, p1, b);
    if (t != null && t < bestT) {
      bestT = t;
      hitKind = 'building';
    }
  }
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
  const steps = Math.max(6, Math.min(48, Math.ceil(dist / 14)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (t >= bestT) break;
    const px = p0.x + (p1.x - p0.x) * t;
    const py = p0.y + (p1.y - p0.y) * t;
    const pz = p0.z + (p1.z - p0.z) * t;
    if (py < getTankGroundOnlyHeight(px, pz) + 0.15) {
      return { t, kind: 'terrain' };
    }
  }
  if (hitKind) return { t: bestT, kind: hitKind };
  return null;
}

export function hasTankLineOfSight(p0, p1, smokeClouds = []) {
  if (raycastTankCover(p0, p1) != null) return false;
  for (const s of smokeClouds) {
    if (s.life > 0 && rayIntersectsSphere(p0, p1, s, s.radius)) {
      return false;
    }
  }
  return true;
}

export function resolveTankBuildingCollision(pos, radius = 2.6) {
  for (const b of BUILDINGS) {
    const minX = b.x - b.w * 0.5;
    const maxX = b.x + b.w * 0.5;
    const minZ = b.z - b.d * 0.5;
    const maxZ = b.z + b.d * 0.5;
    const cx = Math.max(minX, Math.min(maxX, pos.x));
    const cz = Math.max(minZ, Math.min(maxZ, pos.z));
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < radius * radius) {
      if (dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = radius - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      } else {
        // Inside AABB fallback: push out along nearest edge
        const pL = pos.x - minX;
        const pR = maxX - pos.x;
        const pD = pos.z - minZ;
        const pU = maxZ - pos.z;
        const m = Math.min(pL, pR, pD, pU);
        if (m === pL) pos.x = minX - radius;
        else if (m === pR) pos.x = maxX + radius;
        else if (m === pD) pos.z = minZ - radius;
        else pos.z = maxZ + radius;
      }
    }
  }
}

// Shared 1.4 km x 1.4 km WW2 tank battlefield (Node & browser safe)
// Coordinate convention: Three.js right-handed (+X east, +Y up, -Z north)

export const TANK_MAP_HALF = 520;
export const TANK_BOUNDARY = 495;
export const TANK_WATER_LEVEL = 0.0;

export function clampToTankBoundary(pos, boundary = TANK_BOUNDARY) {
  const d = Math.hypot(pos.x, pos.z);
  if (d > boundary && d > 1e-6) {
    const s = boundary / d;
    pos.x *= s;
    pos.z *= s;
    return true;
  }
  return false;
}

export const CAP_ZONES = [
  { id: 'A', name: '北丘陵（A）', x: 0, z: -260, radius: 44 },
  { id: 'B', name: '廃墟村（B）', x: 0, z: 0, radius: 42 },
  { id: 'C', name: '南の森（C）', x: 0, z: 365, radius: 44 },
];

export const REPAIR_BASES = [
  { id: 'blue_base', team: 'blue', name: 'BLUE 帰還基地', x: -445, z: 0, radius: 48 },
  { id: 'red_base', team: 'red', name: 'RED 帰還基地', x: 445, z: 0, radius: 48 },
];

export const BRIDGES = [
  { id: 'bridge_west', x: -145, z: 265, w: 18, l: 74, deckY: 4.4, axis: 'ns' },
  { id: 'bridge_east', x: 145, z: 265, w: 18, l: 74, deckY: 4.4, axis: 'ns' },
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

  // Expanded dense Polish town blocks & side streets (v29..v42)
  { id: 'v29', kind: 'house', x: -64, z: -138, w: 18, d: 14, h: 8.2, color: 0x944d3e, roofColor: 0x8c3b29 },
  { id: 'v30', kind: 'house', x: 64, z: -138, w: 18, d: 14, h: 8.4, color: 0xb19f83, roofColor: 0x753224 },
  { id: 'v31', kind: 'house', x: -68, z: 142, w: 18, d: 14, h: 7.9, color: 0x8e4839, roofColor: 0x464c52 },
  { id: 'v32', kind: 'house', x: 68, z: 142, w: 18, d: 14, h: 8.0, color: 0x964f3f, roofColor: 0x8c3b29 },
  { id: 'v33', kind: 'house', x: -112, z: -154, w: 16, d: 13, h: 7.6, color: 0xa9977c, roofColor: 0x753224 },
  { id: 'v34', kind: 'house', x: 112, z: -154, w: 16, d: 13, h: 7.8, color: 0x934c3d, roofColor: 0x464c52 },
  { id: 'v35', kind: 'ruin', x: -122, z: 156, w: 16, d: 12, h: 5.8, color: 0x8a5244 },
  { id: 'v36', kind: 'ruin', x: 122, z: 156, w: 16, d: 12, h: 6.0, color: 0x857a6c },
  { id: 'v37', kind: 'house', x: -154, z: 36, w: 15, d: 16, h: 7.4, color: 0x964f3f, roofColor: 0x8c3b29 },
  { id: 'v38', kind: 'house', x: 154, z: -36, w: 15, d: 16, h: 7.6, color: 0xb2a084, roofColor: 0x753224 },
  { id: 'v39', kind: 'ruin', x: -156, z: -48, w: 14, d: 14, h: 5.6, color: 0x885042 },
  { id: 'v40', kind: 'ruin', x: 156, z: 96, w: 16, d: 13, h: 5.9, color: 0x8a7f70 },
  { id: 'v41', kind: 'house', x: 156, z: 14, w: 14, d: 16, h: 7.8, color: 0x914b3c, roofColor: 0x464c52 },
  { id: 'v42', kind: 'house', x: -154, z: 108, w: 16, d: 13, h: 7.5, color: 0xa69478, roofColor: 0x8c3b29 },

  // East & West hamlet extensions (f15..f20)
  { id: 'f15', kind: 'house', x: -272, z: -88, w: 18, d: 14, h: 7.6, color: 0x944d3e, roofColor: 0x8c3b29 },
  { id: 'f16', kind: 'house', x: 272, z: -88, w: 18, d: 14, h: 7.6, color: 0xb3a084, roofColor: 0x753224 },
  { id: 'f17', kind: 'ruin', x: -278, z: 96, w: 16, d: 13, h: 5.8, color: 0x875042 },
  { id: 'f18', kind: 'ruin', x: 278, z: 96, w: 16, d: 13, h: 5.8, color: 0x84796a },
  { id: 'f19', kind: 'house', x: -210, z: -206, w: 18, d: 13, h: 7.4, color: 0x8e4839, roofColor: 0x464c52 },
  { id: 'f20', kind: 'house', x: 210, z: -206, w: 18, d: 13, h: 7.4, color: 0xa8967a, roofColor: 0x8c3b29 },

  // South bridgehead cottages (f21..f24)
  { id: 'f21', kind: 'house', x: -78, z: 205, w: 16, d: 12, h: 7.0, color: 0x934c3d, roofColor: 0x753224 },
  { id: 'f22', kind: 'house', x: 78, z: 205, w: 16, d: 12, h: 7.0, color: 0xb09e83, roofColor: 0x8c3b29 },
  { id: 'f23', kind: 'ruin', x: -218, z: 222, w: 16, d: 12, h: 5.6, color: 0x895042 },
  { id: 'f24', kind: 'ruin', x: 218, z: 222, w: 16, d: 12, h: 5.6, color: 0x867c6e },

  // Destructible courtyard / street stone walls (w9..w14)
  { id: 'w9', kind: 'wall', x: -78, z: -28, w: 3.4, d: 14, h: 2.2, color: 0x6f685c },
  { id: 'w10', kind: 'wall', x: 78, z: 28, w: 3.4, d: 14, h: 2.2, color: 0x6f685c },
  { id: 'w11', kind: 'wall', x: -12, z: -88, w: 14, d: 3.2, h: 2.1, color: 0x736a5c },
  { id: 'w12', kind: 'wall', x: 12, z: 88, w: 14, d: 3.2, h: 2.1, color: 0x736a5c },
  { id: 'w13', kind: 'wall', x: -124, z: 86, w: 14, d: 3.4, h: 2.2, color: 0x6c6558 },
  { id: 'w14', kind: 'wall', x: 124, z: -86, w: 14, d: 3.4, h: 2.2, color: 0x6c6558 },

  // Extra ram- & blast-destructible street barricades (bc23..bc28)
  { id: 'bc23', kind: 'barricade', x: -24, z: -132, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc24', kind: 'barricade', x: 24, z: 132, w: 14, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc25', kind: 'barricade', x: -206, z: 32, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc26', kind: 'barricade', x: 206, z: -32, w: 4.5, d: 15, h: 2.2, color: 0x9c8b6d },
  { id: 'bc27', kind: 'barricade', x: -248, z: 185, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
  { id: 'bc28', kind: 'barricade', x: 248, z: 185, w: 15, d: 4.5, h: 2.2, color: 0x9c8b6d },
];

export function getBuildingDestructionProfile(b) {
  const kind = b?.kind || ((b?.h || 0) >= 5.5 ? 'house' : 'wall');
  switch (kind) {
    case 'house':
      return { destructible: true, ramDestructible: false, maxHp: 220, passableWhenDestroyed: false, rubbleHeight: 1.35, hasHalfStage: true };
    case 'ruin':
      return { destructible: true, ramDestructible: false, maxHp: 170, passableWhenDestroyed: false, rubbleHeight: 1.25, hasHalfStage: true };
    case 'church':
    case 'tower':
      return { destructible: true, ramDestructible: false, maxHp: 380, passableWhenDestroyed: false, rubbleHeight: 1.65, hasHalfStage: true };
    case 'wall':
      return { destructible: true, ramDestructible: true, maxHp: 110, passableWhenDestroyed: true, rubbleHeight: 0, hasHalfStage: true };
    case 'barricade':
      return { destructible: true, ramDestructible: true, maxHp: 90, passableWhenDestroyed: true, rubbleHeight: 0, hasHalfStage: false };
    case 'hedge':
      return { destructible: true, ramDestructible: true, maxHp: 80, passableWhenDestroyed: true, rubbleHeight: 0, hasHalfStage: false };
    case 'fallen_tree':
      return { destructible: true, ramDestructible: true, maxHp: 70, passableWhenDestroyed: true, rubbleHeight: 0, hasHalfStage: false };
    default:
      return { destructible: false, ramDestructible: false, maxHp: Infinity, passableWhenDestroyed: false, rubbleHeight: b?.h || 3, hasHalfStage: false };
  }
}

export function getBuildingStateLevel(buildingStates, id) {
  if (!buildingStates || !id) return 0;
  if (typeof buildingStates.get === 'function') {
    const v = buildingStates.get(id);
    if (v == null) return 0;
    return typeof v === 'number' ? v : (v.state || 0);
  }
  const v = buildingStates[id];
  if (v == null) return 0;
  return typeof v === 'number' ? v : (v.state || 0);
}

export function isBuildingPassable(b, state = 0) {
  return state >= 2 && getBuildingDestructionProfile(b).passableWhenDestroyed;
}

export function getBuildingEffectiveHeight(b, state = 0) {
  if (!b) return 0;
  if (state <= 0) return b.h;
  if (state === 1) return b.h * (b.kind === 'church' || b.kind === 'tower' ? 0.62 : 0.68);
  return getBuildingDestructionProfile(b).rubbleHeight;
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function addPerimeterTrees(out, rng, buildings, { bases = [], river = null, bridges = [], skipZones = [] } = {}) {
  const rings = [
    { r: 468, count: 56 },
    { r: 500, count: 64 },
  ];
  const tryPush = (x, z) => {
    if (Math.hypot(x, z) > 514) return;
    if (bases.some((b) => Math.hypot(x - b.x, z - b.z) < 62)) return;
    if (Math.abs(Math.abs(x) - 368) < 38 && Math.abs(z) < 52) return;
    if (river && river.axis === 'ns') {
      const rx = getRiverCenter(river, z);
      if (Math.abs(x - rx) < river.halfWidth + 14) return;
    }
    if (bridges.some((br) => Math.abs(z - br.z) < br.l * 0.5 + 16 && Math.abs(x - br.x) < br.w * 0.5 + 36)) return;
    if (skipZones.some((fn) => fn(x, z))) return;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 8 && Math.abs(z - b.z) < b.d * 0.5 + 8) return;
    }
    out.push({
      x: Math.round(x * 10) / 10,
      z: Math.round(z * 10) / 10,
      s: Number((0.92 + rng() * 0.65).toFixed(2)),
      kind: rng() < 0.35 ? 'deciduous' : 'pine',
    });
  };
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const ang = (i / ring.count) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      const rad = ring.r + (rng() - 0.5) * 16;
      tryPush(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
  }
}

function buildTrees() {
  const rng = seededRand(19440606);
  const out = [];
  const tryAdd = (x, z, scale) => {
    if (Math.hypot(x, z) > 506) return;
    // Keep clear of village center, repair bases, team spawns, bridges, and test lanes
    if (Math.hypot(x, z) < 92) return;
    if (Math.hypot(x + 445, z) < 66 || Math.hypot(x - 445, z) < 66) return;
    if (Math.abs(Math.abs(x) - 368) < 36 && Math.abs(z) < 52) return;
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
  for (let i = 0; i < 145; i++) {
    const x = (rng() - 0.5) * 960;
    const z = 310 + rng() * 195;
    if (Math.hypot(x, z - 365) < 38) continue;
    tryAdd(x, z, 0.85 + rng() * 0.65);
  }
  // North ridge flank & eastern/western pine-birch woods
  for (let i = 0; i < 145; i++) {
    const x = (rng() - 0.5) * 980;
    const z = -500 + rng() * 730;
    if (Math.hypot(x, z + 260) < 58) continue;
    if (Math.abs(x) < 150 && z > -145 && z < 145) continue;
    tryAdd(x, z, 0.8 + rng() * 0.58);
  }
  // Scattered Polish village-edge & roadside groves
  for (let i = 0; i < 60; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = 115 + rng() * 145;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    tryAdd(x, z, 0.82 + rng() * 0.5);
  }
  addPerimeterTrees(out, rng, BUILDINGS, {
    bases: REPAIR_BASES,
    bridges: BRIDGES,
    skipZones: [(x, z) => Math.abs(z) < 16],
  });
  return out;
}

function populateBattlefieldProps(out, rng, {
  prefix = 'prop',
  targetCount = 44,
  caps = [],
  bases = [],
  river = null,
  bridges = [],
  skipZones = [],
  weights = { wall: 0.24, barricade: 0.24, ruin: 0.14, wreck: 0.14, fallen_tree: 0.24 },
  spreadX = 430,
  spreadZ = 430,
} = {}) {
  let added = 0;
  let seq = 1;
  const w1 = weights.wall || 0;
  const w2 = w1 + (weights.barricade || 0);
  const w3 = w2 + (weights.ruin || 0);
  const w4 = w3 + (weights.wreck || 0);

  for (let attempt = 0; attempt < targetCount * 16 && added < targetCount; attempt++) {
    const r = rng();
    const kind = r < w1 ? 'wall' : r < w2 ? 'barricade' : r < w3 ? 'ruin' : r < w4 ? 'wreck' : 'fallen_tree';
    const horiz = rng() < 0.5;
    let w, d, h, color;
    if (kind === 'wall') {
      w = horiz ? 12 + Math.floor(rng() * 5) : 3.2;
      d = horiz ? 3.2 : 12 + Math.floor(rng() * 5);
      h = 2.1;
      color = 0x70695d;
    } else if (kind === 'barricade') {
      w = horiz ? 13 : 4.2;
      d = horiz ? 4.2 : 13;
      h = 2.2;
      color = 0x9c8b6d;
    } else if (kind === 'ruin') {
      w = 13 + Math.floor(rng() * 4);
      d = 10 + Math.floor(rng() * 3);
      h = Number((4.8 + rng() * 2.0).toFixed(1));
      color = rng() < 0.5 ? 0x8a5244 : 0x857a6c;
    } else if (kind === 'wreck') {
      w = horiz ? 6.2 : 4.0;
      d = horiz ? 4.0 : 6.2;
      h = 2.2;
      color = 0x3f332b;
    } else {
      // Ram- & blast-destructible fallen tree trunk
      w = horiz ? 11 + Math.floor(rng() * 4) : 2.6;
      d = horiz ? 2.6 : 11 + Math.floor(rng() * 4);
      h = 1.65;
      color = 0x5c422c;
    }

    const maxR = Math.min(474, Math.max(spreadX, spreadZ));
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * maxR;
    const x = Math.round(Math.cos(ang) * rad);
    const z = Math.round(Math.sin(ang) * rad);
    if (Math.hypot(x, z) + Math.hypot(w, d) * 0.5 > 475) continue;
    if (caps.some((cz) => Math.hypot(x - cz.x, z - cz.z) < 34 + Math.max(w, d) * 0.45)) continue;
    if (bases.some((rb) => Math.hypot(x - rb.x, z - rb.z) < 68 + Math.max(w, d) * 0.4)) continue;
    if (Math.abs(Math.abs(x) - 368) < 36 + w * 0.5 && Math.abs(z) < 54 + d * 0.5) continue;
    if (river && river.axis === 'ns') {
      const rx = getRiverCenter(river, z);
      if (Math.abs(x - rx) < river.halfWidth + 16 + w * 0.5) continue;
    } else if (river && river.axis === 'ew') {
      const rz = getRiverCenter(river, x);
      if (Math.abs(z - rz) < river.halfWidth + 14 + d * 0.5) continue;
    }
    if (bridges.some((br) => Math.abs(x - br.x) < br.w * 0.5 + 24 + w * 0.5 && Math.abs(z - br.z) < br.l * 0.5 + 24 + d * 0.5)) continue;
    if (skipZones.some((fn) => fn(x, z, w, d))) continue;

    let overlaps = false;
    const minGap = kind === 'ruin' ? 10 : 7;
    for (const o of out) {
      if (Math.abs(x - o.x) < (w + o.w) * 0.5 + minGap && Math.abs(z - o.z) < (d + o.d) * 0.5 + minGap) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    out.push({ id: `${prefix}_${seq++}`, kind, x, z, w, d, h, color });
    added++;
  }
}

const EASTERN_RIVER = { axis: 'ew', center: 265, amp: 22, freq: 0.006, halfWidth: 20, passable: true };

// Enrich Eastern Front with dense alley walls, barricades, ruins, wrecks & fallen trees
// while strictly preserving existing test firing lane (x=-180, z=-120..0) and AI v7 corridor (x=-165..-75, z=-4)
populateBattlefieldProps(BUILDINGS, seededRand(19440610), {
  prefix: 'ef_p',
  targetCount: 44,
  caps: CAP_ZONES,
  bases: REPAIR_BASES,
  river: EASTERN_RIVER,
  bridges: BRIDGES,
  skipZones: [
    (x, z, w, d) => x >= -202 - w * 0.5 && x <= -158 + w * 0.5 && z >= -138 - d * 0.5 && z <= 18 + d * 0.5,
    (x, z, w, d) => x >= -172 - w * 0.5 && x <= -68 + w * 0.5 && z >= -28 - d * 0.5 && z <= 22 + d * 0.5,
    (x, z, w, d) => Math.abs(z) < 11 + d * 0.5,
  ],
  weights: { wall: 0.24, barricade: 0.22, ruin: 0.14, wreck: 0.14, fallen_tree: 0.26 },
  spreadX: 435,
  spreadZ: 435,
});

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
export function getRiverCenter(river, coord) {
  if (!river) return 0;
  return river.center + Math.sin(coord * river.freq) * river.amp;
}

function easternGroundHeight(x, z) {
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
  const streamCenterZ = getRiverCenter(EASTERN_RIVER, x);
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

  // Gentle perimeter rim hills framing the circular horizon outside r = 455m
  const dRim = Math.hypot(x, z);
  if (dRim > 455) {
    h += smoothstep(455, 620, dRim) * (13.0 + Math.sin(x * 0.012 + z * 0.008) * 4.5);
  }

  // Flatten West & East repair bases
  for (const base of REPAIR_BASES) {
    const db = Math.hypot(x - base.x, z - base.z);
    if (db < 110) {
      const flat = 1 - smoothstep(48, 110, db);
      h = h * (1 - flat) + 6.0 * flat;
    }
  }

  return h;
}

// =====================================================
// 2. CAPITAL SIEGE（「首都攻防」— Dense Urban Warfare)
// =====================================================
const CAPITAL_CAP_ZONES = [
  { id: 'A', name: '北広場（A）', x: 0, z: -210, radius: 42 },
  { id: 'B', name: '大聖堂広場（B）', x: 0, z: 0, radius: 44 },
  { id: 'C', name: '南駅広場（C）', x: 0, z: 210, radius: 42 },
];
const CAPITAL_REPAIR_BASES = [
  { id: 'blue_base', team: 'blue', name: 'BLUE 帰還基地', x: -445, z: 0, radius: 48 },
  { id: 'red_base', team: 'red', name: 'RED 帰還基地', x: 445, z: 0, radius: 48 },
];

function capitalGroundHeight(x, z) {
  let h = 5.6;
  // Flat paved urban core, gentle outer rubble berms / skyline ridges
  const dCore = Math.hypot(x, z);
  if (dCore > 450) {
    const t = smoothstep(450, 620, dCore);
    h += t * (10.5 + Math.sin(x * 0.01) * Math.cos(z * 0.01) * 3.8);
  }
  for (const base of CAPITAL_REPAIR_BASES) {
    const db = Math.hypot(x - base.x, z - base.z);
    if (db < 95) {
      const flat = 1 - smoothstep(48, 95, db);
      h = h * (1 - flat) + 5.6 * flat;
    }
  }
  return h;
}

function buildCapitalBuildings() {
  const rng = seededRand(19450425);
  const out = [];
  let seq = 1;
  const brickCols = [0x934c3d, 0x8d4739, 0x9c5545, 0x7d4b3f];
  const stoneCols = [0xb3a186, 0xa4967d, 0x988e7c, 0x8c8273];
  const roofCols = [0x8c3b29, 0x753224, 0x464c52, 0x3f4348];

  const isReserved = (x, z, w, d) => {
    if (Math.hypot(x, z) + Math.hypot(w, d) * 0.5 > 474) return true;
    const pad = 4;
    for (const cz of CAPITAL_CAP_ZONES) {
      if (Math.hypot(x - cz.x, z - cz.z) < 34 + Math.max(w, d) * 0.45) return true;
    }
    for (const rb of CAPITAL_REPAIR_BASES) {
      if (Math.hypot(x - rb.x, z - rb.z) < 68 + Math.max(w, d) * 0.4) return true;
    }
    // Keep 2x5 team spawn zones clear
    if (Math.abs(Math.abs(x) - 368) < 34 + w * 0.5 && Math.abs(z) < 52 + d * 0.5) return true;
    // Keep wide 26m east-west boulevards & cross avenues clear for 10v10 maneuver
    const ewClear = [0, -180, 180].some((bz) => Math.abs(z - bz) < 13 + d * 0.5);
    const nsClear = [0, -160, 160, -310, 310].some((ax) => Math.abs(x - ax) < 13 + w * 0.5);
    if (ewClear || nsClear) return true;
    // Avoid overlapping existing placed boxes
    for (const o of out) {
      if (Math.abs(x - o.x) < (w + o.w) * 0.5 + pad && Math.abs(z - o.z) < (d + o.d) * 0.5 + pad) return true;
    }
    return false;
  };

  // Landmark twin cathedrals framing the central square
  out.push({ id: 'cap_ch1', kind: 'church', x: -58, z: -56, w: 13, d: 13, h: 22.5, color: 0x9b5342, roofColor: 0x464c52 });
  out.push({ id: 'cap_ch2', kind: 'church', x: 58, z: 56, w: 13, d: 13, h: 21.0, color: 0xa4957e, roofColor: 0x464c52 });

  // City blocks across the urban grid
  const xBlocks = [-420, -365, -268, -220, -118, -74, -38, 38, 74, 118, 220, 268, 365, 420];
  const zBlocks = [-320, -272, -228, -138, -96, -54, 54, 96, 138, 228, 272, 320];
  for (const bx of xBlocks) {
    for (const bz of zBlocks) {
      const w = 18 + Math.floor(rng() * 10);
      const d = 14 + Math.floor(rng() * 8);
      const x = bx + (rng() - 0.5) * 8;
      const z = bz + (rng() - 0.5) * 8;
      if (isReserved(x, z, w, d)) continue;
      const roll = rng();
      if (roll < 0.72) {
        const useBrick = rng() < 0.58;
        const color = useBrick ? brickCols[Math.floor(rng() * brickCols.length)] : stoneCols[Math.floor(rng() * stoneCols.length)];
        out.push({
          id: `cp_${seq++}`,
          kind: 'house',
          x: Math.round(x),
          z: Math.round(z),
          w,
          d,
          h: Number((8.5 + rng() * 6.5).toFixed(1)),
          color,
          roofColor: roofCols[Math.floor(rng() * roofCols.length)],
        });
      } else {
        out.push({
          id: `cp_${seq++}`,
          kind: 'ruin',
          x: Math.round(x),
          z: Math.round(z),
          w,
          d,
          h: Number((6.2 + rng() * 3.8).toFixed(1)),
          color: rng() < 0.5 ? 0x8b5244 : 0x857c6f,
        });
      }
    }
  }

  // Outer circular encirclement ring of urban blocks for rich 360° skyline
  for (let i = 0; i < 48; i++) {
    const ang = (i / 48) * Math.PI * 2 + (rng() - 0.5) * 0.06;
    const rad = 388 + rng() * 58;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const w = 20 + Math.floor(rng() * 10);
    const d = 15 + Math.floor(rng() * 7);
    if (isReserved(x, z, w, d)) continue;
    out.push({
      id: `cp_${seq++}`,
      kind: rng() < 0.7 ? 'house' : 'ruin',
      x: Math.round(x),
      z: Math.round(z),
      w,
      d,
      h: Number((8.0 + rng() * 5.5).toFixed(1)),
      color: brickCols[Math.floor(rng() * brickCols.length)],
      roofColor: roofCols[Math.floor(rng() * roofCols.length)],
    });
  }

  // Ram- & blast-destructible street barricades along main avenues (never blocking spawn or center)
  const barCoords = [
    [-92, 0, 4.5, 14], [92, 0, 4.5, 14],
    [-212, 0, 4.5, 14], [212, 0, 4.5, 14],
    [0, -96, 14, 4.5], [0, 96, 14, 4.5],
    [-160, -92, 14, 4.5], [160, 92, 14, 4.5],
    [-160, 180, 4.5, 14], [160, -180, 4.5, 14],
    [-255, -180, 4.5, 14], [255, 180, 4.5, 14],
    [-88, -180, 4.5, 14], [88, 180, 4.5, 14],
    [-24, -180, 4.5, 14], [24, 180, 4.5, 14],
  ];
  for (const [x, z, w, d] of barCoords) {
    out.push({ id: `cpb_${seq++}`, kind: 'barricade', x, z, w, d, h: 2.2, color: 0x9c8b6d });
  }

  // Courtyard stone walls, concrete pillboxes & burned wrecks
  const extras = [
    { kind: 'wall', x: -34, z: -26, w: 14, d: 3.4, h: 2.2, color: 0x70695d },
    { kind: 'wall', x: 34, z: 26, w: 14, d: 3.4, h: 2.2, color: 0x70695d },
    { kind: 'wall', x: -120, z: -180 + 18, w: 14, d: 3.2, h: 2.1, color: 0x6f685c },
    { kind: 'wall', x: 120, z: 180 - 18, w: 14, d: 3.2, h: 2.1, color: 0x6f685c },
    { kind: 'wall', x: -240, z: -24, w: 14, d: 3.2, h: 2.1, color: 0x6f685c },
    { kind: 'wall', x: 240, z: 24, w: 14, d: 3.2, h: 2.1, color: 0x6f685c },
    { kind: 'bunker', x: -135, z: -24, w: 12, d: 10, h: 3.1, color: 0x767b7e },
    { kind: 'bunker', x: 135, z: 24, w: 12, d: 10, h: 3.1, color: 0x767b7e },
    { kind: 'bunker', x: -24, z: -138, w: 12, d: 10, h: 3.1, color: 0x767b7e },
    { kind: 'bunker', x: 24, z: 138, w: 12, d: 10, h: 3.1, color: 0x767b7e },
    { kind: 'wreck', x: -190, z: 16, w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b },
    { kind: 'wreck', x: 190, z: -16, w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b },
    { kind: 'wreck', x: -28, z: 28, w: 4.0, d: 6.0, h: 2.2, color: 0x3a2f28 },
    { kind: 'wreck', x: 28, z: -28, w: 4.0, d: 6.0, h: 2.2, color: 0x3a2f28 },
  ];
  for (const e of extras) out.push({ id: `cpx_${seq++}`, ...e });

  return out;
}

function buildCapitalTrees(buildings) {
  const rng = seededRand(19450502);
  const out = [];
  for (let i = 0; i < 180; i++) {
    const x = (rng() - 0.5) * 980;
    const z = (rng() - 0.5) * 940;
    if (Math.hypot(x, z) > 504) continue;
    if (Math.hypot(x, z) < 55) continue;
    if (Math.hypot(x + 445, z) < 68 || Math.hypot(x - 445, z) < 68) continue;
    if (Math.abs(Math.abs(x) - 368) < 40 && Math.abs(z) < 58) continue;
    if ([0, -180, 180].some((bz) => Math.abs(z - bz) < 16)) continue;
    if ([0, -160, 160, -310, 310].some((ax) => Math.abs(x - ax) < 16)) continue;
    let blocked = false;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 8 && Math.abs(z - b.z) < b.d * 0.5 + 8) { blocked = true; break; }
    }
    if (blocked) continue;
    out.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, s: Number((0.8 + rng() * 0.45).toFixed(2)), kind: 'deciduous' });
    if (out.length >= 64) break;
  }
  addPerimeterTrees(out, rng, buildings, {
    bases: CAPITAL_REPAIR_BASES,
    skipZones: [
      (x, z) => [0, -180, 180].some((bz) => Math.abs(z - bz) < 16),
      (x, z) => [0, -160, 160, -310, 310].some((ax) => Math.abs(x - ax) < 16),
    ],
  });
  return out;
}

// =====================================================
// 3. WESTERN FRONT（「西部戦線」— Uncrossable River & 3 Bridges)
// =====================================================
const WESTERN_RIVER = { axis: 'ns', center: 0, amp: 26, freq: 0.0045, halfWidth: 32, passable: false };
const WESTERN_BRIDGES = [
  { id: 'wf_bridge_n', x: Math.round(getRiverCenter(WESTERN_RIVER, -230)), z: -230, w: 96, l: 24, deckY: 5.6, axis: 'ew' },
  { id: 'wf_bridge_c', x: Math.round(getRiverCenter(WESTERN_RIVER, 0)), z: 0, w: 96, l: 28, deckY: 5.8, axis: 'ew' },
  { id: 'wf_bridge_s', x: Math.round(getRiverCenter(WESTERN_RIVER, 230)), z: 230, w: 96, l: 24, deckY: 5.6, axis: 'ew' },
];
const WESTERN_CAP_ZONES = [
  { id: 'A', name: '北橋頭堡（A）', x: WESTERN_BRIDGES[0].x, z: -230, radius: 44 },
  { id: 'B', name: '中央大橋（B）', x: WESTERN_BRIDGES[1].x, z: 0, radius: 46 },
  { id: 'C', name: '南橋頭堡（C）', x: WESTERN_BRIDGES[2].x, z: 230, radius: 44 },
];
const WESTERN_REPAIR_BASES = [
  { id: 'blue_base', team: 'blue', name: 'BLUE 帰還基地', x: -445, z: 0, radius: 48 },
  { id: 'red_base', team: 'red', name: 'RED 帰還基地', x: 445, z: 0, radius: 48 },
];

function westernGroundHeight(x, z) {
  let h = 5.6;
  h += Math.sin(x * 0.006) * Math.cos(z * 0.0055) * 3.2;
  // Gentle hillside flanks on both riverbanks
  h += gauss2(x, z, -270, -140, 175, 160) * 11.5;
  h += gauss2(x, z, 270, 140, 175, 160) * 11.5;
  h += gauss2(x, z, -260, 290, 165, 130) * 9.0;
  h += gauss2(x, z, 260, -290, 165, 130) * 9.0;

  // Flatten bridgehead approaches along all 3 bridges
  for (const br of WESTERN_BRIDGES) {
    const dApproach = Math.hypot((x - br.x) * 0.65, z - br.z);
    if (dApproach < 110) {
      const f = 1 - smoothstep(48, 110, dApproach);
      h = h * (1 - f) + br.deckY * f;
    }
  }
  // Gentle outer bank rim hills framing the circular battlefield horizon
  const dRim = Math.hypot(x, z);
  if (dRim > 455) {
    h += smoothstep(455, 620, dRim) * (12.0 + Math.cos(z * 0.011) * 4.0);
  }
  // Flatten repair bases
  for (const base of WESTERN_REPAIR_BASES) {
    const db = Math.hypot(x - base.x, z - base.z);
    if (db < 110) {
      const flat = 1 - smoothstep(48, 110, db);
      h = h * (1 - flat) + 5.8 * flat;
    }
  }
  // Carve deep uncrossable North-South river channel
  const rx = getRiverCenter(WESTERN_RIVER, z);
  const distRiver = Math.abs(x - rx);
  if (distRiver < WESTERN_RIVER.halfWidth + 24) {
    const carve = 1 - smoothstep(WESTERN_RIVER.halfWidth - 6, WESTERN_RIVER.halfWidth + 24, distRiver);
    h = h * (1 - carve) + (-3.8) * carve;
  }
  return h;
}

function buildWesternBuildings() {
  const rng = seededRand(19440917);
  const out = [];
  let seq = 1;
  const nearRiverOrBridge = (x, z, w, d) => {
    const rx = getRiverCenter(WESTERN_RIVER, z);
    if (Math.abs(x - rx) < WESTERN_RIVER.halfWidth + 24 + w * 0.5) return true;
    for (const br of WESTERN_BRIDGES) {
      if (Math.abs(z - br.z) < br.l * 0.5 + 14 + d * 0.5 && Math.abs(x - br.x) < br.w * 0.5 + 48 + w * 0.5) return true;
    }
    return false;
  };

  // Symmetric bridgehead villages, bunkers & barricades on both West & East banks
  for (const br of WESTERN_BRIDGES) {
    for (const side of [-1, 1]) {
      const bankX = br.x + side * 88;
      // Twin concrete pillboxes overlooking each bridge mouth
      out.push({ id: `wf_bk_${seq++}`, kind: 'bunker', x: Math.round(br.x + side * 74), z: br.z - 34, w: 12, d: 10, h: 3.2, color: 0x767b7e });
      out.push({ id: `wf_bk_${seq++}`, kind: 'bunker', x: Math.round(br.x + side * 74), z: br.z + 34, w: 12, d: 10, h: 3.2, color: 0x767b7e });
      // Houses & ruins clustered behind bridge approaches
      out.push({ id: `wf_h_${seq++}`, kind: 'house', x: Math.round(bankX + side * 26), z: br.z - 46, w: 18, d: 14, h: 8.2, color: side < 0 ? 0x934c3d : 0xa8967a, roofColor: 0x8c3b29 });
      out.push({ id: `wf_h_${seq++}`, kind: 'house', x: Math.round(bankX + side * 26), z: br.z + 46, w: 18, d: 14, h: 8.0, color: side < 0 ? 0xb19f83 : 0x8f493b, roofColor: 0x464c52 });
      out.push({ id: `wf_r_${seq++}`, kind: 'ruin', x: Math.round(bankX + side * 66), z: br.z - 32, w: 16, d: 13, h: 5.8, color: 0x875042 });
      out.push({ id: `wf_r_${seq++}`, kind: 'ruin', x: Math.round(bankX + side * 66), z: br.z + 32, w: 16, d: 13, h: 5.8, color: 0x857a6c });
      // Destructible roadside barricades & walls flanking the approaches
      out.push({ id: `wf_bc_${seq++}`, kind: 'barricade', x: Math.round(br.x + side * 112), z: br.z - 16, w: 4.5, d: 14, h: 2.2, color: 0x9c8b6d });
      out.push({ id: `wf_bc_${seq++}`, kind: 'barricade', x: Math.round(br.x + side * 112), z: br.z + 16, w: 4.5, d: 14, h: 2.2, color: 0x9c8b6d });
      out.push({ id: `wf_w_${seq++}`, kind: 'wall', x: Math.round(br.x + side * 155), z: br.z - 42, w: 14, d: 3.4, h: 2.2, color: 0x70695d });
      out.push({ id: `wf_w_${seq++}`, kind: 'wall', x: Math.round(br.x + side * 155), z: br.z + 42, w: 14, d: 3.4, h: 2.2, color: 0x70695d });
      // Wreck near each bridge
      out.push({ id: `wf_wr_${seq++}`, kind: 'wreck', x: Math.round(br.x + side * 96), z: br.z + (side > 0 ? 18 : -18), w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b });
    }
  }

  // Landmark church towers on each bank
  out.push({ id: 'wf_ch_w', kind: 'church', x: -215, z: -120, w: 12, d: 12, h: 20.0, color: 0x9b5342, roofColor: 0x464c52 });
  out.push({ id: 'wf_ch_e', kind: 'church', x: 215, z: 120, w: 12, d: 12, h: 20.0, color: 0xa4957e, roofColor: 0x464c52 });

  // Scattered riverside hamlets, hedgerows & boulders
  let addedExtra = 0;
  for (let i = 0; i < 56 && addedExtra < 36; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (160 + rng() * 260);
    const z = (rng() - 0.5) * 760;
    const kind = rng() < 0.36 ? 'house' : rng() < 0.58 ? 'hedge' : rng() < 0.8 ? 'rock' : 'ruin';
    const w = kind === 'hedge' ? (rng() < 0.5 ? 30 : 5.5) : (kind === 'rock' ? 12 : 17);
    const d = kind === 'hedge' ? (w > 10 ? 5.5 : 30) : (kind === 'rock' ? 10 : 13);
    if (Math.hypot(x, z) + Math.hypot(w, d) * 0.5 > 472) continue;
    if (nearRiverOrBridge(x, z, w, d)) continue;
    if (Math.hypot(Math.abs(x) - 445, z) < 68) continue;
    if (Math.abs(Math.abs(x) - 368) < 38 && Math.abs(z) < 56) continue;
    let overlaps = false;
    for (const o of out) {
      if (Math.abs(x - o.x) < (w + o.w) * 0.5 + 8 && Math.abs(z - o.z) < (d + o.d) * 0.5 + 8) { overlaps = true; break; }
    }
    if (overlaps) continue;
    out.push({
      id: `wf_e_${seq++}`,
      kind,
      x: Math.round(x),
      z: Math.round(z),
      w,
      d,
      h: kind === 'house' ? 7.6 : kind === 'ruin' ? 5.8 : kind === 'rock' ? 4.2 : 2.5,
      color: kind === 'hedge' ? 0x325427 : kind === 'rock' ? 0x6b7073 : (side < 0 ? 0x944d3e : 0xb09e83),
      roofColor: 0x753224,
    });
    addedExtra++;
  }
  return out;
}

function buildWesternTrees(buildings) {
  const rng = seededRand(19440919);
  const out = [];
  for (let i = 0; i < 480; i++) {
    const x = (rng() - 0.5) * 1000;
    const z = (rng() - 0.5) * 1000;
    if (Math.hypot(x, z) > 504) continue;
    const rx = getRiverCenter(WESTERN_RIVER, z);
    if (Math.abs(x - rx) < WESTERN_RIVER.halfWidth + 14) continue;
    if (Math.hypot(x + 445, z) < 68 || Math.hypot(x - 445, z) < 68) continue;
    if (Math.abs(Math.abs(x) - 368) < 40 && Math.abs(z) < 58) continue;
    if (WESTERN_BRIDGES.some((br) => Math.abs(z - br.z) < 22 && Math.abs(x - br.x) < 110)) continue;
    let blocked = false;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 7 && Math.abs(z - b.z) < b.d * 0.5 + 7) { blocked = true; break; }
    }
    if (blocked) continue;
    out.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, s: Number((0.85 + rng() * 0.6).toFixed(2)), kind: rng() < 0.4 ? 'deciduous' : 'pine' });
    if (out.length >= 215) break;
  }
  addPerimeterTrees(out, rng, buildings, {
    bases: WESTERN_REPAIR_BASES,
    river: WESTERN_RIVER,
    bridges: WESTERN_BRIDGES,
  });
  return out;
}

// =====================================================
// 4. OPEN PLAINS（「戦場平野」— Rolling Meadows & Dense Forests)
// =====================================================
const PLAINS_CAP_ZONES = [
  { id: 'A', name: '北稜線（A）', x: 0, z: -245, radius: 46 },
  { id: 'B', name: '中央十字路（B）', x: 0, z: 0, radius: 46 },
  { id: 'C', name: '南森林（C）', x: 0, z: 255, radius: 46 },
];
const PLAINS_REPAIR_BASES = [
  { id: 'blue_base', team: 'blue', name: 'BLUE 帰還基地', x: -445, z: 0, radius: 48 },
  { id: 'red_base', team: 'red', name: 'RED 帰還基地', x: 445, z: 0, radius: 48 },
];

function plainsGroundHeight(x, z) {
  let h = 5.4;
  h += Math.sin(x * 0.0052) * Math.cos(z * 0.0048) * 5.2;
  h += Math.sin((x - z) * 0.009) * 1.8;
  // Smooth hull-down ridges around A and distant backstops
  h += gauss2(x, z, 0, -245, 220, 125) * 15.0;
  h += gauss2(x, z, -260, 260, 210, 140) * 11.5;
  h += gauss2(x, z, 260, 260, 210, 140) * 11.5;
  h += gauss2(x, z, -420, -480, 240, 170) * 20.0;
  h += gauss2(x, z, 420, -480, 240, 170) * 20.0;
  const dRim = Math.hypot(x, z);
  if (dRim > 455) {
    h += smoothstep(455, 620, dRim) * (12.0 + Math.sin(x * 0.01) * 3.8);
  }
  for (const base of PLAINS_REPAIR_BASES) {
    const db = Math.hypot(x - base.x, z - base.z);
    if (db < 110) {
      const flat = 1 - smoothstep(48, 110, db);
      h = h * (1 - flat) + 5.6 * flat;
    }
  }
  return h;
}

function buildPlainsBuildings() {
  const rng = seededRand(19430712);
  const out = [
    // Small crossroads hamlet & windmill-like church landmark
    { id: 'op_h1', kind: 'house', x: -56, z: -48, w: 18, d: 13, h: 7.4, color: 0x944d3e, roofColor: 0x8c3b29 },
    { id: 'op_h2', kind: 'house', x: 56, z: 48, w: 18, d: 13, h: 7.4, color: 0xb19f83, roofColor: 0x753224 },
    { id: 'op_r1', kind: 'ruin', x: 54, z: -52, w: 16, d: 12, h: 5.5, color: 0x887f70 },
    { id: 'op_r2', kind: 'ruin', x: -54, z: 52, w: 16, d: 12, h: 5.5, color: 0x8a5244 },
    { id: 'op_bk1', kind: 'bunker', x: -165, z: -210, w: 13, d: 10, h: 3.1, color: 0x767b7e },
    { id: 'op_bk2', kind: 'bunker', x: 165, z: -210, w: 13, d: 10, h: 3.1, color: 0x767b7e },
    { id: 'op_bk3', kind: 'bunker', x: -185, z: 185, w: 13, d: 10, h: 3.1, color: 0x767b7e },
    { id: 'op_bk4', kind: 'bunker', x: 185, z: 185, w: 13, d: 10, h: 3.1, color: 0x767b7e },
    { id: 'op_wr1', kind: 'wreck', x: -140, z: 16, w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b },
    { id: 'op_wr2', kind: 'wreck', x: 140, z: -16, w: 4.2, d: 6.4, h: 2.2, color: 0x3f332b },
    { id: 'op_wr3', kind: 'wreck', x: 24, z: -165, w: 4.2, d: 6.4, h: 2.2, color: 0x3a2f28 },
    { id: 'op_wr4', kind: 'wreck', x: -24, z: 165, w: 4.2, d: 6.4, h: 2.2, color: 0x3a2f28 },
  ];
  let seq = 1;
  // Scattered hedgerows, rocks, small farms & stone walls for rolling plains cover
  for (let i = 0; i < 72 && out.length < 52; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 445;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (PLAINS_CAP_ZONES.some((cz) => Math.hypot(x - cz.x, z - cz.z) < 42)) continue;
    if (PLAINS_REPAIR_BASES.some((rb) => Math.hypot(x - rb.x, z - rb.z) < 70)) continue;
    if (Math.abs(Math.abs(x) - 368) < 40 && Math.abs(z) < 58) continue;
    const kind = rng() < 0.34 ? 'hedge' : rng() < 0.62 ? 'rock' : rng() < 0.8 ? 'house' : 'wall';
    const w = kind === 'hedge' ? (rng() < 0.5 ? 34 : 5.8) : kind === 'wall' ? 14 : kind === 'rock' ? 13 : 17;
    const d = kind === 'hedge' ? (w > 10 ? 5.8 : 34) : kind === 'wall' ? 3.4 : kind === 'rock' ? 10 : 13;
    if (Math.hypot(x, z) + Math.hypot(w, d) * 0.5 > 472) continue;
    let overlaps = false;
    for (const o of out) {
      if (Math.abs(x - o.x) < (w + o.w) * 0.5 + 14 && Math.abs(z - o.z) < (d + o.d) * 0.5 + 14) { overlaps = true; break; }
    }
    if (overlaps) continue;
    out.push({
      id: `op_e_${seq++}`,
      kind,
      x: Math.round(x),
      z: Math.round(z),
      w,
      d,
      h: kind === 'house' ? 7.2 : kind === 'rock' ? 4.4 : kind === 'hedge' ? 2.6 : 2.1,
      color: kind === 'hedge' ? 0x325427 : kind === 'rock' ? 0x6c7072 : 0x944d3e,
      roofColor: 0x8c3b29,
    });
  }
  return out;
}

function buildPlainsTrees(buildings) {
  const rng = seededRand(19430715);
  const out = [];
  // Dense forest copses & groves distributed across the plains (~460 instanced trees)
  const groves = [
    [-210, -140, 95, 58], [210, -140, 95, 58],
    [-220, 210, 110, 68], [220, 210, 110, 68],
    [0, 355, 130, 72], [0, -395, 140, 60],
    [-340, 180, 90, 42], [340, -180, 90, 42],
  ];
  const tryPush = (x, z, s) => {
    if (Math.hypot(x, z) > 506) return;
    if (PLAINS_CAP_ZONES.some((cz) => Math.hypot(x - cz.x, z - cz.z) < 36)) return;
    if (PLAINS_REPAIR_BASES.some((rb) => Math.hypot(x - rb.x, z - rb.z) < 70)) return;
    if (Math.abs(Math.abs(x) - 368) < 40 && Math.abs(z) < 58) return;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w * 0.5 + 8 && Math.abs(z - b.z) < b.d * 0.5 + 8) return;
    }
    out.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, s: Number(s.toFixed(2)), kind: rng() < 0.38 ? 'deciduous' : 'pine' });
  };
  for (const [gx, gz, rad, cnt] of groves) {
    for (let i = 0; i < cnt * 2 && out.length < 430; i++) {
      const ang = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * rad;
      tryPush(gx + Math.cos(ang) * r, gz + Math.sin(ang) * r, 0.85 + rng() * 0.7);
      if (i >= cnt && out.length >= 430) break;
    }
  }
  for (let i = 0; i < 220 && out.length < 450; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 495;
    tryPush(Math.cos(ang) * rad, Math.sin(ang) * rad, 0.82 + rng() * 0.65);
  }
  addPerimeterTrees(out, rng, buildings, {
    bases: PLAINS_REPAIR_BASES,
    skipZones: [(x, z) => Math.abs(z) < 16],
  });
  return out;
}

const CAPITAL_BUILDINGS = buildCapitalBuildings();
populateBattlefieldProps(CAPITAL_BUILDINGS, seededRand(19450508), {
  prefix: 'cp_p',
  targetCount: 52,
  caps: CAPITAL_CAP_ZONES,
  bases: CAPITAL_REPAIR_BASES,
  skipZones: [
    (x, z, w, d) => [0, -180, 180].some((bz) => Math.abs(z - bz) < 10 + d * 0.5) && Math.abs(x) < 120,
    (x, z, w, d) => [0, -160, 160, -310, 310].some((ax) => Math.abs(x - ax) < 10 + w * 0.5) && Math.abs(z) < 90,
  ],
  weights: { wall: 0.26, barricade: 0.26, ruin: 0.16, wreck: 0.16, fallen_tree: 0.16 },
  spreadX: 440,
  spreadZ: 440,
});
const CAPITAL_TREES = buildCapitalTrees(CAPITAL_BUILDINGS);

const WESTERN_BUILDINGS = buildWesternBuildings();
populateBattlefieldProps(WESTERN_BUILDINGS, seededRand(19440923), {
  prefix: 'wf_p',
  targetCount: 46,
  caps: WESTERN_CAP_ZONES,
  bases: WESTERN_REPAIR_BASES,
  river: WESTERN_RIVER,
  bridges: WESTERN_BRIDGES,
  skipZones: [
    (x, z, w, d) => WESTERN_BRIDGES.some((br) => Math.abs(z - br.z) < 13 + d * 0.5 && Math.abs(x - br.x) < 95),
  ],
  weights: { wall: 0.20, barricade: 0.24, ruin: 0.16, wreck: 0.16, fallen_tree: 0.24 },
  spreadX: 435,
  spreadZ: 435,
});
const WESTERN_TREES = buildWesternTrees(WESTERN_BUILDINGS);

const PLAINS_BUILDINGS = buildPlainsBuildings();
populateBattlefieldProps(PLAINS_BUILDINGS, seededRand(19430720), {
  prefix: 'op_p',
  targetCount: 44,
  caps: PLAINS_CAP_ZONES,
  bases: PLAINS_REPAIR_BASES,
  skipZones: [
    (x, z, w, d) => Math.abs(z) < 11 + d * 0.5,
  ],
  weights: { wall: 0.20, barricade: 0.18, ruin: 0.14, wreck: 0.18, fallen_tree: 0.30 },
  spreadX: 435,
  spreadZ: 435,
});
const PLAINS_TREES = buildPlainsTrees(PLAINS_BUILDINGS);

export const TANK_MAPS = Object.freeze({
  eastern_front: {
    id: 'eastern_front',
    name: '東部戦線',
    shortName: 'EASTERN',
    description: 'ポーランド村落（157棟）・北丘陵・南の森と浅瀬＆石橋2本',
    capZones: CAP_ZONES,
    repairBases: REPAIR_BASES,
    bridges: BRIDGES,
    buildings: BUILDINGS,
    trees: TREES,
    river: EASTERN_RIVER,
    groundHeight: easternGroundHeight,
    theme: 'eastern',
  },
  capital_siege: {
    id: 'capital_siege',
    name: '首都攻防',
    shortName: 'CAPITAL',
    description: '濃密な市街戦・大通り＆破壊可能な裏路地・大聖堂広場',
    capZones: CAPITAL_CAP_ZONES,
    repairBases: CAPITAL_REPAIR_BASES,
    bridges: [],
    buildings: CAPITAL_BUILDINGS,
    trees: CAPITAL_TREES,
    river: null,
    groundHeight: capitalGroundHeight,
    theme: 'capital',
  },
  western_front: {
    id: 'western_front',
    name: '西部戦線',
    shortName: 'WESTERN',
    description: '中央に渡河不可の大河＋石橋3本・橋頭堡攻防戦',
    capZones: WESTERN_CAP_ZONES,
    repairBases: WESTERN_REPAIR_BASES,
    bridges: WESTERN_BRIDGES,
    buildings: WESTERN_BUILDINGS,
    trees: WESTERN_TREES,
    river: WESTERN_RIVER,
    groundHeight: westernGroundHeight,
    theme: 'western',
  },
  open_plains: {
    id: 'open_plains',
    name: '戦場平野',
    shortName: 'PLAINS',
    description: '緩やかな丘陵と450本超の森・長距離砲戦＆ハルダウン',
    capZones: PLAINS_CAP_ZONES,
    repairBases: PLAINS_REPAIR_BASES,
    bridges: [],
    buildings: PLAINS_BUILDINGS,
    trees: PLAINS_TREES,
    river: null,
    groundHeight: plainsGroundHeight,
    theme: 'plains',
  },
});

export const TANK_MAP_LIST = Object.values(TANK_MAPS);

export function normalizeTankMapId(id) {
  return TANK_MAPS[id] ? id : 'eastern_front';
}

export function getTankMap(mapOrId = 'eastern_front') {
  if (mapOrId && typeof mapOrId === 'object' && Array.isArray(mapOrId.buildings)) {
    return mapOrId;
  }
  return TANK_MAPS[normalizeTankMapId(mapOrId)];
}

export function getTankGroundOnlyHeight(x, z, mapOrId = 'eastern_front') {
  return getTankMap(mapOrId).groundHeight(x, z);
}

/**
 * Drivable height including raised stone bridges (supports both N-S and E-W bridges).
 */
export function getTankTerrainHeight(x, z, mapOrId = 'eastern_front') {
  const map = getTankMap(mapOrId);
  let h = map.groundHeight(x, z);
  for (const br of map.bridges) {
    const dx = Math.abs(x - br.x);
    const dz = Math.abs(z - br.z);
    if (dx <= br.w * 0.5 && dz <= br.l * 0.5) {
      const isEw = br.axis === 'ew';
      const distFromEnd = isEw ? (br.w * 0.5 - dx) : (br.l * 0.5 - dz);
      const endFade = Math.max(0, Math.min(1, distFromEnd / 10));
      const rampH = h + (br.deckY - h) * smoothstep(0, 1, endFade);
      h = Math.max(h, Math.min(br.deckY, rampH + (br.deckY - h) * 0.25));
      if (distFromEnd >= 10) h = Math.max(h, br.deckY);
    }
  }
  return h;
}

export function isOnBridgeDeck(x, z, mapOrId = 'eastern_front', pad = 0) {
  const map = getTankMap(mapOrId);
  for (const br of map.bridges) {
    if (Math.abs(x - br.x) <= br.w * 0.5 + pad && Math.abs(z - br.z) <= br.l * 0.5 + pad) {
      return br;
    }
  }
  return null;
}

export function resolveTankRiverCollision(pos, radius = 2.6, mapOrId = 'eastern_front') {
  const map = getTankMap(mapOrId);
  const river = map.river;
  if (!river || river.passable) return false;
  if (river.axis === 'ns') {
    const br = isOnBridgeDeck(pos.x, pos.z, map, 2);
    if (br && Math.abs(pos.x - br.x) <= br.w * 0.5 - 3) {
      // Keep tanks safely between bridge side parapets
      const halfL = Math.max(2, br.l * 0.5 - radius);
      pos.z = Math.max(br.z - halfL, Math.min(br.z + halfL, pos.z));
      return false;
    }
    const rcX = getRiverCenter(river, pos.z);
    const minOff = river.halfWidth + radius;
    const dx = pos.x - rcX;
    if (Math.abs(dx) < minOff) {
      const sign = dx >= 0 ? 1 : -1;
      pos.x = rcX + sign * minOff;
      return true;
    }
  }
  return false;
}

export function getTankTerrainNormal(x, z, mapOrId = 'eastern_front') {
  const eps = 1.6;
  const hL = getTankTerrainHeight(x - eps, z, mapOrId);
  const hR = getTankTerrainHeight(x + eps, z, mapOrId);
  const hD = getTankTerrainHeight(x, z - eps, mapOrId);
  const hU = getTankTerrainHeight(x, z + eps, mapOrId);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const inv = 1 / Math.hypot(nx, ny, nz);
  return { x: nx * inv, y: ny * inv, z: nz * inv };
}

export function rayIntersectsAabb(p0, p1, box, heightOverride = null, mapOrId = 'eastern_front') {
  const minX = box.x - box.w * 0.5;
  const maxX = box.x + box.w * 0.5;
  const gY = getTankGroundOnlyHeight(box.x, box.z, mapOrId);
  const baseY = gY - 1.5;
  const effH = heightOverride != null ? heightOverride : box.h;
  const minY = baseY;
  const maxY = gY + effH;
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

export function raycastTankCover(p0, p1, buildingStates = null, mapOrId = 'eastern_front') {
  const map = getTankMap(mapOrId);
  let bestT = Infinity;
  let hitKind = null;
  let bestBuilding = null;
  for (const b of map.buildings) {
    const st = getBuildingStateLevel(buildingStates, b.id);
    if (isBuildingPassable(b, st)) continue;
    const effH = getBuildingEffectiveHeight(b, st);
    const t = rayIntersectsAabb(p0, p1, b, effH, map);
    if (t != null && t < bestT) {
      bestT = t;
      hitKind = 'building';
      bestBuilding = b;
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
    if (py < getTankGroundOnlyHeight(px, pz, map) + 0.15) {
      return { t, kind: 'terrain' };
    }
  }
  if (hitKind) return { t: bestT, kind: hitKind, building: bestBuilding };
  return null;
}

export function hasTankLineOfSight(p0, p1, smokeClouds = [], buildingStates = null, mapOrId = 'eastern_front') {
  if (raycastTankCover(p0, p1, buildingStates, mapOrId) != null) return false;
  for (const s of smokeClouds) {
    if (s.life > 0 && rayIntersectsSphere(p0, p1, s, s.radius)) {
      return false;
    }
  }
  return true;
}

export function resolveTankBuildingCollision(pos, radius = 2.6, buildingStates = null, onTouch = null, mapOrId = 'eastern_front') {
  const map = getTankMap(mapOrId);
  for (const b of map.buildings) {
    const st = getBuildingStateLevel(buildingStates, b.id);
    if (isBuildingPassable(b, st)) continue;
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
      if (typeof onTouch === 'function' && onTouch(b, st) === true) {
        continue;
      }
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

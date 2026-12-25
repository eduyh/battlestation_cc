// Shared game mode definitions (pure module, safe for Node & browser)

export const GAME_MODES = {
  dogfight: {
    id: 'dogfight',
    name: 'ドッグファイト（チーム戦）',
    shortName: 'DOGFIGHT',
    allowWeapons: true,
    pvpDamage: true,
    isTeamMode: true,
    defaultTimeSec: 0,
  },
  deathmatch: {
    id: 'deathmatch',
    name: 'デスマッチ（全員敵）',
    shortName: 'DEATHMATCH',
    allowWeapons: true,
    pvpDamage: true,
    isTeamMode: false,
    defaultTimeSec: 300,
  },
  balloon: {
    id: 'balloon',
    name: '風船割り',
    shortName: 'BALLOON',
    allowWeapons: true,
    pvpDamage: false,
    isTeamMode: false,
    defaultTimeSec: 180,
  },
  balloon_low: {
    id: 'balloon_low',
    name: '風船割り（低空）',
    shortName: 'LOW BALLOON',
    allowWeapons: true,
    pvpDamage: false,
    isTeamMode: false,
    defaultTimeSec: 180,
  },
  king_hunt: {
    id: 'king_hunt',
    name: 'エースハント（ポイント制デスマッチ）',
    shortName: 'ACE HUNT',
    allowWeapons: true,
    pvpDamage: true,
    isTeamMode: false,
    defaultTimeSec: 300,
  },
  landing_challenge: {
    id: 'landing_challenge',
    name: '離着陸チャレンジ（ソロ）',
    shortName: 'LANDING',
    allowWeapons: false,
    pvpDamage: false,
    isTeamMode: false,
    defaultTimeSec: 300,
  },
  boss_b29: {
    id: 'boss_b29',
    name: 'B-29 迎撃戦（Co-opボス）',
    shortName: 'B-29 RAID',
    allowWeapons: true,
    pvpDamage: false,
    isTeamMode: false,
    defaultTimeSec: 300,
  },
};

export const GAME_MODE_LIST = Object.values(GAME_MODES);
export const VALID_GAME_MODES = new Set(Object.keys(GAME_MODES));

export function normalizeGameMode(id) {
  if (id === 'balloon_course') return 'balloon';
  if (VALID_GAME_MODES.has(id)) return id;
  return 'dogfight';
}

export function getGameModeSpec(id) {
  return GAME_MODES[normalizeGameMode(id)];
}

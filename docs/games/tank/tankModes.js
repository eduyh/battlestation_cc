// Shared game modes and rule presets for BATTLE STATION : TANK
import { normalizeTankMapId } from './tankTerrain.js';

export const TANK_GAME_MODES = {
  team_battle: {
    id: 'team_battle',
    name: 'チーム戦',
    shortName: 'TEAM BATTLE',
    isTeamMode: true,
    hasCapZones: false,
    description: 'BLUE / RED チーム対戦。目標撃破数到達またはタイムアップで決着。',
  },
  conquest: {
    id: 'conquest',
    name: '拠点占領（A・B・C）',
    shortName: 'CONQUEST',
    isTeamMode: true,
    hasCapZones: true,
    description: '拠点 A・B・C の占領数でスコアを加算し、目標点到達で勝利。',
  },
  deathmatch: {
    id: 'deathmatch',
    name: 'デスマッチ（全員敵）',
    shortName: 'DEATHMATCH',
    isTeamMode: false,
    hasCapZones: false,
    description: '自分以外は全員敵（最大20両）。撃破数で個人順位を決定。',
  },
};

export const TANK_MODE_LIST = Object.values(TANK_GAME_MODES);

export function normalizeTankMode(mode) {
  return TANK_GAME_MODES[mode] ? mode : 'conquest';
}

export function getTankModeSpec(mode) {
  return TANK_GAME_MODES[normalizeTankMode(mode)];
}

export const TANK_RULE_PRESETS = Object.freeze({
  mobile: Object.freeze({
    showPenMarker: true,
    allowExternalView: true,
    alwaysSpotEnemies: true,
    enableModuleDamage: false,
    enableCommanderInjury: false,
    matchTimeSec: 480,
    killLimit: 12,
    conquestTarget: 400,
    gameMode: 'conquest',
    mapId: 'eastern_front',
  }),
  casual: Object.freeze({
    showPenMarker: true,
    allowExternalView: true,
    alwaysSpotEnemies: true,
    enableModuleDamage: true,
    enableCommanderInjury: false,
    matchTimeSec: 480,
    killLimit: 12,
    conquestTarget: 400,
    gameMode: 'conquest',
    mapId: 'eastern_front',
  }),
  standard: Object.freeze({
    showPenMarker: true,
    allowExternalView: false,
    alwaysSpotEnemies: false,
    enableModuleDamage: true,
    enableCommanderInjury: true,
    matchTimeSec: 600,
    killLimit: 12,
    conquestTarget: 500,
    gameMode: 'conquest',
    mapId: 'eastern_front',
  }),
  sim: Object.freeze({
    showPenMarker: false,
    allowExternalView: false,
    alwaysSpotEnemies: false,
    enableModuleDamage: true,
    enableCommanderInjury: true,
    matchTimeSec: 600,
    killLimit: 12,
    conquestTarget: 500,
    gameMode: 'conquest',
    mapId: 'eastern_front',
  }),
});

export function normalizeTankRules(raw = {}, presetKey = 'casual') {
  const base = TANK_RULE_PRESETS[presetKey] || TANK_RULE_PRESETS.casual;
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsedTime = Number.parseInt(String(src.matchTimeSec ?? base.matchTimeSec), 10);
  const parsedKills = Number.parseInt(String(src.killLimit ?? base.killLimit), 10);
  const parsedCap = Number.parseInt(String(src.conquestTarget ?? base.conquestTarget), 10);
  return {
    showPenMarker: typeof src.showPenMarker === 'boolean' ? src.showPenMarker : base.showPenMarker,
    allowExternalView: typeof src.allowExternalView === 'boolean' ? src.allowExternalView : base.allowExternalView,
    alwaysSpotEnemies: typeof src.alwaysSpotEnemies === 'boolean' ? src.alwaysSpotEnemies : base.alwaysSpotEnemies,
    enableModuleDamage: typeof src.enableModuleDamage === 'boolean' ? src.enableModuleDamage : base.enableModuleDamage,
    enableCommanderInjury: typeof src.enableCommanderInjury === 'boolean' ? src.enableCommanderInjury : base.enableCommanderInjury,
    matchTimeSec: Number.isInteger(parsedTime) && parsedTime >= 0 && parsedTime <= 3600 ? parsedTime : base.matchTimeSec,
    killLimit: Number.isInteger(parsedKills) && parsedKills >= 0 && parsedKills <= 99 ? parsedKills : base.killLimit,
    conquestTarget: Number.isInteger(parsedCap) && parsedCap >= 50 && parsedCap <= 2000 ? parsedCap : base.conquestTarget,
    gameMode: normalizeTankMode(src.gameMode || base.gameMode),
    mapId: normalizeTankMapId(src.mapId || base.mapId),
  };
}

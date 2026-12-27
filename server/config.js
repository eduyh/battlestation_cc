import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AIRCRAFT_TYPES } from '../shared/aircraftTypes.js';
import { VALID_GAME_MODES } from '../shared/gameModes.js';
import { TANK_GAME_MODES } from '../games/tank/tankModes.js';
import { normalizeTankMapId } from '../games/tank/tankTerrain.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const DEFAULT_CONFIG_PATH = path.join(ROOT_DIR, '.local', 'config.json');
const LEGACY_CONFIG_PATH = path.join(ROOT_DIR, 'config.json');

const VALID_START_MODES = new Set(['air', 'runway', 'runway_grid']);
const VALID_PRESETS = new Set(['test', 'solo', 'solo2v2', '1v1', '2v2', '3v3']);
const VALID_DOWNED_MODES = new Set(['parachute', 'rtb']);
const VALID_DAMAGE_MODES = new Set(['part', 'uniform', 'smoke']);
const VALID_SPECTATOR_MODES = new Set(['broadcast', 'single', 'split2', 'split4', 'none']);
const VALID_ACTIVE_TITLES = new Set(['wing', 'tank']);
const VALID_TANK_PRESETS = new Set(['1v1', '2v2', '3v3', '4v4', '5v5', '6v6', '8v8', '10v10']);
const VALID_TANK_SPECTATOR_MODES = new Set(['single', 'split2', 'split4', 'none']);
const VALID_AIRCRAFT = new Set(Object.keys(AIRCRAFT_TYPES));

function defaultServerName() {
  const host = (os.hostname() || 'BATTLE-STATION').replace(/\.local$/i, '').trim() || 'BATTLE-STATION';
  return `${host} Hangar`.slice(0, 40);
}

export const DEFAULT_CONFIG = Object.freeze({
  serverName: defaultServerName(),
  port: 3000,
  autoFallbackPort: true,
  startMode: 'air',
  defaultPreset: '1v1',
  defaultAircraft: 'p38',
  pilotName: '',
  lanAdvertise: true,
  autoOpenBrowser: false,
  allowAssist: true,
  allowLeadMarker: true,
  enableStickyAim: true,
  enableGloc: false,
  allowSimpleHud: true,
  allowRadar: true,
  damageMode: 'smoke',
  enablePartDamage: false,
  downedMode: 'parachute',
  enableLargeHitbox: true,
  enableBulletMagnetism: true,
  enableLowHp: true,
  enableInfiniteAmmo: true,
  enableDebugToolbar: false,
  matchTimeSec: 600,
  killLimit: 0,
  gameMode: 'dogfight',
  spectatorMode: 'broadcast',
  activeTitle: 'wing',
  tankGameMode: 'conquest',
  tankMap: 'eastern_front',
  tankPreset: '3v3',
  tankShowPenMarker: true,
  tankAllowExternalView: true,
  tankAlwaysSpotEnemies: true,
  tankEnableModuleDamage: false,
  tankEnableCommanderInjury: false,
  tankMatchTimeSec: 480,
  tankKillLimit: 12,
  tankSpectatorMode: 'single',
});

export function sanitizeConfig(raw = {}, base = DEFAULT_CONFIG) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const b = { ...DEFAULT_CONFIG, ...(base && typeof base === 'object' ? base : {}) };

  const serverName = typeof src.serverName === 'string' && src.serverName.trim().length > 0
    ? src.serverName.trim().slice(0, 40)
    : (typeof b.serverName === 'string' && b.serverName.trim().length > 0 ? b.serverName.trim().slice(0, 40) : defaultServerName());

  const parsedPort = Number.parseInt(String(src.port ?? b.port), 10);
  const port = Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
    ? parsedPort
    : (Number.isInteger(b.port) && b.port >= 1024 && b.port <= 65535 ? b.port : DEFAULT_CONFIG.port);

  const autoFallbackPort = typeof src.autoFallbackPort === 'boolean' ? src.autoFallbackPort : Boolean(b.autoFallbackPort);
  const startMode = VALID_START_MODES.has(src.startMode) ? src.startMode : (VALID_START_MODES.has(b.startMode) ? b.startMode : DEFAULT_CONFIG.startMode);
  const defaultPreset = VALID_PRESETS.has(src.defaultPreset) ? src.defaultPreset : (VALID_PRESETS.has(b.defaultPreset) ? b.defaultPreset : DEFAULT_CONFIG.defaultPreset);
  const defaultAircraft = VALID_AIRCRAFT.has(src.defaultAircraft) ? src.defaultAircraft : (VALID_AIRCRAFT.has(b.defaultAircraft) ? b.defaultAircraft : DEFAULT_CONFIG.defaultAircraft);
  const pilotName = typeof src.pilotName === 'string' ? src.pilotName.trim().slice(0, 16) : String(b.pilotName || '').trim().slice(0, 16);
  const lanAdvertise = typeof src.lanAdvertise === 'boolean' ? src.lanAdvertise : Boolean(b.lanAdvertise);
  const autoOpenBrowser = typeof src.autoOpenBrowser === 'boolean' ? src.autoOpenBrowser : Boolean(b.autoOpenBrowser);
  const allowAssist = typeof src.allowAssist === 'boolean' ? src.allowAssist : Boolean(b.allowAssist);
  const allowLeadMarker = typeof src.allowLeadMarker === 'boolean' ? src.allowLeadMarker : Boolean(b.allowLeadMarker);
  const enableStickyAim = typeof src.enableStickyAim === 'boolean' ? src.enableStickyAim : Boolean(b.enableStickyAim);
  const enableGloc = typeof src.enableGloc === 'boolean' ? src.enableGloc : Boolean(b.enableGloc);
  const allowSimpleHud = typeof src.allowSimpleHud === 'boolean' ? src.allowSimpleHud : Boolean(b.allowSimpleHud);
  const allowRadar = typeof src.allowRadar === 'boolean' ? src.allowRadar : Boolean(b.allowRadar);
  const baseDamageMode = VALID_DAMAGE_MODES.has(b.damageMode)
    ? b.damageMode
    : (b.enablePartDamage === false ? 'smoke' : 'part');
  const damageMode = VALID_DAMAGE_MODES.has(src.damageMode)
    ? src.damageMode
    : (typeof src.enablePartDamage === 'boolean' ? (src.enablePartDamage ? 'part' : 'smoke') : baseDamageMode);
  const enablePartDamage = damageMode === 'part';
  const rawDowned = src.downedMode === 'auto' ? 'rtb' : src.downedMode;
  const baseDowned = b.downedMode === 'auto' ? 'rtb' : b.downedMode;
  const downedMode = VALID_DOWNED_MODES.has(rawDowned) ? rawDowned : (VALID_DOWNED_MODES.has(baseDowned) ? baseDowned : DEFAULT_CONFIG.downedMode);
  const enableLargeHitbox = typeof src.enableLargeHitbox === 'boolean' ? src.enableLargeHitbox : Boolean(b.enableLargeHitbox);
  const enableBulletMagnetism = typeof src.enableBulletMagnetism === 'boolean' ? src.enableBulletMagnetism : Boolean(b.enableBulletMagnetism);
  const enableLowHp = typeof src.enableLowHp === 'boolean' ? src.enableLowHp : Boolean(b.enableLowHp);
  const enableInfiniteAmmo = typeof src.enableInfiniteAmmo === 'boolean' ? src.enableInfiniteAmmo : Boolean(b.enableInfiniteAmmo);
  const enableDebugToolbar = typeof src.enableDebugToolbar === 'boolean' ? src.enableDebugToolbar : Boolean(b.enableDebugToolbar);
  const parsedTime = Number.parseInt(String(src.matchTimeSec ?? b.matchTimeSec), 10);
  const matchTimeSec = Number.isInteger(parsedTime) && parsedTime >= 0 && parsedTime <= 3600
    ? parsedTime
    : (Number.isInteger(b.matchTimeSec) ? Math.max(0, Math.min(3600, b.matchTimeSec)) : 0);
  const parsedKills = Number.parseInt(String(src.killLimit ?? b.killLimit), 10);
  const killLimit = Number.isInteger(parsedKills) && parsedKills >= 0 && parsedKills <= 99
    ? parsedKills
    : (Number.isInteger(b.killLimit) ? Math.max(0, Math.min(99, b.killLimit)) : 0);
  const normalizedSrcMode = src.gameMode === 'balloon_course' ? 'balloon' : src.gameMode;
  const normalizedBaseMode = b.gameMode === 'balloon_course' ? 'balloon' : b.gameMode;
  const gameMode = VALID_GAME_MODES.has(normalizedSrcMode)
    ? normalizedSrcMode
    : (VALID_GAME_MODES.has(normalizedBaseMode) ? normalizedBaseMode : DEFAULT_CONFIG.gameMode);
  const spectatorMode = VALID_SPECTATOR_MODES.has(src.spectatorMode) ? src.spectatorMode : (VALID_SPECTATOR_MODES.has(b.spectatorMode) ? b.spectatorMode : DEFAULT_CONFIG.spectatorMode);
  const activeTitle = VALID_ACTIVE_TITLES.has(src.activeTitle) ? src.activeTitle : (VALID_ACTIVE_TITLES.has(b.activeTitle) ? b.activeTitle : DEFAULT_CONFIG.activeTitle);
  const tankGameMode = TANK_GAME_MODES[src.tankGameMode] ? src.tankGameMode : (TANK_GAME_MODES[b.tankGameMode] ? b.tankGameMode : DEFAULT_CONFIG.tankGameMode);
  const tankMap = normalizeTankMapId(src.tankMap || b.tankMap || DEFAULT_CONFIG.tankMap);
  const tankPreset = VALID_TANK_PRESETS.has(src.tankPreset) ? src.tankPreset : (VALID_TANK_PRESETS.has(b.tankPreset) ? b.tankPreset : DEFAULT_CONFIG.tankPreset);
  const tankShowPenMarker = typeof src.tankShowPenMarker === 'boolean' ? src.tankShowPenMarker : Boolean(b.tankShowPenMarker);
  const tankAllowExternalView = typeof src.tankAllowExternalView === 'boolean' ? src.tankAllowExternalView : Boolean(b.tankAllowExternalView);
  const tankAlwaysSpotEnemies = typeof src.tankAlwaysSpotEnemies === 'boolean' ? src.tankAlwaysSpotEnemies : Boolean(b.tankAlwaysSpotEnemies);
  const tankEnableModuleDamage = typeof src.tankEnableModuleDamage === 'boolean' ? src.tankEnableModuleDamage : Boolean(b.tankEnableModuleDamage);
  const tankEnableCommanderInjury = typeof src.tankEnableCommanderInjury === 'boolean' ? src.tankEnableCommanderInjury : Boolean(b.tankEnableCommanderInjury);
  const parsedTankTime = Number.parseInt(String(src.tankMatchTimeSec ?? b.tankMatchTimeSec), 10);
  const tankMatchTimeSec = Number.isInteger(parsedTankTime) && parsedTankTime >= 0 && parsedTankTime <= 3600 ? parsedTankTime : DEFAULT_CONFIG.tankMatchTimeSec;
  const parsedTankKills = Number.parseInt(String(src.tankKillLimit ?? b.tankKillLimit), 10);
  const tankKillLimit = Number.isInteger(parsedTankKills) && parsedTankKills >= 0 && parsedTankKills <= 99 ? parsedTankKills : DEFAULT_CONFIG.tankKillLimit;
  const tankSpectatorMode = VALID_TANK_SPECTATOR_MODES.has(src.tankSpectatorMode) ? src.tankSpectatorMode : (VALID_TANK_SPECTATOR_MODES.has(b.tankSpectatorMode) ? b.tankSpectatorMode : DEFAULT_CONFIG.tankSpectatorMode);

  return {
    serverName,
    port,
    autoFallbackPort,
    startMode,
    defaultPreset,
    defaultAircraft,
    pilotName,
    lanAdvertise,
    autoOpenBrowser,
    allowAssist,
    allowLeadMarker,
    enableStickyAim,
    enableGloc,
    allowSimpleHud,
    allowRadar,
    damageMode,
    enablePartDamage,
    downedMode,
    enableLargeHitbox,
    enableBulletMagnetism,
    enableLowHp,
    enableInfiniteAmmo,
    enableDebugToolbar,
    matchTimeSec,
    killLimit,
    gameMode,
    spectatorMode,
    activeTitle,
    tankGameMode,
    tankMap,
    tankPreset,
    tankShowPenMarker,
    tankAllowExternalView,
    tankAlwaysSpotEnemies,
    tankEnableModuleDamage,
    tankEnableCommanderInjury,
    tankMatchTimeSec,
    tankKillLimit,
    tankSpectatorMode,
  };
}

export function loadConfig(configPath = DEFAULT_CONFIG_PATH) {
  if (!configPath) return sanitizeConfig({});
  try {
    const text = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(text);
    return sanitizeConfig(parsed, DEFAULT_CONFIG);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      if (configPath === DEFAULT_CONFIG_PATH) {
        try {
          const legacyText = fs.readFileSync(LEGACY_CONFIG_PATH, 'utf8');
          const legacyParsed = JSON.parse(legacyText);
          return sanitizeConfig(legacyParsed, DEFAULT_CONFIG);
        } catch {
          // ignore missing/invalid legacy config
        }
      }
      return sanitizeConfig({});
    }
    console.warn(`[Config] Failed to load ${configPath}, using defaults:`, err?.message || err);
    return sanitizeConfig({});
  }
}

export function saveConfig(partial, configPath = DEFAULT_CONFIG_PATH) {
  const current = loadConfig(configPath);
  const merged = sanitizeConfig(partial, current);
  if (configPath) {
    const dir = path.dirname(configPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
    fs.renameSync(tmpPath, configPath);
  }
  return merged;
}

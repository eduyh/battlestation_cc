import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { DEFAULT_CONFIG_PATH, loadConfig, sanitizeConfig, saveConfig } from './config.js';
import { InputManager } from './input/InputManager.js';
import { DEFAULT_DISCOVERY_PORT, LanDiscovery } from './net/LanDiscovery.js';
import { computeAiInput } from './sim/AiPilot.js';
import { AIRCRAFT_CONFIG as CFG, SIM_DT, SIM_TICK_RATE } from './sim/constants.js';
import { MAX_SLOTS, WorldState } from './sim/WorldState.js';
import { MAP_VERSION } from '../shared/terrainMath.js';
import { computeTankAiInput } from '../games/tank/TankAi.js';
import { MAX_TANK_SLOTS, TANK_SIM_DT, TankWorld } from '../games/tank/TankWorld.js';
import { getTankSpec } from '../games/tank/tankTypes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');
const GAMES_DIR = path.join(ROOT_DIR, 'games');
const SERVER_SIM_DIR = path.join(ROOT_DIR, 'server', 'sim');
const THREE_DIR = path.join(ROOT_DIR, 'node_modules', 'three');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

function getLanUrls(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}/`);
      }
    }
  }
  return urls;
}

function resolveStaticFile(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  let baseDir = PUBLIC_DIR;
  let relPath = cleanPath;

  if (cleanPath === '/' || cleanPath === '') {
    relPath = 'index.html';
  } else if (cleanPath === '/wing' || cleanPath === '/wing/') {
    relPath = 'wing.html';
  } else if (cleanPath === '/tank' || cleanPath === '/tank/') {
    relPath = 'tank.html';
  } else if (cleanPath.startsWith('/games/')) {
    baseDir = GAMES_DIR;
    relPath = cleanPath.slice('/games/'.length);
  } else if (cleanPath.startsWith('/shared/')) {
    baseDir = SHARED_DIR;
    relPath = cleanPath.slice('/shared/'.length);
  } else if (cleanPath.startsWith('/server/sim/')) {
    baseDir = SERVER_SIM_DIR;
    relPath = cleanPath.slice('/server/sim/'.length);
  } else if (cleanPath.startsWith('/vendor/three/')) {
    baseDir = THREE_DIR;
    relPath = cleanPath.slice('/vendor/three/'.length);
  } else {
    relPath = cleanPath.replace(/^\/+/, '');
  }

  const normalized = path.normalize(path.join(baseDir, relPath));
  if (!normalized.startsWith(baseDir + path.sep) && normalized !== baseDir) {
    return null;
  }
  return normalized;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function openBrowserUrl(url) {
  try {
    let child;
    if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
    child.unref?.();
  } catch {
    // ignore browser open failures in headless environments
  }
}

function isLocalRequest(req) {
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export async function createGameServer({
  port = undefined,
  enableSdl = true,
  demoAi = process.env.DEMO === '1',
  startMode = undefined,
  configPath = null,
  autoFallbackPort = false,
  enableDiscovery = undefined,
  discoveryPort = DEFAULT_DISCOVERY_PORT,
  serverName = null,
  lanAdvertise = null,
  initialPreset = null,
  onRestart = null,
} = {}) {
  const serverId = crypto.randomUUID();
  const baseConfig = configPath ? loadConfig(configPath) : sanitizeConfig({});

  const envPort = process.env.PORT !== undefined && process.env.PORT !== ''
    ? Number.parseInt(process.env.PORT, 10)
    : undefined;
  const requestedPort = port !== undefined ? port : (Number.isInteger(envPort) ? envPort : baseConfig.port);
  const effectiveStartMode = startMode
    || (process.env.START_MODE === 'runway' || process.env.START_MODE === 'air'
      ? process.env.START_MODE
      : (configPath ? baseConfig.startMode : 'air'));
  const effectiveServerName = serverName
    || (process.env.SERVER_NAME ? process.env.SERVER_NAME.trim().slice(0, 40) : baseConfig.serverName);
  const effectiveLanAdvertise = lanAdvertise !== null
    ? Boolean(lanAdvertise)
    : (process.env.LAN_ADVERTISE === '0' ? false : process.env.LAN_ADVERTISE === '1' ? true : baseConfig.lanAdvertise);

  let config = sanitizeConfig({
    ...baseConfig,
    serverName: effectiveServerName,
    startMode: effectiveStartMode,
    lanAdvertise: effectiveLanAdvertise,
  }, baseConfig);

  const world = new WorldState({
    startMode: effectiveStartMode,
    rules: {
      allowAssist: config.allowAssist,
      allowLeadMarker: config.allowLeadMarker,
      enableStickyAim: config.enableStickyAim,
      enableGloc: config.enableGloc,
      allowSimpleHud: config.allowSimpleHud,
      allowRadar: config.allowRadar,
      damageMode: config.damageMode,
      enablePartDamage: config.enablePartDamage,
      downedMode: config.downedMode,
      enableLargeHitbox: config.enableLargeHitbox,
      enableBulletMagnetism: config.enableBulletMagnetism,
      enableLowHp: config.enableLowHp,
      enableInfiniteAmmo: config.enableInfiniteAmmo,
      enableDebugToolbar: config.enableDebugToolbar,
      matchTimeSec: config.matchTimeSec,
      killLimit: config.killLimit,
      gameMode: config.gameMode,
    },
  });
  const presetToApply = initialPreset || (configPath ? config.defaultPreset : null);
  if (presetToApply && presetToApply !== '1v1') {
    world.applyPreset(presetToApply, { defaultAircraft: config.defaultAircraft });
  } else if (configPath && config.defaultAircraft && world.aircraft[0]) {
    world.setAircraftType(world.aircraft[0].id, config.defaultAircraft);
  }
  const isSoloPreset = presetToApply === 'test' || presetToApply === 'solo' || presetToApply === 'solo2v2';
  if (demoAi || !isSoloPreset) {
    for (const ac of world.aircraft) {
      ac.controller = 'ai';
      if (!demoAi) ac.name = `AI-${ac.team === 'blue' ? 'BLUE' : 'RED'}-${ac.id}`;
    }
  }

  function tankRulesFromConfig(cfg) {
    return {
      gameMode: cfg.tankGameMode || 'conquest',
      mapId: cfg.tankMap || 'eastern_front',
      showPenMarker: cfg.tankShowPenMarker !== false,
      allowExternalView: cfg.tankAllowExternalView !== false,
      alwaysSpotEnemies: cfg.tankAlwaysSpotEnemies !== false,
      enableModuleDamage: cfg.tankEnableModuleDamage !== false,
      enableCommanderInjury: Boolean(cfg.tankEnableCommanderInjury),
      matchTimeSec: cfg.tankMatchTimeSec ?? 480,
      killLimit: cfg.tankKillLimit ?? 12,
    };
  }
  const DEFAULT_TANK_ROSTER = ['sherman', 't34_85', 'pz4h', 'tiger1', 'churchill', 'chiha_kai', 'stug3g', 'su100', 'kv2', 'pz2l', 'matilda2', 'chito', 'honi3', 'm4a1', 'panther', 'elefant'];
  const TANK_PRESET_COUNTS = { '1v1': 2, '2v2': 4, '3v3': 6, '4v4': 8, '5v5': 10, '6v6': 12, '8v8': 16, '10v10': 20 };
  function buildTankPresetSlots(presetKey) {
    const count = TANK_PRESET_COUNTS[presetKey] || 6;
    return Array.from({ length: count }, (_, idx) => ({
      tankType: DEFAULT_TANK_ROSTER[idx % DEFAULT_TANK_ROSTER.length],
      controller: 'ai',
      aiSkill: 'normal',
    }));
  }
  const tankWorld = new TankWorld({
    rules: tankRulesFromConfig(config),
    customSlots: buildTankPresetSlots(config.tankPreset || '3v3'),
  });
  const tankRemoteInputs = new Map();
  let tankAccumulator = 0;

  const inputManager = new InputManager();
  if (enableSdl) {
    await inputManager.init();
  }

  let actualPort = requestedPort;
  let lanUrls = [];
  let discovery = null;
  const shouldDiscover = enableDiscovery !== undefined ? Boolean(enableDiscovery) : requestedPort !== 0;

  function buildInfoPayload() {
    const scores = { blue: 0, red: 0 };
    for (const ac of world.aircraft) {
      if (ac.team === 'blue') scores.blue += ac.kills;
      else scores.red += ac.kills;
    }
    return {
      serverId,
      serverName: config.serverName,
      activeTitle: config.activeTitle || 'wing',
      port: actualPort,
      lanUrls,
      startMode: world.startMode,
      aircraftCount: world.aircraft.length,
      humanCount: world.aircraft.filter((a) => a.controller === 'human').length,
      onlineClients: clients.size,
      scores,
      rules: { ...world.rules },
      capabilities: { quickMatch: true, partDamage: true, lobbyReady: true, restart: Boolean(onRestart), mapVersion: MAP_VERSION, gameModes: true, kick: true, maxSlots: MAX_SLOTS, titleSwitch: true, tankMulti: true },
      config,
      discoveryAvailable: Boolean(discovery?.available),
    };
  }

  function applyRuntimeConfig(partial, { skipReset = false } = {}) {
    const prevStartMode = config.startMode;
    const prevGameMode = config.gameMode;
    const nextRaw = sanitizeConfig(partial, config);
    config = configPath ? saveConfig(nextRaw, configPath) : nextRaw;
    if (discovery) {
      discovery.setAdvertise(config.lanAdvertise);
    }
    if (partial?.startMode && config.startMode !== prevStartMode) {
      world.setStartMode(config.startMode);
      if (!skipReset) world.resetMatch();
      broadcastJson({ type: 'startMode', startMode: world.startMode });
    }
    world.setRules({
      allowAssist: config.allowAssist,
      allowLeadMarker: config.allowLeadMarker,
      enableStickyAim: config.enableStickyAim,
      enableGloc: config.enableGloc,
      allowSimpleHud: config.allowSimpleHud,
      allowRadar: config.allowRadar,
      damageMode: config.damageMode,
      enablePartDamage: config.enablePartDamage,
      downedMode: config.downedMode,
      enableLargeHitbox: config.enableLargeHitbox,
      enableBulletMagnetism: config.enableBulletMagnetism,
      enableLowHp: config.enableLowHp,
      enableInfiniteAmmo: config.enableInfiniteAmmo,
      enableDebugToolbar: config.enableDebugToolbar,
      matchTimeSec: config.matchTimeSec,
      killLimit: config.killLimit,
      gameMode: config.gameMode,
    });
    if (partial?.gameMode && config.gameMode !== prevGameMode && !skipReset) {
      world.resetMatch();
    }
    const prevTankMode = config.tankGameMode;
    const prevTankMap = config.tankMap;
    tankWorld.setRules(tankRulesFromConfig(config));
    if (((partial?.tankGameMode && config.tankGameMode !== prevTankMode) || (partial?.tankMap && config.tankMap !== prevTankMap)) && !skipReset) {
      tankWorld.resetMatchState(true);
    }
    broadcastJson({ type: 'configUpdated', config, rules: { ...world.rules }, serverName: config.serverName });
    return config;
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (pathname === '/api/info' && req.method === 'GET') {
      sendJson(res, 200, buildInfoPayload());
      return;
    }
    if (pathname === '/api/config' && req.method === 'GET') {
      sendJson(res, 200, config);
      return;
    }
    if (pathname === '/api/config' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const updated = applyRuntimeConfig(body);
        sendJson(res, 200, { ok: true, config: updated });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err?.message || 'Invalid JSON' });
      }
      return;
    }
    if (pathname === '/api/restart' && req.method === 'POST') {
      if (!isLocalRequest(req)) {
        sendJson(res, 403, { ok: false, error: 'localhost only' });
        return;
      }
      if (typeof onRestart !== 'function') {
        sendJson(res, 501, { ok: false, error: 'Restart unavailable' });
        return;
      }
      const targetPort = config.port;
      broadcastJson({ type: 'serverRestarting', targetPort });
      sendJson(res, 200, { ok: true, restarting: true, targetPort });
      const t = setTimeout(() => {
        Promise.resolve(onRestart()).catch((err) => {
          console.error('[Restart failed]', err);
        });
      }, 120);
      t.unref?.();
      return;
    }
    if (pathname === '/api/lan-servers' && req.method === 'GET') {
      const scan = reqUrl.searchParams.get('scan') === '1';
      if (scan && discovery?.available) {
        discovery.probeNow();
        await new Promise((r) => setTimeout(r, 250));
      }
      sendJson(res, 200, {
        available: Boolean(discovery?.available),
        servers: discovery ? discovery.getServers() : [],
      });
      return;
    }

    const filePath = resolveStaticFile(req.url || '/');
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });

  const wss = new WebSocketServer({ server });
  let nextClientId = 1;
  /** @type {Set<{ id: number, ws: import('ws').WebSocket, role: string, slotId: number | null, slotIds: number[], spectatorPanes: number, name: string }>} */
  const clients = new Set();

  function broadcastJson(payload) {
    const str = JSON.stringify(payload);
    for (const c of clients) {
      if (c.ws.readyState === 1) {
        c.ws.send(str);
      }
    }
  }

  function broadcastLobbyJson(payload) {
    const str = JSON.stringify(payload);
    for (const c of clients) {
      if (c.ws.readyState === 1 && (c.role === 'lobby' || c.role === 'launcher')) {
        c.ws.send(str);
      }
    }
  }

  function releaseSlotIfUnoccupied(slotId, excludingClient = null) {
    const ac = world.getAircraft(slotId);
    if (!ac) return;
    for (const c of clients) {
      if (c === excludingClient) continue;
      const holdsSlot =
        c.lobbySlotId === slotId ||
        c.slotId === slotId ||
        (c.role === 'split' && Array.isArray(c.slotIds) && c.slotIds.includes(slotId));
      if (holdsSlot) return;
    }
    ac.lobbyClientId = null;
    ac.ready = false;
    ac.isMobile = false;
    ac.controller = 'ai';
    ac.name = `AI-${ac.team === 'blue' ? 'BLUE' : 'RED'}-${ac.id}`;
    broadcastJson({ type: 'aiState', ai: getAiMap() });
  }

  function kickClientsForSlot(slotId, adminClient, reason = 'トーナメント入れ替え') {
    const ac = world.getAircraft(slotId);
    if (ac) {
      ac.lobbyClientId = null;
      ac.ready = false;
      ac.isMobile = false;
    }
    for (const c of [...clients]) {
      const matched =
        c.lobbySlotId === slotId ||
        c.slotId === slotId ||
        (c.role === 'split' && Array.isArray(c.slotIds) && c.slotIds.includes(slotId));
      if (!matched) continue;
      if (c === adminClient) {
        c.lobbySlotId = null;
        if (c.ws.readyState === 1) {
          c.ws.send(JSON.stringify({ type: 'lobbyLeft' }));
        }
      } else {
        c.lobbySlotId = null;
        c.slotId = null;
        c.slotIds = [];
        if (c.ws.readyState === 1) {
          c.ws.send(JSON.stringify({ type: 'kicked', slotId, reason }));
          c.ws.close(4001, 'kicked');
        }
      }
    }
    releaseSlotIfUnoccupied(slotId);
  }

  function releaseTankSlotIfUnoccupied(slotId, excludingClient = null) {
    const t = tankWorld.getTank(slotId);
    if (!t) return;
    for (const c of clients) {
      if (c === excludingClient) continue;
      if (c.tankLobbySlotId === slotId || c.tankSlotId === slotId) return;
    }
    t.lobbyClientId = null;
    t.ready = false;
    t.isMobile = false;
    t.controller = 'ai';
    t.name = `AI-${getTankSpec(t.tankType).shortName}-${t.id}`;
    tankRemoteInputs.delete(slotId);
  }

  function buildTankLobbyPayload() {
    const bySlot = {};
    let lobbyCount = 0;
    for (const c of clients) {
      if (c.tankRole === 'lobby' && c.tankLobbySlotId) {
        lobbyCount++;
        const t = tankWorld.getTank(c.tankLobbySlotId);
        if (t && !bySlot[c.tankLobbySlotId]) {
          bySlot[c.tankLobbySlotId] = { clientId: c.id, name: t.name, inLobby: true, inGame: false, ready: Boolean(t.ready), isMobile: Boolean(t.isMobile) };
        }
      } else if (c.tankRole === 'player' && c.tankSlotId) {
        const t = tankWorld.getTank(c.tankSlotId);
        bySlot[c.tankSlotId] = { clientId: c.id, name: t?.name || c.name, inLobby: false, inGame: true, ready: Boolean(t?.ready), isMobile: Boolean(t?.isMobile) };
      }
    }
    const humanTanks = tankWorld.tanks.filter((t) => t.controller === 'human');
    return {
      type: 'tankLobbyState',
      activeTitle: config.activeTitle || 'wing',
      matchEnded: Boolean(tankWorld.matchEnded),
      rules: { ...tankWorld.rules },
      teams: { blueKills: tankWorld.teamKills.blue, redKills: tankWorld.teamKills.red, blueScore: Math.round(tankWorld.conquestScore.blue), redScore: Math.round(tankWorld.conquestScore.red) },
      config,
      clients: {
        total: clients.size,
        lobbyCount,
        humanTotal: humanTanks.length,
        readyCount: humanTanks.filter((t) => t.ready).length,
        bySlot,
      },
      tanks: tankWorld.tanks.map((t) => ({
        id: t.id,
        name: t.name,
        team: t.team,
        controller: t.controller,
        tankType: t.tankType,
        aiSkill: t.aiSkill || 'normal',
        ready: Boolean(t.ready),
        isMobile: Boolean(t.isMobile),
        lobbyClientId: t.lobbyClientId ?? null,
      })),
    };
  }

  function broadcastTankLobby() {
    broadcastJson(buildTankLobbyPayload());
  }

  function broadcastTankGame(payload) {
    const str = JSON.stringify(payload);
    for (const c of clients) {
      if (c.ws.readyState === 1 && (c.tankRole === 'player' || c.tankRole === 'spectator')) {
        c.ws.send(str);
      }
    }
  }

  function getAiMap() {
    const map = {};
    for (const ac of world.aircraft) {
      map[ac.id] = ac.controller === 'ai';
    }
    return map;
  }

  function randomPilotCallsign() {
    const code = Math.floor(10 + Math.random() * 90);
    return `PILOT-${code}`;
  }

  function getConnectedSlotsSummary() {
    const bySlot = {};
    let lobbyCount = 0;
    let spectatorCount = 0;
    for (const c of clients) {
      if (c.role === 'launcher' || c.role === 'lobby') {
        lobbyCount++;
        if (c.lobbySlotId) {
          const ac = world.getAircraft(c.lobbySlotId);
          if (ac && !bySlot[c.lobbySlotId]) {
            bySlot[c.lobbySlotId] = {
              clientId: c.id,
              name: c.name || ac.name,
              inLobby: true,
              inGame: false,
              ready: Boolean(ac.ready),
              isMobile: Boolean(ac.isMobile),
            };
          }
        }
      } else if (c.role === 'spectator') spectatorCount++;
      else if (c.role === 'split') {
        if (Array.isArray(c.slotIds)) {
          for (const sid of c.slotIds) {
            const ac = world.getAircraft(sid);
            bySlot[sid] = {
              clientId: c.id,
              name: c.name ? `${c.name} #${sid}` : `Split #${sid}`,
              inGame: true,
              inLobby: false,
              ready: Boolean(ac?.ready),
              isMobile: Boolean(ac?.isMobile),
            };
          }
        }
        spectatorCount += c.spectatorPanes || 0;
      } else if (c.slotId) {
        const ac = world.getAircraft(c.slotId);
        bySlot[c.slotId] = {
          clientId: c.id,
          name: c.name || `Pilot ${c.slotId}`,
          inGame: true,
          inLobby: false,
          ready: Boolean(ac?.ready),
          isMobile: Boolean(ac?.isMobile),
        };
      }
    }
    const humanAircraft = world.aircraft.filter((a) => a.controller === 'human');
    const readyCount = humanAircraft.filter((a) => a.ready).length;
    const mobileCount = humanAircraft.filter((a) => a.isMobile).length;
    return {
      total: clients.size,
      lobbyCount,
      spectatorCount,
      readyCount,
      mobileCount,
      humanTotal: humanAircraft.length,
      bySlot,
    };
  }

  wss.on('connection', (ws) => {
    const client = {
      id: nextClientId++,
      ws,
      role: 'lobby',
      slotId: null,
      lobbySlotId: null,
      slotIds: [],
      spectatorPanes: 0,
      tankRole: 'none',
      tankSlotId: null,
      tankLobbySlotId: null,
      isQuickHost: false,
      name: '',
    };
    const isWingPlayerOnly = (c) => (c.role === 'player' || c.role === 'split') && !c.isQuickHost;
    const isTankPlayerOnly = (c) => c.tankRole === 'player';
    clients.add(client);

    ws.send(JSON.stringify({
      type: 'serverInfo',
      serverId,
      serverName: config.serverName,
      activeTitle: config.activeTitle || 'wing',
      port: actualPort,
      lanUrls,
      startMode: world.startMode,
      rules: { ...world.rules },
      capabilities: { quickMatch: true, partDamage: true, lobbyReady: true, restart: Boolean(onRestart), mapVersion: MAP_VERSION, gameModes: true, kick: true, maxSlots: MAX_SLOTS, titleSwitch: true, tankMulti: true },
      config,
      discoveryAvailable: Boolean(discovery?.available),
      lanServers: discovery ? discovery.getServers() : [],
      ai: getAiMap(),
    }));

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'ping': {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
          }
          break;
        }
        case 'hello': {
          let role = msg.role || 'lobby';
          let slotId = null;
          let slotIds = [];
          let spectatorPanes = 0;
          if (role === 'player1') slotId = 1;
          else if (role === 'player2') slotId = 2;
          else if (role === 'player' && Number.isInteger(msg.slotId)) slotId = msg.slotId;
          else if (role === 'split') {
            slotIds = Array.isArray(msg.slotIds)
              ? msg.slotIds.filter((n) => Number.isInteger(n) && n >= 1).slice(0, 4)
              : [];
            spectatorPanes = Number.isInteger(msg.spectatorPanes)
              ? Math.max(0, Math.min(4, msg.spectatorPanes))
              : 0;
            slotId = slotIds[0] ?? null;
          } else if (role === 'spectator') slotId = null;
          else role = 'lobby';

          client.role = role;
          client.slotId = slotId;
          client.slotIds = slotIds;
          client.spectatorPanes = spectatorPanes;
          client.name = typeof msg.name === 'string' ? msg.name.slice(0, 24) : '';
          const preserveController = Boolean(msg.preserveController);
          if (slotIds.length > 0) {
            for (const sid of slotIds) {
              const ac = world.getAircraft(sid);
              if (ac && !preserveController) ac.controller = 'human';
            }
            broadcastJson({ type: 'aiState', ai: getAiMap() });
          } else if (slotId) {
            const ac = world.getAircraft(slotId);
            if (ac) {
              if (!preserveController) ac.controller = 'human';
              if (ac.controller === 'human' && client.name) ac.name = client.name;
            }
            broadcastJson({ type: 'aiState', ai: getAiMap() });
          }
          ws.send(JSON.stringify({
            type: 'welcome',
            role,
            playerId: slotId,
            slotId,
            slotIds,
            spectatorPanes,
            serverId,
            serverName: config.serverName,
            lanUrls,
            startMode: world.startMode,
            rules: { ...world.rules },
            capabilities: { quickMatch: true, partDamage: true, lobbyReady: true, restart: Boolean(onRestart), mapVersion: MAP_VERSION, gameModes: true, kick: true, maxSlots: MAX_SLOTS },
            config,
            discoveryAvailable: Boolean(discovery?.available),
            lanServers: discovery ? discovery.getServers() : [],
            ai: getAiMap(),
          }));
          break;
        }
        case 'input': {
          const targetId = Number.isInteger(msg.playerId)
            ? msg.playerId
            : Number.isInteger(msg.slotId)
              ? msg.slotId
              : client.slotId;
          if (Number.isInteger(targetId) && world.getAircraft(targetId)) {
            inputManager.ingestRemoteInput(targetId, msg);
          }
          break;
        }
        case 'swapControllers': {
          const swapped = inputManager.swapControllers();
          broadcastJson({ type: 'controllersSwapped', swapped });
          break;
        }
        case 'resetMatch':
        case 'rematch':
        case 'launchMatch': {
          if (isWingPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'rematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          if (msg.type === 'launchMatch' && msg.spectatorMode) {
            applyRuntimeConfig({ spectatorMode: msg.spectatorMode });
          }
          world.resetMatch();
          if (msg.type === 'launchMatch' || msg.type === 'rematch') {
            broadcastJson({
              type: 'matchStarted',
              startMode: world.startMode,
              rules: { ...world.rules },
              spectatorMode: msg.spectatorMode || config.spectatorMode,
            });
          }
          break;
        }
        case 'endMatch': {
          if (isWingPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'rematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          const result = world.endMatch('host_ended');
          broadcastJson({
            type: 'matchEnded',
            endReason: 'host_ended',
            result,
          });
          break;
        }
        case 'returnToLobby': {
          if (isWingPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'rematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          world.resetMatch();
          const msgStr = JSON.stringify({ type: 'returnToLobby' });
          for (const c of clients) {
            if (c.ws.readyState === 1 && (c.role === 'player' || c.role === 'split' || c.role === 'lobby' || c.role === 'launcher')) {
              c.ws.send(msgStr);
            }
          }
          break;
        }
        case 'setSlotAiProfile': {
          if (Number.isInteger(msg.slotId)) {
            world.setSlotAiProfile(msg.slotId, { aiSkill: msg.aiSkill, aiTactic: msg.aiTactic });
          }
          break;
        }
        case 'startQuickMatch': {
          client.isQuickHost = true;
          const validQuickStart = msg.startMode === 'air' || msg.startMode === 'runway' || msg.startMode === 'runway_grid';
          if (validQuickStart) {
            world.setStartMode(msg.startMode);
            broadcastJson({ type: 'startMode', startMode: world.startMode });
          }
          if (msg.rules && typeof msg.rules === 'object') {
            applyRuntimeConfig({
              ...msg.rules,
              startMode: validQuickStart ? msg.startMode : world.startMode,
            }, { skipReset: true });
          }
          const minSlots = world.rules?.gameMode === 'landing_challenge' ? 1 : 2;
          if (Array.isArray(msg.slots) && msg.slots.length >= minSlots) {
            world.applyCustomSlots(msg.slots);
          } else {
            world.resetMatch();
          }
          broadcastJson({ type: 'aiState', ai: getAiMap() });
          ws.send(JSON.stringify({ type: 'quickMatchReady', startMode: world.startMode, slotCount: world.aircraft.length }));
          break;
        }
        case 'joinLobby': {
          const cleanName = typeof msg.name === 'string' && msg.name.trim().length > 0
            ? msg.name.trim().slice(0, 16)
            : (client.name || randomPilotCallsign());
          const acType = typeof msg.aircraftType === 'string' ? msg.aircraftType : config.defaultAircraft;
          let ac = client.lobbySlotId ? world.getAircraft(client.lobbySlotId) : null;
          if (!ac) {
            const inGameSlots = new Set();
            for (const c of clients) {
              if (c.role === 'split') {
                for (const sid of c.slotIds || []) inGameSlots.add(sid);
              } else if (c.slotId) {
                inGameSlots.add(c.slotId);
              }
            }
            ac = world.aircraft.find((a) => a.controller === 'human' && !a.lobbyClientId && !inGameSlots.has(a.id)) || null;
            if (!ac) {
              const freeAis = world.aircraft.filter((a) => a.controller === 'ai' && !a.lobbyClientId && !inGameSlots.has(a.id));
              if (freeAis.length > 0) {
                const blueHumans = world.aircraft.filter((a) => a.team === 'blue' && a.controller === 'human').length;
                const redHumans = world.aircraft.filter((a) => a.team === 'red' && a.controller === 'human').length;
                const prefTeam = blueHumans <= redHumans ? 'blue' : 'red';
                ac = freeAis.find((a) => a.team === prefTeam) || freeAis[0];
              }
            }
            if (!ac) {
              const blueCount = world.aircraft.filter((a) => a.team === 'blue').length;
              const redCount = world.aircraft.filter((a) => a.team === 'red').length;
              ac = world.addSlot({
                team: blueCount <= redCount ? 'blue' : 'red',
                controller: 'human',
                aircraftType: acType,
                name: cleanName,
              });
              if (!ac) {
                ws.send(JSON.stringify({ type: 'lobbyFull', maxSlots: MAX_SLOTS, message: `満員です（最大${MAX_SLOTS}枠）` }));
                break;
              }
            }
          }
          if (ac) {
            client.lobbySlotId = ac.id;
            client.name = cleanName;
            ac.lobbyClientId = client.id;
            ac.controller = 'human';
            ac.name = cleanName;
            if (typeof msg.ready === 'boolean') ac.ready = msg.ready;
            if (typeof msg.isMobile === 'boolean') ac.isMobile = msg.isMobile;
            world.setAircraftType(ac.id, acType);
            broadcastJson({ type: 'aiState', ai: getAiMap() });
            ws.send(JSON.stringify({
              type: 'lobbyJoined',
              slotId: ac.id,
              team: ac.team,
              name: ac.name,
              aircraftType: ac.aircraftType,
              ready: Boolean(ac.ready),
              isMobile: Boolean(ac.isMobile),
            }));
          }
          break;
        }
        case 'updateLobbyProfile': {
          const ac = client.lobbySlotId ? world.getAircraft(client.lobbySlotId) : null;
          if (ac) {
            if (typeof msg.name === 'string' && msg.name.trim().length > 0) {
              const cleanName = msg.name.trim().slice(0, 16);
              client.name = cleanName;
              ac.name = cleanName;
            }
            if (typeof msg.aircraftType === 'string') {
              world.setAircraftType(ac.id, msg.aircraftType);
            }
            if (typeof msg.isMobile === 'boolean') {
              ac.isMobile = msg.isMobile;
            }
            ws.send(JSON.stringify({
              type: 'lobbyJoined',
              slotId: ac.id,
              team: ac.team,
              name: ac.name,
              aircraftType: ac.aircraftType,
              ready: Boolean(ac.ready),
              isMobile: Boolean(ac.isMobile),
            }));
          }
          break;
        }
        case 'setReady': {
          const targetId = Number.isInteger(msg.slotId) ? msg.slotId : client.lobbySlotId;
          const ac = targetId ? world.getAircraft(targetId) : null;
          if (ac) {
            ac.ready = Boolean(msg.ready);
            if (typeof msg.isMobile === 'boolean') ac.isMobile = msg.isMobile;
            ws.send(JSON.stringify({
              type: 'lobbyJoined',
              slotId: ac.id,
              team: ac.team,
              name: ac.name,
              aircraftType: ac.aircraftType,
              ready: Boolean(ac.ready),
              isMobile: Boolean(ac.isMobile),
            }));
          }
          break;
        }
        case 'setMobile': {
          const targetId = Number.isInteger(msg.slotId) ? msg.slotId : client.lobbySlotId;
          const ac = targetId ? world.getAircraft(targetId) : null;
          if (ac) {
            ac.isMobile = Boolean(msg.isMobile);
            ws.send(JSON.stringify({
              type: 'lobbyJoined',
              slotId: ac.id,
              team: ac.team,
              name: ac.name,
              aircraftType: ac.aircraftType,
              ready: Boolean(ac.ready),
              isMobile: Boolean(ac.isMobile),
            }));
          }
          break;
        }
        case 'leaveLobby': {
          const prevSlotId = client.lobbySlotId;
          client.lobbySlotId = null;
          if (prevSlotId) {
            releaseSlotIfUnoccupied(prevSlotId, client);
          }
          ws.send(JSON.stringify({ type: 'lobbyLeft' }));
          break;
        }
        case 'balanceTeams': {
          const humans = world.aircraft.filter((a) => a.controller === 'human');
          const ais = world.aircraft.filter((a) => a.controller !== 'human');
          const ordered = [...humans, ...ais];
          ordered.forEach((ac, idx) => {
            const desiredTeam = idx % 2 === 0 ? 'blue' : 'red';
            if (ac.team !== desiredTeam) {
              world.setSlotTeam(ac.id, desiredTeam);
            }
          });
          broadcastJson({ type: 'aiState', ai: getAiMap() });
          break;
        }
        case 'respawn': {
          const targetId = Number.isInteger(msg.playerId) ? msg.playerId : client.slotId;
          const ac = world.getAircraft(targetId);
          if (ac) {
            world.resetAircraft(ac);
            world.emitEvent({ type: 'respawn', playerId: ac.id });
          }
          break;
        }
        case 'setAi': {
          const targetId = Number.isInteger(msg.playerId) ? msg.playerId : msg.slotId;
          if (Number.isInteger(targetId)) {
            world.setSlotController(targetId, msg.enabled ? 'ai' : 'human');
            broadcastJson({ type: 'aiState', ai: getAiMap() });
          }
          break;
        }
        case 'setDemo': {
          const en = Boolean(msg.enabled);
          for (const ac of world.aircraft) {
            ac.controller = en ? 'ai' : 'human';
          }
          broadcastJson({ type: 'aiState', ai: getAiMap() });
          break;
        }
        case 'setStartMode': {
          const mode = world.setStartMode(msg.mode);
          world.resetMatch();
          broadcastJson({ type: 'startMode', startMode: mode });
          break;
        }
        case 'setRules': {
          applyRuntimeConfig(msg.rules || msg);
          break;
        }
        case 'setAircraftType': {
          const targetId = Number.isInteger(msg.playerId)
            ? msg.playerId
            : Number.isInteger(msg.slotId)
              ? msg.slotId
              : client.slotId;
          if (Number.isInteger(targetId) && typeof msg.aircraftType === 'string') {
            world.setAircraftType(targetId, msg.aircraftType);
          }
          break;
        }
        case 'addSlot': {
          world.addSlot({
            team: msg.team,
            controller: msg.controller,
            aircraftType: msg.aircraftType,
            name: typeof msg.name === 'string' ? msg.name.slice(0, 16) : null,
          });
          broadcastJson({ type: 'aiState', ai: getAiMap() });
          break;
        }
        case 'removeSlot': {
          if (Number.isInteger(msg.slotId)) {
            world.removeSlot(msg.slotId);
            broadcastJson({ type: 'aiState', ai: getAiMap() });
          }
          break;
        }
        case 'kickSlot': {
          if (Number.isInteger(msg.slotId)) {
            kickClientsForSlot(msg.slotId, client, 'トーナメント入れ替え');
          }
          break;
        }
        case 'kickAll': {
          for (const ac of world.aircraft) {
            if (ac.controller === 'human' || ac.lobbyClientId) {
              kickClientsForSlot(ac.id, client, '全員退席');
            }
          }
          break;
        }
        case 'setSlotTeam': {
          if (Number.isInteger(msg.slotId)) {
            world.setSlotTeam(msg.slotId, msg.team);
          }
          break;
        }
        case 'setSlotController': {
          if (Number.isInteger(msg.slotId)) {
            world.setSlotController(msg.slotId, msg.controller);
            broadcastJson({ type: 'aiState', ai: getAiMap() });
          }
          break;
        }
        case 'applyPreset': {
          if (typeof msg.preset === 'string') {
            const isSolo = msg.preset === 'test' || msg.preset === 'solo' || msg.preset === 'solo2v2';
            const seated = [];
            if (!isSolo) {
              for (const c of clients) {
                if (c.lobbySlotId) {
                  const prev = world.getAircraft(c.lobbySlotId);
                  seated.push({
                    client: c,
                    name: c.name || prev?.name || randomPilotCallsign(),
                    aircraftType: prev?.aircraftType || config.defaultAircraft,
                    ready: Boolean(prev?.ready),
                    isMobile: Boolean(prev?.isMobile),
                  });
                  c.lobbySlotId = null;
                }
              }
            }
            world.applyPreset(msg.preset, { defaultAircraft: msg.aircraftType || config.defaultAircraft });
            if (!isSolo) {
              for (const ac of world.aircraft) {
                ac.controller = 'ai';
                ac.lobbyClientId = null;
                ac.ready = false;
                ac.isMobile = false;
                ac.name = `AI-${ac.team === 'blue' ? 'BLUE' : 'RED'}-${ac.id}`;
              }
              const blueSlots = world.aircraft.filter((a) => a.team === 'blue');
              const redSlots = world.aircraft.filter((a) => a.team === 'red');
              const orderedSlots = [];
              const maxLen = Math.max(blueSlots.length, redSlots.length);
              for (let i = 0; i < maxLen; i++) {
                if (blueSlots[i]) orderedSlots.push(blueSlots[i]);
                if (redSlots[i]) orderedSlots.push(redSlots[i]);
              }
              seated.forEach((s, idx) => {
                const target = orderedSlots[idx];
                if (target) {
                  s.client.lobbySlotId = target.id;
                  target.lobbyClientId = s.client.id;
                  target.controller = 'human';
                  target.name = s.name;
                  target.ready = s.ready;
                  target.isMobile = s.isMobile;
                  world.setAircraftType(target.id, s.aircraftType);
                  if (s.client.ws.readyState === 1) {
                    s.client.ws.send(JSON.stringify({
                      type: 'lobbyJoined',
                      slotId: target.id,
                      team: target.team,
                      name: target.name,
                      aircraftType: target.aircraftType,
                      ready: target.ready,
                      isMobile: target.isMobile,
                    }));
                  }
                } else if (s.client.ws.readyState === 1) {
                  s.client.ws.send(JSON.stringify({ type: 'lobbyLeft' }));
                }
              });
            } else if (msg.keepDemo) {
              for (const ac of world.aircraft) ac.controller = 'ai';
            }
            broadcastJson({ type: 'aiState', ai: getAiMap() });
          }
          break;
        }
        case 'startSolo': {
          const preset = msg.preset === 'test' ? 'test' : (msg.preset === 'solo2v2' ? 'solo2v2' : 'solo');
          const acType = typeof msg.aircraftType === 'string' ? msg.aircraftType : config.defaultAircraft;
          if (msg.startMode === 'air' || msg.startMode === 'runway' || msg.startMode === 'runway_grid') {
            world.setStartMode(msg.startMode);
            broadcastJson({ type: 'startMode', startMode: world.startMode });
          }
          world.applyPreset(preset, { defaultAircraft: acType });
          broadcastJson({ type: 'aiState', ai: getAiMap() });
          break;
        }
        case 'setActiveTitle': {
          const nextTitle = msg.title === 'tank' ? 'tank' : 'wing';
          applyRuntimeConfig({ activeTitle: nextTitle }, { skipReset: true });
          broadcastJson({ type: 'activeTitleChanged', activeTitle: config.activeTitle, config });
          if (discovery?.available) discovery.probeNow();
          break;
        }
        case 'tankHello': {
          const role = msg.role === 'player' ? 'player' : msg.role === 'spectator' ? 'spectator' : 'lobby';
          client.tankRole = role;
          if (typeof msg.name === 'string' && msg.name.trim()) client.name = msg.name.trim().slice(0, 24);
          if (role === 'player' && Number.isInteger(msg.slotId)) {
            const t = tankWorld.getTank(msg.slotId);
            if (t) {
              client.tankSlotId = t.id;
              t.controller = 'human';
              if (client.name) t.name = client.name;
            }
          }
          ws.send(JSON.stringify({ type: 'tankWelcome', role, slotId: client.tankSlotId, activeTitle: config.activeTitle, config }));
          ws.send(JSON.stringify(buildTankLobbyPayload()));
          broadcastTankLobby();
          break;
        }
        case 'tankJoinLobby': {
          client.tankRole = 'lobby';
          const wantName = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 16) : randomPilotCallsign();
          const wantType = typeof msg.tankType === 'string' ? msg.tankType : 'sherman';
          const wantMobile = Boolean(msg.isMobile);
          let target = client.tankLobbySlotId ? tankWorld.getTank(client.tankLobbySlotId) : null;
          if (!target) {
            target = tankWorld.tanks.find((t) => t.controller === 'ai') || null;
          }
          if (!target && tankWorld.tanks.length < MAX_TANK_SLOTS) {
            const nextSlots = tankWorld.tanks.map((t) => ({
              tankType: t.tankType, controller: t.controller, aiSkill: t.aiSkill, name: t.name,
            }));
            nextSlots.push({ tankType: wantType, controller: 'human', aiSkill: 'normal', name: wantName });
            tankWorld.applyCustomSlots(nextSlots);
            target = tankWorld.tanks[tankWorld.tanks.length - 1];
          }
          if (!target) {
            ws.send(JSON.stringify({ type: 'tankLobbyFull', message: '満員です（最大20枠）' }));
            break;
          }
          target.controller = 'human';
          target.lobbyClientId = client.id;
          target.name = wantName;
          tankWorld.setTankType(target.id, wantType);
          target.isMobile = wantMobile;
          target.ready = msg.ready !== undefined ? Boolean(msg.ready) : true;
          client.tankLobbySlotId = target.id;
          ws.send(JSON.stringify({ type: 'tankLobbyJoined', slotId: target.id, name: target.name, tankType: target.tankType, ready: target.ready, isMobile: target.isMobile }));
          broadcastTankLobby();
          break;
        }
        case 'tankLeaveLobby': {
          if (client.tankLobbySlotId) {
            const sid = client.tankLobbySlotId;
            client.tankLobbySlotId = null;
            releaseTankSlotIfUnoccupied(sid, client);
          }
          ws.send(JSON.stringify({ type: 'tankLobbyLeft' }));
          broadcastTankLobby();
          break;
        }
        case 'tankSetReady': {
          const t = client.tankLobbySlotId ? tankWorld.getTank(client.tankLobbySlotId) : null;
          if (t) {
            t.ready = Boolean(msg.ready);
            if (typeof msg.isMobile === 'boolean') t.isMobile = msg.isMobile;
            broadcastTankLobby();
          }
          break;
        }
        case 'tankSetTankType': {
          const sid = Number.isInteger(msg.slotId) ? msg.slotId : client.tankLobbySlotId;
          if (sid) {
            tankWorld.setTankType(sid, msg.tankType);
            broadcastTankLobby();
          }
          break;
        }
        case 'tankSetTeam': {
          const t = tankWorld.getTank(msg.slotId);
          if (t && (msg.team === 'blue' || msg.team === 'red')) {
            t.team = msg.team;
            broadcastTankLobby();
          }
          break;
        }
        case 'tankSetController': {
          const t = tankWorld.getTank(msg.slotId);
          if (t && (msg.controller === 'human' || msg.controller === 'ai')) {
            t.controller = msg.controller;
            if (msg.controller === 'ai') {
              t.ready = false;
              t.lobbyClientId = null;
              t.name = `AI-${getTankSpec(t.tankType).shortName}-${t.id}`;
            } else {
              t.name = `P${t.id}`;
            }
            broadcastTankLobby();
          }
          break;
        }
        case 'tankSetAiSkill': {
          const t = tankWorld.getTank(msg.slotId);
          if (t && (msg.skill === 'rookie' || msg.skill === 'normal' || msg.skill === 'ace')) {
            t.aiSkill = msg.skill;
            broadcastTankLobby();
          }
          break;
        }
        case 'tankAddSlot': {
          if (tankWorld.tanks.length < MAX_TANK_SLOTS) {
            const team = msg.team === 'red' ? 'red' : 'blue';
            const ctrl = msg.controller === 'human' ? 'human' : 'ai';
            const nextSlots = tankWorld.tanks.map((t) => ({
              tankType: t.tankType, controller: t.controller, aiSkill: t.aiSkill, name: t.name,
            }));
            nextSlots.push({ tankType: msg.tankType || 'sherman', controller: ctrl, aiSkill: 'normal' });
            tankWorld.applyCustomSlots(nextSlots);
            const added = tankWorld.tanks[tankWorld.tanks.length - 1];
            if (added) added.team = team;
            broadcastTankLobby();
          }
          break;
        }
        case 'tankRemoveSlot': {
          if (tankWorld.tanks.length > 2) {
            const sid = msg.slotId;
            const remain = tankWorld.tanks.filter((t) => t.id !== sid).map((t) => ({
              tankType: t.tankType, controller: t.controller, aiSkill: t.aiSkill, name: t.name,
            }));
            tankWorld.applyCustomSlots(remain);
            broadcastTankLobby();
          }
          break;
        }
        case 'tankBalanceTeams': {
          tankWorld.tanks.forEach((t, idx) => { t.team = idx % 2 === 0 ? 'blue' : 'red'; });
          broadcastTankLobby();
          break;
        }
        case 'tankApplyPreset': {
          const key = TANK_PRESET_COUNTS[msg.preset] ? msg.preset : '3v3';
          tankWorld.applyCustomSlots(buildTankPresetSlots(key));
          broadcastTankLobby();
          break;
        }
        case 'tankKickSlot': {
          const sid = msg.slotId;
          const t = tankWorld.getTank(sid);
          if (t) {
            for (const c of [...clients]) {
              if (c.tankLobbySlotId === sid || c.tankSlotId === sid) {
                c.tankLobbySlotId = null;
                c.tankSlotId = null;
                if (c.ws.readyState === 1) {
                  c.ws.send(JSON.stringify({ type: 'tankKicked', slotId: sid }));
                }
              }
            }
            releaseTankSlotIfUnoccupied(sid);
            broadcastTankLobby();
          }
          break;
        }
        case 'tankKickAll': {
          for (const c of [...clients]) {
            if (c.tankLobbySlotId || c.tankSlotId) {
              const sid = c.tankLobbySlotId || c.tankSlotId;
              c.tankLobbySlotId = null;
              c.tankSlotId = null;
              if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: 'tankKicked', slotId: sid }));
            }
          }
          for (const t of tankWorld.tanks) releaseTankSlotIfUnoccupied(t.id);
          broadcastTankLobby();
          break;
        }
        case 'tankResetMatch': {
          if (isTankPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'tankRematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          tankWorld.resetMatchState(true);
          broadcastTankLobby();
          break;
        }
        case 'tankLaunchMatch': {
          if (isTankPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'tankRematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          const validSpecModes = new Set(['single', 'split2', 'split4', 'none']);
          const specMode = validSpecModes.has(msg.spectatorMode) ? msg.spectatorMode : 'single';
          tankWorld.resetMatchState(true);
          broadcastTankLobby();
          broadcastJson({ type: 'tankMatchStarted', spectatorMode: specMode });
          break;
        }
        case 'tankEndMatch': {
          if (isTankPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'tankRematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          const result = tankWorld.endMatch('host_ended');
          broadcastTankLobby();
          broadcastJson({
            type: 'tankMatchEnded',
            endReason: 'host_ended',
            result,
          });
          break;
        }
        case 'tankReturnToLobby': {
          if (isTankPlayerOnly(client)) {
            ws.send(JSON.stringify({ type: 'tankRematchDenied', message: '試合の継続・終了はサーバ側（ホスト）から操作してください' }));
            break;
          }
          tankWorld.resetMatchState(true);
          for (const t of tankWorld.tanks) t.ready = false;
          broadcastTankLobby();
          const msgStr = JSON.stringify({ type: 'tankReturnToLobby' });
          for (const c of clients) {
            if (c.ws.readyState === 1 && (c.tankRole === 'player' || c.tankRole === 'lobby')) {
              c.ws.send(msgStr);
            }
          }
          break;
        }
        case 'tankInput': {
          const sid = Number.isInteger(msg.slotId) ? msg.slotId : client.tankSlotId;
          if (Number.isInteger(sid) && tankWorld.getTank(sid)) {
            const prev = tankRemoteInputs.get(sid) || {};
            tankRemoteInputs.set(sid, {
              ...msg,
              toggleHatch: Boolean(prev.toggleHatch || msg.toggleHatch),
              toggleAmmo: Boolean(prev.toggleAmmo || msg.toggleAmmo),
              deploySmoke: Boolean(prev.deploySmoke || msg.deploySmoke),
              respawn: Boolean(prev.respawn || msg.respawn),
              gearStepUp: Boolean(prev.gearStepUp || msg.gearStepUp),
              gearStepDown: Boolean(prev.gearStepDown || msg.gearStepDown),
              gearNeutral: Boolean(prev.gearNeutral || msg.gearNeutral),
            });
          }
          break;
        }
        case 'updateConfig': {
          applyRuntimeConfig(msg.config || msg);
          break;
        }
        case 'scanLan': {
          if (discovery?.available) {
            discovery.probeNow();
            ws.send(JSON.stringify({ type: 'lanServers', servers: discovery.getServers(), available: true }));
            const followUp = setTimeout(() => {
              if (ws.readyState === 1 && discovery) {
                ws.send(JSON.stringify({ type: 'lanServers', servers: discovery.getServers(), available: Boolean(discovery.available) }));
              }
            }, 350);
            followUp.unref?.();
          } else {
            ws.send(JSON.stringify({ type: 'lanServers', servers: [], available: false }));
          }
          break;
        }
        default:
          break;
      }
    });

    ws.on('close', () => {
      const held = new Set();
      if (client.lobbySlotId) held.add(client.lobbySlotId);
      if (client.slotId) held.add(client.slotId);
      if (Array.isArray(client.slotIds)) {
        for (const sid of client.slotIds) held.add(sid);
      }
      const heldTank = new Set();
      if (client.tankLobbySlotId) heldTank.add(client.tankLobbySlotId);
      if (client.tankSlotId) heldTank.add(client.tankSlotId);
      client.lobbySlotId = null;
      client.slotId = null;
      client.slotIds = [];
      client.tankLobbySlotId = null;
      client.tankSlotId = null;
      for (const sid of held) {
        releaseSlotIfUnoccupied(sid, client);
      }
      for (const sid of heldTank) {
        releaseTankSlotIfUnoccupied(sid, client);
      }
      clients.delete(client);
      if (heldTank.size > 0) broadcastTankLobby();
    });
  });

  let loopTimer = null;
  let lastTickNs = process.hrtime.bigint();
  let accumulator = 0;

  function startLoop() {
    lastTickNs = process.hrtime.bigint();
    loopTimer = setInterval(() => {
      const nowNs = process.hrtime.bigint();
      const elapsed = Math.min(0.1, Number(nowNs - lastTickNs) / 1e9);
      lastTickNs = nowNs;
      accumulator += elapsed;

      let stepped = false;
      const pendingUiActions = {};
      let lastEffectiveInputs = null;

      while (accumulator >= SIM_DT) {
        const slotIds = world.aircraft.map((a) => a.id);
        const humanSlotIds = world.aircraft.filter((a) => a.controller === 'human').map((a) => a.id);
        const rawInputs = inputManager.poll(slotIds, humanSlotIds);
        const inputs = {};

        for (const ac of world.aircraft) {
          const rawIn = rawInputs[ac.id] || {};
          if (ac.controller === 'ai') {
            const aiIn = computeAiInput(ac, null, world, SIM_DT);
            if (rawIn.toggleView) aiIn.toggleView = true;
            if (rawIn.respawn) aiIn.respawn = true;
            if (rawIn.cycleTarget) aiIn.cycleTarget = true;
            inputs[ac.id] = aiIn;
          } else {
            inputs[ac.id] = rawIn;
          }
          if (!pendingUiActions[ac.id]) {
            pendingUiActions[ac.id] = {
              toggleView: false,
              cycleTarget: false,
              toggleMenu: false,
              menuLeft: false,
              menuRight: false,
              menuConfirm: false,
              menuCancel: false,
            };
          }
          if (inputs[ac.id].toggleView) pendingUiActions[ac.id].toggleView = true;
          if (inputs[ac.id].cycleTarget) pendingUiActions[ac.id].cycleTarget = true;
          if (rawIn.toggleMenu || inputs[ac.id].toggleMenu) pendingUiActions[ac.id].toggleMenu = true;
          if (rawIn.menuLeft || inputs[ac.id].menuLeft) pendingUiActions[ac.id].menuLeft = true;
          if (rawIn.menuRight || inputs[ac.id].menuRight) pendingUiActions[ac.id].menuRight = true;
          if (rawIn.menuConfirm || inputs[ac.id].menuConfirm) pendingUiActions[ac.id].menuConfirm = true;
          if (rawIn.menuCancel || inputs[ac.id].menuCancel) pendingUiActions[ac.id].menuCancel = true;
        }

        world.step(SIM_DT, inputs);
        // Keep rocket/WEP fuel topped up while no game/spectator client is active so joiners never spawn empty
        let hasActiveViewer = false;
        for (const c of clients) {
          if (c.role === 'player' || c.role === 'player1' || c.role === 'player2' || c.role === 'split' || c.role === 'spectator') {
            hasActiveViewer = true;
            break;
          }
        }
        if (!hasActiveViewer) {
          if (!world.matchEnded) world.matchElapsed = 0;
          for (const ac of world.aircraft) {
            if (ac.isRocket) {
              ac.rocketFuel = ac.rocketFuelMax;
              ac.rocketFuelEmpty = false;
            }
            if (ac.hasWep && !ac.isRocket) {
              ac.wepFuel = CFG.wepMaxSeconds;
              ac.wepEmpty = false;
            }
          }
        }
        lastEffectiveInputs = inputs;
        accumulator -= SIM_DT;
        stepped = true;
      }

      if (stepped) {
        const diag = inputManager.getDiagnostics();
        const aiMap = getAiMap();
        if (diag?.players) {
          for (const ac of world.aircraft) {
            if (ac.controller === 'ai' && lastEffectiveInputs?.[ac.id]) {
              const aiIn = lastEffectiveInputs[ac.id];
              diag.players[ac.id] = {
                ...diag.players[ac.id],
                source: 'ai',
                deviceName: aiIn.deviceName,
                roll: Number(aiIn.roll.toFixed(2)),
                pitch: Number(aiIn.pitch.toFixed(2)),
                yaw: Number(aiIn.yaw.toFixed(2)),
                fire: aiIn.firePrimary,
                zoom: aiIn.zoom,
              };
            }
          }
        }

        const snapshot = world.consumeSnapshot(diag);
        snapshot.ai = aiMap;
        snapshot.uiActions = pendingUiActions;
        snapshot.clients = getConnectedSlotsSummary();

        // Subtle SDL controller rumble feedback for human-controlled aircraft
        if (enableSdl && snapshot.events.length > 0) {
          for (const evt of snapshot.events) {
            if (evt.type === 'shot' && !aiMap[evt.playerId]) {
              inputManager.rumble(evt.playerId, 0.14, 0.08, 45);
            } else if (evt.type === 'hit') {
              if (!aiMap[evt.targetId]) inputManager.rumble(evt.targetId, 0.55, 0.4, 90);
              if (!aiMap[evt.attackerId]) inputManager.rumble(evt.attackerId, 0.25, 0.18, 50);
            } else if (evt.type === 'kill' && !aiMap[evt.targetId]) {
              inputManager.rumble(evt.targetId, 1.0, 0.85, 350);
            }
          }
        }

        const look = {};
        for (const ac of world.aircraft) {
          const raw = inputManager.getPlayerInput(ac.id);
          const eff = lastEffectiveInputs?.[ac.id];
          look[ac.id] = [
            Number((raw.lookX || 0).toFixed(3)),
            Number((raw.lookY || 0).toFixed(3)),
            0,
            (eff?.zoom ?? raw.zoom) ? 1 : 0,
          ];
        }
        snapshot.look = look;

        if (clients.size > 0) {
          const str = JSON.stringify(snapshot);
          for (const c of clients) {
            if (c.ws.readyState === 1) {
              if ((c.role === 'launcher' || c.role === 'lobby') && world.tick % 4 !== 0) continue;
              c.ws.send(str);
            }
          }
        }
      }

      // TANK simulation step (only when TANK game/spectator client is active)
      let hasActiveTankViewer = false;
      for (const c of clients) {
        if (c.tankRole === 'player' || c.tankRole === 'spectator') {
          hasActiveTankViewer = true;
          break;
        }
      }
      if (hasActiveTankViewer) {
        tankAccumulator += elapsed;
        let tankStepped = false;
        while (tankAccumulator >= TANK_SIM_DT) {
          const tInputs = {};
          for (const t of tankWorld.tanks) {
            if (t.controller === 'ai') {
              tInputs[t.id] = computeTankAiInput(t, tankWorld);
            } else {
              const rIn = tankRemoteInputs.get(t.id) || {};
              tInputs[t.id] = rIn;
              if (rIn.toggleHatch || rIn.toggleAmmo || rIn.deploySmoke || rIn.respawn || rIn.gearStepUp || rIn.gearStepDown || rIn.gearNeutral) {
                tankRemoteInputs.set(t.id, { ...rIn, toggleHatch: false, toggleAmmo: false, deploySmoke: false, respawn: false, gearStepUp: false, gearStepDown: false, gearNeutral: false });
              }
            }
          }
          tankWorld.step(tInputs, TANK_SIM_DT);
          tankAccumulator -= TANK_SIM_DT;
          tankStepped = true;
        }
        if (tankStepped && tankWorld.tick % 2 === 0) {
          broadcastTankGame(tankWorld.consumeSnapshot());
        }
      }
    }, 8);
    loopTimer.unref?.();
  }

  const maxAttempts = autoFallbackPort && requestedPort > 0 ? 20 : 1;
  let lastListenErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const tryPort = requestedPort === 0 ? 0 : requestedPort + attempt;
    try {
      await new Promise((resolve, reject) => {
        const onErr = (err) => reject(err);
        server.once('error', onErr);
        server.listen(tryPort, '0.0.0.0', () => {
          server.removeListener('error', onErr);
          resolve();
        });
      });
      lastListenErr = null;
      break;
    } catch (err) {
      lastListenErr = err;
      if (err?.code === 'EADDRINUSE' && attempt < maxAttempts - 1) {
        continue;
      }
      throw err;
    }
  }
  if (lastListenErr) throw lastListenErr;

  const addr = server.address();
  actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  lanUrls = getLanUrls(actualPort);

  if (shouldDiscover) {
    discovery = new LanDiscovery({
      serverId,
      discoveryPort,
      advertise: config.lanAdvertise,
      getBeaconPayload: () => ({
        serverName: config.serverName,
        activeTitle: config.activeTitle || 'wing',
        port: actualPort,
        lanUrls,
        startMode: world.startMode,
        aircraftCount: world.aircraft.length,
        humanCount: world.aircraft.filter((a) => a.controller === 'human').length,
        onlineClients: clients.size,
        rules: { ...world.rules },
      }),
      onChange: (servers) => {
        broadcastLobbyJson({ type: 'lanServers', servers, available: Boolean(discovery?.available) });
      },
    });
    await discovery.start();
  }

  startLoop();

  return {
    server,
    wss,
    world,
    inputManager,
    discovery,
    serverId,
    getConfig: () => ({ ...config }),
    configPath,
    lanUrls,
    port: actualPort,
    async close() {
      if (loopTimer) {
        clearInterval(loopTimer);
        loopTimer = null;
      }
      if (discovery) {
        await discovery.close();
        discovery = null;
      }
      for (const c of clients) {
        try {
          c.ws.terminate();
        } catch {
          // ignore
        }
      }
      clients.clear();
      inputManager.close();
      await new Promise((resolve) => wss.close(() => resolve()));
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const args = process.argv.slice(2);
  const flagOpen = args.includes('--open');
  const flagSolo = args.includes('--solo');
  const flagNoLan = args.includes('--no-lan');
  const portArg = args.find((a) => a.startsWith('--port='));
  const cliPort = portArg ? Number.parseInt(portArg.slice('--port='.length), 10) : undefined;
  const hasExplicitPort = Number.isInteger(cliPort) || (process.env.PORT !== undefined && process.env.PORT !== '');

  let gsRef = null;
  let restarting = false;
  createGameServer({
    port: Number.isInteger(cliPort) ? cliPort : undefined,
    configPath: DEFAULT_CONFIG_PATH,
    autoFallbackPort: !hasExplicitPort,
    lanAdvertise: flagNoLan ? false : null,
    initialPreset: flagSolo ? 'solo' : null,
    onRestart: async () => {
      if (restarting) return;
      restarting = true;
      try {
        await gsRef?.close();
      } catch {
        // ignore close errors during restart
      }
      const respawnArgs = [__filename, ...args.filter((a) => a !== '--open')];
      const child = spawn(process.execPath, respawnArgs, {
        cwd: ROOT_DIR,
        detached: true,
        stdio: 'inherit',
        env: { ...process.env, NO_OPEN: '1' },
      });
      child.unref?.();
      process.exit(0);
    },
  })
    .then((gs) => {
      gsRef = gs;
      const cfg = gs.getConfig();
      const localUrl = `http://localhost:${gs.port}/`;
      console.log('');
      console.log('=== BATTLE STATION : WING — LOBBY & DOGFIGHT SERVER ===');
      console.log(`Server Name     : ${cfg.serverName}`);
      console.log(`Config File     : ${gs.configPath}`);
      console.log(`Simulation tick : ${SIM_TICK_RATE} Hz`);
      console.log(`Start Mode      : ${gs.world.startMode.toUpperCase()}`);
      console.log(`LAN Discovery   : ${gs.discovery?.available ? (cfg.lanAdvertise ? 'ON (Broadcasting)' : 'SCAN ONLY (Private)') : 'UNAVAILABLE'}`);
      console.log(`Lobby (Local)   : ${localUrl}`);
      for (const u of gs.lanUrls) {
        console.log(`Lobby (LAN)     : ${u}`);
      }
      console.log(`Spectate        : http://localhost:${gs.port}/game.html?spectate=1`);
      console.log('');

      if ((flagOpen || cfg.autoOpenBrowser) && process.env.NO_OPEN !== '1') {
        openBrowserUrl(localUrl);
      }

      const shutdown = async () => {
        try {
          await gs.close();
        } finally {
          process.exit(0);
        }
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

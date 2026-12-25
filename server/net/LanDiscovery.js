import dgram from 'node:dgram';
import { normalizeStartMode } from '../../shared/terrainMath.js';
import os from 'node:os';
import { VALID_GAME_MODES } from '../../shared/gameModes.js';

export const DEFAULT_DISCOVERY_PORT = 41234;
export const MULTICAST_ADDR = '239.255.42.99';
export const MAGIC = 'PROP_DUEL_V1';
export const PEER_TTL_MS = 10000;

function ipv4ToInt(ip) {
  const parts = String(ip).split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function intToIpv4(num) {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join('.');
}

export function getBroadcastTargets() {
  const targets = new Set(['255.255.255.255', MULTICAST_ADDR, '127.0.0.1']);
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal || !info.address || !info.netmask) continue;
      const ipInt = ipv4ToInt(info.address);
      const maskInt = ipv4ToInt(info.netmask);
      if (ipInt === null || maskInt === null) continue;
      const bcast = (ipInt | (~maskInt >>> 0)) >>> 0;
      targets.add(intToIpv4(bcast));
    }
  }
  return Array.from(targets);
}

function peerSignature(p) {
  return JSON.stringify([
    p.serverId,
    p.serverName,
    p.url,
    p.port,
    p.startMode,
    p.aircraftCount,
    p.humanCount,
    p.onlineClients,
    p.rules || null,
  ]);
}

function sanitizePeerRules(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const downed = raw.downedMode === 'parachute' ? 'parachute' : 'rtb';
  const damageMode = raw.damageMode === 'uniform' || raw.damageMode === 'smoke' || raw.damageMode === 'part'
    ? raw.damageMode
    : (raw.enablePartDamage === false ? 'smoke' : 'part');
  return {
    allowAssist: raw.allowAssist !== false,
    allowLeadMarker: raw.allowLeadMarker !== false,
    enableStickyAim: Boolean(raw.enableStickyAim),
    enableGloc: raw.enableGloc !== false,
    allowSimpleHud: raw.allowSimpleHud !== false,
    allowRadar: raw.allowRadar !== false,
    damageMode,
    enablePartDamage: damageMode === 'part',
    downedMode: downed,
    enableLargeHitbox: raw.enableLargeHitbox !== false,
    enableBulletMagnetism: raw.enableBulletMagnetism !== false,
    enableLowHp: Boolean(raw.enableLowHp),
    enableInfiniteAmmo: Boolean(raw.enableInfiniteAmmo),
    enableDebugToolbar: Boolean(raw.enableDebugToolbar),
    matchTimeSec: Number.isFinite(raw.matchTimeSec) ? Math.max(0, Math.min(3600, Math.floor(raw.matchTimeSec))) : 0,
    killLimit: Number.isFinite(raw.killLimit) ? Math.max(0, Math.min(99, Math.floor(raw.killLimit))) : 0,
    gameMode: VALID_GAME_MODES.has(raw.gameMode) ? raw.gameMode : 'dogfight',
  };
}

function sanitizePeer(msg, rinfo) {
  const port = Number.parseInt(String(msg.port), 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const serverId = typeof msg.serverId === 'string' ? msg.serverId.slice(0, 64) : '';
  if (!serverId) return null;
  const lanUrls = Array.isArray(msg.lanUrls)
    ? msg.lanUrls.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u)).slice(0, 6)
    : [];
  const addr = rinfo?.address || '127.0.0.1';
  const url = addr !== '127.0.0.1' && addr !== '0.0.0.0'
    ? `http://${addr}:${port}/`
    : (lanUrls[0] || `http://127.0.0.1:${port}/`);
  return {
    serverId,
    serverName: typeof msg.serverName === 'string' ? msg.serverName.slice(0, 40) : `BATTLE STATION (${port})`,
    address: addr,
    port,
    url,
    lanUrls,
    startMode: normalizeStartMode(msg.startMode, 'air'),
    activeTitle: msg.activeTitle === 'tank' ? 'tank' : 'wing',
    aircraftCount: Number.isFinite(msg.aircraftCount) ? Math.max(0, Math.floor(msg.aircraftCount)) : 0,
    humanCount: Number.isFinite(msg.humanCount) ? Math.max(0, Math.floor(msg.humanCount)) : 0,
    onlineClients: Number.isFinite(msg.onlineClients) ? Math.max(0, Math.floor(msg.onlineClients)) : 0,
    rules: sanitizePeerRules(msg.rules),
    lastSeen: Date.now(),
  };
}

export class LanDiscovery {
  constructor({
    serverId,
    discoveryPort = DEFAULT_DISCOVERY_PORT,
    advertise = true,
    getBeaconPayload = () => ({}),
    onChange = null,
  } = {}) {
    this.serverId = serverId || `srv-${Math.random().toString(36).slice(2, 10)}`;
    this.discoveryPort = discoveryPort;
    this.advertise = Boolean(advertise);
    this.getBeaconPayload = getBeaconPayload;
    this.onChange = onChange;

    this.socket = null;
    this.available = false;
    this.peers = new Map();
    this.beaconTimer = null;
    this.pruneTimer = null;
    this.lastSig = '';
    this.closed = false;
  }

  async start() {
    if (this.socket || this.closed) return;
    try {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.socket = socket;

      await new Promise((resolve, reject) => {
        socket.once('error', reject);
        socket.bind(this.discoveryPort, '0.0.0.0', () => {
          socket.removeListener('error', reject);
          resolve();
        });
      });

      socket.on('error', () => {
        // Ignore transient network errors (e.g. Wi-Fi switching)
      });
      socket.on('message', (buf, rinfo) => this._handleMessage(buf, rinfo));

      try {
        socket.setBroadcast(true);
      } catch {
        // ignore
      }
      try {
        socket.setMulticastLoopback(true);
      } catch {
        // ignore
      }
      try {
        socket.setMulticastTTL(1);
      } catch {
        // ignore
      }
      try {
        socket.addMembership(MULTICAST_ADDR);
      } catch {
        // Multicast membership may fail on offline/restricted interfaces; broadcast still works
      }

      this.available = true;
      this.beaconTimer = setInterval(() => {
        if (this.advertise) this._sendBeacon();
      }, 2500);
      this.beaconTimer.unref?.();

      this.pruneTimer = setInterval(() => {
        this._pruneAndNotify();
      }, 3000);
      this.pruneTimer.unref?.();

      if (this.advertise) this._sendBeacon();
      this.probeNow();
    } catch {
      this.available = false;
      if (this.socket) {
        try {
          this.socket.close();
        } catch {
          // ignore
        }
        this.socket = null;
      }
    }
  }

  setAdvertise(enabled) {
    this.advertise = Boolean(enabled);
    if (this.available && this.advertise) {
      this._sendBeacon();
    }
  }

  _sendRaw(payload, destAddr, destPort = this.discoveryPort) {
    if (!this.socket || !this.available) return;
    try {
      const buf = Buffer.from(JSON.stringify(payload));
      this.socket.send(buf, 0, buf.length, destPort, destAddr, () => {});
    } catch {
      // ignore send errors on unreachable interfaces
    }
  }

  _buildBeacon() {
    const extra = this.getBeaconPayload?.() || {};
    return {
      magic: MAGIC,
      type: 'beacon',
      serverId: this.serverId,
      ts: Date.now(),
      ...extra,
    };
  }

  _sendBeacon(replyTarget = null) {
    if (!this.available || !this.advertise) return;
    const msg = this._buildBeacon();
    if (replyTarget?.address && replyTarget?.port) {
      this._sendRaw(msg, replyTarget.address, replyTarget.port);
    }
    for (const target of getBroadcastTargets()) {
      this._sendRaw(msg, target, this.discoveryPort);
    }
  }

  probeNow() {
    if (!this.available) return;
    const msg = {
      magic: MAGIC,
      type: 'probe',
      serverId: this.serverId,
      ts: Date.now(),
    };
    for (const target of getBroadcastTargets()) {
      this._sendRaw(msg, target, this.discoveryPort);
    }
  }

  _handleMessage(buf, rinfo) {
    let msg;
    try {
      msg = JSON.parse(buf.toString('utf8'));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.magic !== MAGIC) return;
    if (msg.serverId === this.serverId) return;

    if (msg.type === 'probe') {
      if (this.advertise) {
        this._sendBeacon(rinfo);
      }
      return;
    }

    if (msg.type === 'beacon') {
      const peer = sanitizePeer(msg, rinfo);
      if (!peer) return;
      this.peers.set(peer.serverId, peer);
      this._pruneAndNotify();
    }
  }

  _pruneAndNotify() {
    const now = Date.now();
    for (const [id, peer] of this.peers.entries()) {
      if (now - peer.lastSeen > PEER_TTL_MS) {
        this.peers.delete(id);
      }
    }
    const servers = this.getServers();
    const sig = servers.map(peerSignature).join('|');
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.onChange?.(servers);
    }
  }

  getServers() {
    const now = Date.now();
    const list = [];
    for (const [id, peer] of this.peers.entries()) {
      if (now - peer.lastSeen > PEER_TTL_MS) {
        this.peers.delete(id);
        continue;
      }
      list.push({ ...peer });
    }
    list.sort((a, b) => a.serverName.localeCompare(b.serverName) || a.url.localeCompare(b.url));
    return list;
  }

  async close() {
    this.closed = true;
    if (this.beaconTimer) {
      clearInterval(this.beaconTimer);
      this.beaconTimer = null;
    }
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    const sock = this.socket;
    this.socket = null;
    this.available = false;
    if (sock) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, 200);
        timer.unref?.();
        try {
          sock.close(finish);
        } catch {
          finish();
        }
      });
    }
  }
}

export async function discoverLanServers({
  timeoutMs = 1200,
  discoveryPort = DEFAULT_DISCOVERY_PORT,
} = {}) {
  const discovery = new LanDiscovery({
    serverId: `cli-${Math.random().toString(36).slice(2, 10)}`,
    discoveryPort,
    advertise: false,
  });
  await discovery.start();
  if (!discovery.available) {
    await discovery.close();
    return [];
  }
  discovery.probeNow();
  await new Promise((r) => setTimeout(r, Math.max(200, timeoutMs)));
  const servers = discovery.getServers();
  await discovery.close();
  return servers;
}

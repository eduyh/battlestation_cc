import { DEFAULT_DISCOVERY_PORT, discoverLanServers } from '../server/net/LanDiscovery.js';

const timeoutArg = process.argv.find((a) => a.startsWith('--timeout='));
const timeoutMs = timeoutArg ? Math.max(300, Number.parseInt(timeoutArg.slice('--timeout='.length), 10) || 1500) : 1500;
const portArg = process.argv.find((a) => a.startsWith('--port='));
const discoveryPort = portArg ? Number.parseInt(portArg.slice('--port='.length), 10) || DEFAULT_DISCOVERY_PORT : DEFAULT_DISCOVERY_PORT;

console.log(`Scanning LAN for BATTLE STATION servers (UDP port ${discoveryPort}, ${timeoutMs}ms)...`);
const servers = await discoverLanServers({ timeoutMs, discoveryPort });

if (servers.length === 0) {
  console.log('No BATTLE STATION servers found on LAN.');
  console.log('Start a host server with: npm start  (or double-click start.command / start.bat)');
} else {
  console.log(`\nFound ${servers.length} server(s):\n`);
  for (const s of servers) {
    console.log(`  - ${s.serverName}`);
    console.log(`      URL     : ${s.url}`);
    console.log(`      Mode    : ${s.startMode.toUpperCase()} | Slots: ${s.aircraftCount} (${s.humanCount} human) | Clients: ${s.onlineClients}`);
  }
  console.log('');
}

import { Injectable, Logger } from '@nestjs/common';
import { DockerService } from './docker.service.js';

@Injectable()
export class GatewayService {
  private readonly logger = new Logger(GatewayService.name);

  constructor(private readonly dockerService: DockerService) {}

  /**
   * Execute a gateway RPC call inside the container via `docker exec`.
   * The gateway binds to 127.0.0.1:18789 so it's only reachable from inside the container.
   * Uses Node 22 native WebSocket with full device auth (Ed25519 signed payload).
   */
  async rpcCall(
    containerId: string,
    method: string,
    params: unknown = {},
    timeoutMs = 15_000,
  ): Promise<unknown> {
    const script = `
const crypto = require('crypto');
const fs = require('fs');
const method = ${JSON.stringify(method)};
const params = ${JSON.stringify(params)};
const timer = setTimeout(() => { process.stderr.write('timeout'); process.exit(1); }, ${timeoutMs});
const fail = (msg) => { clearTimeout(timer); process.stderr.write(msg); process.exit(1); };

const home = process.env.HOME || '/home/botuser';
let device, deviceAuth;
try {
  device = JSON.parse(fs.readFileSync(home + '/.openclaw/identity/device.json', 'utf-8'));
  deviceAuth = JSON.parse(fs.readFileSync(home + '/.openclaw/identity/device-auth.json', 'utf-8'));
} catch (e) { fail('failed to read device identity: ' + e.message); }

// Read token from paired.json first (gateway writes rotated tokens there),
// fall back to device-auth.json (written at bootstrap).
let operatorToken;
try {
  const paired = JSON.parse(fs.readFileSync(home + '/.openclaw/devices/paired.json', 'utf-8'));
  for (const d of Object.values(paired)) {
    const t = d?.tokens?.operator?.token;
    if (t) { operatorToken = t; break; }
  }
} catch {}
if (!operatorToken) operatorToken = deviceAuth.tokens?.operator?.token;
if (!operatorToken) fail('no operator token found');

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
function b64url(buf) {
  return buf.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}
const spki = crypto.createPublicKey(device.publicKeyPem).export({ type: 'spki', format: 'der' });
const pubRaw = (spki.length === ED25519_SPKI_PREFIX.length + 32 &&
  spki.subarray(0, ED25519_SPKI_PREFIX.length).equals(ED25519_SPKI_PREFIX))
  ? spki.subarray(ED25519_SPKI_PREFIX.length) : spki;
const publicKeyB64 = b64url(pubRaw);

const allScopes = ['operator.read', 'operator.admin', 'operator.approvals', 'operator.pairing'];
const signedAtMs = Date.now();
const payload = ['v1', device.deviceId, 'cli', 'backend', 'operator',
  allScopes.join(','), String(signedAtMs), operatorToken].join('|');
const signature = b64url(crypto.sign(null, Buffer.from(payload, 'utf8'),
  crypto.createPrivateKey(device.privateKeyPem)));

const ws = new WebSocket('ws://127.0.0.1:18789');
let connected = false;

ws.addEventListener('error', (e) => fail(e.message || 'ws error'));
ws.addEventListener('open', () => {
  ws.send(JSON.stringify({
    type: 'req', id: crypto.randomUUID(), method: 'connect',
    params: {
      minProtocol: 3, maxProtocol: 3,
      client: { id: 'cli', version: '1.0.0', platform: 'linux', mode: 'backend' },
      auth: { token: operatorToken },
      role: 'operator', scopes: allScopes,
      device: { id: device.deviceId, publicKey: publicKeyB64, signature, signedAt: signedAtMs }
    }
  }));
});
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.type === 'event') return;

  if (!connected && msg.type === 'res') {
    if (!msg.ok) { fail('connect rejected: ' + JSON.stringify(msg.error || {})); return; }
    connected = true;
    ws.send(JSON.stringify({ type: 'req', id: crypto.randomUUID(), method, params }));
    return;
  }

  if (connected && msg.type === 'res') {
    clearTimeout(timer);
    if (msg.ok) { process.stdout.write(JSON.stringify(msg.payload || {})); process.exit(0); }
    else { fail('rpc error: ' + JSON.stringify(msg.error || {})); }
    return;
  }
});
ws.addEventListener('close', () => fail('ws closed'));
`.trim();

    const output = await this.dockerService.execInContainer(
      containerId,
      ['node', '-e', script],
      timeoutMs + 5_000,
    );

    try {
      return JSON.parse(output) as unknown;
    } catch {
      this.logger.warn(`Gateway RPC returned non-JSON output: ${output.slice(0, 500)}`);
      throw new Error(`Gateway RPC returned invalid response: ${output.slice(0, 500)}`);
    }
  }
}

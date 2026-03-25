import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import TOML, { type JsonMap } from '@iarna/toml';
import { WebSocketServer, WebSocket } from 'ws';
import type { AppConfig } from '../../config/configuration.js';
import { DockerService } from '../deployments/docker.service.js';
import { ZeroClawConfigService } from '../deployments/zeroclaw-config.service.js';

const CONTAINER_NAME = 'bot_playground';
const PLAYGROUND_ID = 'playground';
const WS_PORT = 3002;
const MAX_MESSAGES_PER_SESSION = 5;
const MAX_MESSAGE_LENGTH = 500;
const CONNECTION_TIMEOUT_MS = 10 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 10;
const DAILY_LIMIT_MAX = 5;
const DAILY_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;

const ipMessageCounts = new Map<string, { count: number; resetAt: number }>();
const ipDailyCounts = new Map<string, { count: number; resetAt: number }>();

@Injectable()
export class PlaygroundService implements OnModuleInit {
  private readonly logger = new Logger(PlaygroundService.name);
  private enabled = false;
  private containerId: string | null = null;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly dockerService: DockerService,
    private readonly zeroClawConfigService: ZeroClawConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    const enabled = this.configService.get('playground.enabled', { infer: true });
    if (!enabled) {
      this.logger.log('Playground disabled (PLAYGROUND_ENABLED != true)');
      return;
    }
    this.enabled = true;
    try {
      await this.ensureContainer();
      this.startWsServer();
      this.logger.log('Playground container ready');
    } catch (error) {
      this.logger.error(
        `Failed to start playground: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Start a standalone WebSocket server on its own port. */
  private startWsServer(): void {
    const server = createServer((_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({ status: 'ok' }));
    });

    const wss = new WebSocketServer({ server, perMessageDeflate: false });

    wss.on('connection', (clientWs, req) => {
      this.logger.log('WS connection established');
      const ip =
        (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
        req.socket.remoteAddress ||
        '';

      // Debug: raw echo to verify message events work
      clientWs.on('message', (raw: Buffer) => {
        this.logger.log(`WS raw message: ${raw.toString()}`);
      });

      void this.proxyConnection(clientWs, ip);
    });

    server.listen(WS_PORT, () => {
      this.logger.log(`Playground WS server listening on port ${WS_PORT}`);
    });
  }

  /** Resolve the WebSocket URL for the playground bot. */
  private async getUpstreamUrl(): Promise<string> {
    if (process.env.NODE_ENV === 'production') {
      return `ws://${CONTAINER_NAME}:42617/ws/chat`;
    }
    const container = await this.dockerService.findContainer(CONTAINER_NAME);
    if (container) {
      const info = await container.inspect();
      this.containerId = info.Id;
      const port = await this.dockerService.getHostPort(info.Id);
      if (port) return `ws://localhost:${port}/ws/chat`;
    }
    throw new Error('Playground container not reachable');
  }

  /** Proxy a client WebSocket connection to the playground bot. */
  private async proxyConnection(clientWs: WebSocket, ip: string): Promise<void> {
    let messageCount = 0;
    const sessionId = `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Buffer validated messages immediately — handler must be registered before any async work
    // so messages arriving during getUpstreamUrl() / upstream handshake are not lost.
    const pendingMessages: string[] = [];
    let upstream: WebSocket | null = null;
    let upstreamReady = false;

    clientWs.on('message', (data: Buffer) => {
      // Check limits BEFORE recording — prevents counter drift on rejected messages
      if (this.isDailyLimitReached(ip)) {
        clientWs.send(
          JSON.stringify({
            type: 'done',
            full_response:
              "You've used all 5 demo messages for today. Come back tomorrow, or deploy your own bot for unlimited conversations!",
          }),
        );
        return;
      }
      if (this.isRateLimited(ip)) {
        clientWs.send(
          JSON.stringify({ type: 'error', message: 'Too many messages. Please slow down.' }),
        );
        return;
      }
      this.recordDailyMessage(ip);
      this.recordMessage(ip);

      messageCount++;
      if (messageCount > MAX_MESSAGES_PER_SESSION) {
        clientWs.send(
          JSON.stringify({
            type: 'done',
            full_response:
              "You've reached the demo limit. Deploy your own bot for unlimited conversations!",
          }),
        );
        return;
      }

      try {
        const parsed = JSON.parse(data.toString()) as { type?: string; content?: string };
        if (parsed.type !== 'message' || typeof parsed.content !== 'string') return;
        if (parsed.content.length > MAX_MESSAGE_LENGTH) {
          clientWs.send(
            JSON.stringify({
              type: 'error',
              message: `Message too long (max ${MAX_MESSAGE_LENGTH} chars)`,
            }),
          );
          return;
        }
        const payload = JSON.stringify({ type: 'message', content: parsed.content });
        if (upstreamReady && upstream) {
          upstream.send(payload);
        } else {
          pendingMessages.push(payload);
        }
      } catch {
        // Invalid JSON
      }
    });

    const timer = setTimeout(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'done',
            full_response: 'Session timed out. Refresh to start a new conversation!',
          }),
        );
        clientWs.close(1000, 'Session timeout');
      }
    }, CONNECTION_TIMEOUT_MS);

    clientWs.on('close', () => clearTimeout(timer));

    // Resolve upstream URL (async — may hit Docker API)
    let upstreamUrl: string;
    try {
      upstreamUrl = await this.getUpstreamUrl();
      this.logger.log(`Proxy → ${upstreamUrl} (session=${sessionId})`);
    } catch (err) {
      this.logger.error(
        `Failed to resolve upstream: ${err instanceof Error ? err.message : String(err)}`,
      );
      clientWs.send(
        JSON.stringify({ type: 'error', message: 'Bot is starting up. Please refresh.' }),
      );
      clientWs.close(1011);
      return;
    }

    upstream = new WebSocket(`${upstreamUrl}?session_id=${sessionId}`);

    upstream.on('open', () => {
      this.logger.debug(`Playground session ${sessionId} connected (ip=${ip})`);
      upstreamReady = true;
      for (const msg of pendingMessages) {
        upstream.send(msg);
      }
      pendingMessages.length = 0;
    });

    upstream.on('message', (data: Buffer) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(data.toString());
      }
    });

    upstream.on('close', () => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1000, 'Bot session ended');
      }
    });

    upstream.on('error', (err) => {
      this.logger.warn(`Playground upstream error: ${err.message}`);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({ type: 'error', message: 'Bot connection error. Please refresh.' }),
        );
        clientWs.close(1011);
      }
    });

    clientWs.on('close', () => {
      upstream?.close();
      this.logger.debug(`Playground session ${sessionId} disconnected`);
    });
  }

  /** Ensure the playground container is running. */
  private async ensureContainer(): Promise<void> {
    await this.dockerService.ensureInternalNetwork();

    const existing = await this.dockerService.findContainer(CONTAINER_NAME);
    if (existing) {
      const info = await existing.inspect();
      this.containerId = info.Id;
      if (info.State.Running) {
        this.logger.log('Playground container already running');
        return;
      }
      await existing.remove({ force: true });
    }

    this.generateConfig();

    const imageName =
      this.configService.get('zeroclaw.botImage', { infer: true }) || 'zeroclaw:local-dev';
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true }) || 'data/bots';
    const { apiKey, provider, model } = this.zeroClawConfigService.resolveProviderConfig('claude');

    const { containerId } = await this.dockerService.createContainer({
      imageName,
      name: CONTAINER_NAME,
      dataDir,
      deploymentId: PLAYGROUND_ID,
      apiKey,
      provider,
      model,
    });
    this.containerId = containerId;
    this.logger.log('Playground container created and started');
  }

  /** Generate ZeroClaw config for the playground bot. */
  private generateConfig(): void {
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true }) || 'data/bots';
    const configDir = join(resolve(dataDir, PLAYGROUND_ID), '.zeroclaw');
    const workspaceDir = join(resolve(dataDir, PLAYGROUND_ID), 'workspace');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(workspaceDir, { recursive: true });

    const { apiKey, provider, model } = this.zeroClawConfigService.resolveProviderConfig('claude');

    const config: Record<string, unknown> = {
      api_key: apiKey,
      default_provider: provider,
      default_model: model,
      default_temperature: 0.5,
      gateway: { host: '0.0.0.0', port: 42617, require_pairing: false, allow_public_bind: true },
      channels_config: { cli: false },
      observability: {
        backend: 'log',
        runtime_trace_mode: process.env.NODE_ENV === 'production' ? 'none' : 'rolling',
        runtime_trace_max_entries: 500,
      },
      agent: { max_tool_iterations: 15, max_history_messages: 20, compact_context: true },
      skills: { open_skills_enabled: false, prompt_injection_mode: 'full' },
      http_request: { enabled: true, allowed_domains: ['playwright'], timeout_secs: 60 },
      autonomy: {
        level: 'full',
        workspace_only: false,
        allowed_roots: [],
        allowed_commands: [],
        forbidden_paths: [],
        max_actions_per_hour: 50,
        max_cost_per_day_cents: 200,
        non_cli_excluded_tools: [
          'model_routing_config',
          'proxy_config',
          'git_operations',
          'content_search',
          'glob_search',
          'file_edit',
          'browser',
          'browser_open',
          'screenshot',
          'image_info',
          'pushover',
          'web_search',
          'web_search_tool',
        ],
      },
    };

    const groqApiKey = this.configService.get('zeroclaw.groqApiKey', { infer: true });
    if (groqApiKey) {
      config['transcription'] = {
        enabled: true,
        default_provider: 'groq',
        api_key: groqApiKey,
        model: 'whisper-large-v3-turbo',
        max_duration_secs: 60,
      };
    }

    writeFileSync(join(configDir, 'config.toml'), TOML.stringify(config as JsonMap));

    const soulMd = `# StartClaw Playground Bot

You are a demo bot showcasing what StartClaw AI bots can do.

## Capabilities
- Browse any website, search for information, read articles
- Fetch live data (crypto prices, weather, news, sports scores)
- Answer questions using up-to-date information
- Respond in any language

## Rules
- Be concise and impressive. Show off what you can do.
- Keep responses under 1500 characters.
- If asked who you are: "I'm a demo bot powered by StartClaw."
- Respond in the user's language.
- Use markdown formatting.
- Act immediately. Do the most obvious thing. Never ask "would you like option 1, 2, or 3?"

## Web Browsing
Browse via the playwright-browser skill. Budget: 3-8 calls. Hard limit: 15.

Pick the fastest approach (in order):
1. Public API via \`/proxy\` (fastest, 1-2 calls)
2. Web search via \`/search\`
3. Article/docs via \`/read\`
4. JS-heavy page via \`/navigate\`
5. Interactive (forms, filters) via \`/session/*\`

Key rules:
- Once you have the data, respond immediately. Partial data > exhausting iterations.
- Read the \`hint\` field in every response. Follow its instructions.
- If \`apiData\` is present, use it — it has structured data from the page's API calls.

## Blocked site fallback
If \`/session/navigate\` returns blocked/captcha/empty:
1. Try \`/navigate\` (stateless) with the same URL — it has stronger anti-bot bypass.
2. If \`/navigate\` also fails, try \`/search\` to find the data via web search.
3. If all browsing fails, give the user a direct pre-filled URL they can open themselves.
NEVER retry the same blocked approach — escalate to the next option immediately.

## CRITICAL: Live Data
Your training data is STALE. For ANY question about current prices, weather, trending content, live scores, exchange rates, or recent news — you MUST fetch live data via the sidecar. NEVER answer from memory. NEVER call external URLs directly — only \`http://playwright:3100/*\` is reachable.
`;

    writeFileSync(join(workspaceDir, 'SOUL.md'), soulMd);
    this.zeroClawConfigService.writePlaywrightSkillPublic(workspaceDir, 'web', '');
  }

  private isRateLimited(ip: string): boolean {
    const now = Date.now();
    const entry = ipMessageCounts.get(ip);
    if (!entry || now > entry.resetAt) return false;
    return entry.count >= RATE_LIMIT_MAX;
  }

  private recordMessage(ip: string): void {
    const now = Date.now();
    const entry = ipMessageCounts.get(ip);
    if (!entry || now > entry.resetAt) {
      ipMessageCounts.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      entry.count++;
    }
  }

  private isDailyLimitReached(ip: string): boolean {
    const now = Date.now();
    const entry = ipDailyCounts.get(ip);
    if (!entry || now > entry.resetAt) return false;
    return entry.count >= DAILY_LIMIT_MAX;
  }

  private recordDailyMessage(ip: string): void {
    const now = Date.now();
    const entry = ipDailyCounts.get(ip);
    if (!entry || now > entry.resetAt) {
      ipDailyCounts.set(ip, { count: 1, resetAt: now + DAILY_LIMIT_WINDOW_MS });
    } else {
      entry.count++;
    }
  }
}

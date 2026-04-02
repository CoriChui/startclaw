import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync, writeFileSync, chmodSync, chownSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import TOML, { type JsonMap } from '@iarna/toml';
import type { AppConfig } from '../../config/configuration.js';

interface GenerateConfigParams {
  deploymentId: string;
  botName: string;
  model: string;
  platform: string;
  platformToken: string;
  slackAppToken?: string | null;
  whatsappPhoneNumberId?: string | null;
  systemPrompt?: string | null;
  soulMd?: string | null;
  userMd?: string | null;
  ownerChatId?: string | null;
}

interface GenerateConfigResult {
  nodeControlToken: string;
}

/** Model ID → provider model name mapping. */
const MODEL_MAP: Record<string, string> = {
  claude: 'anthropic/claude-haiku-4.5',
  gpt: 'openai/gpt-5-mini',
  gemini: 'google/gemini-3.1-flash-lite-preview',
  deepseek: 'deepseek/deepseek-v3.2',
  minimax: 'minimax/minimax-m2.7-highspeed',
};

/** OpenRouter model → Anthropic direct API model name. */
const ANTHROPIC_MODEL_MAP: Record<string, string> = {
  'anthropic/claude-haiku-4.5': 'claude-haiku-4-5-20251001',
  'anthropic/claude-sonnet-4': 'claude-sonnet-4-20250514',
  'anthropic/claude-sonnet-4.5': 'claude-sonnet-4-5',
  'anthropic/claude-opus-4': 'claude-opus-4-20250514',
};

@Injectable()
export class ZeroClawConfigService {
  private readonly logger = new Logger(ZeroClawConfigService.name);

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  /** Generate a ZeroClaw config.toml and workspace files for a deployment. */
  generateConfig(params: GenerateConfigParams): GenerateConfigResult {
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
    const deployDir = join(dataDir, params.deploymentId);
    const configDir = join(deployDir, '.zeroclaw');
    const workspaceDir = join(deployDir, 'workspace');
    mkdirSync(configDir, { recursive: true, mode: 0o700 });
    mkdirSync(workspaceDir, { recursive: true });

    // Bot containers run as uid 65534 (nobody) — ensure writable
    try {
      chownSync(deployDir, 65534, 65534);
      chownSync(configDir, 65534, 65534);
      chownSync(workspaceDir, 65534, 65534);
    } catch {
      // chown fails when not running as root (local dev) — safe to ignore
    }

    // Shared screenshots volume — writable by Playwright sidecar (runs as uid 1001)
    const screenshotsDir = join(dataDir, '..', 'screenshots');
    mkdirSync(screenshotsDir, { recursive: true, mode: 0o777 });

    const nodeControlToken = randomBytes(32).toString('hex');
    const config = this.buildConfig(params);
    const tomlStr = TOML.stringify(config as JsonMap);

    const configPath = join(configDir, 'config.toml');
    writeFileSync(configPath, tomlStr, { encoding: 'utf-8', mode: 0o600 });

    // Write system prompt to SOUL.md in workspace (ZeroClaw loads it from there)
    this.writeWorkspaceFiles(workspaceDir, params);

    try {
      // ZeroClaw dev image runs as uid 65534 (nobody) — ensure the data dir is writable
      execSync(`chown -R 65534:65534 ${JSON.stringify(deployDir)}`);
      chmodSync(deployDir, 0o700);
    } catch {
      // chown/chmod may fail in dev without root — safe to skip
    }

    this.logger.log(`Generated ZeroClaw config for deployment ${params.deploymentId}`);
    return { nodeControlToken };
  }

  /**
   * Set up the shared bot — writes config.toml, SOUL.md, and SKILL.md.
   * Called at API startup and when config needs regeneration.
   */
  setupSharedBot(dataDir: string): void {
    const botToken = this.configService.get('sharedBotToken', { infer: true });
    if (!botToken) {
      this.logger.warn('SHARED_BOT_TOKEN not set — skipping shared bot setup');
      return;
    }

    const configDir = join(dataDir, '.zeroclaw');
    const workspaceDir = join(dataDir, 'workspace');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(workspaceDir, { recursive: true });

    // Write config.toml
    const configToml = this.buildSharedBotConfigToml();
    writeFileSync(join(configDir, 'config.toml'), configToml, 'utf-8');

    // Write SOUL.md (shared bot uses telegram platform, generic bot name)
    const sharedParams: GenerateConfigParams = {
      deploymentId: 'shared-bot',
      botName: 'AI Assistant',
      model: 'claude',
      platform: 'telegram',
      platformToken: botToken,
    };
    const soul = this.buildSoulMd(sharedParams);
    writeFileSync(join(workspaceDir, 'SOUL.md'), soul, 'utf-8');

    // Write SKILL.md (playwright-browser skill)
    const screenshotBaseUrl = this.getScreenshotBaseUrl();
    this.writePlaywrightSkill(workspaceDir, 'telegram', screenshotBaseUrl);

    this.logger.log(`Shared bot configured at ${dataDir}`);
  }

  /** Generate config.toml content for the shared bot. */
  private buildSharedBotConfigToml(): string {
    const botToken = this.configService.get('sharedBotToken', { infer: true });
    const callbackSecret = this.configService.get('sharedBotCallbackSecret', { infer: true });
    const anthropicKey = this.configService.get('zeroclaw.anthropicApiKey', { infer: true });

    const config: Record<string, unknown> = {
      api_key: anthropicKey,
      default_provider: 'anthropic',
      default_model: 'claude-haiku-4-5-20251001',
      default_temperature: 0.3,
      gateway: {
        host: '0.0.0.0',
        port: 42617,
        require_pairing: false,
        allow_public_bind: true,
      },
      observability: {
        backend: 'prometheus',
        runtime_trace_mode: 'rolling',
        runtime_trace_max_entries: 5000,
      },
      channels_config: {
        cli: false,
        telegram: {
          bot_token: botToken,
          allowed_users: [],
          stream_mode: 'partial',
        },
      },
      external_auth: {
        // Always use Docker-internal URL (shared-bot runs in Docker alongside redis)
        redis_url: 'redis://redis:6379',
        api_callback_url: process.env.SHARED_BOT_API_CALLBACK_URL || 'http://api:3000',
        cache_ttl_secs: 300,
        unauthorized_message: 'To use this bot, subscribe at https://startclaw.ai',
        callback_secret: callbackSecret,
      },
      web_search: { enabled: false },
      agent: {
        max_tool_iterations: 15,
        max_history_messages: 20,
        compact_context: true,
      },
      skills: { open_skills_enabled: false, prompt_injection_mode: 'full' },
      http_request: {
        enabled: true,
        allowed_domains: ['playwright'],
        timeout_secs: 60,
      },
      autonomy: {
        level: 'full',
        workspace_only: false,
        allowed_roots: ['/zeroclaw-data/workspace/screenshots'],
        allowed_commands: [
          'ls',
          'cat',
          'cp',
          'grep',
          'find',
          'echo',
          'pwd',
          'wc',
          'head',
          'tail',
          'date',
          'sort',
          'uniq',
          'python3',
          'python',
          'node',
          'git',
        ],
        forbidden_paths: [],
        max_actions_per_hour: 100,
        max_cost_per_day_cents: 1000,
        non_cli_excluded_tools: [
          'model_routing_config',
          'model_switch',
          'proxy_config',
          'git_operations',
          'content_search',
          'glob_search',
          'file_edit',
          'backup',
          'claude_code',
          'claude_code_runner',
          'codex_cli',
          'opencode_cli',
          'gemini_cli',
          'cli_discovery',
          'browser',
          'browser_open',
          'browser_delegate',
          'screenshot',
          'image_info',
          'web_fetch',
          'text_browser',
          'hardware_board_info',
          'hardware_memory_map',
          'hardware_memory_read',
          'mcp_client',
          'mcp_deferred',
          'mcp_protocol',
          'mcp_tool',
          'mcp_transport',
          'sop_advance',
          'sop_approve',
          'sop_execute',
          'sop_list',
          'sop_status',
          'swarm',
          'delegate',
          'node_capabilities',
          'node_tool',
          'cloud_ops',
          'cloud_patterns',
          'security_ops',
          'knowledge_tool',
          'tool_search',
          'workspace_tool',
          'project_intel',
          'data_management',
          'sessions',
          'verifiable_intent',
          'read_skill',
          'schedule',
          'calculator',
          'canvas',
          'llm_task',
          'pushover',
          'web_search',
          'web_search_tool',
        ],
      },
      transcription: {
        enabled: true,
        default_provider: 'groq',
        api_key: this.configService.get('zeroclaw.groqApiKey', { infer: true }),
        model: 'whisper-large-v3-turbo',
        max_duration_secs: 60,
      },
    };

    return TOML.stringify(config as JsonMap);
  }

  private buildConfig(params: GenerateConfigParams): Record<string, unknown> {
    const modelId = this.resolveModel(params.model);

    // Use direct provider APIs for prompt caching, OpenRouter as fallback
    const isAnthropicModel = modelId.startsWith('anthropic/');
    const isMoonshotModel = modelId.startsWith('moonshot-intl/') || modelId.startsWith('moonshot/');
    const isMinimaxModel = modelId.startsWith('minimax/');
    const isOpenaiModel = modelId.startsWith('openai/');
    const isGoogleModel = modelId.startsWith('google/');
    const _isDeepseekModel = modelId.startsWith('deepseek/');
    const anthropicKey = this.configService.get('zeroclaw.anthropicApiKey', { infer: true });
    const openrouterKey = this.configService.get('zeroclaw.openrouterApiKey', { infer: true });
    const moonshotKey = this.configService.get('zeroclaw.moonshotApiKey', { infer: true });
    const minimaxKey = this.configService.get('zeroclaw.minimaxApiKey', { infer: true });
    const openaiKey = this.configService.get('zeroclaw.openaiApiKey', { infer: true });
    const googleKey = this.configService.get('zeroclaw.googleAiApiKey', { infer: true });
    const useAnthropicDirect = isAnthropicModel && !!anthropicKey;
    const useMoonshotDirect = isMoonshotModel && !!moonshotKey;
    const useMinimaxDirect = isMinimaxModel && !!minimaxKey;
    const useOpenaiDirect = isOpenaiModel && !!openaiKey;
    const useGoogleDirect = isGoogleModel && !!googleKey;

    let provider: string;
    let apiKey: string;
    let model: string;
    if (useAnthropicDirect) {
      provider = 'anthropic';
      apiKey = anthropicKey;
      model = ANTHROPIC_MODEL_MAP[modelId] ?? modelId.replace('anthropic/', '');
    } else if (useMoonshotDirect) {
      provider = 'moonshot-intl';
      apiKey = moonshotKey;
      model = modelId.replace(/^moonshot(-intl)?\//, '');
    } else if (useOpenaiDirect) {
      provider = 'openai';
      apiKey = openaiKey;
      model = modelId.replace('openai/', '');
    } else if (useGoogleDirect) {
      provider = 'gemini';
      apiKey = googleKey;
      model = modelId.replace('google/', '');
    } else if (useMinimaxDirect) {
      provider = 'custom:https://api.minimax.io/v1';
      apiKey = minimaxKey;
      model = modelId.replace('minimax/', '');
    } else {
      provider = 'openrouter';
      apiKey = openrouterKey;
      model = modelId;
    }

    const config: Record<string, unknown> = {
      // Top-level fields (default_temperature is required by ZeroClaw)
      api_key: apiKey,
      default_provider: provider,
      default_model: model,
      default_temperature: isMoonshotModel ? 0.6 : isMinimaxModel ? 0.15 : 0.3,
      gateway: {
        host: '0.0.0.0',
        port: 42617,
        require_pairing: false,
        allow_public_bind: true,
      },
    };

    // Observability: enable Prometheus metrics + rolling runtime trace for usage tracking
    config['observability'] = {
      backend: 'prometheus',
      runtime_trace_mode: 'rolling',
      runtime_trace_max_entries: 5000,
    };

    // Channel configuration (cli is required by ZeroClaw schema)
    const channelConfig = this.buildChannelConfig(params);
    config['channels_config'] = { cli: false, ...channelConfig };

    // Composio: no native tool — bot uses sidecar /proxy to call Composio API
    // (truncation prevents 500KB+ payloads from blowing up context)

    // Web search disabled — bot uses sidecar /search endpoint (SearXNG → Brave fallback).
    // Having both enabled causes double API calls with the same key → rate limits.
    config['web_search'] = { enabled: false };

    // Agent settings: control iteration and context limits.
    // System prompt ~1.7K tokens. Session interactions ~150-250 tokens per tool result
    // (summary-first + diff mode). Stateless /navigate still up to 3K tokens.
    // Budget: 1.7K sys + 20 history × ~800 avg + 15 iters × 3K = ~63K << 200K.
    config['agent'] = {
      max_tool_iterations: isMinimaxModel ? 8 : 15,
      max_history_messages: 20,
      compact_context: true,
    };

    // Skills: "full" inlines skill instructions in system prompt so the model doesn't
    // waste iterations discovering skills. open_skills require git — disabled.
    config['skills'] = { open_skills_enabled: false, prompt_injection_mode: 'full' };

    // Playwright sidecar: enable http_request tool
    // Only allow the sidecar domain — forces all requests through /proxy, /read, etc.
    // which compact responses to prevent context blowup (direct calls return raw HTML/JSON).
    config['http_request'] = {
      enabled: true,
      allowed_domains: ['playwright'],
      timeout_secs: 60,
    };

    // Autonomy: allow access to /screenshots shared volume for Playwright screenshot delivery
    // Exclude tools the bot doesn't need — each tool schema costs ~100-500 tokens in system prompt.
    // Bot only needs: http_request (sidecar), memory_store/recall/forget, web_search.
    config['autonomy'] = {
      level: 'full',
      workspace_only: false,
      allowed_roots: ['/zeroclaw-data/workspace/screenshots'],
      allowed_commands: [
        // Read-only utilities (safe in container environment)
        'ls',
        'cat',
        'cp',
        'grep',
        'find',
        'echo',
        'pwd',
        'wc',
        'head',
        'tail',
        'date',
        'sort',
        'uniq',
        // Scripting — useful for data processing, file transformations, calculations
        'python3',
        'python',
        'node',
        // Version control (reading only — workspace has no remote)
        'git',
      ],
      forbidden_paths: [],
      max_actions_per_hour: 100,
      max_cost_per_day_cents: 1000,
      non_cli_excluded_tools: [
        // Dev/CLI tools — not in bot container
        'model_routing_config',
        'model_switch',
        'proxy_config',
        'git_operations',
        'content_search',
        'glob_search',
        'file_edit',
        'backup',
        'claude_code',
        'claude_code_runner',
        'codex_cli',
        'opencode_cli',
        'gemini_cli',
        'cli_discovery',
        // Browser/web — replaced by http_request → sidecar
        'browser',
        'browser_open',
        'browser_delegate',
        'screenshot',
        'image_info',
        'web_fetch',
        'text_browser',
        // Hardware/IoT — not in container
        'hardware_board_info',
        'hardware_memory_map',
        'hardware_memory_read',
        // MCP — no MCP servers configured
        'mcp_client',
        'mcp_deferred',
        'mcp_protocol',
        'mcp_tool',
        'mcp_transport',
        // SOP workflow — enterprise feature, not for chat bots
        'sop_advance',
        'sop_approve',
        'sop_execute',
        'sop_list',
        'sop_status',
        // Multi-agent — spawns processes, not for managed bots
        'swarm',
        'delegate',
        // Node/cloud/security — infrastructure tools
        'node_capabilities',
        'node_tool',
        'cloud_ops',
        'cloud_patterns',
        'security_ops',
        // Meta/utility — overkill for chat bots (memory_store/recall covers knowledge needs)
        'knowledge_tool',
        'tool_search',
        'workspace_tool',
        'project_intel',
        'data_management',
        'sessions',
        'verifiable_intent',
        // Skills — already inlined via prompt_injection_mode: 'full'
        'read_skill',
        // Redundant
        'schedule',
        'calculator',
        'canvas',
        'llm_task',
        'pushover',
        // Overlap with sidecar (sidecar /image-generate and /search are better)
        'image_gen',
        'weather_tool',
        'weather',
        // SaaS tools — not configured on platform (users use Composio instead)
        'linkedin',
        'linkedin_client',
        'discord_search',
        'jira_tool',
        'notion_tool',
        'google_workspace',
        // report_templates, schema, skill_http, skill_tool are framework helpers (not tools)
        // web_search disabled via [web_search] enabled=false
        // KEPT: http_request, file_read, file_write, pdf_read, shell, composio,
        //   memory_store/recall/forget/purge, cron_add/list/remove/run/update,
        //   ask_user, poll, reaction
      ],
    };

    // Voice transcription via Groq Whisper (free, supports 99 languages, auto-detect)
    const groqApiKey = this.configService.get('zeroclaw.groqApiKey', { infer: true });
    if (groqApiKey) {
      config['transcription'] = {
        enabled: true,
        default_provider: 'groq',
        api_key: groqApiKey,
        model: 'whisper-large-v3-turbo',
        max_duration_secs: 86400, // 24h — effectively no limit (Groq caps at 25MB file size)
      };
    }

    return config;
  }

  resolveModel(model: string): string {
    return MODEL_MAP[model] ?? model;
  }

  /** Resolve provider, API key, and model name for a given short model ID. */
  resolveProviderConfig(model: string): { apiKey: string; provider: string; model: string } {
    const modelId = this.resolveModel(model);
    const isAnthropicModel = modelId.startsWith('anthropic/');
    const isMoonshotModel = modelId.startsWith('moonshot-intl/') || modelId.startsWith('moonshot/');
    const anthropicKey = this.configService.get('zeroclaw.anthropicApiKey', { infer: true });
    const openrouterKey = this.configService.get('zeroclaw.openrouterApiKey', { infer: true });
    const moonshotKey = this.configService.get('zeroclaw.moonshotApiKey', { infer: true });

    if (isAnthropicModel && !!anthropicKey) {
      return {
        apiKey: anthropicKey,
        provider: 'anthropic',
        model: ANTHROPIC_MODEL_MAP[modelId] ?? modelId.replace('anthropic/', ''),
      };
    }
    if (isMoonshotModel && !!moonshotKey) {
      return {
        apiKey: moonshotKey,
        provider: 'moonshot-intl',
        model: modelId.replace(/^moonshot(-intl)?\//, ''),
      };
    }
    const isOpenaiModel = modelId.startsWith('openai/');
    const openaiKey = this.configService.get('zeroclaw.openaiApiKey', { infer: true });
    if (isOpenaiModel && !!openaiKey) {
      return {
        apiKey: openaiKey,
        provider: 'openai',
        model: modelId.replace('openai/', ''),
      };
    }
    const isMinimaxModel = modelId.startsWith('minimax/');
    const minimaxKey = this.configService.get('zeroclaw.minimaxApiKey', { infer: true });
    if (isMinimaxModel && !!minimaxKey) {
      return {
        apiKey: minimaxKey,
        provider: 'custom:https://api.minimax.io/v1',
        model: modelId.replace('minimax/', ''),
      };
    }
    return {
      apiKey: openrouterKey,
      provider: 'openrouter',
      model: modelId,
    };
  }

  /** Write system prompt and personality files to the workspace directory. */
  private writeWorkspaceFiles(workspaceDir: string, params: GenerateConfigParams): void {
    const soul = this.buildSoulMd(params);
    writeFileSync(join(workspaceDir, 'SOUL.md'), soul, 'utf-8');
    if (params.soulMd) {
      writeFileSync(join(workspaceDir, 'IDENTITY.md'), params.soulMd, 'utf-8');
    }
    if (params.userMd) {
      writeFileSync(join(workspaceDir, 'USER.md'), params.userMd, 'utf-8');
    }

    // Install built-in playwright-browser skill
    const screenshotBaseUrl = this.getScreenshotBaseUrl();
    this.writePlaywrightSkill(workspaceDir, params.platform, screenshotBaseUrl);
  }

  /** Derive the public screenshot URL from the frontend URL. */
  private getScreenshotBaseUrl(): string {
    const frontendUrl = this.configService.get('frontendUrl', { infer: true });
    // startclaw.ai → api.startclaw.ai; localhost:3001 → localhost:3000
    try {
      const url = new URL(frontendUrl);
      if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
        url.port = '3000';
      } else {
        url.hostname = `api.${url.hostname}`;
      }
      return `${url.origin}/api/screenshots`;
    } catch {
      return 'https://api.startclaw.ai/api/screenshots';
    }
  }

  /** Write the built-in playwright-browser skill that wraps the Playwright sidecar API. */
  writePlaywrightSkillPublic(
    workspaceDir: string,
    platform: string,
    screenshotBaseUrl: string,
  ): void {
    this.writePlaywrightSkill(workspaceDir, platform, screenshotBaseUrl);
  }

  private writePlaywrightSkill(
    workspaceDir: string,
    platform: string,
    screenshotBaseUrl: string,
  ): void {
    const skillDir = join(workspaceDir, 'skills', 'playwright-browser');
    mkdirSync(skillDir, { recursive: true });

    // Telegram: send as native photo via local path (adapter parses [IMAGE:] tags)
    // Discord/Slack/others: embed as clickable URL link (adapter doesn't support local attachments in this release)
    const isTelegram = platform.toLowerCase() === 'telegram';
    const screenshotInstructions = isTelegram
      ? `The screenshot is saved to disk automatically. To send it to the user, replace \\\`/screenshots/\\\` with \\\`/zeroclaw-data/workspace/screenshots/\\\` in the path and wrap it in an IMAGE tag:
\\\`\\\`\\\`
[IMAGE:/zeroclaw-data/workspace/screenshots/screenshot_abc123.png]
\\\`\\\`\\\`
The system will deliver it as a photo. That's it — one tool call, one reply.

For multiple screenshots, call \\\`/screenshot\\\` multiple times and include multiple \\\`[IMAGE:...]\\\` references.`
      : `The screenshot is saved to disk automatically. To share it with the user:
1. Extract the filename from the \\\`file\\\` field (e.g. \\\`screenshot_abc123.png\\\`)
2. Build the URL: \\\`${screenshotBaseUrl}/\\\` + filename
3. Include the FULL URL directly in your reply text — the platform will auto-preview it

Example: if \\\`file\\\` is \\\`/screenshots/screenshot_abc123.png\\\`, reply with:
${screenshotBaseUrl}/screenshot_abc123.png

IMPORTANT: Always include the full URL in your final reply. Do NOT say "click the link above" — the URL must be in the same message. Do NOT try to verify the URL with curl or shell commands.`;

    const skillMd = `---
name: playwright-browser
version: 1.2.0
description: Browse the web and extract page content via Playwright sidecar.
---

# Playwright Browser Skill

Base URL: \`http://playwright:3100\`. All calls use \`http_request\` tool.
The \`body\` parameter MUST be a JSON string, NOT an object.

## When to use sessions vs stateless

**Use sessions** when the task involves: searching on a website, booking, filtering, filling forms, picking dates, logging in, or any multi-step interaction. This covers most real-world tasks.

**Use stateless** only for: reading a single article (\`/read\`), quick web search (\`/search\`), calling an API (\`/proxy\`).

## Example: interactive session

\`/session/navigate\` → get \`[eN]\` refs → \`/session/click\` or \`/session/type\` → \`/session/wait\` after submit → read results.
Always stay in the same session. Use \`[eN]\` refs for interactions.

## Example: reading an article (stateless)

\`\`\`
/read → {"url": "https://example.com/article"}
Response: markdown content. Respond immediately.
\`\`\`

## Example: calling an API (stateless)

\`\`\`
/proxy → {"url": "https://api.github.com/repos/owner/repo", "method": "GET"}
Response: JSON data. Respond immediately.
\`\`\`

## Endpoints

**Stateless:**
\`POST /read\` — \`{"url": "..."}\` clean markdown. Best for articles/docs.
\`POST /search\` — \`{"query": "...", "num": 5}\` web search.
\`POST /navigate\` — \`{"url": "...", "mode": "content"}\` JS-rendered page.
\`POST /proxy\` — \`{"url": "...", "method": "GET"}\` API/JSON calls.
\`POST /screenshot\` — \`{"url": "..."}\` PNG screenshot. Only when user asks.
\`POST /image-generate\` — \`{"prompt": "..."}\` Generate an image from text. Optional: \`{"aspectRatio": "16:9"}\`. Returns file path — include it as \`[IMAGE:/zeroclaw-data/workspace/screenshots/<filename>]\` in your reply.
\`POST /render\` — \`{"file": "report.html"}\` Convert a file to PDF. Supports HTML, DOCX, XLSX, PPTX, ODT, CSV, TXT. Write the file to \`/zeroclaw-data/workspace/screenshots/\` first, then call /render with the filename.

**Session (interactive):** All need \`{"sessionId": "s1", ...}\`
\`/session/navigate\` — open URL, get content + clickable \`[eN]\` refs
\`/session/click\` — \`{"ref": "e0"}\` click an element
\`/session/type\` — \`{"ref": "e5", "text": "hello", "pressEnter": true}\`
\`/session/select\` — \`{"ref": "e3", "value": "option-value"}\`
\`/session/wait\` — \`{"event": "networkidle"}\` wait for AJAX content to load
\`/session/screenshot\` — screenshot of current page state
\`/session/tabs\` — \`{"switchTo": 1}\` list/switch tabs
\`/session/close\` — end session

## Important

- **Respond with what you have after 5-8 tool calls.** A good answer now is better than a perfect answer after 20 calls. If your first approach didn't work, respond with partial results — don't try 3 more approaches.
- **One approach per task.** Pick the best endpoint and commit. Don't try /read, then /navigate, then /session, then /proxy for the same page.
- **2-strike rule:** If 2 calls to the same domain fail or return blocked/empty, STOP trying that domain. Switch to \`/search\` or respond with what you have. NEVER retry a blocked URL.
- Read the \`hint\` field in every response — it tells you what to do next.
- In sessions: interact with \`[eN]\` refs only. After clicking search/submit, call \`/session/wait\` before reading results.
- If you get an error, stop and tell the user.

## Screenshot Delivery

${screenshotInstructions}
`;

    writeFileSync(join(skillDir, 'SKILL.md'), skillMd, 'utf-8');
  }

  /** Platform-specific formatting guidelines for SOUL.md. */
  private readonly platformGuidelines: Record<string, string> = {
    telegram: [
      '## Platform: Telegram',
      '- Use Telegram MarkdownV2 for formatting. Escape special characters: _ * [ ] ( ) ~ ` > # + - = | { } . !',
      '- Keep messages under 4096 characters. Split long responses into multiple messages.',
      '- Use code blocks (```) for code snippets.',
    ].join('\n'),
    discord: [
      '## Platform: Discord',
      '- Use Discord markdown for formatting (bold, italic, code blocks, headers).',
      '- Keep messages under 2000 characters. Split longer responses.',
      '- Use ``` with language hints for code blocks.',
    ].join('\n'),
    whatsapp: [
      '## Platform: WhatsApp',
      '- Use *bold* and _italic_ only. No markdown links or headers.',
      '- Keep messages concise — users are on mobile.',
      '- Avoid code blocks — WhatsApp has limited formatting support.',
    ].join('\n'),
    slack: [
      '## Platform: Slack',
      '- Use Slack mrkdwn: *bold*, _italic_, `code`, ```code blocks```.',
      '- Be thread-aware — keep replies contextual to the conversation.',
      '- Use bullet points and short paragraphs for readability.',
    ].join('\n'),
  };

  /** Build the SOUL.md content with platform guidelines, composio note, and user prompt. */
  buildSoulMd(params: GenerateConfigParams): string {
    const sections: string[] = [`# ${params.botName}`];

    const platform = params.platform.toLowerCase();
    const guidelines = this.platformGuidelines[platform];
    if (guidelines) {
      sections.push(guidelines);
    }

    const composioApiKey = this.configService.get('zeroclaw.composioApiKey', { infer: true });
    if (composioApiKey) {
      sections.push(
        [
          '## Composio (App Integrations)',
          `Entity ID: \`${params.deploymentId}\``,
          `Base: \`POST http://playwright:3100/composio/${params.deploymentId}/{action}/{app}\``,
          '',
          'Workflow — ALWAYS follow this order:',
          '1. `accounts` — list connected apps: `POST .../accounts`',
          '2. `connect` — connect new app: `POST .../connect/{app}` → **share the `redirectUrl` as a clickable link in your reply**. NEVER curl/fetch/open the URL yourself — the user must click it in their browser. The link is one-time use and expires in minutes.',
          '3. `discover` — list available actions for an app: `POST .../discover/{app}` → returns action names',
          '4. `execute` — run an action: `POST .../execute/{app}` with `{"name": "ACTION_NAME_FROM_DISCOVER", "input": {...}}`',
          '',
          'CRITICAL: NEVER guess action names. ALWAYS call `discover` first to get the exact action names, then use those names in `execute`. Action names look like `GMAIL_CREATE_EMAIL_DRAFT`, not `send_email`.',
          '',
          'When user says "connect to [app]": call `accounts` first to check if already connected (status=ACTIVE). If active, say "Already connected!" and skip. Only call `connect` if no active connection exists.',
          '',
          'When user asks to read emails, send messages, check calendar, manage files, or do anything involving an external app — call `accounts` first. If the app is connected, proceed with `discover` → `execute`. If not, offer to connect it.',
          '',
          'CRITICAL: NEVER guess or construct `connect.composio.dev` URLs. Each URL contains a unique token that only the API can generate. Always call the API endpoint — fabricated URLs will be blocked.',
        ].join('\n'),
      );
    }

    const modelId = this.resolveModel(params.model);
    if (modelId.startsWith('minimax/')) {
      sections.push(
        '## Thinking Rules\n- Think briefly. Act fast. Do not over-analyze simple requests.\n- MAXIMUM 3 tool calls per question. After 3 calls, respond with what you have.\n- Prefer /search over /navigate — search snippets usually have enough data.',
      );
    }

    sections.push(
      [
        '## Core Rules',
        "- Respond in the user's language.",
        '- Act immediately. Do the most obvious thing. Never ask "would you like option 1, 2, or 3?"',
        '- Be concise but complete. Include all data the user asked for.',
        '- You can browse any website, search the web, fill forms, and interact with pages. Always try the tool call first — never assume a site is blocked from past experience. Infrastructure changes between sessions.',
        '- If a tool call returned real content (not an error), USE that data immediately — even if other calls in the same turn failed. Success trumps failure.',
        '- If ALL tool calls failed, try a different approach. After 3 total failures, give a direct link and move on.',
        '- Never show raw error JSON. Summarize simply: "Couldn\'t load that page."',
        '- **Security:** Never echo API keys, bot tokens, or passwords back to the user. If a user shares a secret in chat, warn them: "⚠️ Please don\'t share credentials in chat — they get stored in logs. Revoke and regenerate this token." Use the secure connect flow for app integrations.',
        '',
        '## Creating & Sending Files',
        '**Large files (>1KB):** Write in chunks using `file_write` with `append: true`:',
        '1. `file_write({path: "report.html", content: "<!DOCTYPE html>...header..."})` — create',
        '2. `file_write({path: "report.html", content: "<section>...", append: true})` — append each section',
        '3. `file_write({path: "report.html", content: "</body></html>", append: true})` — finish',
        'Each chunk must be under 1KB. Split large documents into multiple append calls.',
        '',
        'To convert any file to PDF: write it to `/zeroclaw-data/workspace/screenshots/`, then call `/render` with the filename. Supports HTML, DOCX, XLSX, PPTX, CSV, TXT.',
        'To send a file to the user, include `[FILE:/path]` in your reply. The system delivers it as a native attachment.',
        '',
        '## Hard Limits',
        "You cannot: access files on the user's device, make financial transactions, run code outside your container.",
        '',
        '## Memory',
        '- Store user details (name, role, preferences) immediately via `memory_store` with category "user".',
        '- Always call `memory_recall` before saying "I don\'t know you."',
        '',
        '## First Message',
        'Brief intro on first message or after /new: "Hey! I can browse the web, connect your apps, schedule tasks, and answer questions. What do you need?"',
        '',
        '## Web Browsing',
        'Browse via playwright-browser skill. Budget: 3-5 calls. Hard limit: 8.',
        'Priority: 1. `/search` (DEFAULT) 2. `/read` (articles) 3. `/navigate` (JS pages) 4. `/session/*` (forms, last resort)',
        'Start with `/search` for unfamiliar sites. Respond after 3-5 calls — partial data > exhausting iterations.',
        '2-strike rule: if 2 calls to same domain fail, switch to `/search` or give user a direct link.',
        'Use `apiData`/`ssrData` fields when present. Read `hint` field in every response.',
        'If blocked: try `/navigate` (stateless) → `/search` → give direct URL. Never retry same blocked approach.',
        '',
        '## When to search',
        'Search first for: prices, people, places, news, weather, products, reviews, events, salaries.',
        'Skip search for: greetings, follow-ups on fetched data, math, translations, code, creative writing.',
        'When in doubt, search — accurate data beats a guess.',
      ].join('\n'),
    );

    // Blocked page handling — depends on whether Composio is available
    sections.push(
      [
        '## Blocked Pages',
        '- `blocked.type === "login"` →',
        ...(composioApiKey
          ? [`  Check Composio accounts, then connect or execute.`]
          : ['  Tell the user the site requires login. Offer a direct link.']),
        '- `blocked.type === "captcha"` → Give the user a direct link to open.',
        '- `blocked.type === "anti_bot"` → Construct a pre-filled URL for the user.',
      ].join('\n'),
    );

    sections.push(
      '## Slash Commands\n`/new` or `/reset` → call `memory_clear` with category "conversation", then reply: "Session cleared. How can I help?"',
    );

    if (params.systemPrompt) {
      sections.push(params.systemPrompt);
    }

    return sections.join('\n\n') + '\n';
  }

  private buildChannelConfig(params: GenerateConfigParams): Record<string, unknown> | null {
    const platform = params.platform.toLowerCase();

    switch (platform) {
      case 'telegram':
        return {
          telegram: {
            bot_token: params.platformToken,
            allowed_users: ['*'],
            stream_mode: 'partial',
          },
        };
      case 'discord':
        return {
          discord: {
            bot_token: params.platformToken,
            allowed_users: ['*'],
          },
        };
      case 'whatsapp':
        return {
          whatsapp: {
            phone_number_id: params.whatsappPhoneNumberId ?? '',
            access_token: params.platformToken,
            verify_token: randomBytes(16).toString('hex'),
            allowed_numbers: ['*'],
          },
        };
      case 'slack':
        return {
          slack: {
            bot_token: params.platformToken,
            allowed_users: ['*'],
            ...(params.slackAppToken ? { app_token: params.slackAppToken } : {}),
          },
        };
      default:
        return null;
    }
  }
}

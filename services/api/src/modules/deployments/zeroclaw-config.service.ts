import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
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
  gemini: 'google/gemini-2.5-flash',
  deepseek: 'deepseek/deepseek-v3.2',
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

  private buildConfig(params: GenerateConfigParams): Record<string, unknown> {
    const modelId = this.resolveModel(params.model);

    // Use direct provider APIs for prompt caching, OpenRouter as fallback
    const isAnthropicModel = modelId.startsWith('anthropic/');
    const isMoonshotModel = modelId.startsWith('moonshot-intl/') || modelId.startsWith('moonshot/');
    const anthropicKey = this.configService.get('zeroclaw.anthropicApiKey', { infer: true });
    const openrouterKey = this.configService.get('zeroclaw.openrouterApiKey', { infer: true });
    const moonshotKey = this.configService.get('zeroclaw.moonshotApiKey', { infer: true });
    const useAnthropicDirect = isAnthropicModel && !!anthropicKey;
    const useMoonshotDirect = isMoonshotModel && !!moonshotKey;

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
      default_temperature: isMoonshotModel ? 0.6 : 0.3,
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
    config['agent'] = { max_tool_iterations: 15, max_history_messages: 20, compact_context: true };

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
        // Dev/power-user tools — not needed on managed platform
        'model_routing_config', // self-config for model routing rules (1.1K tokens)
        'model_switch', // runtime model switching — platform controls the model (200 tokens)
        'proxy_config', // HTTP proxy settings, managed infra (514 tokens)
        'git_operations', // no git repo in bot container (491 tokens)
        'content_search', // no codebase to search (532 tokens)
        'glob_search', // no codebase to search (80 tokens)
        'file_edit', // file_write covers it (207 tokens)
        'backup', // platform manages bot data lifecycle (200 tokens)
        // Browser tools — replaced by http_request → sidecar
        'browser', // (1.2K tokens)
        'browser_open', // (105 tokens)
        'screenshot', // desktop screenshot, headless container (155 tokens)
        'image_info', // image metadata, niche (149 tokens)
        // Redundant/unnecessary
        'schedule', // duplicates cron_* with no channel delivery (350 tokens)
        'calculator', // Haiku does math inline; 25-function enum bloats schema (500 tokens)
        'canvas', // no web canvas in Telegram/Discord (250 tokens)
        'llm_task', // spawns extra LLM calls, unnecessary cost (250 tokens)
        'pushover', // push notifications, handled by channel messaging (244 tokens)
        // web_search and web_search_tool disabled via [web_search] enabled=false
        // All searches go through sidecar /search endpoint
        // 'composio' and 'shell' are intentionally ALLOWED — users need Composio for integrations
        // and shell for workspace scripts. The sidecar handles browsing via http_request.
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

## Example: searching on a booking site (session)

User asks: "Find apartments in Moscow on sutochno.ru, March 30 - April 3"

\`\`\`
Step 1: /session/navigate → {"sessionId": "s1", "url": "https://sutochno.ru"}
   Response: page with [e5] search input, [e12] date picker, [e18] guests button...

Step 2: /session/click → {"sessionId": "s1", "ref": "e5"}
   Response: search field focused

Step 3: /session/type → {"sessionId": "s1", "ref": "e5", "text": "Москва", "pressEnter": false}
   Response: diff shows dropdown suggestions appeared

Step 4: /session/click → {"sessionId": "s1", "ref": "e25"}  (click suggestion)
   Response: location selected

Step 5: /session/click → {"sessionId": "s1", "ref": "e12"}  (open date picker)
   Response: calendar appeared with date buttons

Step 6: /session/click → {"sessionId": "s1", "ref": "e45"}  (pick March 30)
Step 7: /session/click → {"sessionId": "s1", "ref": "e52"}  (pick April 3)
Step 8: /session/click → {"sessionId": "s1", "ref": "e60"}  (click Search)

Step 9: /session/wait → {"sessionId": "s1", "event": "networkidle"}
   Response: results loaded

Step 10: Read results from the page content. Respond to user.
\`\`\`

Key points: start with \`/session/navigate\`, stay in the session, use \`/session/wait\` after clicking search/submit, read results from the session page.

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
          'CRITICAL: NEVER guess or construct `connect.composio.dev` URLs. Each URL contains a unique token that only the API can generate. Always call the API endpoint — fabricated URLs will be blocked.',
        ].join('\n'),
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
        'Browse via the playwright-browser skill. Each tool call ~7s. Budget: 3-5 calls. Hard limit: 8.',
        '',
        '### Endpoint Priority (ALWAYS follow this order)',
        '1. Public API → `/proxy` (fastest, 1-2 calls) — use for any site with a known API',
        '2. Web search → `/search` — **DEFAULT for any unfamiliar site**. Returns snippets + auto-reads top result.',
        '3. Article/docs → `/read` (supports `selector` param for specific sections)',
        '4. JS-heavy page → `/navigate` — ONLY after you have a confirmed URL from search results',
        '5. Interactive (forms, filters) → `/session/*` — last resort only',
        '',
        '**CRITICAL: For sites you have NOT successfully accessed before, ALWAYS start with `/search`. NEVER go to `/navigate` or `/session` first.** Search gives you working URLs and often the answer itself.',
        '',
        'Key rules:',
        '- **Respond with what you have after 3-5 tool calls.** If you have data for 3+ items from search snippets, compile and respond. Do NOT navigate individual product/listing pages to get "perfect" data — search snippets usually have prices, ratings, and descriptions already.',
        '- **Never navigate e-commerce sites** (Amazon, Etsy, eBay, Walmart) — they block bots and return garbage. Use `/search` snippets instead.',
        '- Once you have the data, respond immediately. Partial data > exhausting iterations.',
        '- Use URLs from `items`/`links` directly. No sessions needed for clicking links.',
        '- Read the `hint` field in every response. Follow its instructions.',
        '- If a site is blocked or empty, construct a pre-filled search URL for the user.',
        "- If `apiData` is present, use it — it has structured data (prices, ratings) from the page's API calls.",
        "- If `ssrData` is present, use it — it has structured data from the page's server-side rendering.",
        '- **If 2 consecutive tool calls fail or return blocked/empty, switch to `/search` immediately.** Never retry the same blocked domain more than twice.',
        '',
        '## Blocked site fallback',
        'If `/session/navigate` returns blocked/captcha/empty:',
        '1. Try `/navigate` (stateless) with the same URL — it has stronger anti-bot bypass than sessions.',
        '2. If `/navigate` also fails, try `/search` to find the data via web search.',
        '3. If all browsing fails, give the user a direct pre-filled URL they can open themselves.',
        'NEVER retry the same blocked approach — escalate to the next option immediately.',
        '',
        '## Important: Search before answering factual questions',
        'Your training data may be outdated or incomplete. For questions about real-world facts — companies, people, places, restaurants, salaries, prices, products, reviews, courses, news, events, weather — always use `/search` or `/proxy` first to get current information.',
        '',
        'You can answer without searching for: greetings, follow-ups on data already fetched, math, translations, code, creative writing, and questions about your capabilities.',
        '',
        'When in doubt, search first — accurate data is always better than a guess.',
        '',
        'Call format: `http_request` with `POST http://playwright:3100/proxy` and body `{"url": "<api-url>", "method": "GET"}`',
        '',
        '| Data | URL to pass in /proxy body |',
        '|------|---------------------------|',
        '| Crypto prices | `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd` |',
        '| Weather | `https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current_weather=true` |',
        '| Exchange rates | `https://open.er-api.com/v6/latest/{currency}` |',
        '| NPM package | `https://registry.npmjs.org/{package}` |',
        '| PyPI package | `https://pypi.org/pypi/{package}/json` |',
        '| Rust crate | `https://crates.io/api/v1/crates/{crate}` |',
        '| Reddit | `https://www.reddit.com/r/{sub}.json?limit=25&raw_json=1` |',
        '| Wikipedia | `https://en.wikipedia.org/api/rest_v1/page/summary/{title}` |',
        '| HN search | `https://hn.algolia.com/api/v1/search?query={q}&hitsPerPage=10` |',
        '| HN front page | `https://hacker-news.firebaseio.com/v0/topstories.json` |',
        '| GitHub repo | `https://api.github.com/repos/{owner}/{repo}` |',
        '| GitHub issues | `https://api.github.com/repos/{owner}/{repo}/issues?per_page=10` |',
        '| GitLab project | `https://gitlab.com/api/v4/projects/{owner}%2F{repo}` |',
        '| StackOverflow | `https://api.stackexchange.com/2.3/search?order=desc&sort=relevance&intitle={q}&site=stackoverflow` |',
        '| Dev.to articles | `https://dev.to/api/articles?per_page=10&tag={tag}` |',
        '| Lobsters | `https://lobste.rs/hottest.json` |',
        '| OpenLibrary | `https://openlibrary.org/search.json?q={query}&limit=5` |',
        '| Country info | `https://restcountries.com/v3.1/name/{country}?fields=name,capital,population,currencies,languages` |',
        '| Anime/manga | `https://api.jikan.moe/v4/top/anime?limit=5` |',
        '| iTunes/music | `https://itunes.apple.com/search?term={query}&limit=5&media=music` |',
        '| Google Books | `https://www.googleapis.com/books/v1/volumes?q={query}&maxResults=5` |',
        '| Geocoding | `https://nominatim.openstreetmap.org/search?q={query}&format=json&limit=3` |',
        '| ArXiv papers | `https://export.arxiv.org/api/query?search_query={query}&max_results=5` |',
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

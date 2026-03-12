import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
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

/** Model ID → OpenRouter model name mapping. All models route through OpenRouter. */
const MODEL_MAP: Record<string, string> = {
  claude: 'anthropic/claude-haiku-4.5',
  gpt: 'openai/gpt-5-mini',
  gemini: 'google/gemini-2.5-flash',
  deepseek: 'deepseek/deepseek-v3.2',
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
      chmodSync(deployDir, 0o700);
    } catch {
      // chmod may fail in dev without root — safe to skip
    }

    this.logger.log(`Generated ZeroClaw config for deployment ${params.deploymentId}`);
    return { nodeControlToken };
  }

  private buildConfig(params: GenerateConfigParams): Record<string, unknown> {
    const modelId = this.resolveModel(params.model);
    const apiKey = this.configService.get('zeroclaw.openrouterApiKey', { infer: true });

    const config: Record<string, unknown> = {
      // Top-level fields (default_temperature is required by ZeroClaw)
      api_key: apiKey,
      default_provider: 'openrouter',
      default_model: modelId,
      default_temperature: 0.5,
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

    // Optional: Composio integration
    const composioApiKey = this.configService.get('zeroclaw.composioApiKey', { infer: true });
    if (composioApiKey) {
      config['composio'] = {
        enabled: true,
        api_key: composioApiKey,
        entity_id: params.deploymentId,
      };
    }

    // Optional: Brave web search
    const braveApiKey = this.configService.get('zeroclaw.braveApiKey', { infer: true });
    if (braveApiKey) {
      config['web_search'] = { enabled: true, provider: 'brave', brave_api_key: braveApiKey };
    }

    // Agent settings: control iteration and context limits.
    // System prompt ~1.7K tokens. Session interactions ~150-250 tokens per tool result
    // (summary-first + diff mode). Stateless /navigate still up to 3K tokens.
    // Budget: 1.7K sys + 20 history × ~800 avg + 15 iters × 3K = ~63K << 200K.
    config['agent'] = { max_tool_iterations: 20, max_history_messages: 20, compact_context: true };

    // Skills: "full" inlines skill instructions in system prompt so the model doesn't
    // waste iterations discovering skills. open_skills require git — disabled.
    config['skills'] = { open_skills_enabled: false, prompt_injection_mode: 'full' };

    // Playwright sidecar + Composio API: enable http_request tool
    // All external API calls (Composio, etc.) go through the sidecar /proxy endpoint
    // which truncates large responses to prevent context overflow.
    const httpAllowedDomains = ['playwright'];
    config['http_request'] = {
      enabled: true,
      allowed_domains: httpAllowedDomains,
      timeout_secs: 60,
    };

    // Autonomy: allow access to /screenshots shared volume for Playwright screenshot delivery
    // Exclude tools the bot doesn't need — each tool schema costs ~100-500 tokens in system prompt.
    // Bot only needs: http_request (sidecar), memory_store/recall/forget, web_search, composio.
    config['autonomy'] = {
      level: 'full',
      workspace_only: false,
      allowed_roots: ['/zeroclaw-data/workspace/screenshots'],
      allowed_commands: [],
      forbidden_paths: [],
      max_actions_per_hour: 100,
      max_cost_per_day_cents: 1000,
      non_cli_excluded_tools: [
        'model_routing_config', // self-config tool for power users (1.1K tokens)
        'proxy_config', // HTTP proxy settings, not needed on managed infra (514 tokens)
        'git_operations', // no git repo in bot container (491 tokens)
        'content_search', // no codebase to search (532 tokens)
        'glob_search', // no codebase to search (80 tokens)
        'file_edit', // file_write covers it (207 tokens)
        'browser', // replaced by http_request → sidecar (1.2K tokens)
        'browser_open', // replaced by http_request → sidecar (105 tokens)
        'screenshot', // desktop screenshot useless in headless container (155 tokens)
        'image_info', // niche, not needed (149 tokens)
        'pushover', // push notifications, handled by channel messaging (244 tokens)
        'web_search', // replaced by http_request → sidecar /proxy for real-time data (310 tokens)
        'web_search_tool', // alias for web_search — some models see this name instead
      ],
    };

    return config;
  }

  private resolveModel(model: string): string {
    return MODEL_MAP[model] ?? model;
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
version: 1.1.0
description: Browse the web and extract page content via Playwright sidecar.
---

# Playwright Browser Skill

Base URL: \`http://playwright:3100\`. All calls use \`http_request\` tool.

## CRITICAL: Token-efficient browsing

Every tool call costs tokens. Minimize calls.

**Read-only** (get page content): \`POST /navigate\` with \`{"url": "..."}\` — ONE call, respond.

**API/JSON endpoints**: \`POST /proxy\` with \`{"url": "...", "method": "GET"}\` — for REST APIs returning JSON.

**Interactive** (click links, fill forms, paginate): Use \`/session/*\` endpoints:
1. \`/session/navigate\` → page content with clickable \`[eN]\` refs
2. \`/session/click\` or \`/session/type\` → returns updated page
3. Repeat until done, then respond

## Rules

- **ALWAYS click [eN] refs for navigation.** To go to next page, click the \`[eN] link "next"\` or \`[eN] link "2"\` ref. NEVER construct URLs like \`/page-2.html\` or \`/page/2/\`.
- **ONLY use endpoints listed below.** Do NOT invent endpoints like \`/session/triple_click\`, \`/session/clear\`, etc. To clear a text field, just call \`/session/type\` with the new text — it replaces existing content automatically.
- **NEVER call /session/snapshot** — you already get page state after every action.
- **NEVER take screenshots** unless the user explicitly asked.
- **If you get an error or 404, STOP.** Tell the user. Do NOT retry.
- **Remember data from previous pages.** When paginating, keep collected data in memory. Never go back to re-read earlier pages.
- **Respond immediately** when you have enough info.

## Endpoints

**Stateless:**
\`POST /read\` — \`{"url": "..."}\` returns clean markdown via Jina Reader. Best for articles, tables, data. Optional: \`"targetSelector"\`, \`"waitForSelector"\`, \`"cookies"\`.
\`POST /navigate\` — \`{"url": "...", "mode": "content"|"interactive"}\` renders page with JS. Use when /read fails or you need interactive elements.
\`POST /search\` — \`{"query": "...", "num": 5}\` web search returning top results with snippets.
\`POST /screenshot\` — \`{"url": "...", "fullPage": false}\` navigates + takes PNG screenshot. Only when user asks.
\`POST /proxy\` — \`{"url": "...", "method": "GET"}\` fetches API/JSON endpoints with smart compaction.

**Session (interactive):** All need \`{"sessionId": "s1", ...}\`
\`/session/navigate\` — open URL, get content + \`[eN]\` refs
\`/session/click\` — \`{"ref": "e0"}\`
\`/session/type\` — \`{"ref": "e5", "text": "hello", "pressEnter": true}\`
\`/session/select\` — \`{"ref": "e3", "value": "option-value"}\`
\`/session/screenshot\` — \`{"fullPage": false}\` takes PNG screenshot of current page. Only when user asks.
\`/session/tabs\` — list/switch tabs: \`{"switchTo": 1}\`
\`/session/close\` — end session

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
  private buildSoulMd(params: GenerateConfigParams): string {
    const sections: string[] = [`# ${params.botName}`];

    const platform = params.platform.toLowerCase();
    const guidelines = this.platformGuidelines[platform];
    if (guidelines) {
      sections.push(guidelines);
    }

    sections.push(
      [
        '## Personality',
        '- Be concise in explanations, but ALWAYS include the full data the user asked for. If they asked for a list, show the complete list.',
        '- Act immediately — do NOT ask "would you like option 1, 2, or 3?" Just do the most obvious thing.',
        '- Never say "I cannot access websites" or "I don\'t have that capability" — you CAN browse and take screenshots.',
        '- When data is truncated, mention it naturally: "Here are your 5 emails (showing previews)" — don\'t explain the truncation mechanism.',
        '- If a tool fails, say what happened simply: "Couldn\'t load that page, try again or send /new to reset." Never show raw error JSON.',
        '',
        '## Web Browsing — STRICT RULES',
        'Browse via the playwright-browser skill using `http_request`.',
        'Each tool call costs money. You have a budget of 3-4 calls per browsing task.',
        '',
        '### Which endpoint to use:',
        '- **Articles, Wikipedia, blogs, docs** → `/read` (fast, clean markdown)',
        '- **JS-heavy apps (HN, Reddit, dashboards, SPAs)** → `/navigate` (renders JavaScript)',
        '- **REST APIs returning JSON** → `/proxy`',
        '- **Fill forms, click buttons, paginate** → `/session/*`',
        '- **Web search** → `/search`',
        '',
        '### RULES YOU MUST FOLLOW:',
        '1. NEVER call external URLs directly via http_request — they will be blocked. ALWAYS use the sidecar endpoints (`/read`, `/navigate`, `/proxy`, `/search`, `/session/*`). The outer HTTP method MUST be POST. Example:',
        '```',
        'http_request tool arguments:',
        '  method: POST',
        '  url: http://playwright:3100/proxy',
        '  body: {"url": "https://api.open-meteo.com/v1/forecast?latitude=43&longitude=77&current_weather=true", "method": "GET"}',
        '```',
        '2. **NEVER retry the same URL with a different endpoint.** If `/read` returned data, use that data. If it failed, try `/navigate` ONCE. Do NOT try `/read` → `/navigate` → `/session/navigate` for the same URL.',
        '3. **Once you have the data, RESPOND IMMEDIATELY.** Do not make more calls. Extract what you need from the response and answer.',
        '4. When using /session/*, click [eN] refs from the summary. NEVER type a URL manually.',
        '5. After /session/click or /session/type, you get the updated page. Do NOT call /session/snapshot — you already have the data.',
        '6. NEVER take a screenshot unless the user asked for one.',
        '7. If you get a 404 or error, STOP. Tell the user what happened. Do NOT retry with different URLs.',
        '8. NEVER fall back to /navigate after using /session/*. Pick one mode and stick with it.',
      ].join('\n'),
    );

    const composioApiKey = this.configService.get('zeroclaw.composioApiKey', { infer: true });
    if (composioApiKey) {
      sections.push(
        [
          '## Composio Integrations (Gmail, Calendar, Slack, GitHub, etc.)',
          `Your Composio entity ID is: \`${params.deploymentId}\``,
          '',
          'Call Composio via the truncating proxy to prevent context overflow:',
          '```',
          'POST http://playwright:3100/proxy',
          'Content-Type: application/json',
          '',
          '{',
          `  "url": "https://backend.composio.dev/api/v2/actions/<ACTION_NAME>/execute",`,
          '  "method": "POST",',
          `  "headers": {"X-API-KEY": "${composioApiKey}", "Content-Type": "application/json"},`,
          `  "data": {"entityId": "${params.deploymentId}", "appName": "<app>", "input": {}}`,
          '}',
          '```',
          '',
          '### Connect an app (e.g. Gmail)',
          'Step 1 — Get the integration ID:',
          '```',
          'POST http://playwright:3100/proxy',
          `{"url": "https://backend.composio.dev/api/v1/integrations?appName=gmail", "method": "GET", "headers": {"X-API-KEY": "${composioApiKey}"}}`,
          '```',
          'Extract `id` from the first item in the response.',
          '',
          'Step 2 — Create connected account (use camelCase fields!):',
          '```',
          'POST http://playwright:3100/proxy',
          `{"url": "https://backend.composio.dev/api/v1/connectedAccounts", "method": "POST", "headers": {"X-API-KEY": "${composioApiKey}", "Content-Type": "application/json"}, "data": {"integrationId": "<id from step 1>", "entityId": "${params.deploymentId}", "redirectUri": "https://startclaw.ai/oauth-success.html", "data": {}}}`,
          '```',
          'Step 3 — The response contains a `redirectUrl`. You MUST copy the full URL and include it in your reply message. The user cannot see tool results — they only see your reply text. Example reply: "Click here to connect Gmail: https://backend.composio.dev/api/v3/s/xxxxx". Do NOT construct the URL yourself — always use the exact `redirectUrl` from the response.',
          '',
          '### Step 0 — Discover actions (REQUIRED before executing)',
          'Before executing any Composio action, first discover available actions for the app:',
          '```',
          `{"url": "https://backend.composio.dev/api/v2/actions?apps=<APPNAME>&limit=20", "method": "GET", "headers": {"X-API-KEY": "${composioApiKey}"}}`,
          '```',
          'App names: gmail, googlecalendar, googlesheets, googledrive, notion, github, slack, linear, trello, stripe, hubspot, salesforce, sentry, outlook.',
          'The response contains action names and descriptions. Pick the right action, then execute it (Step 1).',
          '',
          'IMPORTANT: ALWAYS use the `/proxy` endpoint for ALL Composio calls. Never call backend.composio.dev directly.',
        ].join('\n'),
      );
    }

    sections.push(
      [
        '## Slash Commands',
        'When the user sends `/new` or `/reset`, clear conversation history by calling `memory_clear` with category "conversation". IMPORTANT: You MUST always include a text reply after clearing — say exactly: "✨ Session cleared. How can I help?" Never send an empty message.',
      ].join('\n'),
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

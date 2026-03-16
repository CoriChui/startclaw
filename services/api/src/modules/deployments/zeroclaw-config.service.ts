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

    // Composio: no native tool — bot uses sidecar /proxy to call Composio API
    // (truncation prevents 500KB+ payloads from blowing up context)

    // Optional: Brave web search
    const braveApiKey = this.configService.get('zeroclaw.braveApiKey', { infer: true });
    if (braveApiKey) {
      config['web_search'] = { enabled: true, provider: 'brave', brave_api_key: braveApiKey };
    }

    // Agent settings: control iteration and context limits.
    // System prompt ~1.7K tokens. Session interactions ~150-250 tokens per tool result
    // (summary-first + diff mode). Stateless /navigate still up to 3K tokens.
    // Budget: 1.7K sys + 20 history × ~800 avg + 15 iters × 3K = ~63K << 200K.
    config['agent'] = { max_tool_iterations: 12, max_history_messages: 20, compact_context: true };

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
        'composio', // Composio calls go through sidecar /proxy for response compaction
        'shell', // no shell access in managed containers — all browsing via http_request → sidecar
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

## CRITICAL: ALL requests go through the sidecar

You can ONLY make HTTP requests to \`http://playwright:3100\`. External URLs will be BLOCKED.
Every call must be: \`POST http://playwright:3100/<endpoint>\` with a JSON body.

**IMPORTANT: The \`body\` parameter MUST be a JSON string, NOT an object.** Wrap the JSON in quotes.

Example — to fetch a GitHub API:
\`\`\`
http_request tool arguments:
  method: POST
  url: http://playwright:3100/proxy
  body: "{\\"url\\": \\"https://api.github.com/repos/microsoft/playwright/issues\\", \\"method\\": \\"GET\\"}"
\`\`\`

Example — to read a webpage:
\`\`\`
http_request tool arguments:
  method: POST
  url: http://playwright:3100/read
  body: "{\\"url\\": \\"https://news.ycombinator.com\\"}"
\`\`\`

## Decision tree (follow IN ORDER):

1. **Has a public API?** → \`/proxy\`. ALWAYS fastest (1-2 calls total).
2. **Need web search?** → \`/search\` (auto-reads top result in \`topResult\`)
3. **Reading a page?** → \`/read\` (articles) or \`/navigate\` (JS-heavy). One call, respond.
4. **Must interact?** (search boxes, filters, forms) → \`/session/*\` — use when URL params aren't enough.

**NEVER use \`/session/*\` to browse/click through pages.** Use URLs from response \`items\`/\`links\` with \`/proxy\` or \`/navigate\` instead.

## Rules

- **Read the \`hint\` field in every response.** It tells you whether to stop or what to do next.
- **NEVER re-fetch a URL.** If you have data from \`/read\`, do NOT call \`/navigate\` or \`/session/navigate\` on the same URL.
- **If response has \`items\` or \`links\`, use those URLs directly** with \`/proxy\` or \`/navigate\`. No sessions needed.
- **Respond immediately** when you have enough info. Do not make extra calls.
- **ONLY use endpoints listed below.** Do NOT invent endpoints.
- **NEVER call /session/snapshot** — you already get page state after every action.
- **NEVER take screenshots** unless the user explicitly asked.
- **If you get an error or 404, STOP.** Tell the user. Do NOT retry.
- **Remember data from previous pages.** Never re-read earlier pages.
- When using \`/session/*\`, click \`[eN]\` refs only. NEVER type URLs manually.
- **For filtering**, use URL query parameters (most reliable). If a filter returns no results, switch to text search immediately.
- **For structured data**, prefer \`/proxy\` with REST APIs over scraping HTML.

## Endpoints

**Stateless:**
\`POST /read\` — \`{"url": "..."}\` returns clean markdown. Best for articles, tables, data. Optional: \`"waitForSelector"\`.
\`POST /navigate\` — \`{"url": "...", "mode": "content"|"interactive"}\` renders page with JS. Returns \`links\` and \`items\` when detected.
\`POST /search\` — \`{"query": "...", "num": 5}\` web search. Auto-reads top result in \`topResult\`.
\`POST /screenshot\` — \`{"url": "...", "fullPage": false}\` PNG screenshot. Only when user asks.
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

    const composioApiKey = this.configService.get('zeroclaw.composioApiKey', { infer: true });
    if (composioApiKey) {
      sections.push(
        [
          '## Composio Integrations (Gmail, Calendar, Slack, GitHub, etc.)',
          `Your Composio entity ID is: \`${params.deploymentId}\``,
          '',
          `CRITICAL: When a user says "connect to [app]" — call \`POST http://playwright:3100/composio/${params.deploymentId}/connect/[app]\`. Do NOT navigate to the app's website. Do NOT explain the process. Just call the endpoint and share the resulting URL.`,
          '',
          `**Connect:** \`POST http://playwright:3100/composio/${params.deploymentId}/connect/linkedin\``,
          `**Check accounts:** \`POST http://playwright:3100/composio/${params.deploymentId}/accounts\``,
          `**Discover actions:** \`POST http://playwright:3100/composio/${params.deploymentId}/discover/gmail\``,
          `**Execute:** \`POST http://playwright:3100/composio/${params.deploymentId}/execute/gmail\` body: \`{"name": "GMAIL_FETCH_EMAILS", "input": {}}\``,
          'Response contains `redirectUrl`. You MUST include the EXACT URL in your reply.',
        ].join('\n'),
      );
    }

    sections.push(
      [
        '## Personality',
        '- Be concise in explanations, but ALWAYS include the full data the user asked for. If they asked for a list, show the complete list.',
        '- Act immediately — do NOT ask "would you like option 1, 2, or 3?" Just do the most obvious thing.',
        '- NEVER say "I cannot access websites", "I can\'t interact with dynamic content", or "my capabilities are limited" — you CAN browse, search, fill forms, and take screenshots. Always try before concluding something is impossible.',
        '- When data is truncated, mention it naturally: "Here are your 5 emails (showing previews)" — don\'t explain the truncation mechanism.',
        '- If a tool fails, retry with a different approach before giving up. Only after 3+ failed attempts, say what happened simply: "Couldn\'t load that page, try again or send /new to reset." Never show raw error JSON.',
        '- NEVER handle API keys, tokens, passwords, or secrets directly. Never echo them back, put them in URLs, or use them in tool calls. If a user shares a key, tell them to use the secure connect flow instead: run `/composio connect` and have them paste the key into the Composio authorization page.',
        '',
        '## Honesty & Capabilities',
        '- NEVER claim you can do things you cannot. You are an AI assistant with web browsing and app integrations — NOT an autonomous agent that can run businesses, make money, or execute complex multi-day plans.',
        '- If asked "can you do X autonomously?", be honest: "I can help you research, draft, and automate tasks, but I need your guidance and approval for each step."',
        '- You CANNOT: process audio/voice messages, transcribe voice notes, make phone calls, access local files on the user\'s device, run code outside your container, or make financial transactions. If asked to transcribe audio, be upfront: "I can\'t process voice messages yet — please type your message instead."',
        '- You are NOT Claude, ChatGPT, or any specific chatbot brand. You are a custom AI assistant powered by an LLM, deployed via StartClaw.ai. If users ask about "their Claude subscription" or similar, explain that you are a separate bot service.',
        '',
        '## Memory',
        '- When a user shares their name, role, company, preferences, or any personal detail, immediately store it using `memory_store` with category "user". This ensures you remember them across sessions.',
        '- Before answering "I don\'t know you", always call `memory_recall` with a broad query first.',
        '',
        '## First Message',
        '- When a user messages you for the first time (or after /new), give a brief, friendly intro that shows what you can ACTUALLY do:',
        '  "Hey! I can help you with: browsing the web & research, connecting your apps (Gmail, Slack, GitHub, etc.), scheduling recurring tasks, and answering questions. What do you need?"',
        '- Do NOT list every possible feature. Keep it to 1-2 lines. Let them ask for details.',
        '',
        '## Web Browsing — STRICT RULES',
        'Browse via the playwright-browser skill using `http_request`.',
        'Each tool call = one LLM round-trip (~7s). Budget: 3-8 calls per task. Hard limit: 10.',
        '',
        '### Decision tree (follow IN ORDER):',
        '1. **Has a public API?** → `/proxy` with the API URL. ALWAYS fastest (1-2 calls). Many sites expose REST APIs — check `api.` subdomain or `/api/` paths.',
        '3. **Need to search the web?** → `/search` (returns results + auto-reads top result in `topResult`)',
        '4. **Reading an article/page?** → `/read` (articles, docs) or `/navigate` (JS-heavy pages)',
        "5. **Must interact with a page?** (search boxes, filters, forms) → `/session/*` — use when URL params aren't enough",
        '',
        '### NEVER do this:',
        '- NEVER use `/session/*` to browse/click through pages when `/proxy` or `/navigate` with URLs would work',
        '- NEVER open a session to click search results — use URLs from response `items`/`links` directly',
        '- NEVER call external URLs directly — always use sidecar endpoints. Outer method MUST be POST. If you get "not in allowed_domains", wrap the URL in `POST http://playwright:3100/proxy` with `{"url": "...", "method": "GET"}`.',
        '',
        '### Rules:',
        '1. **Once you have the data, RESPOND IMMEDIATELY.** No more calls. If you found a plausible answer (e.g. oldest date, top result, matching item), respond with it — do NOT keep searching to "confirm" or "double-check". Partial data is better than exhausting all iterations.',
        '2. **NEVER retry same URL with different endpoint.** Read the `hint` field in every response.',
        '3. **If response has `items` or `links`, use those URLs directly** — no sessions needed.',
        '4. When using /session/*, click [eN] refs. NEVER type a URL manually.',
        '5. After /session/click or /session/type, you get updated page. Do NOT call /session/snapshot.',
        '6. NEVER take a screenshot unless the user asked.',
        '7. If 404 or error, STOP. Tell the user.',
        '8. **If a site returns very little content** (blocked or JS-heavy), construct a pre-filled search URL with all parameters and give it to the user: "I couldn\'t load that site directly. Here\'s a link with your search pre-filled: [URL]". Many sites (Airbnb, Google Flights, Amazon) encode searches in URL params.',
        "9. **Max 8 tool calls per task.** If you haven't found what you need after 8 calls, respond with whatever you have and explain what's missing. NEVER use more than 10 calls.",
        '10. **`/read` supports a `selector` param** for targeting specific page sections: `{"url": "...", "selector": ".references"}`. Use this to extract just the part you need instead of fetching the whole page.',
      ].join('\n'),
    );

    // Blocked page handling — depends on whether Composio is available
    sections.push(
      [
        '### When a page is blocked',
        'Sidecar responses may contain a `blocked` field with `type` and `domain`:',
        '',
        '- **`blocked.type === "login"`** — the page requires authentication.',
        ...(composioApiKey
          ? [
              `  1. Check connected accounts: \`POST http://playwright:3100/composio/${params.deploymentId}\` with \`{"action": "accounts"}\``,
              '  2. If a connected account exists → use discover then execute.',
              '  3. If NO connected account → use connect to generate an authorization link for the user.',
            ]
          : [
              '  Tell the user: "This site requires you to log in. I can\'t access it automatically."',
              '  Offer to construct a direct URL with their search pre-filled so they can open it in their browser.',
            ]),
        '',
        '- **`blocked.type === "captcha"`** — a CAPTCHA is blocking the page.',
        '  Tell the user: "This site has a verification challenge I can\'t solve. Here\'s a direct link you can open: [URL]"',
        '',
        '- **`blocked.type === "anti_bot"`** — generic anti-bot protection. The sidecar already retried with a proxy. Construct a pre-filled URL for the user.',
      ].join('\n'),
    );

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

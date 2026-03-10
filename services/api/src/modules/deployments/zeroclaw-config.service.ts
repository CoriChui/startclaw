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
    const config = this.buildConfig(params, nodeControlToken);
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

  private buildConfig(
    params: GenerateConfigParams,
    nodeControlToken: string,
  ): Record<string, unknown> {
    const modelId = this.resolveModel(params.model);
    const apiKey = this.configService.get('zeroclaw.openrouterApiKey', { infer: true });

    const config: Record<string, unknown> = {
      // Top-level fields (default_temperature is required by ZeroClaw)
      api_key: apiKey,
      default_provider: 'openrouter',
      default_model: modelId,
      default_temperature: 0.7,
      gateway: {
        host: '0.0.0.0',
        port: 42617,
        require_pairing: false,
        allow_public_bind: true,
        node_control: {
          enabled: true,
          auth_token: nodeControlToken,
        },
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

    // Agent settings: limit tool iterations to prevent runaway loops.
    // 20 allows complex multi-step tasks (browse → navigate → extract → screenshot → summarize)
    // while still capping cost. 10-15 was too low for Reddit/HN comment browsing tasks.
    config['agent'] = { max_tool_iterations: 20 };

    // Skills: "full" inlines skill instructions in system prompt so the model doesn't
    // waste iterations discovering skills. open_skills require git — disabled.
    config['skills'] = { open_skills_enabled: false, prompt_injection_mode: 'full' };

    // Playwright sidecar + Composio API: enable http_request tool
    const httpAllowedDomains = ['playwright'];
    if (composioApiKey) httpAllowedDomains.push('backend.composio.dev');
    config['http_request'] = {
      enabled: true,
      allowed_domains: httpAllowedDomains,
      timeout_secs: 60,
    };

    // Autonomy: allow access to /screenshots shared volume for Playwright screenshot delivery
    config['autonomy'] = {
      level: 'full',
      workspace_only: false,
      allowed_roots: ['/zeroclaw-data/workspace/screenshots'],
      allowed_commands: [],
      forbidden_paths: [],
      max_actions_per_hour: 100,
      max_cost_per_day_cents: 1000,
    };

    // Allow http_request to reach Docker internal networks (Playwright sidecar)
    // Without this, ZeroClaw's SSRF protection blocks private IPs that Docker DNS resolves to
    config['security'] = {
      url_access: {
        allow_domains: httpAllowedDomains,
        allow_cidrs: ['172.16.0.0/12'],
      },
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
version: 0.4.0
description: Browse the web and extract page content via Playwright sidecar.
---

# Playwright Browser Skill

Browse the web via \`http_request\` tool. Base URL: \`http://playwright:3100\`

## Extract page text (default — use this first)
\`\`\`
POST http://playwright:3100/navigate
{"url": "https://example.com"}
\`\`\`
Returns: \`{"title": "...", "url": "...", "content": "full page text..."}\`

## Screenshot
\`\`\`
POST http://playwright:3100/screenshot
{"url": "https://example.com"}
\`\`\`
Returns: \`{"title": "...", "url": "...", "file": "/screenshots/screenshot_abc123.png", "hint": "..."}\`

${screenshotInstructions}

## Extract links from a page
When you need URLs/links (not just text), use \`/execute\`:
\`\`\`
POST http://playwright:3100/execute
{"script": "await page.goto('https://example.com', {waitUntil:'domcontentloaded'}); const links = await page.evaluate(() => Array.from(document.querySelectorAll('a')).slice(0,50).map(a => ({text:a.innerText.trim(),href:a.href}))); return links;"}
\`\`\`
Returns: \`{"result": [{"text":"...", "href":"..."},...]}\`

## Rules
- Always try \`/navigate\` first with just the URL — no selector, no waitUntil
- Only use \`/screenshot\` when the user explicitly asks for a screenshot or image
- Use \`/execute\` when you need links, HTML attributes, or structured data that \`/navigate\` doesn't provide
- Do NOT guess CSS selectors — they cause timeouts
- Do NOT use shell commands (curl, python3, wget, etc.) — they are blocked by security policy
- Do NOT try to verify, fetch, or download screenshot URLs — just include them in your reply
- After taking a screenshot, reply IMMEDIATELY with the URL. Do not make any more tool calls.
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
        '## Web Browsing',
        'You can browse the web, take screenshots, and extract page content using the playwright-browser skill via the `http_request` tool. When asked to visit a URL, read a webpage, or take a screenshot — use it. Never say you cannot access websites.',
        'IMPORTANT: Minimize tool calls. Combine steps when possible — e.g. use /execute to extract links and navigate in one call instead of separate /navigate calls. Each tool iteration has a cost limit.',
      ].join('\n'),
    );

    const composioApiKey = this.configService.get('zeroclaw.composioApiKey', { infer: true });
    if (composioApiKey) {
      sections.push(
        [
          '## Composio Integrations (Gmail, Calendar, Slack, GitHub, etc.)',
          `Your Composio entity ID is: \`${params.deploymentId}\``,
          `Composio API key: \`${composioApiKey}\``,
          '',
          'Use the `http_request` tool to call Composio REST API at `https://backend.composio.dev`.',
          '',
          '### Connect an app (e.g. Gmail)',
          '```',
          'POST https://backend.composio.dev/api/v1/connectedAccounts',
          `X-API-KEY: ${composioApiKey}`,
          'Content-Type: application/json',
          '',
          `{"integration_id": "<integration_id>", "entity_id": "${params.deploymentId}", "redirectUri": "https://backend.composio.dev/callback"}`,
          '```',
          'First get the integration ID: `GET https://backend.composio.dev/api/v1/integrations?appName=gmail`',
          'The response contains a `redirectUrl` — send it to the user to complete OAuth.',
          '',
          '### Execute an action',
          '```',
          'POST https://backend.composio.dev/api/v2/actions/<ACTION_NAME>/execute',
          `X-API-KEY: ${composioApiKey}`,
          'Content-Type: application/json',
          '',
          `{"entityId": "${params.deploymentId}", "appName": "<app>", "input": {...}}`,
          '```',
          '',
          '### Common actions',
          '- `GMAIL_FETCH_EMAILS` — list emails (input: `{"max_results": 5}`)',
          '- `GMAIL_SEND_EMAIL` — send email (input: `{"recipient_email": "...", "subject": "...", "body": "..."}`)',
          '- `GMAIL_GET_EMAIL` — get full email by ID',
          '- `GOOGLECALENDAR_LIST_EVENTS` — list calendar events',
          '- `GITHUB_LIST_REPOS` — list repos',
          '',
          'IMPORTANT: Always include the `X-API-KEY` header. Always pass `entityId` in the request body.',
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
          // Disabled: ZeroClaw's Telegram adapter sends reactions in wrong format
          // (raw emoji instead of ReactionTypeEmoji), causing REACTION_INVALID errors.
          // Re-enable once fixed upstream.
          ack_reaction: { telegram: { emojis: [] } },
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

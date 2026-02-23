import { Injectable, Logger } from '@nestjs/common';
import type { ClawHubSkill } from '@startclaw/shared';
import { PrismaService } from '../../prisma/prisma.service.js';

const CLAWHUB_API_URL = 'https://clawhub.ai/api/v1/skills';
const PAGE_LIMIT = 100;
const MAX_PAGES = 10;

/** Keyword patterns for category derivation. Checked against slug + displayName + summary. */
const CATEGORY_RULES: [string, RegExp][] = [
  [
    'development',
    /\b(code|coding|debug|git\b|github|pr[\s-]review|test|tdd|lint|refactor|typescript|python|rust|java\b|javascript|frontend|backend|fullstack|sdk|compiler|ide|vscode|neovim|architect|cto|readme|commit|repo|build|format|openapi|swagger|sql|database|db\b|schema|migration|orm|prisma|drizzle)\b/i,
  ],
  [
    'devops',
    /\b(docker|kubernetes|k8s|ci[\s/]?cd|deploy|terraform|aws|gcp|azure|infra|nginx|ssh|server|monitor|pipeline|helm|ansible|cloud|vercel|netlify|heroku|digitalocean|linux|systemd|logging)\b/i,
  ],
  [
    'research',
    /\b(search|web[\s-]?search|crawl|scrape|wikipedia|wiki|news|weather|stock|finance|arxiv|paper|research|browse|fetch|summariz|transcript|youtube|read[\s-]?url|markdown[\s-]?convert)\b/i,
  ],
  [
    'productivity',
    /\b(notion|obsidian|logseq|todo|task|calendar|schedule|email|gmail|google[\s-]?workspace|spreadsheet|sheet|docs|note|pkm|plan|organiz|reminder|jira|linear|project[\s-]?manage|trello|asana|knowledge[\s-]?base)\b/i,
  ],
  [
    'communication',
    /\b(slack|discord|telegram|whatsapp|twitter|x\.com|social|messag|chat|mail|sms|voice|tts|speech|whisper|audio|speak|elevenlabs|sonos)\b/i,
  ],
  [
    'marketing',
    /\b(marketing|seo|analytics|ga4|hubspot|crm|ad[\s-]?copy|campaign|content[\s-]?creat|brand|copywriting|lead|shopify|typeform|form|survey|mailchimp|stripe)\b/i,
  ],
  [
    'integrations',
    /\b(api[\s-]?integrat|oauth|zoho|salesforce|pipedrive|airtable|supabase|firebase|mcp|openrouter|gemini[\s-]?cli|model[\s-]?usage|skill[\s-]?creator|mcporter)\b/i,
  ],
  [
    'automation',
    /\b(automat|browser|puppeteer|playwright|regex|scraper|workflow|cron|scheduler|zapier|webhook|shortener|qr[\s-]?code|record|n8n|desktop[\s-]?control|macro|screenshot|capture|image[\s-]?gen|video|pdf|convert|ffmpeg)\b/i,
  ],
  [
    'security',
    /\b(security|guard|inject|vulnerab|protect|encrypt|auth|token|credential|secret|firewall|sandbox|malware|exploit)\b/i,
  ],
];

/** Derive a category from skill metadata using keyword matching. */
function deriveCategory(slug: string, displayName: string, summary: string): string {
  const text = `${slug} ${displayName} ${summary}`;
  for (const [category, pattern] of CATEGORY_RULES) {
    if (pattern.test(text)) {
      return category;
    }
  }
  return 'other';
}

@Injectable()
export class ClawHubService {
  private readonly logger = new Logger(ClawHubService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Get skills from the database with optional filtering and pagination. */
  async getSkills(options?: {
    offset?: number;
    limit?: number;
    category?: string;
  }): Promise<ClawHubSkill[]> {
    const { offset = 0, limit = 100, category } = options ?? {};

    const rows = await this.prisma.clawHubSkill.findMany({
      where: category ? { category } : undefined,
      orderBy: { downloads: 'desc' },
      skip: offset,
      take: limit,
    });

    return rows.map((row) => ({
      slug: row.slug,
      displayName: row.displayName,
      summary: row.summary,
      category: row.category,
      stats: {
        downloads: row.downloads,
        stars: row.stars,
        installsCurrent: row.installsCurrent,
      },
    }));
  }

  /** Get the total count of skills, optionally filtered by category. */
  async getSkillCount(category?: string): Promise<number> {
    return this.prisma.clawHubSkill.count({
      where: category ? { category } : undefined,
    });
  }

  /** Fetch all skills from ClawHub API and upsert into the database. */
  async syncFromRegistry(): Promise<number> {
    let cursor: string | undefined;
    let pages = 0;
    let synced = 0;

    while (pages < MAX_PAGES) {
      const url = new URL(CLAWHUB_API_URL);
      url.searchParams.set('sort', 'downloads');
      url.searchParams.set('limit', String(PAGE_LIMIT));
      if (cursor) {
        url.searchParams.set('cursor', cursor);
      }

      const response = await fetch(url.toString());
      if (!response.ok) {
        throw new Error(`ClawHub API returned ${response.status}`);
      }

      const data = (await response.json()) as ClawHubApiResponse;
      const items = data.items ?? [];
      pages++;

      if (items.length === 0) break;

      for (const item of items) {
        if (!item.slug || !item.displayName) continue;
        const summary = item.summary ?? '';
        const category = deriveCategory(item.slug, item.displayName, summary);

        await this.prisma.clawHubSkill.upsert({
          where: { slug: item.slug },
          create: {
            slug: item.slug,
            displayName: item.displayName,
            summary,
            category,
            downloads: item.stats?.downloads ?? 0,
            stars: item.stats?.stars ?? 0,
            installsCurrent: item.stats?.installsCurrent ?? 0,
            version: item.latestVersion?.version ?? null,
          },
          update: {
            displayName: item.displayName,
            summary,
            category,
            downloads: item.stats?.downloads ?? 0,
            stars: item.stats?.stars ?? 0,
            installsCurrent: item.stats?.installsCurrent ?? 0,
            version: item.latestVersion?.version ?? null,
          },
        });
        synced++;
      }

      cursor = data.nextCursor;
      if (!cursor) break;
    }

    this.logger.log(`Synced ${synced} skills from ClawHub registry (${pages} pages)`);
    return synced;
  }
}

interface ClawHubApiResponse {
  items: ClawHubApiSkill[];
  nextCursor?: string;
}

interface ClawHubApiSkill {
  slug: string;
  displayName?: string;
  summary?: string;
  stats?: {
    downloads?: number;
    stars?: number;
    installsCurrent?: number;
  };
  latestVersion?: {
    version?: string;
  };
}

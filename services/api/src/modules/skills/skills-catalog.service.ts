import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import type { AppConfig } from '../../config/configuration.js';

export interface CatalogSkill {
  name: string;
  description: string;
  author: string;
  category: string;
  url: string;
}

interface GitHubContent {
  name: string;
  type: string;
}

const GITHUB_API_URL =
  'https://api.github.com/repos/VoltAgent/awesome-openclaw-skills/contents/categories';
const RAW_BASE_URL =
  'https://raw.githubusercontent.com/VoltAgent/awesome-openclaw-skills/main/categories';
const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

/** Convert "browser-and-automation.md" → "Browser & Automation" */
function prettifyCategory(filename: string): string {
  return filename
    .replace(/\.md$/, '')
    .replace(/-/g, ' ')
    .replace(/\band\b/g, '&')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Parse markdown list entries: `- [name](url) - Description.` */
function parseCategoryFile(content: string, category: string): CatalogSkill[] {
  const skills: CatalogSkill[] = [];
  const lineRegex = /^-\s+\[([^\]]+)\]\(([^)]+)\)\s+-\s+(.+)$/gm;

  let match: RegExpExecArray | null;
  while ((match = lineRegex.exec(content)) !== null) {
    const name = match[1].trim();
    const url = match[2];
    const description = match[3].trim().replace(/\.$/, '');

    // Extract author from GitHub URL: .../skills/{author}/{skill}/...
    const authorMatch = url.match(/\/skills\/([^/]+)\//);
    const author = authorMatch?.[1] ?? 'Community';

    skills.push({ name, description, author, category, url });
  }

  return skills;
}

@Injectable()
export class SkillsCatalogService implements OnModuleInit {
  private readonly logger = new Logger(SkillsCatalogService.name);
  private readonly githubToken: string;
  private cache: CatalogSkill[] = [];

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    this.githubToken = this.configService.get('githubToken', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    await this.refresh();
  }

  @Interval(REFRESH_INTERVAL_MS)
  async refresh(): Promise<void> {
    try {
      const categoryFiles = await this.fetchCategoryFiles();
      const results = await Promise.allSettled(
        categoryFiles.map((file) => this.fetchAndParseCategory(file)),
      );

      this.cache = results
        .filter((r): r is PromiseFulfilledResult<CatalogSkill[]> => r.status === 'fulfilled')
        .flatMap((r) => r.value);

      this.logger.log(
        `Refreshed skills catalog: ${this.cache.length} skills from ${categoryFiles.length} categories`,
      );
    } catch (error) {
      this.logger.error('Failed to refresh skills catalog', error);
    }
  }

  getCatalog(): CatalogSkill[] {
    return this.cache;
  }

  private githubHeaders(): Record<string, string> {
    const headers: Record<string, string> = { Accept: 'application/vnd.github.v3+json' };
    if (this.githubToken) {
      headers.Authorization = `token ${this.githubToken}`;
    }
    return headers;
  }

  /** List category markdown files from the repo. */
  private async fetchCategoryFiles(): Promise<string[]> {
    const res = await fetch(GITHUB_API_URL, { headers: this.githubHeaders() });

    if (!res.ok) {
      throw new Error(`GitHub API returned ${res.status}`);
    }

    const items = (await res.json()) as GitHubContent[];
    return items.filter((i) => i.type === 'file' && i.name.endsWith('.md')).map((i) => i.name);
  }

  /** Fetch a single category file and parse all skill entries. */
  private async fetchAndParseCategory(filename: string): Promise<CatalogSkill[]> {
    const res = await fetch(`${RAW_BASE_URL}/${filename}`, {
      headers: this.githubHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch ${filename}: ${res.status}`);
    }

    const content = await res.text();
    const category = prettifyCategory(filename);
    return parseCategoryFile(content, category);
  }
}

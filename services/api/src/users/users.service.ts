import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { User } from '@prisma/client';
import type { ClawHubSkill } from '@startclaw/shared';
import { ErrorCodes } from '@startclaw/shared';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Find a user by their unique ID. */
  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Find a user by email address. */
  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  /** Find a user by their Google account ID. */
  async findByGoogleId(googleId: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { googleId } });
  }

  /** Create a new user from Google OAuth data. */
  async create(data: {
    email: string;
    name: string | null;
    avatarUrl: string | null;
    googleId: string;
  }): Promise<User> {
    return this.prisma.user.create({ data });
  }

  /** Create a new user with email and password. */
  async createWithPassword(data: {
    email: string;
    name: string | null;
    passwordHash: string;
  }): Promise<User> {
    return this.prisma.user.create({ data });
  }

  /** Get the user's saved skills as full ClawHubSkill objects (joined from DB). */
  async getSelectedSkills(userId: string): Promise<ClawHubSkill[]> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException({
        errors: [{ code: ErrorCodes.AUTH.USER_NOT_FOUND, message: 'User not found' }],
      });
    }
    const slugs = user.selectedSkills as unknown as string[];
    if (!Array.isArray(slugs) || slugs.length === 0) return [];

    const skills = await this.prisma.clawHubSkill.findMany({
      where: { slug: { in: slugs } },
    });

    const skillMap = new Map(skills.map((s) => [s.slug, s]));

    // Preserve user's ordering, filter out removed skills
    return slugs
      .filter((slug) => skillMap.has(slug))
      .map((slug) => {
        const s = skillMap.get(slug)!;
        return {
          slug: s.slug,
          displayName: s.displayName,
          summary: s.summary,
          category: s.category,
          stats: {
            downloads: s.downloads,
            stars: s.stars,
            installsCurrent: s.installsCurrent,
          },
        };
      });
  }

  /** Update the user's saved skills (stores slugs only, validates against catalog). */
  async updateSelectedSkills(userId: string, slugs: string[]): Promise<ClawHubSkill[]> {
    if (slugs.length > 0) {
      const existing = await this.prisma.clawHubSkill.findMany({
        where: { slug: { in: slugs } },
        select: { slug: true },
      });
      const found = new Set(existing.map((s) => s.slug));
      const invalid = slugs.filter((s) => !found.has(s));
      if (invalid.length > 0) {
        throw new BadRequestException({
          errors: [
            {
              code: ErrorCodes.DEPLOY.INVALID_SKILL,
              message: `Unknown skills: ${invalid.join(', ')}`,
            },
          ],
        });
      }
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { selectedSkills: slugs },
    });

    return this.getSelectedSkills(userId);
  }
}

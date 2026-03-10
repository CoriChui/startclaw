import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCodes } from '@startclaw/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import type { SessionTurn } from '@prisma/client';

@Injectable()
export class MiniAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deploymentsService: DeploymentsService,
  ) {}

  /** Get conversation history filtered by sender (Telegram username). */
  async getHistory(
    deploymentId: string,
    telegramUsername: string | undefined,
    offset: number,
    limit: number,
  ): Promise<{ turns: SessionTurn[]; total: number }> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
    });

    if (!deployment) {
      throw new NotFoundException({
        errors: [{ code: ErrorCodes.DEPLOY.NOT_FOUND, message: 'Deployment not found' }],
      });
    }

    // If no username available, return empty (can't filter)
    if (!telegramUsername) {
      return { turns: [], total: 0 };
    }

    const senderFilter = telegramUsername;

    // Read live (unarchived) turns from trace file, filtered by sender
    const liveTurns = this.deploymentsService.readLiveTraceTurns(deployment.volumePath);
    const filteredLive = liveTurns.filter((t) => t.sender === senderFilter);

    // Get archived turn IDs to deduplicate
    const archivedTurnIds = new Set<string>();
    if (filteredLive.length > 0) {
      const existing = await this.prisma.sessionTurn.findMany({
        where: {
          deploymentId,
          turnId: { in: filteredLive.map((t) => t.turnId) },
        },
        select: { turnId: true },
      });
      for (const e of existing) archivedTurnIds.add(e.turnId);
    }

    const newLiveTurns = filteredLive.filter((t) => !archivedTurnIds.has(t.turnId));

    // Count archived turns matching sender
    const dbTotal = await this.prisma.sessionTurn.count({
      where: { deploymentId, sender: senderFilter },
    });
    const total = dbTotal + newLiveTurns.length;

    // If offset is within live turns range, include them
    if (offset < newLiveTurns.length) {
      newLiveTurns.sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );

      const liveSlice = newLiveTurns.slice(offset, offset + limit);
      const remaining = limit - liveSlice.length;

      const liveMapped: SessionTurn[] = liveSlice.map((t) => ({
        id: t.turnId,
        deploymentId,
        turnId: t.turnId,
        timestamp: new Date(t.timestamp),
        sender: t.sender,
        userMessage: t.userMessage,
        botResponse: t.botResponse,
        model: t.model,
        inputTokens: t.inputTokens,
        outputTokens: t.outputTokens,
        durationMs: t.durationMs,
        toolCalls: t.toolCalls,
        iterations: t.iterations,
        success: t.success,
      }));

      if (remaining > 0) {
        const dbTurns = await this.prisma.sessionTurn.findMany({
          where: { deploymentId, sender: senderFilter },
          orderBy: { timestamp: 'desc' },
          skip: 0,
          take: remaining,
        });
        return { turns: [...liveMapped, ...dbTurns], total };
      }

      return { turns: liveMapped, total };
    }

    const dbOffset = offset - newLiveTurns.length;
    const dbTurns = await this.prisma.sessionTurn.findMany({
      where: { deploymentId, sender: senderFilter },
      orderBy: { timestamp: 'desc' },
      skip: dbOffset,
      take: limit,
    });

    return { turns: dbTurns, total };
  }
}

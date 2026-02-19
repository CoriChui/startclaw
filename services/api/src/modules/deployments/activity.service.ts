import { Injectable } from '@nestjs/common';
import type { DeploymentEvent } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  /** Log a deployment event. */
  async logEvent(deploymentId: string, type: string, message: string): Promise<DeploymentEvent> {
    return this.prisma.deploymentEvent.create({
      data: { deploymentId, type, message },
    });
  }

  /** Get recent activity for a deployment. */
  async getActivity(deploymentId: string, limit = 20): Promise<DeploymentEvent[]> {
    return this.prisma.deploymentEvent.findMany({
      where: { deploymentId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}

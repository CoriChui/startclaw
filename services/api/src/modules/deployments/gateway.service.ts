import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt } from '../../common/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import type { AppConfig } from '../../config/configuration.js';

interface ZeroClawStatus {
  version?: string;
  uptime?: number;
  channels?: Record<string, unknown>;
}

interface CronJob {
  id: string;
  name: string;
  enabled: boolean;
  schedule: Record<string, unknown>;
  message: string;
}

interface AddCronJobParams {
  name: string;
  enabled: boolean;
  schedule: { kind: string; expr?: string; everyMs?: number; tz?: string };
  message: string;
}

@Injectable()
export class GatewayService {
  private readonly logger = new Logger(GatewayService.name);
  private readonly isProduction: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly dockerService: DockerService,
  ) {
    this.isProduction = process.env.NODE_ENV === 'production';
  }

  /** Resolve the gateway base URL for a deployment. */
  private async baseUrl(deploymentId: string, containerId: string | null): Promise<string> {
    if (!this.isProduction && containerId) {
      const hostPort = await this.dockerService.getHostPort(containerId);
      if (hostPort) {
        return `http://localhost:${hostPort}`;
      }
    }
    return `http://bot_${deploymentId}:42617`;
  }

  private async authHeaders(
    deploymentId: string,
  ): Promise<{ headers: Record<string, string>; containerId: string | null }> {
    const deployment = await this.prisma.deployment.findUniqueOrThrow({
      where: { id: deploymentId },
      select: { gatewayToken: true, containerId: true },
    });

    if (!deployment.gatewayToken) {
      throw new Error(`No gateway token for deployment ${deploymentId}`);
    }

    const encKey = this.configService.get('encryptionKey', { infer: true });
    const token = decrypt(deployment.gatewayToken, encKey);

    return {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      containerId: deployment.containerId,
    };
  }

  /** Check health/status of a ZeroClaw container. */
  async health(deploymentId: string): Promise<ZeroClawStatus> {
    const { headers, containerId } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/api/status`, { headers });

    if (!response.ok) {
      throw new Error(`ZeroClaw health check failed: ${response.status}`);
    }

    return (await response.json()) as ZeroClawStatus;
  }

  /** Send a chat message via the OpenAI-compatible endpoint. */
  async chat(deploymentId: string, message: string): Promise<string> {
    const { headers, containerId } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messages: [{ role: 'user', content: message }],
      }),
    });

    if (!response.ok) {
      throw new Error(`ZeroClaw chat failed: ${response.status}`);
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return data.choices?.[0]?.message?.content ?? '';
  }

  /** List cron jobs from a running container. */
  async listCronJobs(deploymentId: string): Promise<CronJob[]> {
    const { headers, containerId } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/api/cron`, { headers });

    if (!response.ok) {
      throw new Error(`ZeroClaw list cron jobs failed: ${response.status}`);
    }

    const data = (await response.json()) as { jobs?: CronJob[] };
    return data.jobs ?? [];
  }

  /** Add a cron job to a running container. */
  async addCronJob(deploymentId: string, job: AddCronJobParams): Promise<void> {
    const { headers, containerId } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/api/cron`, {
      method: 'POST',
      headers,
      body: JSON.stringify(job),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ZeroClaw add cron job failed: ${response.status} — ${text}`);
    }
  }

  /** Remove a cron job from a running container. */
  async removeCronJob(deploymentId: string, jobId: string): Promise<void> {
    const { headers, containerId } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/api/cron/${jobId}`, {
      method: 'DELETE',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ZeroClaw remove cron job failed: ${response.status} — ${text}`);
    }
  }

  /** Start WhatsApp QR pairing. */
  async getWhatsAppQr(
    deploymentId: string,
    containerId: string,
    force: boolean,
  ): Promise<{ qrDataUrl: string; alreadyLinked: boolean; message: string }> {
    const { headers } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/api/whatsapp/qr${force ? '?force=true' : ''}`, {
      method: 'POST',
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ZeroClaw WhatsApp QR failed: ${response.status} — ${text}`);
    }

    return (await response.json()) as {
      qrDataUrl: string;
      alreadyLinked: boolean;
      message: string;
    };
  }

  /** Check WhatsApp pairing status. */
  async getWhatsAppStatus(
    deploymentId: string,
    containerId: string,
  ): Promise<{ connected: boolean; linked: boolean; running: boolean; message: string }> {
    const { headers } = await this.authHeaders(deploymentId);
    const url = await this.baseUrl(deploymentId, containerId);
    const response = await fetch(`${url}/api/whatsapp/status`, { headers });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ZeroClaw WhatsApp status failed: ${response.status} — ${text}`);
    }

    return (await response.json()) as {
      connected: boolean;
      linked: boolean;
      running: boolean;
      message: string;
    };
  }
}

import { Injectable, Logger } from '@nestjs/common';
import Docker from 'dockerode';

interface CreateContainerOptions {
  imageName: string;
  envVars: Record<string, string>;
  name: string;
}

@Injectable()
export class DockerService {
  private readonly docker: Docker;
  private readonly logger = new Logger(DockerService.name);

  constructor() {
    this.docker = new Docker();
  }

  /** Create and start a Docker container with resource limits. */
  async createContainer(options: CreateContainerOptions): Promise<{ containerId: string }> {
    const container = await this.docker.createContainer({
      Image: options.imageName,
      Env: Object.entries(options.envVars).map(([k, v]) => `${k}=${v}`),
      name: options.name,
      HostConfig: {
        Memory: 256 * 1024 * 1024, // 256MB
        NanoCpus: 0.25 * 1e9, // 0.25 CPU
        RestartPolicy: { Name: 'always' },
      },
    });

    await container.start();
    this.logger.log(`Container ${container.id} started`);

    return { containerId: container.id };
  }

  /** Stop a running container. Ignores errors if already stopped. */
  async stopContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId);
      await container.stop();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('is not running') && !message.includes('No such container')) {
        throw error;
      }
      this.logger.warn(`Container ${containerId} already stopped or not found`);
    }
  }

  /** Remove a container forcefully. */
  async removeContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId);
      await container.remove({ force: true });
      this.logger.log(`Container ${containerId} removed`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('No such container')) {
        throw error;
      }
      this.logger.warn(`Container ${containerId} not found for removal`);
    }
  }
}

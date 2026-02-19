import { Injectable, Logger } from '@nestjs/common';
import Docker from 'dockerode';

interface CreateContainerOptions {
  imageName: string;
  envVars: Record<string, string>;
  name: string;
  volumePath?: string;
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
    const binds: string[] = [];
    if (options.volumePath) {
      binds.push(`${options.volumePath}:/root/.openclaw`);
    }

    const container = await this.docker.createContainer({
      Image: options.imageName,
      Env: Object.entries(options.envVars).map(([k, v]) => `${k}=${v}`),
      name: options.name,
      HostConfig: {
        Memory: 4 * 1024 * 1024 * 1024, // 4GB
        NanoCpus: 0.5 * 1e9, // 0.5 CPU
        RestartPolicy: { Name: 'always' },
        Binds: binds.length > 0 ? binds : undefined,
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

  /** Remove a container by name. Ignores errors if not found. */
  async removeContainerByName(name: string): Promise<void> {
    try {
      const containers = await this.docker.listContainers({
        all: true,
        filters: { name: [name] },
      });
      // listContainers name filter is a substring match, so verify exact name
      const match = containers.find((c) => c.Names.includes(`/${name}`));
      if (match) {
        const container = this.docker.getContainer(match.Id);
        await container.remove({ force: true });
        this.logger.log(`Removed stale container ${name} (${match.Id})`);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to remove container by name ${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Get the running state of a container. Returns null if container not found. */
  async getContainerState(
    containerId: string,
  ): Promise<{ running: boolean; exitCode: number } | null> {
    try {
      const container = this.docker.getContainer(containerId);
      const info = await container.inspect();
      return {
        running: info.State.Running,
        exitCode: info.State.ExitCode,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('No such container')) {
        return null;
      }
      throw error;
    }
  }

  /** Get recent container logs as a string. */
  async getContainerLogs(containerId: string, tail = 50): Promise<string> {
    try {
      const container = this.docker.getContainer(containerId);
      const buffer = await container.logs({
        stdout: true,
        stderr: true,
        tail,
        timestamps: false,
      });
      // dockerode returns a Buffer with Docker stream headers (8-byte prefix per frame)
      return this.demuxDockerStream(buffer as unknown as Buffer);
    } catch {
      return '';
    }
  }

  /** Strip Docker stream multiplexing headers from log output. */
  private demuxDockerStream(buffer: Buffer): string {
    const lines: string[] = [];
    let offset = 0;
    while (offset + 8 <= buffer.length) {
      const size = buffer.readUInt32BE(offset + 4);
      if (offset + 8 + size > buffer.length) break;
      lines.push(buffer.subarray(offset + 8, offset + 8 + size).toString('utf-8'));
      offset += 8 + size;
    }
    return lines.join('');
  }
}

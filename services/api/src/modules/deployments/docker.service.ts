import { Injectable, Logger } from '@nestjs/common';
import Docker from 'dockerode';

interface CreateContainerOptions {
  imageName: string;
  envVars: Record<string, string>;
  name: string;
  volumePath?: string;
  networkName?: string;
}

@Injectable()
export class DockerService {
  private readonly docker: Docker;
  private readonly logger = new Logger(DockerService.name);

  constructor() {
    this.docker = new Docker();
  }

  private static readonly SENSITIVE_ENV_KEYS = new Set([
    'PLATFORM_TOKEN',
    'AI_API_KEY',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GEMINI_API_KEY',
    'SLACK_APP_TOKEN',
    'BRAVE_API_KEY',
    'SYSTEM_PROMPT',
  ]);

  private sanitizeEnvVars(envVars: Record<string, string>): Record<string, string> {
    const sanitized: Record<string, string> = {};
    for (const [key, value] of Object.entries(envVars)) {
      sanitized[key] = DockerService.SENSITIVE_ENV_KEYS.has(key) ? '***' : value;
    }
    return sanitized;
  }

  /** Create and start a Docker container with resource limits. */
  async createContainer(options: CreateContainerOptions): Promise<{ containerId: string }> {
    this.logger.debug(
      `Creating container ${options.name} with image=${options.imageName}, env=${JSON.stringify(this.sanitizeEnvVars(options.envVars))}`,
    );

    const binds: string[] = [];
    if (options.volumePath) {
      binds.push(`${options.volumePath}:/home/botuser/.openclaw`);
    }

    const container = await this.docker.createContainer({
      Image: options.imageName,
      Env: Object.entries(options.envVars).map(([k, v]) => `${k}=${v}`),
      name: options.name,
      HostConfig: {
        Memory: 6 * 1024 * 1024 * 1024, // 6GB — Chrome + gateway need headroom
        NanoCpus: 1 * 1e9, // 1 CPU
        ShmSize: 256 * 1024 * 1024, // 256MB — Chrome needs >64MB default for browser tool
        RestartPolicy: { Name: 'always' },
        Binds: binds.length > 0 ? binds : undefined,
      },
      ...(options.networkName
        ? { NetworkingConfig: { EndpointsConfig: { [options.networkName]: {} } } }
        : {}),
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

  /** Restart a running container. */
  async restartContainer(containerId: string): Promise<void> {
    const container = this.docker.getContainer(containerId);
    await container.restart({ t: 10 });
    this.logger.log(`Container ${containerId} restarted`);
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
  ): Promise<{ running: boolean; exitCode: number; health: string } | null> {
    try {
      const container = this.docker.getContainer(containerId);
      const info = await container.inspect();
      return {
        running: info.State.Running,
        exitCode: info.State.ExitCode,
        health: (info.State.Health?.Status as string) ?? 'none',
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('No such container')) {
        return null;
      }
      throw error;
    }
  }

  /** Look up a container by exact name and return its state + actual ID. Returns null if not found. */
  async getContainerStateByName(
    name: string,
  ): Promise<{ containerId: string; running: boolean; exitCode: number; health: string } | null> {
    try {
      const containers = await this.docker.listContainers({
        all: true,
        filters: { name: [name] },
      });
      const match = containers.find((c) => c.Names.includes(`/${name}`));
      if (!match) return null;

      const container = this.docker.getContainer(match.Id);
      const info = await container.inspect();
      return {
        containerId: match.Id,
        running: info.State.Running,
        exitCode: info.State.ExitCode,
        health: (info.State.Health?.Status as string) ?? 'none',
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

  /** Execute a command inside a running container and return stdout. */
  async execInContainer(containerId: string, cmd: string[], timeoutMs = 10_000): Promise<string> {
    const container = this.docker.getContainer(containerId);
    const exec = await container.exec({
      Cmd: cmd,
      AttachStdout: true,
      AttachStderr: true,
    });

    const stream = await exec.start({ hijack: true, stdin: false });
    const chunks: Buffer[] = [];

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        stream.destroy();
        reject(new Error(`exec timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        clearTimeout(timer);
        resolve(this.demuxDockerStream(Buffer.concat(chunks)));
      });
      stream.on('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  /** Create an isolated bridge network. Idempotent — skips creation if one already exists with this name. */
  async createNetwork(name: string): Promise<void> {
    // Docker allows duplicate network names; list first to avoid creating duplicates.
    const existing = await this.docker.listNetworks({ filters: { name: [name] } });
    const exact = existing.filter((n) => n.Name === name);
    if (exact.length > 0) {
      this.logger.debug(`Network ${name} already exists — skipping create`);
      return;
    }
    await this.docker.createNetwork({ Name: name, Driver: 'bridge' });
    this.logger.debug(`Network ${name} created`);
  }

  /** Remove a network by name. Removes all matches (guards against duplicate-name ambiguity). */
  async removeNetwork(name: string): Promise<void> {
    const existing = await this.docker.listNetworks({ filters: { name: [name] } });
    const exact = existing.filter((n) => n.Name === name);
    for (const n of exact) {
      try {
        await this.docker.getNetwork(n.Id).remove();
        this.logger.debug(`Network ${n.Id} (${name}) removed`);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('No such network')) {
          throw error;
        }
      }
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

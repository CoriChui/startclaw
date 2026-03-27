import { Injectable, Logger } from '@nestjs/common';
import { resolve } from 'node:path';
import Docker from 'dockerode';

interface CreateContainerOptions {
  imageName: string;
  name: string;
  dataDir: string;
  deploymentId: string;
  networkName?: string;
  apiKey?: string;
  provider?: string;
  model?: string;
}

/** Shared Docker network name for API ↔ bot container communication. */
export const ZEROCLAW_INTERNAL_NETWORK = 'zeroclaw-internal';

@Injectable()
export class DockerService {
  private readonly docker: Docker;
  private readonly logger = new Logger(DockerService.name);

  constructor() {
    this.docker = new Docker();
  }

  /** Ensure the shared internal network exists so the API can reach bot containers. */
  async ensureInternalNetwork(): Promise<void> {
    await this.createNetwork(ZEROCLAW_INTERNAL_NETWORK);
  }

  /** Create and start a ZeroClaw bot container with resource limits. */
  async createContainer(options: CreateContainerOptions): Promise<{ containerId: string }> {
    this.logger.debug(`Creating container ${options.name} with image=${options.imageName}`);

    const bindPath = `${resolve(options.dataDir, options.deploymentId)}:/zeroclaw-data`;
    const screenshotsDir = resolve(options.dataDir, '..', 'screenshots');
    // Mount inside workspace so channel adapters' workspace-path validation allows attachments.
    // Read-write so bots can write HTML files for /render (sidecar HTML→PDF conversion).
    const screenshotsBind = `${screenshotsDir}:/zeroclaw-data/workspace/screenshots`;

    // Docker only allows one network at creation time; connect additional networks after start.
    const container = await this.docker.createContainer({
      Image: options.imageName,
      Cmd: ['daemon', '--config-dir', '/zeroclaw-data/.zeroclaw'],
      name: options.name,
      Env: [
        'ZEROCLAW_WORKSPACE=/zeroclaw-data/workspace',
        'ZEROCLAW_ALLOW_PUBLIC_BIND=true',
        ...(options.apiKey ? [`API_KEY=${options.apiKey}`] : []),
        ...(options.provider ? [`ZEROCLAW_PROVIDER=${options.provider}`] : []),
        ...(options.model ? [`ZEROCLAW_MODEL=${options.model}`] : []),
      ],
      ExposedPorts: { '42617/tcp': {} },
      HostConfig: {
        Memory: 128 * 1024 * 1024, // 128MB — ZeroClaw Rust binary idles at <5MB
        NanoCpus: 250_000_000, // 0.25 CPU
        RestartPolicy: { Name: 'always' },
        Binds: [bindPath, screenshotsBind],
        PortBindings: { '42617/tcp': [{ HostPort: '0' }] },
      },
      NetworkingConfig: {
        EndpointsConfig: { [ZEROCLAW_INTERNAL_NETWORK]: {} },
      },
    });

    // Connect to the per-deployment isolated network before starting
    if (options.networkName) {
      const network = this.docker.getNetwork(options.networkName);
      await network.connect({ Container: container.id });
    }

    await container.start();
    this.logger.log(`Container ${container.id} started`);

    return { containerId: container.id };
  }

  /** Find a container by name. Returns the container handle or null if not found. */
  async findContainer(name: string): Promise<Docker.Container | null> {
    try {
      const containers = await this.docker.listContainers({ all: true, filters: { name: [name] } });
      const match = containers.find((c) => c.Names?.some((n) => n === `/${name}` || n === name));
      return match ? this.docker.getContainer(match.Id) : null;
    } catch {
      return null;
    }
  }

  /** Get the host-mapped port for container port 42617. Returns null if not found. */
  async getHostPort(containerId: string): Promise<number | null> {
    try {
      const container = this.docker.getContainer(containerId);
      const info = await container.inspect();
      const bindings = info.NetworkSettings.Ports?.['42617/tcp'];
      if (bindings && bindings.length > 0) {
        return parseInt(bindings[0].HostPort, 10);
      }
      return null;
    } catch {
      return null;
    }
  }

  /** Stop a running container. Ignores errors if already stopped. */
  async stopContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId);
      await container.stop();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        !message.includes('is not running') &&
        !message.includes('No such container') &&
        !message.includes('container already stopped') &&
        !message.includes('(HTTP code 304)')
      ) {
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

  /**
   * Poll Docker health status until the container is healthy or the timeout expires.
   * Returns true if the container became healthy within the timeout.
   */
  async awaitContainerHealthy(
    containerId: string,
    timeoutMs = 10_000,
    intervalMs = 200,
  ): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const state = await this.getContainerState(containerId);
      if (!state || !state.running) return false;
      if (state.health === 'healthy' || state.health === 'none') return true;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    return false;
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
      Env: ['NO_COLOR=1', 'TERM=dumb'],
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

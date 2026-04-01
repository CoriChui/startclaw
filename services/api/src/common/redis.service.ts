import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { AppConfig } from '../config/configuration.js';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const url = this.configService.get('redisUrl', { infer: true });
    this.client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 3 });
    this.client.on('error', (err: Error) => this.logger.warn(`Redis error: ${err.message}`));
    void this.client.connect().catch((err: Error) => {
      this.logger.warn(`Redis connect failed: ${err.message} — shared bot features disabled`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit().catch(() => {});
  }

  /** Returns the raw ioredis client for advanced operations. */
  get raw(): Redis {
    return this.client;
  }

  /** Get the value for a key, or null if the key does not exist. */
  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  /** Set a key to a string value, with an optional TTL in seconds. */
  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.set(key, value, 'EX', ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  /** Delete a key. */
  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  /** Returns true if the key exists. */
  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  /** Atomically increment a counter. Sets TTL on first creation (when val === 1). */
  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const val = await this.client.incr(key);
    if (ttlSeconds && val === 1) {
      await this.client.expire(key, ttlSeconds);
    }
    return val;
  }

  /** Atomic GET + DEL (for one-time tokens). */
  async getdel(key: string): Promise<string | null> {
    return this.client.getdel(key);
  }
}

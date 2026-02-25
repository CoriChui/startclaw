import { Injectable, Logger } from '@nestjs/common';
import type { ModelPrice } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Monthly soft limit per bot in USD. */
export const MONTHLY_LIMIT_USD = 15;

/** Warning threshold as a fraction of the monthly limit. */
export const WARNING_THRESHOLD = 0.8;

interface CachedPricing {
  data: Map<string, ModelPrice>;
  expiresAt: number;
}

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);
  private cache: CachedPricing | null = null;
  private readonly cacheTtlMs = 5 * 60 * 1000; // 5 minutes

  constructor(private readonly prisma: PrismaService) {}

  /** Get pricing for a specific model, reading from cache or DB. */
  async getModelPricing(modelId: string): Promise<ModelPrice | null> {
    const cache = await this.ensureCache();
    return cache.get(modelId) ?? null;
  }

  /** Get all model prices. */
  async getAllPricing(): Promise<ModelPrice[]> {
    const cache = await this.ensureCache();
    return Array.from(cache.values());
  }

  /** Cached input tokens are charged at 10% of the full input rate (90% discount). */
  private static readonly CACHE_READ_DISCOUNT = 0.1;

  /** Calculate the cost in USD for a given number of tokens. */
  async calculateCost(
    modelId: string,
    inputTokens: number,
    outputTokens: number,
    cacheReadTokens = 0,
  ): Promise<number> {
    const pricing = await this.getModelPricing(modelId);
    if (!pricing) return 0;

    const inputCost = (inputTokens / 1_000_000) * pricing.inputPer1M;
    const outputCost = (outputTokens / 1_000_000) * pricing.outputPer1M;
    const cacheReadCost =
      (cacheReadTokens / 1_000_000) * pricing.inputPer1M * PricingService.CACHE_READ_DISCOUNT;
    return inputCost + outputCost + cacheReadCost;
  }

  /** Refresh the in-memory cache from the database. */
  async refreshCache(): Promise<void> {
    const models = await this.prisma.modelPrice.findMany();
    const map = new Map<string, ModelPrice>();
    for (const model of models) {
      map.set(model.id, model);
    }
    this.cache = { data: map, expiresAt: Date.now() + this.cacheTtlMs };
    this.logger.log(`Pricing cache refreshed with ${models.length} model(s)`);
  }

  private async ensureCache(): Promise<Map<string, ModelPrice>> {
    if (!this.cache || Date.now() > this.cache.expiresAt) {
      await this.refreshCache();
    }
    return this.cache!.data;
  }
}

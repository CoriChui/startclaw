import { Injectable, Logger } from '@nestjs/common';
import type { ModelPrice } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Monthly soft limit per bot in USD. */
export const MONTHLY_LIMIT_USD = 15;

/** Warning threshold as a fraction of the monthly limit. */
export const WARNING_THRESHOLD = 0.8;

/**
 * Conservative per-1M-token fallback rates used when a model has no pricing record.
 * Based on the most expensive tier (Claude Opus: $15/$75) to prevent under-billing.
 * Cache rates use proportionally scaled Opus-tier estimates.
 */
export const FALLBACK_RATES = {
  inputPer1M: 15.0,
  outputPer1M: 75.0,
  cacheReadPer1M: 0.5,
  cacheWritePer1M: 6.25,
};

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

  /** Calculate the cost in USD for a given number of tokens. */
  async calculateCost(
    modelId: string,
    inputTokens: number,
    outputTokens: number,
    cacheReadTokens = 0,
    cacheWriteTokens = 0,
  ): Promise<number> {
    const pricing = await this.getModelPricing(modelId);

    let inputRate: number;
    let outputRate: number;
    let cacheReadRate: number;
    let cacheWriteRate: number;

    if (pricing) {
      inputRate = pricing.inputPer1M;
      outputRate = pricing.outputPer1M;
      cacheReadRate = pricing.cacheReadPer1M;
      cacheWriteRate = pricing.cacheWritePer1M;
    } else {
      this.logger.error(
        `CRITICAL: No pricing found for model "${modelId}" — using conservative fallback rates. ` +
          `Add a ModelPrice record for this model immediately.`,
      );
      inputRate = FALLBACK_RATES.inputPer1M;
      outputRate = FALLBACK_RATES.outputPer1M;
      cacheReadRate = FALLBACK_RATES.cacheReadPer1M;
      cacheWriteRate = FALLBACK_RATES.cacheWritePer1M;
    }

    const inputCost = (inputTokens / 1_000_000) * inputRate;
    const outputCost = (outputTokens / 1_000_000) * outputRate;
    const cacheReadCost = (cacheReadTokens / 1_000_000) * cacheReadRate;
    const cacheWriteCost = (cacheWriteTokens / 1_000_000) * cacheWriteRate;
    return inputCost + outputCost + cacheReadCost + cacheWriteCost;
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

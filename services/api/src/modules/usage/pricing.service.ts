import { Injectable, Logger } from '@nestjs/common';
import type { ModelPrice } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Monthly included token budget per bot in USD. */
export const MONTHLY_LIMIT_USD = 3;

/** Warning threshold as a fraction of the monthly limit. */
export const WARNING_THRESHOLD = 0.8;

/** Markup applied on top of raw token costs (e.g. 0.10 = 10%). Covers OpenRouter margin + profit. */
export const COST_MARKUP = 0.1;

/** Flat per-request cost for sidecar web requests (browsing, search), estimated average. */
export const WEB_REQUEST_COST_USD = 0.001;

/** Flat per-image cost for Imagen 4 Fast API calls. */
export const IMAGE_COST_PER_REQUEST_USD = 0.02;

/**
 * Conservative per-1M-token fallback rates used when a model has no pricing record.
 * Based on the most expensive model in our catalog (Claude Haiku 4.5: $1.00/$5.00)
 * with a 1.6x safety margin to prevent under-billing unknown models.
 */
export const FALLBACK_RATES = {
  inputPer1M: 1.6,
  outputPer1M: 8.0,
  cacheReadPer1M: 0.16,
  cacheWritePer1M: 2.0,
};

/**
 * Mean fraction of input tokens that are cache reads, per provider.
 *
 * ZeroClaw's runtime trace does not break out cache hits/misses. We use
 * provider-specific averages (derived from aggregated billing data) to
 * estimate the cache-read portion of input tokens. This gives a more
 * accurate cost than billing all input at the full non-cached rate.
 */
export const MEAN_CACHE_READ_RATIO: Record<string, number> = {
  anthropic: 0.5, // Claude prompt caching is aggressive
  openai: 0.3,
  google: 0.2,
  gemini: 0.2,
  deepseek: 0.4, // DeepSeek has aggressive context caching
};

export const DEFAULT_CACHE_READ_RATIO = 0.25;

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

  /** Calculate the cost in USD for a given number of tokens, including markup, web request, and image costs. */
  async calculateCost(
    modelId: string,
    inputTokens: number,
    outputTokens: number,
    cacheReadTokens = 0,
    cacheWriteTokens = 0,
    webRequests = 0,
    imageGenerations = 0,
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
    const tokenCost = inputCost + outputCost + cacheReadCost + cacheWriteCost;
    const webCost = webRequests * WEB_REQUEST_COST_USD;
    const imageCost = imageGenerations * IMAGE_COST_PER_REQUEST_USD;
    return (tokenCost + webCost + imageCost) * (1 + COST_MARKUP);
  }

  /**
   * Estimate cache-read token count from raw input tokens using provider mean ratios.
   *
   * ZeroClaw doesn't report cache breakdowns, so we estimate based on
   * provider-level averages. Returns the estimated cache-read count and
   * the remaining non-cached input count.
   */
  async estimateCacheTokens(
    modelId: string,
    rawInputTokens: number,
  ): Promise<{ effectiveInputTokens: number; estimatedCacheReadTokens: number }> {
    const pricing = await this.getModelPricing(modelId);
    const provider = pricing?.provider?.toLowerCase();
    const ratio: number =
      (provider ? MEAN_CACHE_READ_RATIO[provider] : undefined) ?? DEFAULT_CACHE_READ_RATIO;

    const estimatedCacheReadTokens = Math.round(rawInputTokens * ratio);
    const effectiveInputTokens = rawInputTokens - estimatedCacheReadTokens;

    return { effectiveInputTokens, estimatedCacheReadTokens };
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

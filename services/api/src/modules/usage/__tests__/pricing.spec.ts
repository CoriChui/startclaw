import { FALLBACK_RATES } from '../pricing.service';

describe('FALLBACK_RATES', () => {
  it('uses conservative input rate ($0.50/1M)', () => {
    expect(FALLBACK_RATES.inputPer1M).toBe(0.5);
  });

  it('uses conservative output rate ($4.00/1M)', () => {
    expect(FALLBACK_RATES.outputPer1M).toBe(4.0);
  });

  it('has non-zero cache read rate', () => {
    expect(FALLBACK_RATES.cacheReadPer1M).toBeGreaterThan(0);
  });

  it('has non-zero cache write rate', () => {
    expect(FALLBACK_RATES.cacheWritePer1M).toBeGreaterThan(0);
  });
});

describe('cost calculation formula', () => {
  /** Mirrors PricingService.calculateCost logic for unit testing without DI. */
  function calculateCost(
    inputTokens: number,
    outputTokens: number,
    cacheReadTokens: number,
    cacheWriteTokens: number,
    rates: typeof FALLBACK_RATES,
  ): number {
    return (
      (inputTokens / 1_000_000) * rates.inputPer1M +
      (outputTokens / 1_000_000) * rates.outputPer1M +
      (cacheReadTokens / 1_000_000) * rates.cacheReadPer1M +
      (cacheWriteTokens / 1_000_000) * rates.cacheWritePer1M
    );
  }

  it('returns 0 for zero tokens', () => {
    expect(calculateCost(0, 0, 0, 0, FALLBACK_RATES)).toBe(0);
  });

  it('calculates input cost correctly', () => {
    // 1M input tokens at $0.50/1M = $0.50
    expect(calculateCost(1_000_000, 0, 0, 0, FALLBACK_RATES)).toBe(0.5);
  });

  it('calculates output cost correctly', () => {
    // 1M output tokens at $4.00/1M = $4.00
    expect(calculateCost(0, 1_000_000, 0, 0, FALLBACK_RATES)).toBe(4.0);
  });

  it('calculates combined cost correctly', () => {
    const rates = {
      inputPer1M: 3.0,
      outputPer1M: 15.0,
      cacheReadPer1M: 0.3,
      cacheWritePer1M: 3.75,
    };
    // 500K input = $1.50, 100K output = $1.50, 200K cache read = $0.06, 50K cache write = $0.1875
    const cost = calculateCost(500_000, 100_000, 200_000, 50_000, rates);
    expect(cost).toBeCloseTo(3.2475, 4);
  });

  it('handles small token counts without precision loss', () => {
    const rates = {
      inputPer1M: 3.0,
      outputPer1M: 15.0,
      cacheReadPer1M: 0.3,
      cacheWritePer1M: 3.75,
    };
    // 1 token at $3/1M = $0.000003
    const cost = calculateCost(1, 0, 0, 0, rates);
    expect(cost).toBeCloseTo(0.000003, 8);
  });

  it('fallback rates are at least 2x the cheapest model pricing', () => {
    // Cheapest model: DeepSeek at ~$0.14/$0.28 input/output
    // Fallback should be conservative enough to prevent under-billing
    const cheapestRates = {
      inputPer1M: 0.14,
      outputPer1M: 0.28,
      cacheReadPer1M: 0.014,
      cacheWritePer1M: 0.14,
    };
    expect(FALLBACK_RATES.inputPer1M).toBeGreaterThanOrEqual(cheapestRates.inputPer1M * 2);
    expect(FALLBACK_RATES.outputPer1M).toBeGreaterThanOrEqual(cheapestRates.outputPer1M * 2);
    expect(FALLBACK_RATES.cacheReadPer1M).toBeGreaterThanOrEqual(cheapestRates.cacheReadPer1M * 2);
    expect(FALLBACK_RATES.cacheWritePer1M).toBeGreaterThanOrEqual(
      cheapestRates.cacheWritePer1M * 2,
    );
  });
});

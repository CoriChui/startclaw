import { computeTokenDelta } from '../usage.service';

/**
 * Simulates the getMonthlyUsage delta aggregation loop from UsageService.
 * This mirrors the exact logic to ensure consistency.
 */
interface MockRecord {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
}

function aggregateMonthlyUsage(
  records: MockRecord[],
  baseline: MockRecord | null,
): {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  totalCost: number;
} {
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalCacheWriteTokens = 0;
  let totalCost = 0;

  for (let i = 0; i < records.length; i++) {
    totalCost += records[i].estimatedCostUsd;

    const prev = i === 0 ? baseline : records[i - 1];
    const cur = records[i];

    totalInputTokens += computeTokenDelta(cur.inputTokens, prev?.inputTokens);
    totalOutputTokens += computeTokenDelta(cur.outputTokens, prev?.outputTokens);
    totalCacheReadTokens += computeTokenDelta(cur.cacheReadTokens, prev?.cacheReadTokens);
    totalCacheWriteTokens += computeTokenDelta(cur.cacheWriteTokens, prev?.cacheWriteTokens);
  }

  return {
    totalInputTokens,
    totalOutputTokens,
    totalCacheReadTokens,
    totalCacheWriteTokens,
    totalCost,
  };
}

describe('monthly usage aggregation', () => {
  it('handles empty record list', () => {
    const result = aggregateMonthlyUsage([], null);
    expect(result.totalInputTokens).toBe(0);
    expect(result.totalCost).toBe(0);
  });

  it('first record with no baseline uses full cumulative tokens', () => {
    const records: MockRecord[] = [
      {
        inputTokens: 500,
        outputTokens: 200,
        cacheReadTokens: 100,
        cacheWriteTokens: 50,
        estimatedCostUsd: 0.01,
      },
    ];
    const result = aggregateMonthlyUsage(records, null);
    expect(result.totalInputTokens).toBe(500);
    expect(result.totalOutputTokens).toBe(200);
    expect(result.totalCacheReadTokens).toBe(100);
    expect(result.totalCacheWriteTokens).toBe(50);
  });

  it('first record with baseline computes delta correctly', () => {
    const baseline: MockRecord = {
      inputTokens: 800,
      outputTokens: 400,
      cacheReadTokens: 100,
      cacheWriteTokens: 50,
      estimatedCostUsd: 0,
    };
    const records: MockRecord[] = [
      {
        inputTokens: 1000,
        outputTokens: 500,
        cacheReadTokens: 150,
        cacheWriteTokens: 75,
        estimatedCostUsd: 0.02,
      },
    ];
    const result = aggregateMonthlyUsage(records, baseline);
    expect(result.totalInputTokens).toBe(200);
    expect(result.totalOutputTokens).toBe(100);
    expect(result.totalCacheReadTokens).toBe(50);
    expect(result.totalCacheWriteTokens).toBe(25);
  });

  it('computes deltas between consecutive records', () => {
    const records: MockRecord[] = [
      {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 10,
        cacheWriteTokens: 5,
        estimatedCostUsd: 0.01,
      },
      {
        inputTokens: 300,
        outputTokens: 150,
        cacheReadTokens: 30,
        cacheWriteTokens: 15,
        estimatedCostUsd: 0.02,
      },
      {
        inputTokens: 600,
        outputTokens: 300,
        cacheReadTokens: 60,
        cacheWriteTokens: 30,
        estimatedCostUsd: 0.03,
      },
    ];
    const result = aggregateMonthlyUsage(records, null);
    // First: 100+50+10+5, Delta 1→2: 200+100+20+10, Delta 2→3: 300+150+30+15
    expect(result.totalInputTokens).toBe(600);
    expect(result.totalOutputTokens).toBe(300);
    expect(result.totalCost).toBe(0.06);
  });

  it('handles full reset (all counters drop) correctly', () => {
    const records: MockRecord[] = [
      {
        inputTokens: 1000,
        outputTokens: 500,
        cacheReadTokens: 100,
        cacheWriteTokens: 50,
        estimatedCostUsd: 0.05,
      },
      // Container restart — session files lost, counters reset
      {
        inputTokens: 50,
        outputTokens: 20,
        cacheReadTokens: 5,
        cacheWriteTokens: 2,
        estimatedCostUsd: 0.001,
      },
    ];
    const result = aggregateMonthlyUsage(records, null);
    // First record: 1000+500+100+50, Reset: 50+20+5+2
    expect(result.totalInputTokens).toBe(1050);
    expect(result.totalOutputTokens).toBe(520);
    expect(result.totalCacheReadTokens).toBe(105);
    expect(result.totalCacheWriteTokens).toBe(52);
  });

  it('handles per-counter reset independently (partial file loss)', () => {
    const records: MockRecord[] = [
      {
        inputTokens: 1000,
        outputTokens: 500,
        cacheReadTokens: 200,
        cacheWriteTokens: 100,
        estimatedCostUsd: 0.05,
      },
      // Partial reset: input decreased (files lost), but output still grew
      {
        inputTokens: 900,
        outputTokens: 700,
        cacheReadTokens: 300,
        cacheWriteTokens: 150,
        estimatedCostUsd: 0.03,
      },
    ];
    const result = aggregateMonthlyUsage(records, null);
    // First record: 1000, 500, 200, 100
    // Second record: input reset (900), output delta (200), cache read delta (100), cache write delta (50)
    expect(result.totalInputTokens).toBe(1900);
    expect(result.totalOutputTokens).toBe(700);
    expect(result.totalCacheReadTokens).toBe(300);
    expect(result.totalCacheWriteTokens).toBe(150);
  });

  it('handles multiple resets across the period', () => {
    const records: MockRecord[] = [
      {
        inputTokens: 500,
        outputTokens: 200,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.01,
      },
      {
        inputTokens: 800,
        outputTokens: 400,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.02,
      },
      // First reset
      {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.005,
      },
      {
        inputTokens: 300,
        outputTokens: 150,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.01,
      },
      // Second reset
      {
        inputTokens: 50,
        outputTokens: 25,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.002,
      },
    ];
    const result = aggregateMonthlyUsage(records, null);
    // Segment 1: 500+300=800 input, 200+200=400 output
    // Segment 2: 100+200=300 input, 50+100=150 output
    // Segment 3: 50 input, 25 output
    expect(result.totalInputTokens).toBe(1150);
    expect(result.totalOutputTokens).toBe(575);
  });

  it('sums estimatedCostUsd directly (not recomputed)', () => {
    const records: MockRecord[] = [
      {
        inputTokens: 100,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 1.5,
      },
      {
        inputTokens: 200,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 2.3,
      },
    ];
    const result = aggregateMonthlyUsage(records, null);
    expect(result.totalCost).toBeCloseTo(3.8, 10);
  });

  it('baseline prevents cross-period overcounting', () => {
    // Baseline from previous period: bot already used 5000 input tokens
    const baseline: MockRecord = {
      inputTokens: 5000,
      outputTokens: 2000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      estimatedCostUsd: 0,
    };
    // First record in new period: cumulative is 5200 (only 200 new)
    const records: MockRecord[] = [
      {
        inputTokens: 5200,
        outputTokens: 2100,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.01,
      },
    ];
    const result = aggregateMonthlyUsage(records, baseline);
    expect(result.totalInputTokens).toBe(200);
    expect(result.totalOutputTokens).toBe(100);
  });

  it('baseline + reset in new period handled correctly', () => {
    const baseline: MockRecord = {
      inputTokens: 5000,
      outputTokens: 2000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      estimatedCostUsd: 0,
    };
    // Container was reset after period started — cumulative lower than baseline
    const records: MockRecord[] = [
      {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.005,
      },
    ];
    const result = aggregateMonthlyUsage(records, baseline);
    // Reset detected (100 < 5000): delta = 100
    expect(result.totalInputTokens).toBe(100);
    expect(result.totalOutputTokens).toBe(50);
  });
});

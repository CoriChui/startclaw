import { computeTokenDelta } from '../usage.service';

describe('computeTokenDelta', () => {
  it('returns current value when no previous record', () => {
    expect(computeTokenDelta(500, undefined)).toBe(500);
  });

  it('returns 0 when current equals previous', () => {
    expect(computeTokenDelta(1000, 1000)).toBe(0);
  });

  it('computes normal delta when current > previous', () => {
    expect(computeTokenDelta(1200, 1000)).toBe(200);
  });

  it('treats decrease as reset — returns full current value', () => {
    expect(computeTokenDelta(50, 1000)).toBe(50);
  });

  it('handles reset to zero', () => {
    expect(computeTokenDelta(0, 1000)).toBe(0);
  });

  it('handles first record with zero tokens', () => {
    expect(computeTokenDelta(0, undefined)).toBe(0);
  });

  it('handles previous = 0 with new tokens', () => {
    expect(computeTokenDelta(500, 0)).toBe(500);
  });

  it('handles large token counts', () => {
    expect(computeTokenDelta(2_000_000_000, 1_999_999_000)).toBe(1_000);
  });
});

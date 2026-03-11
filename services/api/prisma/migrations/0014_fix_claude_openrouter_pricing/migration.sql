-- Fix Claude pricing to match actual OpenRouter rates for claude-haiku-4.5
-- Previous: $0.80/$4.00 (Anthropic direct), actual OpenRouter cost: $1.00/$5.00
UPDATE "model_prices" SET
  "input_per_1m" = 1.00,
  "output_per_1m" = 5.00,
  "cache_read_per_1m" = 0.10,
  "cache_write_per_1m" = 1.25,
  "updated_at" = NOW()
WHERE "id" = 'claude';

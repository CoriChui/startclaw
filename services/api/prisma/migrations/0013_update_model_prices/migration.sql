-- Switch to cheaper models and update pricing
-- GPT: openai/gpt-5.2 → openai/gpt-5-mini
UPDATE "model_prices" SET
  "name" = 'GPT',
  "input_per_1m" = 0.25,
  "output_per_1m" = 2.00,
  "cache_read_per_1m" = 0.025,
  "cache_write_per_1m" = 0
WHERE "id" = 'gpt';

-- Claude: anthropic/claude-sonnet-4.6 → anthropic/claude-haiku-4.5
UPDATE "model_prices" SET
  "name" = 'Claude',
  "input_per_1m" = 0.25,
  "output_per_1m" = 1.25,
  "cache_read_per_1m" = 0.025,
  "cache_write_per_1m" = 0.3125
WHERE "id" = 'claude';

-- Gemini: google/gemini-3.1-pro-preview → google/gemini-2.5-flash
UPDATE "model_prices" SET
  "name" = 'Gemini',
  "input_per_1m" = 0.15,
  "output_per_1m" = 0.60,
  "cache_read_per_1m" = 0.01875,
  "cache_write_per_1m" = 0
WHERE "id" = 'gemini';

-- Add DeepSeek V3.2 as a new model option
INSERT INTO "model_prices" ("id", "name", "provider", "input_per_1m", "output_per_1m", "cache_read_per_1m", "cache_write_per_1m", "updated_at")
VALUES ('deepseek', 'DeepSeek', 'DeepSeek', 0.24, 0.38, 0.024, 0, NOW())
ON CONFLICT ("id") DO UPDATE SET
  "name" = EXCLUDED."name",
  "provider" = EXCLUDED."provider",
  "input_per_1m" = EXCLUDED."input_per_1m",
  "output_per_1m" = EXCLUDED."output_per_1m",
  "cache_read_per_1m" = EXCLUDED."cache_read_per_1m",
  "cache_write_per_1m" = EXCLUDED."cache_write_per_1m",
  "updated_at" = NOW();

-- AlterTable
ALTER TABLE "usage_records" ADD COLUMN "cache_write_tokens" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "model_prices" ADD COLUMN "cache_write_per_1m" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Set correct cache write prices per provider
-- Anthropic: 1.25x input price; OpenAI: free; Google: 1.25x input price
UPDATE "model_prices" SET "cache_write_per_1m" = 6.25 WHERE "id" = 'claude';
UPDATE "model_prices" SET "cache_write_per_1m" = 0 WHERE "id" = 'gpt';
UPDATE "model_prices" SET "cache_write_per_1m" = 2.50 WHERE "id" = 'gemini';

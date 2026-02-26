-- AlterTable
ALTER TABLE "model_prices" ADD COLUMN "cache_read_per_1m" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Set correct cache read prices per provider
UPDATE "model_prices" SET "cache_read_per_1m" = 0.50 WHERE "id" = 'claude';
UPDATE "model_prices" SET "cache_read_per_1m" = 0.175 WHERE "id" = 'gpt';
UPDATE "model_prices" SET "cache_read_per_1m" = 0.50 WHERE "id" = 'gemini';

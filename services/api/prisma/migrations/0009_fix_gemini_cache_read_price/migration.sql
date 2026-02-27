-- Fix Gemini cache read price: was $0.50/1M, actual Google rate is $0.20/1M
UPDATE "model_prices" SET "cache_read_per_1m" = 0.20 WHERE "id" = 'gemini';

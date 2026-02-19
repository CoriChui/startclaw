-- CreateTable
CREATE TABLE "model_prices" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "input_per_1m" DOUBLE PRECISION NOT NULL,
    "output_per_1m" DOUBLE PRECISION NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "model_prices_pkey" PRIMARY KEY ("id")
);

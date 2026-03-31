-- CreateEnum
CREATE TYPE "BotPoolStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'CLAIMED', 'RETIRED');

-- CreateTable
CREATE TABLE "bot_pool" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" "BotPoolStatus" NOT NULL DEFAULT 'AVAILABLE',
    "deployment_id" UUID,
    "reserved_for" UUID,
    "reserved_at" TIMESTAMPTZ,
    "claimed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bot_pool_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bot_pool_username_key" ON "bot_pool"("username");

-- CreateIndex
CREATE UNIQUE INDEX "bot_pool_deployment_id_key" ON "bot_pool"("deployment_id");

-- AddForeignKey
ALTER TABLE "bot_pool" ADD CONSTRAINT "bot_pool_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

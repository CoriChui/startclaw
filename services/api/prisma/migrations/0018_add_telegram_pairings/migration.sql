-- CreateTable
CREATE TABLE "telegram_pairings" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "user_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "paired_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "telegram_pairings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_pairings_chat_id_key" ON "telegram_pairings"("chat_id");

-- CreateIndex
CREATE INDEX "idx_telegram_pairings_user_id" ON "telegram_pairings"("user_id");

-- AddForeignKey
ALTER TABLE "telegram_pairings" ADD CONSTRAINT "telegram_pairings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

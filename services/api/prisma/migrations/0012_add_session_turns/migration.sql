-- CreateTable
CREATE TABLE "session_turns" (
    "id" TEXT NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "turn_id" TEXT NOT NULL,
    "timestamp" TIMESTAMPTZ NOT NULL,
    "sender" TEXT NOT NULL,
    "user_message" TEXT NOT NULL,
    "bot_response" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "tool_calls" JSONB NOT NULL DEFAULT '[]',
    "iterations" INTEGER NOT NULL DEFAULT 1,
    "success" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "session_turns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "session_turns_deployment_id_turn_id_key" ON "session_turns"("deployment_id", "turn_id");

-- CreateIndex
CREATE INDEX "session_turns_deployment_id_timestamp_idx" ON "session_turns"("deployment_id", "timestamp");

-- AddForeignKey
ALTER TABLE "session_turns" ADD CONSTRAINT "session_turns_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: add cron jobs JSON column and WhatsApp phone number ID
ALTER TABLE "deployments"
  ADD COLUMN "cron_jobs" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "whatsapp_phone_number_id" TEXT;

-- AlterTable: make deployment_id optional on subscriptions (shared bot users have no deployment)
ALTER TABLE "subscriptions" ALTER COLUMN "deployment_id" DROP NOT NULL;

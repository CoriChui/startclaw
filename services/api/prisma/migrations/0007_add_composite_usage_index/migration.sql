-- DropIndex
DROP INDEX IF EXISTS "usage_records_deployment_id_idx";
DROP INDEX IF EXISTS "usage_records_collected_at_idx";

-- CreateIndex
CREATE INDEX "usage_records_deployment_id_collected_at_idx" ON "usage_records"("deployment_id", "collected_at");

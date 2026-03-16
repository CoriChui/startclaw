-- Add soul_md (personality) and user_md (business context) columns to deployments.
-- Previously these were written to workspace files but not persisted in DB,
-- so they were lost on container restart.
ALTER TABLE "deployments" ADD COLUMN "soul_md" TEXT;
ALTER TABLE "deployments" ADD COLUMN "user_md" TEXT;

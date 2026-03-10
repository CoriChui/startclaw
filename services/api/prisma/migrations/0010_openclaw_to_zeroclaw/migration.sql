-- AlterTable
ALTER TABLE "deployments" DROP COLUMN "last_skills_changed_at",
DROP COLUMN "skills",
ADD COLUMN     "gateway_token" TEXT;

-- AlterTable
ALTER TABLE "users" DROP COLUMN "selected_skills";

-- DropTable
DROP TABLE "clawhub_skills";

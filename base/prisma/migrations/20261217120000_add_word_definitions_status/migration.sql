-- CreateEnum
CREATE TYPE "DefinitionsStatus" AS ENUM ('PENDING', 'READY', 'NOT_FOUND', 'FAILED');

-- AlterTable
ALTER TABLE "Word" ADD COLUMN "definitionsStatus" "DefinitionsStatus" NOT NULL DEFAULT 'PENDING';

-- Existing words: those with definitions are ready. Those without were left behind by a failed
-- job (nothing used to record it) and become retryable; a word still in the queue at deploy time
-- turns READY when its job saves the definitions.
UPDATE "Word" SET "definitionsStatus" = 'READY' WHERE EXISTS (SELECT 1 FROM "Definition" WHERE "Definition"."wordId" = "Word"."id");
UPDATE "Word" SET "definitionsStatus" = 'FAILED' WHERE NOT EXISTS (SELECT 1 FROM "Definition" WHERE "Definition"."wordId" = "Word"."id");

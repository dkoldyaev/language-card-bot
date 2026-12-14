-- CreateEnum
CREATE TYPE "PresetGenerationTaskStatus" AS ENUM ('PENDING', 'WAITING_BATCH', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "PresetGenerationTask" (
    "id" SERIAL NOT NULL,
    "status" "PresetGenerationTaskStatus" NOT NULL DEFAULT 'PENDING',
    "language" TEXT NOT NULL,
    "target_preset_id" INTEGER,
    "result_preset_id" INTEGER,
    "options" JSONB NOT NULL,
    "state" JSONB NOT NULL,
    "active_batch_id" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PresetGenerationTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PresetGenerationTask_status_createdAt_idx" ON "PresetGenerationTask"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "PresetGenerationTask" ADD CONSTRAINT "PresetGenerationTask_target_preset_id_fkey" FOREIGN KEY ("target_preset_id") REFERENCES "Preset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresetGenerationTask" ADD CONSTRAINT "PresetGenerationTask_result_preset_id_fkey" FOREIGN KEY ("result_preset_id") REFERENCES "Preset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

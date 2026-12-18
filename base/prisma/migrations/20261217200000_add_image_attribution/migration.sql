-- Unsplash, Pexels and Pixabay terms require a credit next to each picture. Rows saved before
-- this migration have none, so their credit columns stay NULL and the app no longer shows them.

-- Several rows may show the same picture URL now that a row is identified by its page
-- DropIndex
DROP INDEX "Image_url_key";

-- AlterTable
ALTER TABLE "Image" ADD COLUMN     "authorName" TEXT,
ADD COLUMN     "authorUrl" TEXT,
ADD COLUMN     "hosted" BOOLEAN,
ADD COLUMN     "license" TEXT,
ADD COLUMN     "pageUrl" TEXT,
ADD COLUMN     "providerName" TEXT,
ADD COLUMN     "providerUrl" TEXT;

-- Every row saved so far was a hotlinked URL
UPDATE "Image" SET "hosted" = false;
ALTER TABLE "Image" ALTER COLUMN "hosted" SET NOT NULL;

-- CreateTable
CREATE TABLE "ImageFile" (
    "imageId" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "contentType" TEXT NOT NULL,

    CONSTRAINT "ImageFile_pkey" PRIMARY KEY ("imageId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Image_pageUrl_key" ON "Image"("pageUrl");

-- AddForeignKey
ALTER TABLE "ImageFile" ADD CONSTRAINT "ImageFile_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "Image"("id") ON DELETE CASCADE ON UPDATE CASCADE;

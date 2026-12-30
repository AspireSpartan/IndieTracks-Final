-- CreateEnum
CREATE TYPE "AlbumStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REMOVED');

-- CreateTable
CREATE TABLE "Album" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "artist" TEXT NOT NULL,
    "coverPath" TEXT,
    "status" "AlbumStatus" NOT NULL DEFAULT 'DRAFT',
    "producerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Album_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlbumItem" (
    "trackId" TEXT NOT NULL,
    "albumId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "AlbumItem_pkey" PRIMARY KEY ("trackId")
);

-- CreateIndex
CREATE INDEX "Album_status_createdAt_idx" ON "Album"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Album_producerId_idx" ON "Album"("producerId");

-- CreateIndex
CREATE INDEX "AlbumItem_albumId_position_idx" ON "AlbumItem"("albumId", "position");

-- AddForeignKey
ALTER TABLE "Album" ADD CONSTRAINT "Album_producerId_fkey" FOREIGN KEY ("producerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlbumItem" ADD CONSTRAINT "AlbumItem_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlbumItem" ADD CONSTRAINT "AlbumItem_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "Album"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Blocks Supabase's web API, like every other table.
ALTER TABLE "Album" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AlbumItem" ENABLE ROW LEVEL SECURITY;

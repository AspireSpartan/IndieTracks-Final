-- CreateEnum
CREATE TYPE "ArtistRole" AS ENUM ('DJ', 'PRODUCER', 'SINGER', 'RAPPER', 'SONGWRITER', 'BAND', 'INSTRUMENTALIST', 'SOUND_ENGINEER');

-- AlterTable
ALTER TABLE "ProducerProfile" ADD COLUMN     "city" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "facebookUrl" TEXT,
ADD COLUMN     "instagramUrl" TEXT,
ADD COLUMN     "picturePath" TEXT,
ADD COLUMN     "roles" "ArtistRole"[] DEFAULT ARRAY[]::"ArtistRole"[],
ADD COLUMN     "soundcloudUrl" TEXT,
ADD COLUMN     "spotifyUrl" TEXT,
ADD COLUMN     "tiktokUrl" TEXT,
ADD COLUMN     "websiteUrl" TEXT,
ADD COLUMN     "youtubeUrl" TEXT;


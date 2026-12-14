-- AlterTable
ALTER TABLE "Guild" ADD COLUMN "notificationsChannelId" TEXT;

-- CreateTable
CREATE TABLE "PlayerNotificationState" (
    "puuid" TEXT NOT NULL PRIMARY KEY,
    "rankOrdinal" INTEGER,
    "peakOrdinal" INTEGER,
    "lp" INTEGER NOT NULL DEFAULT 0,
    "lpMilestone" INTEGER NOT NULL DEFAULT 0,
    "winStreak" INTEGER NOT NULL DEFAULT 0,
    "lossStreak" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);

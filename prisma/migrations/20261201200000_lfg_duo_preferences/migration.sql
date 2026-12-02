-- AlterTable
ALTER TABLE "Guild" ADD COLUMN "lfgChannelId" TEXT;

-- CreateTable
CREATE TABLE "UserNotificationPreference" (
    "discordId" TEXT NOT NULL PRIMARY KEY,
    "lfgPings" BOOLEAN NOT NULL DEFAULT true,
    "duoDms" BOOLEAN NOT NULL DEFAULT true,
    "lastDuoDmAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LfgPost" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "hostId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "queue" TEXT NOT NULL,
    "slots" INTEGER NOT NULL,
    "hostRole" TEXT,
    "seekRole" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "LfgMember" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "postId" INTEGER NOT NULL,
    "discordId" TEXT NOT NULL,
    "joinedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LfgMember_postId_fkey" FOREIGN KEY ("postId") REFERENCES "LfgPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "LfgPost_status_expiresAt_idx" ON "LfgPost"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "LfgPost_guildId_hostId_idx" ON "LfgPost"("guildId", "hostId");

-- CreateIndex
CREATE UNIQUE INDEX "LfgMember_postId_discordId_key" ON "LfgMember"("postId", "discordId");

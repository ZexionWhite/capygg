-- CreateTable
CREATE TABLE "ChallengeConfig" (
    "guildId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "channelId" TEXT,
    "rankingChannelId" TEXT,
    "boardMessageId" TEXT,
    "podiumMessageId" TEXT,
    "rankingMessageId" TEXT,
    "announcedWeekStart" DATETIME,
    "rankingMonth" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ChallengeWeek" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "weekStart" DATETIME NOT NULL,
    "weekEnd" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Challenge" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "weekId" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "template" TEXT NOT NULL,
    "params" TEXT NOT NULL DEFAULT '{}',
    "target" INTEGER NOT NULL,
    "basePoints" INTEGER NOT NULL,
    CONSTRAINT "Challenge_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "ChallengeWeek" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChallengeProgress" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "challengeId" INTEGER NOT NULL,
    "discordId" TEXT NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "completedAt" DATETIME,
    "position" INTEGER,
    "points" INTEGER NOT NULL DEFAULT 0,
    "announced" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ChallengeProgress_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ChallengeWeek_guildId_weekStart_key" ON "ChallengeWeek"("guildId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "Challenge_weekId_slot_key" ON "Challenge"("weekId", "slot");

-- CreateIndex
CREATE INDEX "ChallengeProgress_completedAt_idx" ON "ChallengeProgress"("completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChallengeProgress_challengeId_discordId_key" ON "ChallengeProgress"("challengeId", "discordId");

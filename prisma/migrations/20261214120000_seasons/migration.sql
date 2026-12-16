-- CreateTable
CREATE TABLE "RankHistory" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "puuid" TEXT NOT NULL,
    "queue" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "patch" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "division" TEXT NOT NULL,
    "lp" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "losses" INTEGER NOT NULL,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SeasonFinal" (
    "puuid" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "queue" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "division" TEXT NOT NULL,
    "lp" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "finalizedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("puuid", "season", "queue")
);

-- CreateTable
CREATE TABLE "SeasonState" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "current" INTEGER NOT NULL,
    "patch" TEXT NOT NULL,
    "changedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "RankHistory_puuid_queue_capturedAt_idx" ON "RankHistory"("puuid", "queue", "capturedAt");

-- CreateIndex
CREATE INDEX "RankHistory_season_queue_idx" ON "RankHistory"("season", "queue");

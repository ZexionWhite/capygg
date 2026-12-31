ALTER TABLE "RiotAccount" ADD COLUMN "behaviorBackfillOffset" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "RiotAccount" ADD COLUMN "behaviorBackfillComplete" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "PlayerMatchBehavior" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "puuid" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "queueId" INTEGER NOT NULL,
    "role" TEXT,
    "championId" INTEGER NOT NULL,
    "championName" TEXT NOT NULL,
    "gameStartTimestamp" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME,
    "processingStartedAt" DATETIME,
    "lastError" TEXT,
    "algorithmVersion" INTEGER NOT NULL DEFAULT 1,
    "metricsJson" TEXT,
    "patternsJson" TEXT,
    "qualityJson" TEXT,
    "calculatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PlayerMatchBehavior_puuid_fkey" FOREIGN KEY ("puuid") REFERENCES "RiotAccount" ("puuid") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlayerMatchBehavior_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "MatchRecord" ("matchId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PlayerMatchBehavior_matchId_puuid_key" ON "PlayerMatchBehavior"("matchId", "puuid");
CREATE INDEX "PlayerMatchBehavior_status_nextAttemptAt_updatedAt_idx" ON "PlayerMatchBehavior"("status", "nextAttemptAt", "updatedAt");
CREATE INDEX "PlayerMatchBehavior_status_processingStartedAt_idx" ON "PlayerMatchBehavior"("status", "processingStartedAt");
CREATE INDEX "PlayerMatchBehavior_puuid_gameStartTimestamp_idx" ON "PlayerMatchBehavior"("puuid", "gameStartTimestamp");
CREATE INDEX "PlayerMatchBehavior_puuid_queueId_gameStartTimestamp_idx" ON "PlayerMatchBehavior"("puuid", "queueId", "gameStartTimestamp");
CREATE INDEX "PlayerMatchBehavior_puuid_role_gameStartTimestamp_idx" ON "PlayerMatchBehavior"("puuid", "role", "gameStartTimestamp");
CREATE INDEX "PlayerMatchBehavior_puuid_championId_gameStartTimestamp_idx" ON "PlayerMatchBehavior"("puuid", "championId", "gameStartTimestamp");

CREATE TABLE "PlayerBehaviorSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "puuid" TEXT NOT NULL,
    "profileKey" TEXT NOT NULL,
    "queueId" INTEGER,
    "role" TEXT,
    "championId" INTEGER,
    "windowSize" INTEGER NOT NULL,
    "sampleSize" INTEGER NOT NULL,
    "asOfMatchId" TEXT NOT NULL,
    "asOfTimestamp" DATETIME NOT NULL,
    "algorithmVersion" INTEGER NOT NULL,
    "metricsJson" TEXT NOT NULL,
    "patternsJson" TEXT NOT NULL,
    "trendJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerBehaviorSnapshot_puuid_fkey" FOREIGN KEY ("puuid") REFERENCES "RiotAccount" ("puuid") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PlayerBehaviorSnapshot_puuid_profileKey_windowSize_asOfMatchId_algorithmVersion_key"
ON "PlayerBehaviorSnapshot"("puuid", "profileKey", "windowSize", "asOfMatchId", "algorithmVersion");
CREATE INDEX "PlayerBehaviorSnapshot_puuid_profileKey_windowSize_asOfTimestamp_idx"
ON "PlayerBehaviorSnapshot"("puuid", "profileKey", "windowSize", "asOfTimestamp");

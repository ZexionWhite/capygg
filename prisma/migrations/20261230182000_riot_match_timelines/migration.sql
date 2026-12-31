-- AlterTable
ALTER TABLE "MatchParticipant" ADD COLUMN "baronTakedowns" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "challengesJson" TEXT;
ALTER TABLE "MatchParticipant" ADD COLUMN "champExperience" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "damageDealtToBuildings" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "damageDealtToObjectives" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "damageDealtToTurrets" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "damageSelfMitigated" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "doubleKills" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "dragonTakedowns" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "firstBloodAssist" BOOLEAN;
ALTER TABLE "MatchParticipant" ADD COLUMN "firstBloodKill" BOOLEAN;
ALTER TABLE "MatchParticipant" ADD COLUMN "gameEndedInSurrender" BOOLEAN;
ALTER TABLE "MatchParticipant" ADD COLUMN "goldSpent" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "inhibitorTakedowns" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "killingSprees" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "largestKillingSpree" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "largestMultiKill" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "longestTimeSpentLiving" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "participantId" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "pentaKills" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "quadraKills" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "teamEarlySurrendered" BOOLEAN;
ALTER TABLE "MatchParticipant" ADD COLUMN "timeCCingOthers" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "totalDamageDealt" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "totalDamageShieldedOnTeammates" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "totalTimeCCDealt" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "totalTimeSpentDead" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "totalUnitsHealed" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "tripleKills" INTEGER;
ALTER TABLE "MatchParticipant" ADD COLUMN "turretTakedowns" INTEGER;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_MatchRecord" (
    "matchId" TEXT NOT NULL PRIMARY KEY,
    "region" TEXT NOT NULL,
    "queueId" INTEGER NOT NULL,
    "queueLabel" TEXT NOT NULL,
    "gameMode" TEXT NOT NULL,
    "gameType" TEXT,
    "mapId" INTEGER,
    "gameStartTimestamp" DATETIME NOT NULL,
    "gameDuration" INTEGER NOT NULL,
    "gameVersion" TEXT,
    "rawMatchJson" TEXT,
    "rawMatchStatus" TEXT NOT NULL DEFAULT 'pending',
    "rawMatchAttempts" INTEGER NOT NULL DEFAULT 0,
    "rawMatchNextAttemptAt" DATETIME,
    "rawMatchLastAttemptAt" DATETIME,
    "rawMatchFetchedAt" DATETIME,
    "rawMatchLastError" TEXT,
    "timelineJson" TEXT,
    "timelineStatus" TEXT NOT NULL DEFAULT 'pending',
    "timelineAttempts" INTEGER NOT NULL DEFAULT 0,
    "timelineNextAttemptAt" DATETIME,
    "timelineLastAttemptAt" DATETIME,
    "timelineFetchedAt" DATETIME,
    "timelineLastError" TEXT,
    "timelineDataStatus" TEXT NOT NULL DEFAULT 'pending',
    "timelineDataAttempts" INTEGER NOT NULL DEFAULT 0,
    "timelineDataNextAttemptAt" DATETIME,
    "timelineDataLastAttemptAt" DATETIME,
    "timelineDataProcessedAt" DATETIME,
    "timelineDataLastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_MatchRecord" ("createdAt", "gameDuration", "gameMode", "gameStartTimestamp", "gameType", "gameVersion", "mapId", "matchId", "queueId", "queueLabel", "region", "updatedAt") SELECT "createdAt", "gameDuration", "gameMode", "gameStartTimestamp", "gameType", "gameVersion", "mapId", "matchId", "queueId", "queueLabel", "region", "updatedAt" FROM "MatchRecord";
DROP TABLE "MatchRecord";
ALTER TABLE "new_MatchRecord" RENAME TO "MatchRecord";
CREATE INDEX "MatchRecord_gameStartTimestamp_idx" ON "MatchRecord"("gameStartTimestamp");
CREATE INDEX "MatchRecord_queueId_gameStartTimestamp_idx" ON "MatchRecord"("queueId", "gameStartTimestamp");
CREATE INDEX "MatchRecord_rawMatchStatus_rawMatchNextAttemptAt_idx" ON "MatchRecord"("rawMatchStatus", "rawMatchNextAttemptAt");
CREATE INDEX "MatchRecord_timelineStatus_timelineNextAttemptAt_idx" ON "MatchRecord"("timelineStatus", "timelineNextAttemptAt");
CREATE INDEX "MatchRecord_timelineDataStatus_timelineDataNextAttemptAt_idx" ON "MatchRecord"("timelineDataStatus", "timelineDataNextAttemptAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "MatchParticipant_matchId_participantId_idx" ON "MatchParticipant"("matchId", "participantId");

-- CreateTable
CREATE TABLE "MatchTimelinePosition" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "matchId" TEXT NOT NULL,
    "participantId" INTEGER NOT NULL,
    "puuid" TEXT,
    "timestamp" INTEGER NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "totalGold" INTEGER,
    "currentGold" INTEGER,
    "xp" INTEGER,
    "level" INTEGER,
    "minionsKilled" INTEGER,
    "jungleMinionsKilled" INTEGER,
    CONSTRAINT "MatchTimelinePosition_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "MatchRecord" ("matchId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MatchTimelineEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "matchId" TEXT NOT NULL,
    "eventIndex" INTEGER NOT NULL,
    "timestamp" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "participantId" INTEGER,
    "participantPuuid" TEXT,
    "creatorId" INTEGER,
    "creatorPuuid" TEXT,
    "killerId" INTEGER,
    "killerPuuid" TEXT,
    "victimId" INTEGER,
    "victimPuuid" TEXT,
    "bounty" INTEGER,
    "shutdownBounty" INTEGER,
    "assistingParticipantIdsJson" TEXT,
    "assistingPuuidsJson" TEXT,
    "itemId" INTEGER,
    "skillSlot" INTEGER,
    "wardType" TEXT,
    "monsterType" TEXT,
    "monsterSubType" TEXT,
    "buildingType" TEXT,
    "laneType" TEXT,
    "teamId" INTEGER,
    "x" INTEGER,
    "y" INTEGER,
    "rawJson" TEXT NOT NULL,
    CONSTRAINT "MatchTimelineEvent_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "MatchRecord" ("matchId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MatchTimelinePosition_puuid_timestamp_idx" ON "MatchTimelinePosition"("puuid", "timestamp");
CREATE INDEX "MatchTimelinePosition_matchId_timestamp_idx" ON "MatchTimelinePosition"("matchId", "timestamp");
CREATE INDEX "MatchTimelinePosition_puuid_x_y_idx" ON "MatchTimelinePosition"("puuid", "x", "y");
CREATE UNIQUE INDEX "MatchTimelinePosition_matchId_participantId_timestamp_key" ON "MatchTimelinePosition"("matchId", "participantId", "timestamp");
CREATE INDEX "MatchTimelineEvent_type_timestamp_idx" ON "MatchTimelineEvent"("type", "timestamp");
CREATE INDEX "MatchTimelineEvent_killerPuuid_timestamp_idx" ON "MatchTimelineEvent"("killerPuuid", "timestamp");
CREATE INDEX "MatchTimelineEvent_victimPuuid_timestamp_idx" ON "MatchTimelineEvent"("victimPuuid", "timestamp");
CREATE INDEX "MatchTimelineEvent_matchId_timestamp_idx" ON "MatchTimelineEvent"("matchId", "timestamp");
CREATE UNIQUE INDEX "MatchTimelineEvent_matchId_eventIndex_key" ON "MatchTimelineEvent"("matchId", "eventIndex");

-- CreateTable
CREATE TABLE "AiPrivateChannel" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("guildId", "channelId")
);

-- CreateTable
CREATE TABLE "UserAlias" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "discordId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "display" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "UserFact" (
    "discordId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("discordId", "key")
);

-- CreateTable
CREATE TABLE "UserRelation" (
    "guildId" TEXT NOT NULL,
    "discordId" TEXT NOT NULL,
    "familiarity" REAL NOT NULL DEFAULT 0,
    "affinity" REAL NOT NULL DEFAULT 0,
    "trust" REAL NOT NULL DEFAULT 0,
    "rivalry" REAL NOT NULL DEFAULT 0,
    "tension" REAL NOT NULL DEFAULT 0,
    "interactions" INTEGER NOT NULL DEFAULT 0,
    "lastInteractionAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("guildId", "discordId")
);

-- CreateTable
CREATE TABLE "UserMoment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "discordId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "importance" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AiModeration" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "executorId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "reason" TEXT,
    "status" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "UserAlias_guildId_alias_idx" ON "UserAlias"("guildId", "alias");

-- CreateIndex
CREATE UNIQUE INDEX "UserAlias_guildId_discordId_alias_key" ON "UserAlias"("guildId", "discordId", "alias");

-- CreateIndex
CREATE INDEX "UserMoment_guildId_discordId_idx" ON "UserMoment"("guildId", "discordId");

-- CreateIndex
CREATE INDEX "AiModeration_guildId_createdAt_idx" ON "AiModeration"("guildId", "createdAt");

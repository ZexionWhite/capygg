export type RiotApiErrorKind = 'NOT_FOUND' | 'RATE_LIMITED' | 'KEY_INVALID_OR_EXPIRED' | 'INVALID_PUUID' | 'UNAVAILABLE' | 'UNKNOWN';

export interface RiotAccountResponse {
	puuid: string;
	gameName: string;
	tagLine: string;
}

export interface RiotSummonerResponse {
	puuid: string;
	profileIconId: number;
	summonerLevel: number;
}

export interface RiotLeagueEntry {
	queueType: string;
	tier: string;
	rank: string;
	leaguePoints: number;
	wins: number;
	losses: number;
}

export interface RiotChampionMastery {
	puuid: string;
	championId: number;
	championLevel: number;
	championPoints: number;
	lastPlayTime: number;
	championPointsSinceLastLevel: number;
	championPointsUntilNextLevel: number;
	tokensEarned: number;
	chestGranted?: boolean | null;
}

export interface RiotMatchParticipant {
	puuid: string;
	participantId?: number;
	championName: string;
	championId?: number;
	teamId?: number;
	teamPosition?: string;
	individualPosition?: string;
	summonerName?: string;
	riotIdGameName?: string;
	riotIdTagline?: string;
	champLevel?: number;
	champExperience?: number;
	totalDamageDealtToChampions?: number;
	totalDamageDealt?: number;
	damageDealtToBuildings?: number;
	damageDealtToObjectives?: number;
	damageDealtToTurrets?: number;
	visionScore?: number;
	damageSelfMitigated?: number;
	totalUnitsHealed?: number;
	totalDamageShieldedOnTeammates?: number;
	totalTimeCCDealt?: number;
	timeCCingOthers?: number;
	totalTimeSpentDead?: number;
	longestTimeSpentLiving?: number;
	goldSpent?: number;
	turretTakedowns?: number;
	inhibitorTakedowns?: number;
	baronTakedowns?: number;
	dragonTakedowns?: number;
	firstBloodKill?: boolean;
	firstBloodAssist?: boolean;
	doubleKills?: number;
	tripleKills?: number;
	quadraKills?: number;
	pentaKills?: number;
	largestKillingSpree?: number;
	largestMultiKill?: number;
	killingSprees?: number;
	challenges?: Record<string, unknown>;
	gameEndedInSurrender?: boolean;
	teamEarlySurrendered?: boolean;
	item0?: number;
	item1?: number;
	item2?: number;
	item3?: number;
	item4?: number;
	item5?: number;
	item6?: number;
	win: boolean;
	kills: number;
	deaths: number;
	assists: number;
	placement?: number;
	/** Puesto del dúo en Arena (1 a 8). Respaldo por si `placement` no viene. */
	subteamPlacement?: number;
	summoner1Id?: number;
	summoner2Id?: number;
	totalMinionsKilled?: number;
	neutralMinionsKilled?: number;
	goldEarned?: number;
	totalDamageTaken?: number;
	totalHeal?: number;
	wardsPlaced?: number;
	wardsKilled?: number;
	baronKills?: number;
	dragonKills?: number;
	perks?: unknown;
	isTft?: boolean;
}

export interface RiotMatchDetails {
	matchId: string;
	queueId: number;
	gameMode: string;
	gameType?: string;
	mapId?: number;
	gameStartTimestamp: number;
	gameDuration: number;
	gameVersion?: string;
	participants: RiotMatchParticipant[];
	rawJson: string;
}

export interface RiotTimelineParticipantFrame {
	participantId?: number;
	totalGold?: number;
	currentGold?: number;
	level?: number;
	xp?: number;
	minionsKilled?: number;
	jungleMinionsKilled?: number;
	position?: { x: number; y: number };
}

export interface RiotTimelineEvent {
	type: string;
	timestamp: number;
	participantId?: number;
	killerId?: number;
	victimId?: number;
	assistingParticipantIds?: number[];
	itemId?: number;
	skillSlot?: number;
	wardType?: string;
	monsterType?: string;
	monsterSubType?: string;
	buildingType?: string;
	laneType?: string;
	teamId?: number;
	position?: { x: number; y: number };
}

export interface RiotTimelineFrame {
	timestamp: number;
	participantFrames: Record<string, RiotTimelineParticipantFrame>;
	events: RiotTimelineEvent[];
}

export interface RiotMatchTimeline {
	matchId: string;
	participants: string[];
	frames: RiotTimelineFrame[];
	rawJson: string;
}

export interface RiotMatchSummary {
	matchId: string;
	queueId: number;
	gameMode: string;
	gameStartTimestamp: number;
	gameDuration: number;
	participant: RiotMatchParticipant;
}

/** Jugador dentro de una partida en vivo (Spectator-V5). */
export interface RiotActiveGameParticipant {
	puuid?: string;
	teamId: number;
	championId: number;
	/** `Nombre#TAG`. Los bots no lo traen. */
	riotId?: string;
	bot?: boolean;
	/** Hechizos de invocador (el Smite es el 11). */
	spell1Id?: number;
	spell2Id?: number;
}

/** Partida en vivo de un jugador (Spectator-V5). */
export interface RiotActiveGame {
	gameId: number;
	gameType: string;
	gameMode: string;
	mapId: number;
	/** Cola de la partida (`0` en personalizadas). */
	gameQueueConfigId?: number;
	/** Inicio en milisegundos desde epoch. Es `0` mientras la partida todavía está cargando. */
	gameStartTime: number;
	participants: RiotActiveGameParticipant[];
}

/** Rotación semanal de campeones gratuitos. */
export interface RiotChampionRotation {
	freeChampionIds: number[];
	freeChampionIdsForNewPlayers: number[];
	maxNewPlayerLevel: number;
}

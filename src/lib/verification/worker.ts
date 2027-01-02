import { container } from '@sapphire/framework';
import { AttachmentBuilder, MessageFlags, type Guild, type User } from 'discord.js';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../prisma/contract.js';
import { QUEUES, VERIFICATION } from '../constants.js';
import { renderPlayerCard } from '../cards/player-card.js';
import { buildVerificationFailedMessage, buildVerificationSuccessCardMessage, buildVerificationSuccessMessage } from '../embeds/verification.js';
import { loadProfileData } from '../profile/data.js';
import { cleanDisplayName } from '../profile/stats.js';
import { riotClient } from '../riot/client.js';
import { riotErrorMessage } from '../riot/messages.js';
import { isRegion, normalizeEloTier } from '../types/index.js';
import type { Region } from '../types/index.js';
import { noticeMessage, v2 } from '../ui.js';
import { createLogger } from '../logger.js';
import { scheduleCronJob } from '../scheduler.js';
import { syncQueuePreferenceRoles } from '../roles.js';
import { logVerification } from '../logging/index.js';

const logger = createLogger('verification');
type VerificationChallenge = Scalars<Models.public_VerificationChallenge>;
let workerStarted = false;

/** Inicia el revisor de verificaciones pendientes. Es seguro llamarlo más de una vez. */
export function startVerificationWorker(): void {
	if (workerStarted) return;
	workerStarted = true;

	const intervalSeconds = Math.max(1, Math.floor(VERIFICATION.pollIntervalMs / 1_000));

	const expression = `*/${intervalSeconds} * * * * *`;

	scheduleCronJob('verification-poll', expression, runVerificationCycle, { runOnStart: true, skipCronSlot: true });
}

async function runVerificationCycle(): Promise<string> {
	const now = new Date();

	const expired = await container.prisma.orm.public.VerificationChallenge
		.where({ startedAt: null })
		.where((challenge) => challenge.expiresAt.lt(now))
		.deleteAndCount();

	if (expired > 0) {
		for (let i = 0; i < expired; i++) {
			logVerification({
				userId: 'unknown',
				guildId: 'unknown',
				step: 'EXPIRED',
				detail: 'Challenge expired before user started'
			});
		}
	}

	const due = await container.prisma.orm.public.VerificationChallenge
		.where((challenge) => challenge.startedAt.isNotNull())
		.where((challenge) => challenge.nextCheckAt.lte(now))
		.orderBy((challenge) => challenge.nextCheckAt.asc())
		.all();

	let processed = 0;
	let errors = 0;

	for (const challenge of due) {
		try {
			await processChallenge(challenge);
			processed++;
		} catch (error) {
			errors++;
			logger.error(`Failed to process challenge ${challenge.id}.`, error);
		}
	}

	return `${expired} expired · ${due.length} due · ${processed} processed · ${errors} errors`;
}

async function processChallenge(challenge: VerificationChallenge): Promise<void> {
	if (!isRegion(challenge.region)) {
		await deleteChallenge(challenge.id);
		await notifyFailure(challenge, 'Hubo un problema con la región de tu verificación. Empezá de nuevo desde el panel.');
		return;
	}

	const region: Region = challenge.region;

	logVerification({
		userId: challenge.discordId,
		guildId: challenge.guildId,
		step: 'ICON_CHECK',
		detail: `Checking icon (attempt ${challenge.attempts + 1}/${VERIFICATION.maxAttempts})`,
		puuid: challenge.puuid
	});

	let lastError: unknown = null;
	let summoner: Awaited<ReturnType<typeof riotClient.getSummonerByPuuid>> | null = null;

	try {
		summoner = await riotClient.getSummonerByPuuid(challenge.puuid, region, 'critical');
	} catch (error) {
		logger.error('Error al consultar la cuenta de Riot.', error);
		lastError = error;
	}

	if (summoner && summoner.profileIconId === challenge.requiredIconId) {
		await completeVerification(challenge, region, summoner.profileIconId, summoner.summonerLevel);
		return;
	}

	const attempts = challenge.attempts + 1;

	if (attempts < VERIFICATION.maxAttempts) {
		const updated = await container.prisma.orm.public.VerificationChallenge.where({ id: challenge.id }).updateFirst({
			attempts,
			nextCheckAt: new Date(Date.now() + VERIFICATION.checkDelayMs)
		});
		if (!updated) throw new Error(`Verification challenge ${challenge.id} no longer exists.`);
		return;
	}

	await deleteChallenge(challenge.id);

	const reason = lastError
		? riotErrorMessage(lastError)
		: `Pasaron ${(VERIFICATION.checkDelayMs * VERIFICATION.maxAttempts) / 60_000} minutos y tu cuenta todavía tiene otro ícono. Revisá que hayas elegido el de la imagen y que el cambio se haya guardado, y volvé a intentarlo desde el panel.`;

	logVerification({
		userId: challenge.discordId,
		guildId: challenge.guildId,
		step: 'FAIL',
		detail: reason,
		puuid: challenge.puuid
	});

	await notifyFailure(challenge, reason);
}

async function deleteChallenge(id: number): Promise<void> {
	const deleted = await container.prisma.orm.public.VerificationChallenge.where({ id }).deleteFirst();
	if (!deleted) throw new Error(`Verification challenge ${id} no longer exists.`);
}

async function completeVerification(challenge: VerificationChallenge, region: Region, iconId: number, summonerLevel: number): Promise<void> {
	const linkedAccount = await container.prisma.orm.public.RiotAccount.first({ puuid: challenge.puuid });

	if (linkedAccount && linkedAccount.discordId !== challenge.discordId) {
		await deleteChallenge(challenge.id);
		await notifyFailure(challenge, 'Esa cuenta de Riot ya está vinculada a otra persona de Discord. Si es tuya, pedile a un administrador que la desvincule.');
		return;
	}

	const existingAccount = await container.prisma.orm.public.RiotAccount.where({ discordId: challenge.discordId }).first();

	if (existingAccount) {
		await deleteChallenge(challenge.id);
		await notifyFailure(
			challenge,
			`Ya tenés vinculada la cuenta **${existingAccount.gameName}#${existingAccount.tagLine}**. Si querés cambiarla, usá \`/unlink\` y volvé a verificar.`
		);
		return;
	}

	let soloTier: string | null = null;
	let soloQueueFetched = false;

	try {
		const entries = await riotClient.getLeagueEntriesByPuuid(challenge.puuid, region, 'critical');
		soloQueueFetched = true;

		const riotTier = entries.find((entry) => entry.queueType === QUEUES.SOLO)?.tier;

		soloTier = riotTier ? (normalizeEloTier(riotTier) ?? 'Unranked') : 'Unranked';
	} catch (error) {
		logger.error('Error al obtener el rango de Riot.', error);
	}

	await container.prisma.orm.public.RiotAccount.create({
		puuid: challenge.puuid,
		discordId: challenge.discordId,
		gameName: challenge.gameName,
		tagLine: challenge.tagLine,
		region,
		profileIconId: iconId,
		summonerLevel
	});

	logVerification({
		userId: challenge.discordId,
		guildId: challenge.guildId,
		step: 'SUCCESS',
		detail: `Icon matched, roles assigned`,
		puuid: challenge.puuid
	});

	await deleteChallenge(challenge.id);

	const guild = await fetchGuild(challenge.guildId);

	const roleAssigned = guild ? await assignStoredRole(guild, challenge.discordId, region) : false;
	if (guild) await syncQueuePreferenceRoles(guild, challenge.discordId);

	const eloRole =
		soloQueueFetched && soloTier
			? {
					tier: soloTier,
					assigned: guild ? await assignStoredRole(guild, challenge.discordId, soloTier) : false
				}
			: null;

	// El DM de verificación lleva la tarjeta del jugador. Si no se puede dibujar, va el mensaje de texto de siempre.
	const card = await renderVerificationCard(challenge, region, guild);
	if (card) {
		const attachmentName = `verificada-${challenge.discordId}.png`;
		await sendToUser(challenge, {
			components: [
				buildVerificationSuccessCardMessage({
					guildId: challenge.guildId,
					guildName: guild?.name ?? 'el servidor',
					gameName: challenge.gameName,
					region,
					roleAssigned,
					eloRole,
					attachmentName
				})
			],
			files: [new AttachmentBuilder(card, { name: attachmentName, description: 'Tu tarjeta de jugador' })],
			flags: MessageFlags.IsComponentsV2
		});
		return;
	}

	await sendToUser(
		challenge,
		v2(
			buildVerificationSuccessMessage({
				guildId: challenge.guildId,
				guildName: guild?.name ?? 'el servidor',
				gameName: challenge.gameName,
				tagLine: challenge.tagLine,
				region,
				iconId,
				summonerLevel,
				roleAssigned,
				eloRole
			})
		)
	);
}

const CARD_TIMEOUT_MS = 25_000;

/** Dibuja la tarjeta de jugador para el DM de verificación. Devuelve `null` si tarda demasiado o falla. */
async function renderVerificationCard(challenge: VerificationChallenge, region: Region, guild: Guild | null): Promise<Buffer | null> {
	try {
		const account = await container.prisma.orm.public.RiotAccount.first({ puuid: challenge.puuid });
		if (!account) return null;

		const user = await container.client.users.fetch(challenge.discordId);
		const member = guild ? await guild.members.fetch(challenge.discordId).catch(() => null) : null;
		const displayName = cleanDisplayName(member?.displayName ?? user.globalName ?? user.username, account.gameName);

		const profile = await Promise.race([
			loadProfileData(account, { region, guildId: challenge.guildId, displayName }),
			new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('La tarjeta tardó demasiado.')), CARD_TIMEOUT_MS))
		]);

		return await renderPlayerCard({ profile, discordUsername: user.username, queue: 'SOLO', ribbon: { chips: ['CUENTA VERIFICADA'], tone: 'success' } });
	} catch (error) {
		logger.warn(`No pude armar la tarjeta de verificación: ${String(error)}`);
		return null;
	}
}

async function notifyFailure(challenge: VerificationChallenge, reason: string): Promise<void> {
	const guild = await fetchGuild(challenge.guildId);

	await sendToUser(challenge, v2(buildVerificationFailedMessage(challenge.guildId, guild?.name ?? 'el servidor', reason)));
}

/** Envía el resultado por DM. Si el usuario tiene los DMs cerrados, deja un aviso corto en el canal de verificación. */
async function sendToUser(challenge: VerificationChallenge, message: Parameters<User['send']>[0]): Promise<void> {
	try {
		const user = await container.client.users.fetch(challenge.discordId);
		await user.send(message);
		return;
	} catch (error) {
		logger.warn(`No pude enviar el DM de verificación a ${challenge.discordId}: ${String(error)}`);
	}

	try {
		const guildConfig = await container.prisma.orm.public.Guild.first({ id: challenge.guildId });

		const guild = await fetchGuild(challenge.guildId);

		if (!guild || !guildConfig?.verifyChannelId) return;

		const channel = await guild.channels.fetch(guildConfig.verifyChannelId);
		if (!channel?.isSendable()) return;

		const fallback = await channel.send({
			...noticeMessage(
				'warning',
				`<@${challenge.discordId}> terminé de revisar tu verificación, pero no pude escribirte por mensaje directo (parece que los tenés cerrados). Mirá si ya tenés tus roles o probá \`/profile\`; si no quedó vinculada, repetí el proceso desde este panel.`
			),
			allowedMentions: { users: [challenge.discordId] }
		});

		setTimeout(() => void fallback.delete().catch(() => null), 2 * 60 * 1_000);
	} catch (error) {
		logger.error('Error al enviar el aviso alternativo de verificación.', error);
	}
}

async function fetchGuild(guildId: string): Promise<Guild | null> {
	try {
		return await container.client.guilds.fetch(guildId);
	} catch (error) {
		logger.error(`No se pudo obtener el servidor ${guildId}.`, error);
		return null;
	}
}

async function assignStoredRole(guild: Guild, discordId: string, key: string): Promise<boolean> {
	try {
		const storedRole = await container.prisma.orm.public.GuildRole.where({ guildId: guild.id, key }).first();

		if (!storedRole) return false;

		const role = await guild.roles.fetch(storedRole.roleId);
		if (!role) return false;

		const member = await guild.members.fetch(discordId);
		await member.roles.add(role);

		return true;
	} catch (error) {
		logger.error(`No se pudo asignar el rol ${key} al usuario ${discordId}.`, error);
		return false;
	}
}

import { ApplyOptions } from '@sapphire/decorators';
import { Events, Listener } from '@sapphire/framework';
import {
	AttachmentBuilder,
	MediaGalleryBuilder,
	MediaGalleryItemBuilder,
	MessageFlags,
	PermissionFlagsBits,
	TextDisplayBuilder,
	type GuildMember,
	type Message
} from 'discord.js';
import { AUTOREPLY } from '../lib/autoreply/config.js';
import { CooldownMap, HourlyCounter } from '../lib/autoreply/cooldowns.js';
import { armBait, cancelBait, consumeBaitReply, createBaitSequence, hasPendingBait } from '../lib/autoreply/conversations.js';
import { decide, type Addressing } from '../lib/autoreply/engine.js';
import { pickMedia, type MediaPick } from '../lib/autoreply/media.js';
import { BOT_NAME } from '../lib/autoreply/rules.js';
import { normalize } from '../lib/autoreply/normalize.js';
import { ensureAutoReplyLoaded, isAiEnabled, isAutoReplyEnabled, isAutoReplyTimeoutsEnabled } from '../lib/autoreply/state.js';
import { INSULT_TIMEOUT } from '../lib/autoreply/timeouts.js';
import { aiHealth } from '../lib/ai/client.js';
import { AI, aiConfigured } from '../lib/ai/config.js';
import { markEngaged, shouldEvaluate } from '../lib/ai/engagement.js';
import { recordAiMessage } from '../lib/ai/memory.js';
import { generateAiReply, type AiReply } from '../lib/ai/service.js';
import { createLogger } from '../lib/logger.js';
import { cleanDisplayName } from '../lib/profile/stats.js';

const log = createLogger('autoreply');

const channelCooldown = new CooldownMap();
const addressedCooldown = new CooldownMap();
const ambientCooldown = new CooldownMap();
const userCooldown = new CooldownMap();
const guildHourly = new HourlyCounter(AUTOREPLY.guildHourlyCap);
const timeoutHourly = new HourlyCounter(INSULT_TIMEOUT.guildHourlyCap);
const aiUserCooldown = new CooldownMap();
const aiHourly = new HourlyCounter(AI.guildHourlyCap);

/** Contador por canal: permite respuestas encadenadas sin liberar el canal antes de tiempo. */
const typing = new Map<string, number>();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function beginTyping(channelId: string): void {
	typing.set(channelId, (typing.get(channelId) ?? 0) + 1);
}

function endTyping(channelId: string): void {
	const count = (typing.get(channelId) ?? 1) - 1;
	if (count <= 0) typing.delete(channelId);
	else typing.set(channelId, count);
}

function isTyping(channelId: string): boolean {
	return (typing.get(channelId) ?? 0) > 0;
}

/** Comprueba que el bot pueda enviar mensajes en el canal de servidor. */
function getSendableChannel(message: Message) {
	const channel = message.channel;

	if (
		!('permissionsFor' in channel) ||
		!('sendTyping' in channel) ||
		!channel.isSendable()
	) {
		return null;
	}

	return channel;
}

/** Nombre apto para meter en una frase: sin emojis ni formato de Discord que rompa el mensaje. */
function speakableName(message: Message): string {
	const raw = message.member?.displayName ?? message.author.globalName ?? message.author.username;

	return (
		cleanDisplayName(raw, message.author.username)
			.replace(/[@*_~`|>\\]/g, '')
			.trim() || message.author.username
	);
}

@ApplyOptions<Listener.Options>({ event: Events.MessageCreate })
export class AutoReplyListener extends Listener<typeof Events.MessageCreate> {
	public override async run(message: Message) {
		try {
			await this.handle(message);
		} catch (error) {
			log.warn('Falló una respuesta automática.', error);
		}
	}

	private async handle(message: Message) {
		if (!message.inGuild() || message.author.bot || message.system || message.webhookId) return;
		if (message.content.trim().length < 2) return;

		const guild = message.guild;
		const guildId = message.guildId;

		if (!guild || !guildId) return;

		await ensureAutoReplyLoaded();
		if (!isAutoReplyEnabled(guildId)) return;

		const client = this.container.client;
		const botId = client.user?.id;
		if (!botId) return;

		// Los comandos con prefijo no se tocan ni interrumpen una secuencia pendiente.
		const prefix = client.options.defaultPrefix;
		const prefixes = Array.isArray(prefix) ? prefix : prefix ? [prefix] : [];
		const content = message.content.trim();

		if (prefixes.some((value) => content.startsWith(value))) return;

		const now = Date.now();
		const channelId = message.channelId;

		// Una secuencia pendiente tiene prioridad sobre los cooldowns normales.
		// Solo el primer mensaje humano posterior al remate la consume.
		const baitReply = consumeBaitReply(channelId, content, now);

		if (baitReply) {
			await this.sendTextReply(message, baitReply);
			log.debug(`Respondí (bait-reply) en #${channelId}.`);
			return;
		}

		if (isTyping(channelId)) return;

		// Detecta menciones, respuestas a mensajes del bot y menciones por nombre.
		const mentioned = message.mentions.has(botId, {
			ignoreEveryone: true,
			ignoreRoles: true
		});

		let repliedToBot = false;

		if (!mentioned && message.reference?.messageId) {
			repliedToBot = await message.fetchReference()
				.then((reference) => reference.author.id === botId)
				.catch(() => false);
		}

		const named = !mentioned &&
			!repliedToBot &&
			BOT_NAME.test(normalize(content.slice(0, AUTOREPLY.maxContentLength)));

		const addressing: Addressing =
			mentioned || repliedToBot ? 'mention' : named ? 'named' : null;

		// Participación sin mención: si el bot venía charlando en este canal, evalúa si le toca hablar. No cae a las reglas:
		// si no tiene nada que aportar, se calla.
		const aiMessage = message.inGuild() ? message : null;
		if (!addressing && aiMessage && isAiEnabled(guildId) && aiConfigured() && aiHealth().available && !aiUserCooldown.isActive(message.author.id, now)) {
			const me = guild.members.me;
			const channel = getSendableChannel(message);

			if (me && channel && channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])
				&& shouldEvaluate({ channelId, guildId, authorId: message.author.id, content, mentionedIds: [...message.mentions.users.keys()], now })) {
				aiUserCooldown.start(message.author.id, AI.userCooldownMs, now);
				const reply = await generateAiReply({ message: aiMessage, content, mode: 'engaged' });

				if (reply) {
					await this.sendAiReply(aiMessage, reply);
					markEngaged(channelId, [message.author.id]);
				}
				return;
			}
		}

		if (addressing) {
			if (addressedCooldown.isActive(channelId, now)) return;
		} else {
			if (
				channelCooldown.isActive(channelId, now) ||
				userCooldown.isActive(message.author.id, now)
			) return;

			if (guildHourly.isFull(guildId, now)) return;
		}

		// Timeout: solo si el servidor lo activó y a esta persona realmente se la puede aislar.
		let timeoutTarget: GuildMember | null = null;

		if (addressing && isAutoReplyTimeoutsEnabled(guildId) && !timeoutHourly.isFull(guildId, now)) {
			const member = message.member ?? (await guild.members.fetch(message.author.id).catch(() => null));

			// `moderatable` ya descarta dueño, admins, roles por encima del bot y falta del permiso de aislar.
			if (member?.moderatable && (member.communicationDisabledUntilTimestamp ?? 0) <= now) timeoutTarget = member;
		}

		const decision = decide({
			content,
			addressing,
			allowAmbient: !ambientCooldown.isActive(channelId, now),
			userName: speakableName(message),
			canTimeout: timeoutTarget !== null
		});

		// IA: si el servidor la activó, contesta ella cuando lo mencionan. Las reglas siguen decidiendo los timeouts y quedan de respaldo.
		const useAi =
			aiMessage !== null &&
			addressing !== null &&
			!decision?.timeoutMinutes &&
			(addressing === 'mention' || decision !== null) &&
			isAiEnabled(guildId) &&
			aiConfigured() &&
			aiHealth().available &&
			!aiUserCooldown.isActive(message.author.id, now) &&
			!aiHourly.isFull(guildId, now);

		if (!decision && !useAi) return;

		const me = guild.members.me;
		const channel = getSendableChannel(message);

		if (!me || !channel) return;

		const permissions = channel.permissionsFor(me);

		if (!permissions.has([
			PermissionFlagsBits.ViewChannel,
			PermissionFlagsBits.SendMessages
		])) return;

		// Los cooldowns se anotan al decidir (antes de esperar),
		// así dos mensajes seguidos no disparan dos respuestas.
		if (addressing) {
			addressedCooldown.start(channelId, AUTOREPLY.addressedChannelCooldownMs, now);
		} else {
			channelCooldown.start(channelId, AUTOREPLY.channelCooldownMs, now);
			userCooldown.start(message.author.id, AUTOREPLY.userCooldownMs, now);
			guildHourly.add(guildId, now);
		}

		if (decision?.kind === 'ambient') {
			ambientCooldown.start(channelId, AUTOREPLY.ambientChannelCooldownMs, now);
		}

		if (decision?.timeoutMinutes) timeoutHourly.add(guildId, now);

		if (useAi && aiMessage) {
			aiUserCooldown.start(message.author.id, AI.userCooldownMs, now);
			aiHourly.add(guildId, now);

			// Mientras la IA piensa se muestra "escribiendo..." (Discord lo apaga a los ~10 s, así que se renueva).
			beginTyping(channelId);
			const keepTyping = setInterval(() => void channel.sendTyping().catch(() => null), 8_000);
			let reply: AiReply | null = null;

			try {
				await channel.sendTyping().catch(() => null);
				const asked = content.replace(new RegExp(`<@!?${botId}>`, 'g'), '').trim() || '(te mencionó sin decir nada más)';
				reply = await generateAiReply({ message: aiMessage, content: asked });
			} finally {
				clearInterval(keepTyping);
				endTyping(channelId);
			}

			if (reply) {
				await this.sendAiReply(aiMessage, reply);
				// La charla queda abierta: el bot sigue atento a quienes participan, aunque no lo vuelvan a mencionar.
				markEngaged(channelId, [message.author.id, ...[...message.mentions.users.keys()].filter((id) => id !== botId)]);
				return;
			}

			// La IA no pudo (límite, error, filtros): se sigue con la respuesta por reglas, si había.
			if (!decision) return;
		}

		if (!decision) return;

		// De vez en cuando, en lugar de un comentario suelto, CapyGG arma una mini-secuencia de bait.
		if (
			decision.kind === 'ambient' &&
			Math.random() < AUTOREPLY.baitChance &&
			!hasPendingBait(channelId, now)
		) {
			await this.sendBaitSequence(message);
			return;
		}

		// Imagen: solo si hay permisos para adjuntarla (o para mostrar el embed del respaldo).
		let media: MediaPick | null = null;

		if (decision.media) {
			media = await pickMedia(decision.media);

			if (media?.type === 'file' && !me.permissionsIn(message.channel).has(PermissionFlagsBits.AttachFiles)) {
				media = null;
			}

			if (media?.type === 'url' && !me.permissionsIn(message.channel).has(PermissionFlagsBits.EmbedLinks)) {
				media = null;
			}
		}

		// Si tocaba mandar solo una imagen y no hay ninguna disponible,
		// contesta con una frase en lugar de quedarse callado.
		let text = decision.text ?? (media ? null : (decision.fallbackText?.() ?? null));

		if (!text && !media) return;

		beginTyping(channelId);

		try {
			await channel.sendTyping().catch(() => null);

			const wait = text
				? AUTOREPLY.typingMinMs + text.length * AUTOREPLY.typingPerCharMs
				: AUTOREPLY.typingMinMs + 400;

			await sleep(Math.min(
				AUTOREPLY.typingMaxMs,
				wait + Math.random() * 500
			));

			// El timeout se aplica justo antes de contestar. Si falla (permisos, jerarquía que cambió) se contesta como de costumbre,
			// sin anunciar un castigo que no pasó.
			if (decision.timeoutMinutes) {
				const applied = await this.applyTimeout(timeoutTarget, decision.timeoutMinutes);
				if (!applied) text = decision.onTimeoutFailure?.() ?? null;
				if (!text && !media) return;
			}

			// Las imágenes por URL van en un mensaje Components V2 (sin la barra de color de los embeds).
			const body = media?.type === 'url'
				? {
					components: [
						...(text ? [new TextDisplayBuilder().setContent(text)] : []),
						new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(media.url))
					],
					flags: MessageFlags.IsComponentsV2 as const
				}
				: {
					content: text ?? undefined,
					files: media?.type === 'file'
						? [new AttachmentBuilder(media.path, { name: media.name })]
						: undefined
				};

			await message.reply({
				...body,
				allowedMentions: { parse: [], repliedUser: false },
				failIfNotExists: false
			});

			log.debug(
				`Respondí (${decision.ruleId}) en #${channelId}` +
				`${media ? ` con ${media.type === 'file' ? media.name : 'emote'}` : ''}.`
			);
		} finally {
			endTyping(channelId);
		}
	}

	/** Publica la respuesta de la IA, con su meme o emote si el modelo pidió uno y hay permisos para mostrarlo. */
	private async sendAiReply(message: Message<true>, reply: AiReply): Promise<void> {
		const me = message.guild.members.me;
		if (!me) return;

		const permissions = me.permissionsIn(message.channel);
		let media = reply.media;
		if (media?.type === 'file' && !permissions.has(PermissionFlagsBits.AttachFiles)) media = null;
		if (media?.type === 'url' && !permissions.has(PermissionFlagsBits.EmbedLinks)) media = null;

		// Respuestas largas: se mandan en varios mensajes (cortados en oraciones completas) en vez de truncarse.
		const [firstPart, ...otherParts] = reply.parts.length > 0 ? reply.parts : reply.text ? [reply.text] : [];
		const text = firstPart ?? null;
		if (!text && !media) return;

		const body = media?.type === 'url'
			? {
				components: [
					...(text ? [new TextDisplayBuilder().setContent(text)] : []),
					new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(media.url))
				],
				flags: MessageFlags.IsComponentsV2 as const
			}
			: {
				content: text ?? undefined,
				files: media?.type === 'file' ? [new AttachmentBuilder(media.path, { name: media.name })] : undefined
			};

		const sent = await message.reply({ ...body, allowedMentions: { parse: [], repliedUser: false }, failIfNotExists: false });
		for (const part of otherParts) await message.channel.send({ content: part, allowedMentions: { parse: [] } });

		// Se guarda lo que dijo el bot (nunca lo de los usuarios) para aprender de las reacciones que reciba.
		if (reply.text) await recordAiMessage(sent.id, message.guild.id, reply.text).catch((error: unknown) => log.warn('No pude guardar el mensaje de la IA.', error));
		log.debug(`Respondí con IA en #${message.channelId} (${reply.meta.ms} ms${reply.meta.toolsUsed.length ? `, ${reply.meta.toolsUsed.join('+')}` : ''}).`);
	}

	/** Aísla a la persona unos minutos. Devuelve `false` si Discord no lo permitió. */
	private async applyTimeout(member: GuildMember | null, minutes: number): Promise<boolean> {
		if (!member) return false;

		try {
			await member.timeout(minutes * 60_000, 'CapyGG: insultó al bot');
			log.info(`Timeout de ${minutes} min a ${member.id} en ${member.guild.id}.`);
			return true;
		} catch (error) {
			log.warn(`No pude aislar a ${member.id} en ${member.guild.id}.`, error);
			return false;
		}
	}

	private async sendTextReply(message: Message, text: string): Promise<void> {
		const guild = message.guild;
		if (!guild) return;

		const me = guild.members.me;
		const channel = getSendableChannel(message);

		if (!me || !channel) return;

		const permissions = channel.permissionsFor(me);

		if (!permissions.has([
			PermissionFlagsBits.ViewChannel,
			PermissionFlagsBits.SendMessages
		])) return;

		beginTyping(message.channelId);

		try {
			await channel.sendTyping().catch(() => null);

			const wait = AUTOREPLY.typingMinMs + text.length * AUTOREPLY.typingPerCharMs;

			await sleep(Math.min(
				AUTOREPLY.typingMaxMs,
				wait + Math.random() * 350
			));

			await message.reply({
				content: text,
				allowedMentions: { parse: [], repliedUser: false },
				failIfNotExists: false
			});
		} finally {
			endTyping(message.channelId);
		}
	}

	private async sendBaitSequence(message: Message): Promise<void> {
		const guild = message.guild;
		const guildId = message.guildId;

		if (!guild || !guildId) return;

		const channelId = message.channelId;
		const sequence = createBaitSequence();
		const me = guild.members.me;
		const channel = getSendableChannel(message);

		if (!me || !channel) return;

		const permissions = channel.permissionsFor(me);

		if (!permissions.has([
			PermissionFlagsBits.ViewChannel,
			PermissionFlagsBits.SendMessages
		])) return;

		beginTyping(channelId);

		try {
			await channel.sendTyping().catch(() => null);
			await sleep(AUTOREPLY.typingMinMs + Math.random() * 300);

			await channel.send({
				content: sequence.setup,
				allowedMentions: { parse: [] }
			});

			await sleep(AUTOREPLY.baitSequenceDelayMs);

			// Se arma antes de enviar el remate para no perder una respuesta que llegue enseguida.
			armBait(channelId, guildId);

			try {
				await channel.send({
					content: sequence.followup,
					allowedMentions: { parse: [] }
				});
			} catch (error) {
				cancelBait(channelId);
				throw error;
			}

			log.debug(`Inicié una secuencia conversacional en #${channelId}.`);
		} finally {
			endTyping(channelId);
		}
	}
}

import { ApplyOptions } from '@sapphire/decorators';
import { Events, Listener } from '@sapphire/framework';
import { AttachmentBuilder, EmbedBuilder, PermissionFlagsBits, type Message } from 'discord.js';
import { AUTOREPLY } from '../lib/autoreply/config.js';
import { CooldownMap, HourlyCounter } from '../lib/autoreply/cooldowns.js';
import { decide, type Addressing } from '../lib/autoreply/engine.js';
import { pickMedia, type MediaPick } from '../lib/autoreply/media.js';
import { BOT_NAME } from '../lib/autoreply/rules.js';
import { normalize } from '../lib/autoreply/normalize.js';
import { ensureAutoReplyLoaded, isAutoReplyEnabled } from '../lib/autoreply/state.js';
import { createLogger } from '../lib/logger.js';
import { cleanDisplayName } from '../lib/profile/stats.js';

const log = createLogger('autoreply');

const channelCooldown = new CooldownMap();
const addressedCooldown = new CooldownMap();
const ambientCooldown = new CooldownMap();
const userCooldown = new CooldownMap();
const guildHourly = new HourlyCounter(AUTOREPLY.guildHourlyCap);
/** Canales donde el bot está "escribiendo" ahora mismo: evita que se pise a sí mismo. */
const typing = new Set<string>();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

		await ensureAutoReplyLoaded();
		if (!isAutoReplyEnabled(message.guildId)) return;

		const client = this.container.client;
		const botId = client.user?.id;
		if (!botId) return;

		// Los comandos con prefijo no se tocan.
		const prefix = client.options.defaultPrefix;
		const prefixes = Array.isArray(prefix) ? prefix : prefix ? [prefix] : [];
		const content = message.content.trim();
		if (prefixes.some((value) => content.startsWith(value))) return;

		// ¿Le hablan al bot? (mención o respuesta a un mensaje suyo, o dicen su nombre)
		const mentioned = message.mentions.has(botId, { ignoreEveryone: true, ignoreRoles: true });
		const named = !mentioned && BOT_NAME.test(normalize(content.slice(0, AUTOREPLY.maxContentLength)));
		const addressing: Addressing = mentioned ? 'mention' : named ? 'named' : null;

		const now = Date.now();
		const channelId = message.channelId;
		if (typing.has(channelId)) return;

		if (addressing) {
			if (addressedCooldown.isActive(channelId, now)) return;
		} else {
			if (channelCooldown.isActive(channelId, now) || userCooldown.isActive(message.author.id, now)) return;
			if (guildHourly.isFull(message.guildId, now)) return;
		}

		const decision = decide({
			content,
			addressing,
			allowAmbient: !ambientCooldown.isActive(channelId, now),
			userName: speakableName(message)
		});
		if (!decision) return;

		// Los cooldowns se anotan al decidir (antes de esperar), así dos mensajes seguidos no disparan dos respuestas.
		if (addressing) {
			addressedCooldown.start(channelId, AUTOREPLY.addressedChannelCooldownMs, now);
		} else {
			channelCooldown.start(channelId, AUTOREPLY.channelCooldownMs, now);
			userCooldown.start(message.author.id, AUTOREPLY.userCooldownMs, now);
			guildHourly.add(message.guildId, now);
		}
		if (decision.kind === 'ambient') ambientCooldown.start(channelId, AUTOREPLY.ambientChannelCooldownMs, now);

		const me = message.guild.members.me;
		const permissions = me ? message.channel.permissionsFor(me) : null;
		if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) || !message.channel.isSendable()) return;

		// Imagen: solo si hay permisos para adjuntarla (o para mostrar el embed del respaldo).
		let media: MediaPick | null = null;
		if (decision.media) {
			media = await pickMedia(decision.media);
			if (media?.type === 'file' && !permissions.has(PermissionFlagsBits.AttachFiles)) media = null;
			if (media?.type === 'url' && !permissions.has(PermissionFlagsBits.EmbedLinks)) media = null;
		}

		// Si tocaba mandar solo una imagen y no hay ninguna disponible, contesta con una frase en lugar de quedarse callado.
		const text = decision.text ?? (media ? null : (decision.fallbackText?.() ?? null));
		if (!text && !media) return;

		typing.add(channelId);
		try {
			// Un "escribiendo…" con espera proporcional al largo, para que parezca que lo está pensando.
			await message.channel.sendTyping().catch(() => null);
			const wait = text ? AUTOREPLY.typingMinMs + text.length * AUTOREPLY.typingPerCharMs : AUTOREPLY.typingMinMs + 400;
			await sleep(Math.min(AUTOREPLY.typingMaxMs, wait + Math.random() * 500));

			await message.reply({
				content: text ?? undefined,
				files: media?.type === 'file' ? [new AttachmentBuilder(media.path, { name: media.name })] : undefined,
				embeds: media?.type === 'url' ? [new EmbedBuilder().setImage(media.url).setColor(0x7b5cff)] : undefined,
				// Nunca menciona a nadie (ni siquiera a quien le escribió).
				allowedMentions: { parse: [], repliedUser: false },
				failIfNotExists: false
			});

			log.debug(`Respondí (${decision.ruleId}) en #${channelId}${media ? ` con ${media.type === 'file' ? media.name : 'emote'}` : ''}.`);
		} finally {
			typing.delete(channelId);
		}
	}
}
import type { Message } from 'discord.js';
import { cleanDisplayName } from '../profile/stats.js';
import { AI } from './config.js';
import { isOptedOut } from './memory.js';

export interface ChannelContext {
	/** "Nombre: texto", del más viejo al más nuevo. */
	lines: string[];
	/** Si el mensaje responde a otro, ese otro. */
	replyTo: { id: string; name: string; text: string; fromBot: boolean } | null;
}

const tidy = (text: string, max: number): string => {
	const value = text
		.replace(/https?:\/\/\S+/g, '[link]')
		.replace(/\s+/g, ' ')
		.trim();
	return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
};

function nameOf(message: Message): string {
	return cleanDisplayName(message.member?.displayName ?? message.author.globalName ?? message.author.username, message.author.username).replace(/[*_~`|>\\]/g, '');
}

/**
 * Lo que se habló en el canal en los últimos minutos, para que el bot entienda de qué se trata. Solo canales de servidor,
 * nada de mensajes directos. No se guarda nada: se pide a Discord cada vez y se descarta. Quien se excluyó con
 * `/ia privacidad` no aparece, y tampoco otros bots ni webhooks.
 */
export async function collectContext(message: Message<true>, botId: string): Promise<ChannelContext> {
	const { messages: limit, maxAgeMs, maxCharsPerMessage } = AI.context;
	const lines: string[] = [];

	try {
		const recent = await message.channel.messages.fetch({ limit: 15, before: message.id });
		const since = Date.now() - maxAgeMs;
		const ordered = [...recent.values()].filter((entry) => entry.createdTimestamp >= since && !entry.system && !entry.webhookId).sort((a, b) => a.createdTimestamp - b.createdTimestamp);

		for (const entry of ordered) {
			const fromBot = entry.author.id === botId;
			if (entry.author.bot && !fromBot) continue;
			if (!fromBot && (await isOptedOut(entry.author.id))) continue;

			const text = tidy(entry.cleanContent, maxCharsPerMessage) || (entry.attachments.size > 0 ? '[mandó una imagen]' : '');
			if (text) lines.push(`${fromBot ? 'CapyGG (vos)' : nameOf(entry)}: ${text}`);
		}
	} catch {
		// Sin contexto se contesta igual, solo con el mensaje.
	}

	let replyTo: ChannelContext['replyTo'] = null;
	if (message.reference?.messageId) {
		const referenced = await message.fetchReference().catch(() => null);
		if (referenced && (referenced.author.id === botId || !(await isOptedOut(referenced.author.id)))) {
			const text = tidy(referenced.cleanContent, maxCharsPerMessage);
			if (text) replyTo = { id: referenced.author.id, name: referenced.author.id === botId ? 'CapyGG (vos)' : nameOf(referenced), text, fromBot: referenced.author.id === botId };
		}
	}

	return { lines: lines.slice(-limit), replyTo };
}

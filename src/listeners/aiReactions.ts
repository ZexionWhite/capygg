import { ApplyOptions } from '@sapphire/decorators';
import { Events, Listener } from '@sapphire/framework';
import type { MessageReaction, PartialMessageReaction, PartialUser, User } from 'discord.js';
import { addFeedback, reactionScore } from '../lib/ai/memory.js';
import { createLogger } from '../lib/logger.js';

const log = createLogger('ai');

/** Las reacciones a los mensajes de la IA son su forma de aprender qué humor funciona en cada servidor. */
@ApplyOptions<Listener.Options>({ event: Events.MessageReactionAdd })
export class AiReactionAddListener extends Listener<typeof Events.MessageReactionAdd> {
	public override async run(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
		if (user.bot) return;

		const delta = reactionScore(reaction.emoji.name);
		if (delta === 0) return;

		// Solo importan los mensajes de la IA (si no lo es, no hay fila y no pasa nada).
		await addFeedback(reaction.message.id, delta).catch((error: unknown) => log.debug(`No pude registrar la reacción: ${String(error)}`));
	}
}

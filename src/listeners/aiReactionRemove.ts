import { ApplyOptions } from '@sapphire/decorators';
import { Events, Listener } from '@sapphire/framework';
import type { MessageReaction, PartialMessageReaction, PartialUser, User } from 'discord.js';
import { addFeedback, reactionScore } from '../lib/ai/memory.js';

/** Si alguien saca su reacción, se revierte el punto que había sumado. */
@ApplyOptions<Listener.Options>({ event: Events.MessageReactionRemove })
export class AiReactionRemoveListener extends Listener<typeof Events.MessageReactionRemove> {
	public override async run(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
		if (user.bot) return;

		const delta = reactionScore(reaction.emoji.name);
		if (delta === 0) return;

		await addFeedback(reaction.message.id, -delta).catch(() => null);
	}
}

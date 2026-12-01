import type { Events } from '@sapphire/framework';
import { Listener } from '@sapphire/framework';
import type { Message } from 'discord.js';
import { card, text, v2 } from '../lib/ui.js';

export class UserEvent extends Listener<typeof Events.MentionPrefixOnly> {
	public override run(message: Message) {
		// Do nothing if we cannot send messages in the channel (eg. group DMs)
		if (!message.channel.isSendable()) return;

		return message.channel.send({
			...v2(
				card().addTextDisplayComponents(
					text(
						[
							'## ¡Hola! Soy CapyGG',
							'Te ayudo a vincular tu cuenta de League of Legends y a ver perfiles y rankings de la comunidad.',
							'Escribí `/help` para ver cómo empezar.'
						].join('\n')
					)
				)
			),
			allowedMentions: { parse: [] }
		});
	}
}

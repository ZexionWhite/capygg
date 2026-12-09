import { ApplyOptions } from '@sapphire/decorators';
import { Events, Listener, type ChatInputCommand, type ChatInputCommandFinishPayload } from '@sapphire/framework';
import type { ChatInputCommandInteraction } from 'discord.js';
import { logChatInputCommand } from '../../../lib/logging/command-log.js';

/** Registra cada slash command cuando termina, con su duración real y si falló. */
@ApplyOptions<Listener.Options>({ event: Events.ChatInputCommandFinish })
export class ChatInputCommandLogListener extends Listener<typeof Events.ChatInputCommandFinish> {
	public override run(interaction: ChatInputCommandInteraction, _command: ChatInputCommand, payload: ChatInputCommandFinishPayload) {
		logChatInputCommand(interaction, { durationMs: payload.duration, success: payload.success });
	}
}

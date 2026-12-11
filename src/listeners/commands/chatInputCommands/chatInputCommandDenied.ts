import type { ChatInputCommandDeniedPayload, Events } from '@sapphire/framework';
import { Listener, UserError } from '@sapphire/framework';
import { logChatInputCommand } from '../../../lib/logging/command-log.js';
import { ephemeralNoticeMessage, noticeMessage } from '../../../lib/ui.js';

/** Textos en español para los rechazos más comunes. El resto usa el mensaje que trae el framework. */
const FRIENDLY_MESSAGES: Record<string, string> = {
	preconditionMissingUserPermissions: 'Este comando es solo para administradores del servidor.',
	preconditionMissingClientPermissions: 'Me faltan permisos para hacer eso. Avisale a un administrador.',
	preconditionGuildOnly: 'Este comando se usa dentro de un servidor.',
	preconditionCooldown: 'Esperá un momento antes de volver a usar este comando.'
};

export class UserEvent extends Listener<typeof Events.ChatInputCommandDenied> {
	public override async run({ context, message, identifier }: UserError, { interaction }: ChatInputCommandDeniedPayload) {
		logChatInputCommand(interaction, { durationMs: 0, success: false, error: `denied: ${identifier}` });

		// `context: { silent: true }` should make UserError silent:
		// Use cases for this are for example permissions error when running the `eval` command.
		if (Reflect.get(Object(context), 'silent')) return;

		const content = FRIENDLY_MESSAGES[identifier] ?? message;

		if (interaction.deferred || interaction.replied) {
			return interaction.editReply(noticeMessage('warning', content));
		}

		return interaction.reply(ephemeralNoticeMessage('warning', content));
	}
}

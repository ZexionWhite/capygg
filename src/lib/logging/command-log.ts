import { ApplicationCommandOptionType, type ChatInputCommandInteraction, type CommandInteractionOption } from 'discord.js';
import { logCommand } from './index.js';

/** Aplana las opciones del comando, incluidas las de un subcomando o grupo de subcomandos. */
function collectArgs(options: readonly CommandInteractionOption[], into: Record<string, unknown> = {}): Record<string, unknown> {
	for (const option of options) {
		if (option.type === ApplicationCommandOptionType.Subcommand || option.type === ApplicationCommandOptionType.SubcommandGroup) {
			collectArgs(option.options ?? [], into);
		} else if (option.value !== undefined) {
			into[option.name] = option.value;
		}
	}
	return into;
}

/** Registra en el LogStore (y por lo tanto en la TUI) cómo terminó un slash command. */
export function logChatInputCommand(
	interaction: ChatInputCommandInteraction,
	outcome: { durationMs: number; success: boolean; error?: string }
): void {
	logCommand({
		userId: interaction.user.id,
		guildId: interaction.guildId,
		command: interaction.commandName,
		subcommand: interaction.options.getSubcommand(false) ?? undefined,
		args: collectArgs(interaction.options.data),
		durationMs: outcome.durationMs,
		success: outcome.success,
		error: outcome.error
	});
}

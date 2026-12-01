import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { PermissionFlagsBits } from 'discord.js';
import { buildHelpMessage, loadHelpContext } from '../lib/embeds/help.js';
import { ephemeralNoticeMessage, ephemeralV2 } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Te explico cómo funciona CapyGG y cómo empezar'
})
export class HelpCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		try {
			const context = await loadHelpContext({
				userId: interaction.user.id,
				guildId: interaction.guildId,
				isAdmin: interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false
			});
			return interaction.reply(ephemeralV2(buildHelpMessage('start', context)));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.reply(ephemeralNoticeMessage('error', 'No pude abrir la ayuda. Probá de nuevo en un momento.'));
		}
	}
}

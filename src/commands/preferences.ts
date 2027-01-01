import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { buildPreferencesMessage, loadPreferencesView } from '../lib/embeds/preferences.js';
import { ephemeralNoticeMessage, ephemeralV2 } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Elegí qué avisos querés recibir de CapyGG'
})
export class PreferencesCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({ name: this.name, description: this.description });
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		try {
			const account = await this.container.prisma.orm.public.RiotAccount.where({ discordId: interaction.user.id }).first();
			if (!account) {
				return interaction.reply(ephemeralNoticeMessage('info', 'Los avisos son para miembros verificados. Vinculá tu cuenta desde el panel de verificación y después volvé acá.', 'Todavía no verificaste tu cuenta'));
			}

			const view = await loadPreferencesView(interaction.user.id, interaction.guildId);
			return interaction.reply(ephemeralV2(buildPreferencesMessage(view)));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.reply(ephemeralNoticeMessage('error', 'No pude abrir tus preferencias. Probá de nuevo en un momento.'));
		}
	}
}

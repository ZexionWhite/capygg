import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { setAutoReplyEnabled } from '../lib/autoreply/state.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Activa o desactiva mis respuestas automáticas',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class AutoReplyCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'estado',
					description: 'Activar o desactivar las respuestas automáticas',
					type: ApplicationCommandOptionType.String,
					required: true,
					choices: [
						{ name: 'Activar', value: 'enable' },
						{ name: 'Desactivar', value: 'disable' }
					]
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const guild = interaction.guild;
		if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

		const enable = interaction.options.getString('estado', true) === 'enable';

		try {
			await setAutoReplyEnabled(guild.id, enable);
		} catch (error) {
			this.container.logger.error(error);

			// P2022: la base no tiene la columna nueva, o sea que falta aplicar la migración.
			if ((error as { code?: string }).code === 'P2022') {
				return interaction.editReply(
					noticeMessage(
						'error',
						'Falta aplicar una migración en la base de datos. Quien administre el bot tiene que correr `npx prisma migrate deploy` y reiniciarlo.'
					)
				);
			}

			return interaction.editReply(noticeMessage('error', 'No pude guardar el cambio. Probá de nuevo en un rato.'));
		}

		return interaction.editReply(
			enable
				? noticeMessage(
						'success',
						'De vez en cuando me voy a meter en la charla con bromas, memes y algún que otro comentario sassy. Para apagarlas: `/autoreply estado:Desactivar`.',
						'Respuestas automáticas activadas'
					)
				: noticeMessage('success', 'Me quedo calladito.', 'Respuestas automáticas desactivadas')
		);
	}
}
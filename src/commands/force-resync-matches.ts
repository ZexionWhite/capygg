import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { all } from '@prisma/orm-postgres/orm-client';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Reinicia el backfill para completar datos faltantes de las partidas (por ejemplo, runas)',
	preconditions: ['OwnerOnly']
})
export class ForceResyncMatchesCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({ name: this.name, description: this.description, defaultMemberPermissions: PermissionFlagsBits.Administrator });
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			// El backfill vuelve a empezar desde la partida más nueva. Las partidas ya guardadas a las que les falten datos
			// (como las runas) se piden de nuevo a Riot de a una; las completas se saltean sin gastar pedidos.
			const result = await this.container.prisma.orm.public.RiotAccount.where(all()).updateAndCount({ matchHistoryBackfillComplete: false, matchHistoryBackfillOffset: 0 });
			return interaction.editReply(
				noticeMessage('success', `Listo: ${result} cuentas van a volver a recorrer su historial en segundo plano. Puede tardar un buen rato, porque el límite de Riot es chico y cada partida a completar es un pedido.`, 'Historial en repaso')
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude reiniciar el repaso. Mirá los logs.'));
		}
	}
}

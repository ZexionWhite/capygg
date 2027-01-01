import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { MessageFlags } from 'discord.js';
import { describeUnlinkFailures, unlinkAccount } from '../lib/player/unlink.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Desvincula tu cuenta de League of Legends'
})
export class UnlinkCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const account = await this.container.prisma.orm.public.RiotAccount.where({ discordId: interaction.user.id }).first();
			if (!account) return interaction.editReply(noticeMessage('info', 'No tenés ninguna cuenta vinculada. Cuando quieras, hacelo desde el panel de verificación.'));

			// La cuenta es una sola para todos los servidores, así que los roles se sacan en todos donde coincidimos.
			const result = await unlinkAccount(account);

			const where = result.guilds > 1 ? `en ${result.guilds} servidores` : 'en el servidor';
			const lines = [`Listo, desvinculé **${account.gameName}#${account.tagLine}** y te saqué los roles que te había dado el bot ${where}.`];

			const failed = describeUnlinkFailures(result.failures);
			if (failed) lines.push(`-# No pude sacarte todos los roles en: ${failed}. Pedile a un administrador que los saque a mano o que revise que mi rol esté por encima de esos roles.`);

			lines.push('Para vincular otra cuenta, usá el panel de verificación.');
			return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Cuenta desvinculada'));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude desvincular tu cuenta. Probá de nuevo en unos minutos.'));
		}
	}
}

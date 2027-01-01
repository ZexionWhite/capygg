import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { describeUnlinkFailures, unlinkAccount } from '../lib/player/unlink.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Desvincula la cuenta de LoL de un miembro',
	// Solo el dueño del bot (ver src/preconditions/OwnerOnly.ts): no corresponde que el admin de cualquier servidor lo use.
	preconditions: ['OwnerOnly']
})
export class ForceUnlinkCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'usuario',
					description: 'Miembro cuya cuenta se desvinculará',
					type: ApplicationCommandOptionType.User,
					required: true
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));
			const user = interaction.options.getUser('usuario', true);

			const account = await this.container.prisma.orm.public.RiotAccount.where({ discordId: user.id }).first();
			if (!account) return interaction.editReply(noticeMessage('info', 'Ese miembro no tiene ninguna cuenta vinculada.'));

			// Funciona aunque la persona ya se haya ido de este servidor: lo que importa es la cuenta y sus roles en todos lados.
			const result = await unlinkAccount(account);

			const where = result.guilds > 1 ? `en ${result.guilds} servidores` : 'en el servidor';
			const lines = [`Listo, desvinculé **${account.gameName}#${account.tagLine}** de ${user} y le saqué los roles del bot ${where}.`];

			const failed = describeUnlinkFailures(result.failures);
			if (failed) lines.push(`-# No pude sacarle todos los roles en: ${failed}. Revisá mis permisos o sacalos a mano.`);

			return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Cuenta desvinculada'));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude desvincular la cuenta. Probá de nuevo; si sigue fallando, mirá los logs.'));
		}
	}
}

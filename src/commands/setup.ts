import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { migrateLegacyRoleKeys, roleDefinitions, syncGuildRole, type RoleSyncOutcome } from '../lib/roles.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Crea o actualiza los roles que usa el bot',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class SetupCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const guild = interaction.guild;
		if (!guild) {
			return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));
		}

		const botMember = guild.members.me;
		if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
			return interaction.editReply(
				noticeMessage('warning', 'Me falta el permiso **Gestionar roles** para poder configurar el servidor. Activalo en mi rol y volvé a correr `/setup`.', 'Falta un permiso')
			);
		}

		try {
			await this.container.prisma.guild.upsert({
				where: { id: guild.id },
				create: { id: guild.id },
				update: {}
			});

			await migrateLegacyRoleKeys();

			const counts: Record<RoleSyncOutcome, number> = { created: 0, updated: 0, reused: 0 };
			const failed: string[] = [];

			for (const definition of roleDefinitions()) {
				try {
					counts[await syncGuildRole(guild, definition)]++;
				} catch (error) {
					this.container.logger.error(`[setup] ${guild.id}: no pude sincronizar el rol "${definition.name}".`, error);
					failed.push(definition.name);
				}
			}

			const summary = `Roles creados: **${counts.created}** · actualizados: **${counts.updated}** · ya estaban listos: **${counts.reused}**.`;

			if (failed.length > 0) {
				return interaction.editReply(
					noticeMessage(
						'warning',
						`${summary}\nNo pude con: ${failed.map((name) => `**${name}**`).join(', ')}.\nRevisá que mi rol esté **por encima** de esos roles en la lista del servidor y que tenga **Gestionar roles**.`,
						'Quedaron roles sin configurar'
					)
				);
			}

			return interaction.editReply(
				noticeMessage(
					'success',
					`${summary}\n\n**Siguiente paso:** usá \`/set-verify-channel\` para publicar el panel de verificación.`,
					'Servidor configurado'
				)
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(
				noticeMessage('error', 'No pude terminar la configuración. Revisá mis permisos y probá de nuevo; si sigue fallando, mirá los logs.')
			);
		}
	}
}
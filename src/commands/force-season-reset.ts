import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { refreshAllPlayerAutomation } from '../lib/player/automation.js';
import { finalizeSeason } from '../lib/seasons/finalize.js';
import { latestPatch, seasonOfPatch } from '../lib/seasons/patch.js';
import { advanceSeason, getCurrentSeason } from '../lib/seasons/state.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Fuerza el cierre de la season (fallback si el bot no lo detecta solo)',
	preconditions: ['OwnerOnly']
})
export class ForceSeasonResetCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'abrir',
					description: 'Además de cerrar la season actual, pasar a la siguiente (usalo solo si el bot no la detectó)',
					type: ApplicationCommandOptionType.Boolean,
					required: false
				},
				{ name: 'confirmar', description: 'Necesario con abrir:true. Pasar de season no se puede deshacer desde acá', type: ApplicationCommandOptionType.Boolean, required: false }
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const open = interaction.options.getBoolean('abrir') ?? false;
			const confirmed = interaction.options.getBoolean('confirmar') ?? false;
			const current = await getCurrentSeason();

			if (open && !confirmed) {
				return interaction.editReply(
					noticeMessage('info', `Con \`abrir:true\` paso de la S${current} a la S${current + 1} y la S${current} queda cerrada. Si es lo que querés, repetí el comando con \`confirmar:true\`.`)
				);
			}

			// Cierra la season actual con el último rango visto de cada cuenta. Se puede repetir sin problema y no pisa lo cargado a mano.
			const summary = await finalizeSeason(current);
			const lines = [`Cerré la S${current} con el último rango visto: **${summary.finalized}** con rango, ${summary.unranked} sin rango y ${summary.keptManual} cargadas a mano que respeté.`];

			if (!open) {
				lines.push(`No cambié la season: sigue siendo la S${current}. Las pills y los roles Former se actualizan cuando cambie de verdad.`);
				return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Cierre recalculado'));
			}

			// Si Data Dragon ya está más adelante se salta hasta ahí; si no, se avanza de a una.
			const patch = await latestPatch();
			const next = Math.max(current + 1, (patch ? seasonOfPatch(patch) : null) ?? 0);
			await advanceSeason(next, patch ?? '');
			lines.push(`Ahora estamos en la **S${next}**. Estoy actualizando los roles Former de todos; puede tardar unos minutos.`);

			// En segundo plano: recorre todas las cuentas y consulta a Riot.
			void refreshAllPlayerAutomation().catch((error: unknown) => this.container.logger.warn('Falló la revisión posterior al cambio de season.', error));

			return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Season abierta'));
		} catch (error) {
			this.container.logger.error(error);

			const code = (error as { code?: string }).code;
			if (code === 'P2021' || code === 'P2022') {
				return interaction.editReply(noticeMessage('error', 'Falta aplicar una migración en la base de datos. Corré `npx prisma migrate deploy` y reiniciá el bot.'));
			}

			return interaction.editReply(noticeMessage('error', 'No pude cerrar la season. Mirá los logs.'));
		}
	}
}

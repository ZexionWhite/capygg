import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { MessageFlags } from 'discord.js';
import { runHealthChecks, readinessCheck, livenessCheck } from '../lib/health.js';
import { v2, text, card } from '../lib/ui.js';
import { CustomEmoji } from '../lib/custom-emojis.js';

@ApplyOptions<Command.Options>({
	description: 'Revisa el estado de salud del bot (Discord, DB, Riot API, rate limits, queue)'
})
export class HealthCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName(this.name)
				.setDescription(this.description)
				.addStringOption((option) =>
					option
						.setName('tipo')
						.setDescription('Tipo de check a ejecutar')
						.setRequired(false)
						.addChoices(
							{ name: 'Completo (default)', value: 'full' },
							{ name: 'Liveness (solo proceso + Discord)', value: 'liveness' },
							{ name: 'Readiness (listo para servir tráfico)', value: 'readiness' }
						)
				)
		);
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		const type = interaction.options.getString('tipo') ?? 'full';

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		let result;
		switch (type) {
			case 'liveness':
				result = await livenessCheck();
				break;
			case 'readiness':
				result = await readinessCheck();
				break;
			default:
				result = await runHealthChecks();
		}

		const statusIcon = result.ok ? CustomEmoji.success : CustomEmoji.error;
		const statusText = result.ok ? 'Health Check OK' : 'Health Check FAILED';

		const containers = [
			card().addTextDisplayComponents(
				text(`**${statusIcon} ${statusText}**`),
				text(`Uptime: ${formatUptime(result.uptimeMs)}`)
			)
		];

		for (const [name, check] of Object.entries(result.checks)) {
			const checkIcon = check.ok ? CustomEmoji.success : CustomEmoji.error;
			const latency = check.latencyMs !== undefined ? ` (${check.latencyMs}ms)` : '';
			const details = check.details ? ` — ${check.details}` : '';
			const error = check.error ? ` — ${check.error}` : '';
			const content = `${latency}${details}${error}` || 'Sin detalles';

			containers.push(
				card().addTextDisplayComponents(
					text(`**${checkIcon} ${name}**`),
					text(content)
				)
			);
		}

		return interaction.editReply(v2(...containers));
	}
}

function formatUptime(ms: number): string {
	const seconds = Math.floor(ms / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);

	if (days > 0) return `${days}d ${hours % 24}h ${minutes % 60}m`;
	if (hours > 0) return `${hours}h ${minutes % 60}m`;
	if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
	return `${seconds}s`;
}
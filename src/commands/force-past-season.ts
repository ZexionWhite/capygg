import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { QUEUES } from '../lib/constants.js';
import { refreshPlayerAutomation } from '../lib/player/automation.js';
import { fullRankLabel, isApexTier, UNRANKED } from '../lib/seasons/labels.js';
import { getCurrentSeason } from '../lib/seasons/state.js';
import { noticeMessage } from '../lib/ui.js';

const CLEAR = 'CLEAR';
const TIER_CHOICES = [
	{ name: 'Iron', value: 'IRON' },
	{ name: 'Bronze', value: 'BRONZE' },
	{ name: 'Silver', value: 'SILVER' },
	{ name: 'Gold', value: 'GOLD' },
	{ name: 'Platinum', value: 'PLATINUM' },
	{ name: 'Emerald', value: 'EMERALD' },
	{ name: 'Diamond', value: 'DIAMOND' },
	{ name: 'Master', value: 'MASTER' },
	{ name: 'Grandmaster', value: 'GRANDMASTER' },
	{ name: 'Challenger', value: 'CHALLENGER' },
	{ name: 'Sin rango (no se muestra)', value: UNRANKED },
	{ name: 'Borrar lo cargado', value: CLEAR }
] as const;

@ApplyOptions<Command.Options>({
	description: 'Define a mano el rango final de un miembro en una season pasada',
	preconditions: ['OwnerOnly']
})
export class ForcePastSeasonCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{ name: 'usuario', description: 'Miembro con una cuenta vinculada', type: ApplicationCommandOptionType.User, required: true },
				{ name: 'season', description: 'Número de la season (2026 = 16, 2025 = 15...)', type: ApplicationCommandOptionType.Integer, required: true, minValue: 1, maxValue: 99 },
				{ name: 'rango', description: 'Rango final de esa season', type: ApplicationCommandOptionType.String, required: true, choices: [...TIER_CHOICES] },
				{
					name: 'division',
					description: 'División (no hace falta desde Master)',
					type: ApplicationCommandOptionType.String,
					required: false,
					choices: [
						{ name: 'IV', value: 'IV' },
						{ name: 'III', value: 'III' },
						{ name: 'II', value: 'II' },
						{ name: 'I', value: 'I' }
					]
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const user = interaction.options.getUser('usuario', true);
			const season = interaction.options.getInteger('season', true);
			const tier = interaction.options.getString('rango', true);
			const division = interaction.options.getString('division');
			const { prisma } = this.container;

			const account = await prisma.riotAccount.findUnique({ where: { discordId: user.id } });
			if (!account) return interaction.editReply(noticeMessage('info', 'Ese miembro no tiene ninguna cuenta vinculada.'));

			const current = await getCurrentSeason();
			if (season >= current) {
				return interaction.editReply(noticeMessage('error', `Solo se pueden cargar seasons ya cerradas: la actual es la S${current}, así que el máximo es la S${current - 1}.`));
			}

			const key = { puuid: account.puuid, season, queue: QUEUES.SOLO };

			if (tier === CLEAR) {
				const removed = await prisma.seasonFinal.deleteMany({ where: key });
				await this.applyRoles(account.puuid, season, current);
				return interaction.editReply(noticeMessage('success', removed.count > 0 ? `Borré la S${season} de ${user}.` : `${user} no tenía nada cargado en la S${season}.`, 'Season borrada'));
			}

			if (tier !== UNRANKED && !isApexTier(tier) && !division) {
				return interaction.editReply(noticeMessage('error', 'Falta la división (IV, III, II o I). Solo Master, Grandmaster y Challenger no la llevan.'));
			}

			const stored = tier === UNRANKED ? '' : isApexTier(tier) ? 'I' : (division ?? '');
			const data = { tier, division: stored, lp: 0, source: 'manual', finalizedAt: new Date() };
			await prisma.seasonFinal.upsert({ where: { puuid_season_queue: key }, create: { ...key, ...data }, update: data });
			await this.applyRoles(account.puuid, season, current);

			const label = tier === UNRANKED ? 'sin rango (no se muestra en el perfil)' : `**${fullRankLabel({ tier, division: stored })}**`;
			return interaction.editReply(noticeMessage('success', `La S${season} de ${user} quedó en ${label}. Cargado a mano: el cierre automático no lo pisa.`, 'Season cargada'));
		} catch (error) {
			this.container.logger.error(error);

			// P2021 / P2022: faltan las tablas nuevas, o sea que falta aplicar la migración.
			const code = (error as { code?: string }).code;
			if (code === 'P2021' || code === 'P2022') {
				return interaction.editReply(noticeMessage('error', 'Falta aplicar una migración en la base de datos. Corré `npx prisma migrate deploy` y reiniciá el bot.'));
			}

			return interaction.editReply(noticeMessage('error', 'No pude guardar la season. Mirá los logs.'));
		}
	}

	/** El rol "Former" sale de la season anterior a la actual: si se tocó esa, se actualiza ya en vez de esperar a la próxima revisión. */
	private async applyRoles(puuid: string, season: number, current: number): Promise<void> {
		if (season !== current - 1) return;
		await refreshPlayerAutomation(puuid, { priority: 'normal' }).catch((error: unknown) => this.container.logger.warn('No pude actualizar los roles Former.', error));
	}
}

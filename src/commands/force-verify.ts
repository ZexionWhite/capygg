import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits, type GuildMember } from 'discord.js';
import { REGIONS } from '../lib/constants.js';
import { RiotApiError, riotClient } from '../lib/riot/client.js';
import { riotErrorMessage } from '../lib/riot/messages.js';
import { InvalidRiotIdError, parseRiotId } from '../lib/riot/riot-id.js';
import { isRegion } from '../lib/types/index.js';
import type { Region } from '../lib/types/index.js';
import { noticeMessage } from '../lib/ui.js';
import { applyAccountToGuild } from '../lib/player/guild-sync.js';

const regionChoices = Object.keys(REGIONS).map((region) => ({ name: region, value: region }));

@ApplyOptions<Command.Options>({
	description: 'Vincula la cuenta de LoL de un miembro sin verificación',
	// Solo el dueño del bot (ver src/preconditions/OwnerOnly.ts): no corresponde que el admin de cualquier servidor lo use.
	preconditions: ['OwnerOnly']
})
export class ForceVerifyCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'usuario',
					description: 'Miembro al que se vinculará la cuenta',
					type: ApplicationCommandOptionType.User,
					required: true
				},
				{
					name: 'riot_id',
					description: 'Riot ID con formato Nombre#TAG',
					type: ApplicationCommandOptionType.String,
					required: true
				},
				{
					name: 'region',
					description: 'Región de la cuenta',
					type: ApplicationCommandOptionType.String,
					required: true,
					choices: regionChoices
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));
			const user = interaction.options.getUser('usuario', true);
			let member: GuildMember;
			try {
				member = await interaction.guild.members.fetch(user.id);
			} catch (error) {
				this.container.logger.error(error);
				return interaction.editReply(noticeMessage('error', 'No encontré a ese miembro en el servidor.'));
			}
			if (!member) return interaction.editReply(noticeMessage('error', 'Esa persona no está en este servidor.'));

			const { gameName, tagLine } = parseRiotId(interaction.options.getString('riot_id', true));
			const regionValue = interaction.options.getString('region', true).toUpperCase();
			if (!isRegion(regionValue))
				return interaction.editReply(noticeMessage('error', `Esa región no es válida. Elegí una de estas: ${Object.keys(REGIONS).join(', ')}.`));
			const region: Region = regionValue;

			const account = await riotClient.getAccountByRiotId(gameName, tagLine, region, 'critical');
			const summoner = await riotClient.getSummonerByPuuid(account.puuid, region, 'critical');
			const linkedAccount = await this.container.prisma.orm.public.RiotAccount.where({ puuid: account.puuid }).first();
			if (linkedAccount && linkedAccount.discordId !== user.id) {
				return interaction.editReply(
					noticeMessage('error', 'Esa cuenta de Riot ya está vinculada a otra persona. Si corresponde, desvinculala primero con `/force-unlink`.', 'Cuenta en uso')
				);
			}

			await this.container.prisma.transaction(async (transaction) => {
				await transaction.orm.public.VerificationChallenge.where({ discordId: user.id }).deleteAll();
				await transaction.orm.public.RiotAccount.where({ discordId: user.id }).deleteAll();
				await transaction.orm.public.RiotAccount.create({
					puuid: account.puuid,
					discordId: user.id,
					gameName: account.gameName,
					tagLine: account.tagLine,
					region,
					profileIconId: summoner.profileIconId,
					summonerLevel: summoner.summonerLevel
				});
			});

			// Región (y se saca la de la cuenta anterior), elo, posición, OTP y colas: todo en un solo paso.
			const linked = await this.container.prisma.orm.public.RiotAccount.where({ puuid: account.puuid }).firstOrThrow();
			let sync: Awaited<ReturnType<typeof applyAccountToGuild>> | null = null;
			try {
				sync = await applyAccountToGuild(interaction.guild, member, linked);
			} catch (error) {
				this.container.logger.error(error);
			}

			const lines = [`Listo, vinculé **${account.gameName}#${account.tagLine}** a ${user}.`];
			if (!sync?.regionRole) lines.push('-# No pude darle el rol de región. Corré `/setup` y revisá mis permisos.');
			if (sync?.eloFailed) lines.push('-# No pude consultar su elo en Riot; el rol de elo se va a actualizar solo en unos minutos.');
			return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Cuenta vinculada'));
		} catch (error) {
			this.container.logger.error(error);
			if (error instanceof InvalidRiotIdError) {
				return interaction.editReply(
					noticeMessage('error', 'El Riot ID tiene que verse así: `Nombre#TAG`. El nombre admite hasta 16 caracteres y el tag hasta 5.')
				);
			}
			if (error instanceof RiotApiError) return interaction.editReply(noticeMessage('error', riotErrorMessage(error)));
			return interaction.editReply(noticeMessage('error', 'No pude vincular la cuenta. Probá de nuevo; si sigue fallando, mirá los logs.'));
		}
	}
}

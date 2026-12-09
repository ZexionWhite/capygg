import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import {
	ApplicationCommandOptionType,
	AutocompleteInteraction,
	MessageFlags,
	PermissionFlagsBits
} from 'discord.js';
import { getChampionAutocompleteChoices, getChampionById } from '../lib/riot/champion-catalog.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Asigna manualmente el rol OTP a un miembro',
	// Solo el dueño del bot (ver src/preconditions/OwnerOnly.ts): no corresponde que el admin de cualquier servidor lo use.
	preconditions: ['OwnerOnly']
})
export class ForceOtpCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'usuario',
					description: 'Miembro que ya es OTP',
					type: ApplicationCommandOptionType.User,
					required: true
				},
				{
					name: 'champion_id',
					description: 'Buscá el campeón OTP por nombre',
					type: ApplicationCommandOptionType.String,
					required: true,
					autocomplete: true
				},
				{
					name: 'motivo',
					description: 'Motivo de la verificación manual',
					type: ApplicationCommandOptionType.String,
					required: false,
					maxLength: 300
				}
			]
		});
	}

	public override async autocompleteRun(interaction: AutocompleteInteraction) {
		try {
			const focusedValue = interaction.options.getFocused();

			const choices = await getChampionAutocompleteChoices(
				String(focusedValue)
			);

			return interaction.respond(choices);
		} catch (error) {
			this.container.logger.error('Failed to autocomplete OTP champions.', error);
			return interaction.respond([]);
		}
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		if (!interaction.guildId || !interaction.guild) {
			return interaction.editReply(
				noticeMessage('error', 'Este comando se usa dentro de un servidor.')
			);
		}

		const user = interaction.options.getUser('usuario', true);
		const rawChampionId = interaction.options.getString('champion_id', true);
		const championId = Number(rawChampionId);
		const reason = interaction.options.getString('motivo');

		if (!Number.isSafeInteger(championId) || championId <= 0) {
			return interaction.editReply(
				noticeMessage('error', 'Elegí un campeón de la lista que aparece al escribir.')
			);
		}

		let champion;

		try {
			champion = await getChampionById(championId);
		} catch (error) {
			this.container.logger.error('Failed to validate OTP champion.', error);

			return interaction.editReply(
				noticeMessage('error', 'No pude consultar la lista de campeones de Riot. Probá de nuevo en un rato.')
			);
		}

		if (!champion) {
			return interaction.editReply(
				noticeMessage('error', 'No encontré ese campeón. Elegilo de la lista que aparece al escribir.')
			);
		}

		const account = await this.container.prisma.riotAccount.findUnique({
			where: { discordId: user.id }
		});

		if (!account) {
			return interaction.editReply(
				noticeMessage('error', 'Ese miembro todavía no tiene una cuenta de Riot vinculada.')
			);
		}

		const storedRole = await this.container.prisma.guildRole.findUnique({
			where: {
				guildId_key: {
					guildId: interaction.guildId,
					key: 'OTP'
				}
			}
		});

		if (!storedRole) {
			return interaction.editReply(
				noticeMessage('error', 'Todavía no existe el rol OTP. Corré `/setup` primero.')
			);
		}

		const role = await interaction.guild.roles.fetch(storedRole.roleId).catch(() => null);

		if (!role) {
			return interaction.editReply(
				noticeMessage('error', 'El rol OTP ya no existe en el servidor. Volvé a correr `/setup`.')
			);
		}

		const member = await interaction.guild.members.fetch(user.id).catch(() => null);

		if (!member) {
			return interaction.editReply(
				noticeMessage('error', 'No encontré a ese miembro en el servidor.')
			);
		}

		await this.container.prisma.otpOverride.create({
			data: {
				guildId: interaction.guildId,
				discordId: user.id,
				puuid: account.puuid,
				championId,
				actorDiscordId: interaction.user.id,
				reason
			}
		});

		await this.container.prisma.distinctionAward.create({
			data: {
				guildId: interaction.guildId,
				discordId: user.id,
				key: 'OTP',
				source: 'manual'
			}
		});

		await this.container.prisma.auditLog.create({
			data: {
				guildId: interaction.guildId,
				actorDiscordId: interaction.user.id,
				action: 'FORCE_VERIFY_OTP',
				details: JSON.stringify({
					targetDiscordId: user.id,
					puuid: account.puuid,
					championId,
					reason
				})
			}
		});

		await member.roles.add(role, `OTP verificado manualmente por ${interaction.user.id}`);

		return interaction.editReply(
			noticeMessage(
				'success',
				`${user} ahora es **OTP de ${champion.name}**.\n-# Asignado manualmente por ${interaction.user} · ID de campeón ${championId}`,
				'OTP asignado'
			)
		);
	}
}

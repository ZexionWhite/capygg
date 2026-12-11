import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { MessageFlags, ModalSubmitInteraction } from 'discord.js';
import { FORM_FIELD_IDS, INTERACTION_IDS, PROFILE_ICON_CANDIDATES, VERIFICATION } from '../lib/constants.js';
import { buildChallengeMessage } from '../lib/embeds/verification.js';
import { RiotApiError, riotClient } from '../lib/riot/client.js';
import { setNotificationPreference } from '../lib/notifications.js';
import { riotErrorMessage } from '../lib/riot/messages.js';
import { InvalidRiotIdError, parseRiotId } from '../lib/riot/riot-id.js';
import { isRegion } from '../lib/types/index.js';
import type { Region } from '../lib/types/index.js';
import { noticeMessage, v2 } from '../lib/ui.js';

@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.ModalSubmit
})
export class VerifyAccountSubmitHandler extends InteractionHandler {
	public override parse(interaction: ModalSubmitInteraction) {
		return interaction.customId === INTERACTION_IDS.verifyAccountModal ? this.some() : this.none();
	}

	public override async run(interaction: ModalSubmitInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guildId) return interaction.editReply(noticeMessage('error', 'La verificación se hace desde un servidor, no por mensaje directo.'));
			const { gameName, tagLine } = parseRiotId(interaction.fields.getTextInputValue(FORM_FIELD_IDS.riotId));
			const regionValue = (interaction.fields.getStringSelectValues(FORM_FIELD_IDS.region)[0] ?? '').toUpperCase();
			if (!isRegion(regionValue)) {
				return interaction.editReply(noticeMessage('error', 'Elegí tu región de la lista y probá de nuevo.'));
			}
			const region: Region = regionValue;
			const account = await riotClient.getAccountByRiotId(gameName, tagLine, region, 'critical');
			const summoner = await riotClient.getSummonerByPuuid(account.puuid, region, 'critical');

			const linkedAccount = await this.container.prisma.riotAccount.findUnique({ where: { puuid: account.puuid } });
			if (linkedAccount && linkedAccount.discordId !== interaction.user.id) {
				return interaction.editReply(
					noticeMessage(
						'error',
						'Esa cuenta de Riot ya está vinculada a otra persona de Discord. Si es tuya, pedile a un administrador que la desvincule.',
						'Cuenta en uso'
					)
				);
			}

			const requiredIconId = this.chooseIcon(summoner.profileIconId);
			const expiresAt = new Date(Date.now() + VERIFICATION.challengeTtlMs);
			await this.container.prisma.verificationChallenge.deleteMany({ where: { discordId: interaction.user.id } });
			const challenge = await this.container.prisma.verificationChallenge.create({
				data: {
					discordId: interaction.user.id,
					guildId: interaction.guildId,
					puuid: account.puuid,
					gameName: account.gameName,
					tagLine: account.tagLine,
					region,
					requiredIconId,
					expiresAt
				}
			});

			// Las colas ahora se eligen en el mismo formulario. Si no marcó ninguna, se respeta lo que ya tenía guardado.
			const selected = new Set(this.readQueues(interaction));
			if (selected.size > 0) {
				const preference = {
					playsSolo: selected.has('SOLO'),
					playsFlex: selected.has('FLEX'),
					playsNormals: selected.has('NORMALS'),
					playsAram: selected.has('ARAM')
				};
				await this.container.prisma.playerGuildPreference.upsert({
					where: { guildId_discordId: { guildId: interaction.guildId, discordId: interaction.user.id } },
					create: { guildId: interaction.guildId, discordId: interaction.user.id, ...preference },
					update: preference
				});
			}

			// Los avisos vienen activados. Si destildó la casilla se apagan los dos (se pueden volver a prender en /preferences).
			if (!this.readNotifications(interaction)) await setNotificationPreference(interaction.user.id, { lfgPings: false, duoDms: false });

			return interaction.editReply(v2(buildChallengeMessage(challenge.id, account.gameName, account.tagLine, requiredIconId, expiresAt)));
		} catch (error) {
			this.container.logger.error(error);
			if (error instanceof InvalidRiotIdError) {
				return interaction.editReply(
					noticeMessage('error', 'El Riot ID tiene que verse así: `Nombre#TAG`, por ejemplo `Capybara#LAS`. El nombre admite hasta 16 caracteres y el tag hasta 5.')
				);
			}
			if (error instanceof RiotApiError) return interaction.editReply(noticeMessage('error', riotErrorMessage(error)));
			return interaction.editReply(noticeMessage('error', 'No pude iniciar tu verificación. Probá de nuevo en unos minutos.'));
		}
	}

	/** Lee la casilla de avisos. Si Discord no manda el campo, se toma como activada. */
	private readNotifications(interaction: ModalSubmitInteraction): boolean {
		try {
			return interaction.fields.getCheckbox(FORM_FIELD_IDS.notifications);
		} catch {
			return true;
		}
	}

	/** Lee las colas elegidas. Si Discord no manda el campo (nada seleccionado), se toma como lista vacía. */
	private readQueues(interaction: ModalSubmitInteraction): readonly string[] {
		try {
			return interaction.fields.getStringSelectValues(FORM_FIELD_IDS.queues);
		} catch {
			return [];
		}
	}

	private chooseIcon(currentIconId: number): number {
		const available = PROFILE_ICON_CANDIDATES.filter((iconId) => iconId !== currentIconId);
		return available[Math.floor(Math.random() * available.length)] ?? PROFILE_ICON_CANDIDATES[0];
	}
}

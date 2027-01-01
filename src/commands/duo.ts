import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';
import { renderPlayerCard } from '../lib/cards/player-card.js';
import { resolveLfgChannel } from '../lib/lfg/channel.js';
import { DUO_DM_COOLDOWN_MS, DUO_QUEUES, DUO_TTL_MS, LANE_LABELS, LFG_QUEUES, laneLabel, type DuoQueue, type SeekRole } from '../lib/lfg/constants.js';
import { isDuoBanned } from '../lib/lfg/duo-rules.js';
import { findDuoRecipients, sendDuoDms } from '../lib/lfg/duo.js';
import { createPost } from '../lib/lfg/service.js';
import { loadProfileData } from '../lib/profile/data.js';
import { cleanDisplayName, LANE_ORDER, type LaneKey } from '../lib/profile/stats.js';
import { RiotApiError } from '../lib/riot/client.js';
import { riotErrorMessage } from '../lib/riot/messages.js';
import { isRegion } from '../lib/types/index.js';
import { noticeMessage, unixTime } from '../lib/ui.js';

const LANE_CHOICES = LANE_ORDER.map((lane) => ({ name: LANE_LABELS[lane], value: lane }));

@ApplyOptions<Command.Options>({
	description: 'Buscá dúo: lo publico y aviso por mensaje directo a quienes encajan por rango y rol'
})
export class DuoCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			options: [
				{ name: 'rol', description: 'Qué línea jugás vos', type: ApplicationCommandOptionType.String, required: true, choices: LANE_CHOICES },
				{
					name: 'busco',
					description: 'Qué línea buscás en tu dúo (por defecto, cualquiera)',
					type: ApplicationCommandOptionType.String,
					required: false,
					choices: [...LANE_CHOICES, { name: 'Cualquiera', value: 'ANY' }]
				},
				{
					name: 'cola',
					description: 'En qué cola querés jugar (por defecto, Solo/Duo)',
					type: ApplicationCommandOptionType.String,
					required: false,
					choices: DUO_QUEUES.map((key) => ({ name: LFG_QUEUES[key].label, value: key }))
				},
				{ name: 'mensaje', description: 'Un mensaje para quien lo lea', type: ApplicationCommandOptionType.String, required: false, maxLength: 120 }
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { guild } = interaction;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const hostRole = interaction.options.getString('rol', true) as LaneKey;
			const seekRole = (interaction.options.getString('busco') ?? 'ANY') as SeekRole;
			const queue = (interaction.options.getString('cola') ?? 'SOLO') as DuoQueue;

			const account = await this.container.prisma.orm.public.RiotAccount.where({ discordId: interaction.user.id }).first();
			if (!account || !isRegion(account.region)) {
				return interaction.editReply(noticeMessage('warning', 'Para buscar dúo primero tenés que vincular tu cuenta desde el panel de verificación.', 'Verificá tu cuenta'));
			}

			// Un dúo cada tanto: así nadie recibe el mismo pedido varias veces seguidas.
			const recent = await this.container.prisma.orm.public.LfgPost.where({
				guildId: guild.id,
				hostId: interaction.user.id,
				kind: 'DUO'
			})
				.where((post) => post.createdAt.gt(new Date(Date.now() - DUO_DM_COOLDOWN_MS)))
				.orderBy((post) => post.createdAt.desc())
				.first();
			if (recent) {
				const again = new Date(recent.createdAt.getTime() + DUO_DM_COOLDOWN_MS);
				return interaction.editReply(noticeMessage('info', `Ya buscaste dúo hace poco, así que dejá que la gente lo vea. Podés volver a buscar <t:${unixTime(again)}:R>.`, 'Esperá un momento'));
			}

			const target = await resolveLfgChannel(guild, interaction.channel);
			if ('error' in target) return interaction.editReply(noticeMessage('error', target.error));

			// La tarjeta sale del perfil completo (se actualiza contra Riot si hace falta).
			const member = await guild.members.fetch(interaction.user.id).catch(() => null);
			const hostName = cleanDisplayName(member?.displayName ?? interaction.user.globalName ?? interaction.user.username, account.gameName);
			const profile = await loadProfileData(account, { region: account.region, guildId: guild.id, displayName: hostName });
			const shownRank = queue === 'FLEX' ? profile.flex : profile.solo;

			// En Grandmaster y Challenger Riot no deja jugar dúo en Solo/Duo (en Flex sí).
			if (queue === 'SOLO' && shownRank && isDuoBanned(shownRank)) {
				return interaction.editReply(
					noticeMessage('info', 'En Grandmaster y Challenger Riot no permite jugar dúo en Solo/Duo. Si querés buscar con quién jugar, probá con la cola **Flex** o usá `/lfg`.', 'Sin dúo en tu rango')
				);
			}

			const hostRank = shownRank ? { tier: shownRank.tier, division: shownRank.division, lp: shownRank.lp } : undefined;
			const recipients = await findDuoRecipients({ guild, hostId: interaction.user.id, queue, hostRank, seekRole });

			const card = await renderPlayerCard({
				profile,
				discordUsername: interaction.user.username,
				queue,
				ribbon: {
					tone: 'accent',
					chips: [`BUSCA DÚO · ${LFG_QUEUES[queue].short.toUpperCase()}`, `JUEGA: ${laneLabel(hostRole).toUpperCase()}`, `BUSCA: ${laneLabel(seekRole).toUpperCase()}`]
				}
			});

			const { message } = await createPost({
				guild,
				channel: target.channel,
				hostId: interaction.user.id,
				kind: 'DUO',
				queue,
				slots: 2,
				hostRole,
				seekRole,
				note: interaction.options.getString('mensaje'),
				ttlMs: DUO_TTL_MS
			});

			const delivered = await sendDuoDms({ guild, recipientIds: recipients, hostId: interaction.user.id, hostName, queue, hostRole, seekRole, postUrl: message.url, card });

			const seek = seekRole === 'ANY' ? 'cualquier rol' : `rol **${laneLabel(seekRole)}**`;
			const summary =
				delivered.length > 0
					? `Avisé por mensaje directo a **${delivered.length}** ${delivered.length === 1 ? 'jugador' : 'jugadores'} con los que Riot te deja jugar dúo y que encajan con ${seek}.`
					: `Por ahora no encontré a nadie con quien Riot te deje jugar dúo y que encaje con ${seek} y tenga los avisos activados, pero tu búsqueda queda publicada.`;

			return interaction.editReply(noticeMessage('success', `${summary}\n[Ir a tu búsqueda](${message.url})`, 'Dúo publicado'));
		} catch (error) {
			this.container.logger.error(error);
			if (error instanceof RiotApiError) return interaction.editReply(noticeMessage('error', riotErrorMessage(error)));
			return interaction.editReply(noticeMessage('error', 'No pude publicar tu búsqueda de dúo. Probá de nuevo en un momento.'));
		}
	}
}

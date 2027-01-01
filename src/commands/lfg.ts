import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, type User } from 'discord.js';
import { LFG_QUEUE_KEYS, LFG_QUEUES, LFG_TTL_MS, isLfgQueue } from '../lib/lfg/constants.js';
import { resolveLfgChannel } from '../lib/lfg/channel.js';
import { createPost } from '../lib/lfg/service.js';
import { noticeMessage } from '../lib/ui.js';

const MEMBER_OPTIONS = ['miembro1', 'miembro2', 'miembro3', 'miembro4'] as const;

@ApplyOptions<Command.Options>({
	description: 'Publicá que buscás gente para jugar y avisá a los que juegan esa cola'
})
export class LfgCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			options: [
				{
					name: 'tipo',
					description: 'Qué querés jugar',
					type: ApplicationCommandOptionType.String,
					required: true,
					choices: LFG_QUEUE_KEYS.map((key) => ({ name: LFG_QUEUES[key].label, value: key }))
				},
				{
					name: 'jugadores',
					description: 'Cuántos jugadores van a ser en total, contándote (por defecto, los de la cola)',
					type: ApplicationCommandOptionType.Integer,
					required: false,
					minValue: 2,
					maxValue: 10
				},
				{
					name: 'nota',
					description: 'Un mensaje para el grupo (por ejemplo, "tranqui, sin tilt")',
					type: ApplicationCommandOptionType.String,
					required: false,
					maxLength: 120
				},
				...MEMBER_OPTIONS.map((name, index) => ({
					name,
					description: index === 0 ? 'Alguien que ya está en tu grupo' : 'Otra persona que ya está en tu grupo',
					type: ApplicationCommandOptionType.User as const,
					required: false
				}))
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { guild } = interaction;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const queueValue = interaction.options.getString('tipo', true);
			if (!isLfgQueue(queueValue)) return interaction.editReply(noticeMessage('error', 'Ese tipo de partida no existe. Elegí uno de la lista.'));
			const queue = LFG_QUEUES[queueValue];

			const host = await this.container.prisma.orm.public.RiotAccount.where({ discordId: interaction.user.id }).first();
			if (!host) {
				return interaction.editReply(noticeMessage('warning', 'Para buscar partida primero tenés que vincular tu cuenta desde el panel de verificación.', 'Verificá tu cuenta'));
			}

			const slots = interaction.options.getInteger('jugadores') ?? queue.defaultSlots;
			if (slots > queue.maxSlots) {
				return interaction.editReply(noticeMessage('error', `En **${queue.label}** el máximo es de **${queue.maxSlots}** jugadores.`));
			}

			// Integrantes que ya están: tienen que ser miembros verificados del servidor.
			const mentioned = new Map<string, User>();
			for (const name of MEMBER_OPTIONS) {
				const user = interaction.options.getUser(name);
				if (user && !user.bot && user.id !== interaction.user.id) mentioned.set(user.id, user);
			}

			const accounts = await this.container.prisma.orm.public.RiotAccount.where((account) => account.discordId.in([...mentioned.keys()])).all();
			const verified = new Set(accounts.map((account) => account.discordId));
			const unverified = [...mentioned.values()].filter((user) => !verified.has(user.id));
			if (unverified.length > 0) {
				return interaction.editReply(
					noticeMessage('warning', `${unverified.map((user) => `${user}`).join(', ')} todavía no ${unverified.length === 1 ? 'verificó' : 'verificaron'} su cuenta, así que no puedo sumar${unverified.length === 1 ? 'lo' : 'los'} al grupo.`, 'Falta verificar')
				);
			}

			const outsiders: User[] = [];
			for (const user of mentioned.values()) if (!(await guild.members.fetch(user.id).catch(() => null))) outsiders.push(user);
			if (outsiders.length > 0) {
				return interaction.editReply(noticeMessage('error', `${outsiders.map((user) => `${user}`).join(', ')} no está en este servidor.`));
			}

			if (mentioned.size + 1 >= slots) {
				return interaction.editReply(noticeMessage('info', 'Con los que ya mencionaste el grupo está completo: no queda ningún cupo libre para buscar.', 'Grupo completo'));
			}

			const target = await resolveLfgChannel(guild, interaction.channel);
			if ('error' in target) return interaction.editReply(noticeMessage('error', target.error));

			const { message } = await createPost({
				guild,
				channel: target.channel,
				hostId: interaction.user.id,
				kind: 'LFG',
				queue: queueValue,
				slots,
				note: interaction.options.getString('nota'),
				extraMemberIds: [...mentioned.keys()],
				ttlMs: LFG_TTL_MS
			});

			return interaction.editReply(
				noticeMessage('success', `Tu búsqueda de **${queue.label}** ya está en ${target.channel}. [Ir al mensaje](${message.url})\n-# Si publicás otra, esta se cierra sola.`, 'Búsqueda publicada')
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude publicar tu búsqueda. Probá de nuevo en un momento.'));
		}
	}
}

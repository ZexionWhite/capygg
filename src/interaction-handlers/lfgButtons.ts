import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { ButtonInteraction, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { LFG_INTERACTION_IDS, LFG_QUEUES, isLfgQueue } from '../lib/lfg/constants.js';
import { closePost, joinPost, leavePost, loadPost } from '../lib/lfg/service.js';
import { noticeMessage } from '../lib/ui.js';
import { logLfgAction } from '../lib/logging/index.js';

type LfgAction = { action: 'join' | 'leave' | 'close'; postId: number };

/** Botones de las búsquedas publicadas con /lfg y /duo: Unirme, Salir y Cerrar búsqueda. */
@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.Button
})
export class LfgButtonsHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		const prefixes: Array<[string, LfgAction['action']]> = [
			[LFG_INTERACTION_IDS.joinPrefix, 'join'],
			[LFG_INTERACTION_IDS.leavePrefix, 'leave'],
			[LFG_INTERACTION_IDS.closePrefix, 'close']
		];

		for (const [prefix, action] of prefixes) {
			if (!interaction.customId.startsWith(prefix)) continue;
			const postId = Number(interaction.customId.slice(prefix.length));
			return Number.isSafeInteger(postId) && postId > 0 ? this.some<LfgAction>({ action, postId }) : this.none();
		}

		return this.none();
	}

	public override async run(interaction: ButtonInteraction, { action, postId }: LfgAction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { guild } = interaction;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Esto solo funciona dentro de un servidor.'));

			if (action === 'join') return await this.join(interaction, postId);
			if (action === 'leave') return await this.leave(interaction, postId);
			return await this.close(interaction, postId);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude completar eso. Probá de nuevo en un momento.'));
		}
	}

	private async join(interaction: ButtonInteraction, postId: number) {
		const guild = interaction.guild!;
		const { result, post } = await joinPost(guild, postId, interaction.user.id);

		if (result === 'joined' && post) {
			logLfgAction({
				userId: interaction.user.id,
				guildId: guild.id,
				action: 'JOIN',
				postId,
				postKind: post.kind as 'LFG' | 'DUO',
				queue: post.queue
			});
		}

		switch (result) {
			case 'joined': {
				// Al completarse el grupo se avisa a todos con un mensaje nuevo, porque editar el anterior no genera ping.
				if (post?.status === 'FULL' && interaction.channel && 'send' in interaction.channel) {
					const ids = post.members.map((member) => member.discordId);
					const label = post.kind === 'DUO' ? '¡Dúo armado!' : '¡Grupo completo!';
					await interaction.channel
						.send({ content: `${label} ${ids.map((id) => `<@${id}>`).join(' ')} ya pueden coordinar y entrar a jugar.`, allowedMentions: { users: ids } })
						.catch((error) => this.container.logger.warn('No pude avisar que el grupo se completó.', error));
				}
				return interaction.editReply(noticeMessage('success', 'Listo, ya sos parte del grupo. ¡Que les vaya bien!', 'Te sumaste'));
			}
			case 'already':
				return interaction.editReply(noticeMessage('info', 'Ya estás en este grupo.'));
			case 'full':
				return interaction.editReply(noticeMessage('warning', 'El grupo ya está completo. La próxima va a ser tuya.', 'Sin cupos'));
			case 'closed':
				return interaction.editReply(noticeMessage('info', 'Esta búsqueda ya se cerró.'));
			case 'unverified':
				return interaction.editReply(noticeMessage('warning', 'Para sumarte primero tenés que vincular tu cuenta desde el panel de verificación.', 'Verificá tu cuenta'));
			case 'missing':
				return interaction.editReply(noticeMessage('error', 'No encontré esa búsqueda.'));
		}
	}

	private async leave(interaction: ButtonInteraction, postId: number) {
		const guild = interaction.guild!;
		const post = await loadPost(postId);
		const result = await leavePost(guild, postId, interaction.user.id);

		if (result === 'left' && post) {
			logLfgAction({
				userId: interaction.user.id,
				guildId: guild.id,
				action: 'LEAVE',
				postId,
				postKind: post.kind as 'LFG' | 'DUO',
				queue: post.queue
			});
		}

		switch (result) {
			case 'left':
				return interaction.editReply(noticeMessage('success', 'Listo, saliste del grupo y liberaste tu lugar.', 'Saliste'));
			case 'not-member':
				return interaction.editReply(noticeMessage('info', 'No estás en este grupo.'));
			case 'host':
				return interaction.editReply(noticeMessage('info', 'Sos quien armó el grupo: si ya no querés jugar, usá **Cerrar búsqueda**.'));
			case 'closed':
				return interaction.editReply(noticeMessage('info', 'Esta búsqueda ya se cerró.'));
			case 'missing':
				return interaction.editReply(noticeMessage('error', 'No encontré esa búsqueda.'));
		}
	}

	private async close(interaction: ButtonInteraction, postId: number) {
		const guild = interaction.guild!;
		const post = await loadPost(postId);
		if (!post) return interaction.editReply(noticeMessage('error', 'No encontré esa búsqueda.'));
		if (post.status === 'CLOSED' || post.status === 'EXPIRED') return interaction.editReply(noticeMessage('info', 'Esta búsqueda ya estaba cerrada.'));

		const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) ?? false;
		if (interaction.user.id !== post.hostId && !canManage) {
			return interaction.editReply(noticeMessage('warning', 'Solo quien armó la búsqueda puede cerrarla.'));
		}

		await closePost(guild, postId, 'CLOSED');

		logLfgAction({
			userId: interaction.user.id,
			guildId: guild.id,
			action: 'CLOSE',
			postId,
			postKind: post.kind as 'LFG' | 'DUO',
			queue: post.queue
		});

		const queue = isLfgQueue(post.queue) ? LFG_QUEUES[post.queue].label : 'partida';
		return interaction.editReply(noticeMessage('success', `Cerré la búsqueda de **${queue}**.`, 'Búsqueda cerrada'));
	}
}

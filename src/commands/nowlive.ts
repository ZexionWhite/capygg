import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ApplicationCommandOptionType,
	AttachmentBuilder,
	ButtonBuilder,
	ButtonStyle,
	ComponentType,
	DiscordAPIError,
	RESTJSONErrorCodes
} from 'discord.js';
import { loadNowLive } from '../lib/nowlive/data.js';
import { renderNowLiveImage } from '../lib/nowlive/render.js';
import { ephemeralNoticeMessage, noticeMessage } from '../lib/ui.js';
import { CustomEmoji } from '../lib/custom-emojis.js';

/** Tiempo que el botón "Actualizar" sigue activo. */
const REFRESH_TIME_MS = 3 * 60 * 1_000;
const REFRESH_BUTTON_ID = 'nowlive:refresh';

type Outcome = { kind: 'empty'; text: string; notice: 'info' | 'warning' } | { kind: 'image'; file: AttachmentBuilder };

@ApplyOptions<Command.Options>({
	description: 'Mirá quién del servidor está jugando ahora mismo'
})
export class NowLiveCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			options: [
				{
					name: 'usuario',
					description: 'Mirá la partida completa de un miembro en particular',
					type: ApplicationCommandOptionType.User,
					required: false
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply();

		try {
			const guild = interaction.guild;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const target = interaction.options.getUser('usuario');
			if (target && !(await guild.members.fetch(target.id).catch(() => null))) {
				return interaction.editReply(noticeMessage('error', 'Esa persona no está en este servidor.'));
			}

			const build = async (): Promise<Outcome> => {
				const result = await loadNowLive(guild, target?.id);

				if (result.totalAccounts === 0) {
					return {
						kind: 'empty',
						notice: 'info',
						text: target
							? `${target} todavía no vinculó su cuenta de League of Legends.`
							: 'Todavía no hay cuentas vinculadas en este servidor. Cuando alguien verifique la suya, va a aparecer acá.'
					};
				}

				if (!result.data) {
					if (result.unchecked > 0) {
						return { kind: 'empty', notice: 'warning', text: 'Ahora no puedo consultar las partidas en Riot. Probá de nuevo en un momento.' };
					}
					return { kind: 'empty', notice: 'info', text: target ? `${target} no está en partida ahora mismo.` : 'Nadie está en partida ahora mismo.' };
				}

				const image = await renderNowLiveImage(result.data);
				// El nombre cambia en cada actualización para que Discord no reutilice la imagen anterior.
				const file = new AttachmentBuilder(image, { name: `nowlive-${Date.now()}.png`, description: `Partidas en vivo de ${guild.name}` });
				return { kind: 'image', file };
			};

			const first = await build();
			if (first.kind === 'empty') return interaction.editReply(noticeMessage(first.notice, first.text));

			const message = await interaction.editReply({
				content: '',
				files: [first.file],
				components: [this.controls(false)],
				allowedMentions: { parse: [] }
			});

			this.watchRefresh(interaction, message, build);
			return message;
		} catch (error) {
			// Alguien borró la respuesta mientras se armaba: no queda ningún mensaje para editar.
			if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMessage) {
				this.container.logger.warn(`nowlive: la respuesta a ${interaction.user.id} se borró antes de poder editarla.`);
				return;
			}
			this.container.logger.error(error);
			return interaction
				.editReply(noticeMessage('error', 'No pude armar la lista de partidas. Probá de nuevo en un rato.'))
				.catch((replyError: unknown) => this.container.logger.warn('nowlive: no pude avisar el error.', replyError));
		}
	}

	private watchRefresh(
		interaction: Command.ChatInputCommandInteraction,
		message: Awaited<ReturnType<Command.ChatInputCommandInteraction['editReply']>>,
		build: () => Promise<Outcome>
	) {
		const collector = message.createMessageComponentCollector({ componentType: ComponentType.Button, time: REFRESH_TIME_MS });
		let busy = false;

		collector.on('collect', async (button) => {
			try {
				if (button.user.id !== interaction.user.id) {
					await button.reply(ephemeralNoticeMessage('info', 'Este botón es de quien pidió la lista. Corré `/nowlive` para ver la tuya.'));
					return;
				}

				// Si el clic llegó tarde o Discord ya lo descartó (10062), no hay nada que actualizar.
				const acknowledged = await button.deferUpdate().then(
					() => true,
					(error: unknown) => {
						this.container.logger.warn('No pude confirmar el clic de un botón.', error);
						return false;
					}
				);
				if (!acknowledged) return;
				if (busy) return;
				busy = true;

				try {
					const next = await build();
					if (next.kind === 'empty') {
						await button.editReply({ content: next.text, files: [], attachments: [], components: [], allowedMentions: { parse: [] } });
						collector.stop('empty');
						return;
					}
					await button.editReply({ content: '', files: [next.file], attachments: [], components: [this.controls(false)], allowedMentions: { parse: [] } });
				} finally {
					busy = false;
				}
			} catch (error) {
				this.container.logger.error(error);
			}
		});

		collector.on('end', (_collected, reason) => {
			// Solo se desactiva el botón: la imagen queda como está.
			if (reason === 'empty') return;
			void interaction.editReply({ components: [this.controls(true)] }).catch(() => null);
		});
	}

	private controls(disabled: boolean): ActionRowBuilder<ButtonBuilder> {
		return new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder().setCustomId(REFRESH_BUTTON_ID).setEmoji(CustomEmoji.refresh).setStyle(ButtonStyle.Secondary).setDisabled(disabled)
		);
	}
}

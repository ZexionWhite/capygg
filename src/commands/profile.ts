import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, AttachmentBuilder } from 'discord.js';
import { createLogger } from '../lib/logger.js';
import { loadProfileData } from '../lib/profile/data.js';
import { renderProfileImage } from '../lib/profile/render.js';
import { isRegion } from '../lib/types/index.js';
import { noticeMessage } from '../lib/ui.js';

const log = createLogger('profile');

@ApplyOptions<Command.Options>({ description: 'Mirá tu perfil de League of Legends o el de otro miembro' })
export class ProfileCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			options: [{ name: 'usuario', description: 'Miembro cuyo perfil querés consultar', type: ApplicationCommandOptionType.User, required: false }]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply();

		try {
			const target = interaction.options.getUser('usuario') ?? interaction.user;
			const account = await this.container.prisma.orm.public.RiotAccount.where({ discordId: target.id }).first();
			if (!account) {
				return interaction.editReply(
					noticeMessage(
						'info',
						target.id === interaction.user.id
							? 'Todavía no vinculaste tu cuenta. Hacelo desde el panel de verificación y después volvé a probar.'
							: `${target} todavía no vinculó su cuenta de League of Legends.`
					)
				);
			}
			if (!isRegion(account.region)) return interaction.editReply(noticeMessage('error', 'La región de esa cuenta no es válida. Desvinculala con `/unlink` y volvé a verificarla.'));

			const startedAt = Date.now();
			const data = await loadProfileData(account, { region: account.region, guildId: interaction.guildId, displayName: target.globalName ?? target.username });
			const loadedAt = Date.now();
			const image = await renderProfileImage(data);
			log.debug(`Perfil de ${account.gameName}#${account.tagLine}: datos ${loadedAt - startedAt}ms, imagen ${Date.now() - loadedAt}ms (${Math.round(image.length / 1024)} KB).`);

			return interaction.editReply({ files: [new AttachmentBuilder(image, { name: 'profile.png' })], allowedMentions: { parse: [] } });
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(
				noticeMessage('error', 'No pude armar el perfil. Si vinculaste tu cuenta hace poco, puede que todavía estén sincronizándose tus datos: probá de nuevo en unos minutos.')
			);
		}
	}
}
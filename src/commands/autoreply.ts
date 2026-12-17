import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { INSULT_TIMEOUT } from '../lib/autoreply/timeouts.js';
import { aiConfigured } from '../lib/ai/config.js';
import { searchConfigured } from '../lib/ai/search.js';
import { setAiEnabled, setAutoReplyEnabled, setAutoReplyTimeoutsEnabled } from '../lib/autoreply/state.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Configura mis respuestas automáticas',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class AutoReplyCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'estado',
					description: 'Activar o desactivar las respuestas automáticas',
					type: ApplicationCommandOptionType.String,
					required: false,
					choices: [
						{ name: 'Activar', value: 'enable' },
						{ name: 'Desactivar', value: 'disable' }
					]
				},
				{
					name: 'ia',
					description: 'Que conteste una IA con personalidad cuando me mencionan (las reglas quedan de respaldo)',
					type: ApplicationCommandOptionType.String,
					required: false,
					choices: [
						{ name: 'Activar', value: 'enable' },
						{ name: 'Desactivar', value: 'disable' }
					]
				},
				{
					name: 'timeouts',
					description: 'Que a veces aísle un rato (timeout) a quien me insulte de verdad en lugar de contestarle',
					type: ApplicationCommandOptionType.String,
					required: false,
					choices: [
						{ name: 'Activar', value: 'enable' },
						{ name: 'Desactivar', value: 'disable' }
					]
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const guild = interaction.guild;
		if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

		const estado = interaction.options.getString('estado');
		const timeouts = interaction.options.getString('timeouts');
		const ia = interaction.options.getString('ia');

		if (!estado && !timeouts && !ia) {
			return interaction.editReply(noticeMessage('info', 'Elegí qué cambiar: `estado` (respuestas automáticas), `ia` (respuestas con IA) o `timeouts` (aislar a quien me insulte).'));
		}

		try {
			if (estado) await setAutoReplyEnabled(guild.id, estado === 'enable');
			if (timeouts) await setAutoReplyTimeoutsEnabled(guild.id, timeouts === 'enable');
			if (ia) await setAiEnabled(guild.id, ia === 'enable');
		} catch (error) {
			this.container.logger.error(error);

			// P2022: la base no tiene la columna nueva, o sea que falta aplicar la migración.
			if ((error as { code?: string }).code === 'P2022') {
				return interaction.editReply(
					noticeMessage(
						'error',
						'Falta aplicar una migración en la base de datos. Quien administre el bot tiene que correr `npx prisma migrate deploy` y reiniciarlo.'
					)
				);
			}

			return interaction.editReply(noticeMessage('error', 'No pude guardar el cambio. Probá de nuevo en un rato.'));
		}

		const lines: string[] = [];

		if (estado === 'enable') lines.push('De vez en cuando me voy a meter en la charla con bromas, memes y algún que otro comentario sassy. Para apagarlas: `/autoreply estado:Desactivar`.');
		if (estado === 'disable') lines.push('Me quedo calladito.');

		if (timeouts === 'enable') {
			lines.push(
				`Si alguien me insulta de verdad (mencionándome o respondiéndome), a veces en lugar de contestarle lo aíslo entre ${INSULT_TIMEOUT.minMinutes} y ${INSULT_TIMEOUT.maxMinutes} minutos con algún comentario sassy. Para apagarlo: \`/autoreply timeouts:Desactivar\`.`
			);

			// Sin este permiso el timeout falla siempre y lo único que pasa es que contesto como de costumbre.
			if (!guild.members.me?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
				lines.push('⚠️ Todavía no tengo el permiso **Aislar temporalmente a miembros** (Timeout Members). Dámelo en el rol del bot, y que ese rol esté por encima de los miembros comunes.');
			}

			lines.push('-# No puedo aislar a admins ni al dueño del servidor, ni a quien tenga un rol por encima del mío. Solo funciona con las respuestas automáticas activadas.');
		}

		if (timeouts === 'disable') lines.push('Dejo de aislar gente: ahora solo contesto.');

		if (ia === 'enable') {
			lines.push('Cuando me mencionen o me respondan voy a contestar con IA, con mi personalidad de siempre. Si algo falla, contesto con las frases de siempre. Para apagarlo: `/autoreply ia:Desactivar`.');
			if (!aiConfigured()) lines.push('⚠️ Todavía no hay clave del modelo (`NVIDIA_API_KEY` en el `.env`): hasta que esté, contesto solo con las frases de siempre.');
			else if (!searchConfigured()) lines.push('-# Sin `TAVILY_API_KEY` no puedo buscar en internet; el resto funciona igual.');
			lines.push('-# Solo contesta con IA si las respuestas automáticas están activadas. Ver notas, privacidad y estado con `/ia`.');
		}
		if (ia === 'disable') lines.push('La IA queda apagada: contesto solo con las frases de siempre.');

		const title = estado ? (estado === 'enable' ? 'Respuestas automáticas activadas' : 'Respuestas automáticas desactivadas') : ia ? 'IA configurada' : 'Timeouts configurados';
		return interaction.editReply(noticeMessage('success', lines.join('\n'), title));
	}
}

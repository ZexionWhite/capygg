import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { aiHealth } from '../lib/ai/client.js';
import { AI, aiConfigured } from '../lib/ai/config.js';
import { addNote, deleteNote, getNotes, isOptedOut, setOptOut } from '../lib/ai/memory.js';
import { searchConfigured } from '../lib/ai/search.js';
import { dayKey, monthKey, usageCount } from '../lib/ai/usage.js';
import { isAiEnabled } from '../lib/autoreply/state.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'La IA de CapyGG: lo que sabe del servidor, tu privacidad y su estado'
})
export class IaCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			options: [
				{
					name: 'privacidad',
					description: 'Elegí si la IA puede leer tus mensajes como contexto de la charla',
					type: ApplicationCommandOptionType.Subcommand,
					options: [
						{
							name: 'opcion',
							description: 'Qué querés',
							type: ApplicationCommandOptionType.String,
							required: true,
							choices: [
								{ name: 'Excluirme (no usar mis mensajes)', value: 'out' },
								{ name: 'Volver a incluirme', value: 'in' }
							]
						}
					]
				},
				{
					name: 'nota-agregar',
					description: 'Admins: enseñale algo a la IA sobre el servidor (apodos, chistes internos, reglas de humor)',
					type: ApplicationCommandOptionType.Subcommand,
					options: [{ name: 'texto', description: 'Una frase corta', type: ApplicationCommandOptionType.String, required: true, maxLength: 220 }]
				},
				{ name: 'nota-ver', description: 'Admins: ver lo que la IA sabe de este servidor', type: ApplicationCommandOptionType.Subcommand },
				{
					name: 'nota-borrar',
					description: 'Admins: borrar una nota',
					type: ApplicationCommandOptionType.Subcommand,
					options: [{ name: 'id', description: 'Número de la nota (se ve con /ia nota-ver)', type: ApplicationCommandOptionType.Integer, required: true, minValue: 1 }]
				},
				{ name: 'estado', description: 'Admins: estado de la IA y del uso del plan gratis', type: ApplicationCommandOptionType.Subcommand }
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { guild } = interaction;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const subcommand = interaction.options.getSubcommand();

			if (subcommand === 'privacidad') {
				const out = interaction.options.getString('opcion', true) === 'out';
				await setOptOut(interaction.user.id, out);
				return interaction.editReply(
					noticeMessage(
						'success',
						out
							? 'Listo: la IA ya no usa tus mensajes como contexto. Si me mencionás, te contesto con las frases de siempre, sin IA.'
							: 'Listo: la IA puede volver a usar tus mensajes como contexto de la charla (los últimos minutos del canal, sin guardarlos).',
						out ? 'Excluido de la IA' : 'Incluido en la IA'
					)
				);
			}

			// El resto es de administración.
			if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
				return interaction.editReply(noticeMessage('error', 'Eso es solo para administradores.'));
			}

			if (subcommand === 'nota-agregar') {
				const result = await addNote(guild.id, interaction.options.getString('texto', true), interaction.user.id);
				if (!result.ok) {
					return interaction.editReply(noticeMessage('error', result.reason === 'limit' ? 'Ya hay demasiadas notas (máximo 30). Borrá alguna con `/ia nota-borrar`.' : 'La nota es demasiado corta.'));
				}
				return interaction.editReply(noticeMessage('success', `Anotado (#${result.note.id}): ${result.note.text}`, 'Nota agregada'));
			}

			if (subcommand === 'nota-ver') {
				const notes = await getNotes(guild.id, 30);
				if (notes.length === 0) return interaction.editReply(noticeMessage('info', 'No le enseñaron nada todavía. Agregá notas con `/ia nota-agregar`.'));
				return interaction.editReply(noticeMessage('info', notes.map((note) => `**#${note.id}** ${note.text}`).join('\n'), 'Lo que sabe de este servidor'));
			}

			if (subcommand === 'nota-borrar') {
				const removed = await deleteNote(guild.id, interaction.options.getInteger('id', true));
				return interaction.editReply(noticeMessage(removed ? 'success' : 'info', removed ? 'Nota borrada.' : 'No encontré una nota con ese número.'));
			}

			// estado
			const health = aiHealth();
			const [searchesToday, searchesMonth, excluded] = await Promise.all([usageCount(dayKey('search')), usageCount(monthKey('search')), isOptedOut(interaction.user.id)]);
			const lines = [
				`**IA en este servidor:** ${isAiEnabled(guild.id) ? 'activada' : 'apagada (`/autoreply ia:Activar`)'}`,
				`**Modelo:** ${aiConfigured() ? `\`${AI.model}\`` : '⚠️ sin `NVIDIA_API_KEY`'}${AI.thinking ? ' · razonamiento prendido' : ''}`,
				`**Proveedor:** ${health.available ? 'disponible' : `en pausa (${health.reason}) · reintenta en ${Math.ceil(health.retryInMs / 1000)} s`} · ${health.requestsLastMinute}/${AI.requestsPerMinute} pedidos en el último minuto`,
				`**Búsqueda en internet:** ${searchConfigured() ? `${searchesToday}/${AI.search.dailyCap} hoy · ${searchesMonth}/${AI.search.monthlyCap} este mes` : 'sin `TAVILY_API_KEY`'}`,
				`**Vos:** ${excluded ? 'excluido de la IA' : 'incluido'}`
			];
			return interaction.editReply(noticeMessage('info', lines.join('\n'), 'Estado de la IA'));
		} catch (error) {
			this.container.logger.error(error);

			const code = (error as { code?: string }).code;
			if (code === 'P2021' || code === 'P2022') {
				return interaction.editReply(noticeMessage('error', 'Falta aplicar una migración en la base de datos. Corré `npx prisma migrate deploy` y reiniciá el bot.'));
			}

			return interaction.editReply(noticeMessage('error', 'Algo falló. Mirá los logs.'));
		}
	}
}

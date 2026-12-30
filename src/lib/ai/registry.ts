import { container } from '@sapphire/framework';
import { ApplicationCommandOptionType, type ApplicationCommand } from 'discord.js';
import { normalizeText } from './lol-data.js';

/**
 * Lista de comandos reales de CapyGG, leída de lo que Discord tiene registrado (no de memoria ni de un texto fijo),
 * para que la IA nunca invente un comando ni un parámetro. Los comandos solo del dueño no se muestran a los demás.
 */
let cache: { at: number; value: Promise<ApplicationCommand[]> } | null = null;

async function registered(): Promise<ApplicationCommand[]> {
	if (cache && Date.now() - cache.at < 10 * 60_000) return cache.value;

	const application = container.client.application;
	const value = (application ? application.commands.fetch().then((commands) => [...commands.values()]) : Promise.resolve([] as ApplicationCommand[])).catch(() => [] as ApplicationCommand[]);
	cache = { at: Date.now(), value };
	void value.then((list) => {
		if (list.length === 0 && cache?.value === value) cache = null;
	});
	return value;
}

/** Nombres de los comandos que solo puede usar el dueño (los marcan con la precondición `OwnerOnly`). */
function ownerOnlyNames(): Set<string> {
	const names = new Set<string>();
	for (const [name, command] of container.stores.get('commands')) {
		const preconditions = (command.options as { preconditions?: unknown[] }).preconditions ?? [];
		if (preconditions.some((entry) => entry === 'OwnerOnly' || (typeof entry === 'object' && entry !== null && (entry as { name?: string }).name === 'OwnerOnly'))) names.add(name);
	}
	return names;
}

interface Option {
	type: number;
	name: string;
	description: string;
	required?: boolean;
	options?: Option[];
}

const optionList = (options: readonly Option[] | undefined) =>
	(options ?? [])
		.filter((option) => option.type !== ApplicationCommandOptionType.Subcommand && option.type !== ApplicationCommandOptionType.SubcommandGroup)
		.map((option) => `${option.name}${option.required ? '*' : ''}`)
		.join(', ');

function detail(command: ApplicationCommand): string {
	const options = (command.options ?? []) as unknown as Option[];
	const subcommands = options.filter((option) => option.type === ApplicationCommandOptionType.Subcommand || option.type === ApplicationCommandOptionType.SubcommandGroup);
	const lines = [`/${command.name} — ${command.description}${command.defaultMemberPermissions ? ' [pide permisos de administrador]' : ''}`];

	if (subcommands.length === 0) {
		const list = optionList(options);
		if (list) lines.push(`  opciones: ${list}`);
	} else {
		for (const sub of subcommands) {
			if (sub.type === ApplicationCommandOptionType.SubcommandGroup) {
				for (const inner of sub.options ?? []) lines.push(`  · ${sub.name} ${inner.name} — ${inner.description}${optionList(inner.options) ? ` (opciones: ${optionList(inner.options)})` : ''}`);
			} else {
				lines.push(`  · ${sub.name} — ${sub.description}${optionList(sub.options) ? ` (opciones: ${optionList(sub.options)})` : ''}`);
			}
		}
	}
	return lines.join('\n');
}

/** Descripción de los comandos (todos, o los que coincidan con `query`). El `*` marca una opción obligatoria. */
export async function describeCommands(query: string, isOwner: boolean): Promise<string> {
	const hidden = isOwner ? new Set<string>() : ownerOnlyNames();
	const commands = (await registered()).filter((command) => !hidden.has(command.name));
	if (commands.length === 0) return 'No pude leer la lista de comandos en este momento.';

	const wanted = normalizeText(query);
	const matches = wanted ? commands.filter((command) => normalizeText(command.name).includes(wanted) || normalizeText(command.description).includes(wanted) || (command.options ?? []).some((option) => normalizeText(option.name).includes(wanted))) : commands;
	if (matches.length === 0) return `No hay ningún comando que coincida con "${query}". No inventes uno.`;

	const header = 'COMANDOS REALES DE CAPYGG (leídos de Discord; * = opción obligatoria). Si algo no está acá, no existe:';
	if (matches.length <= 3) return `${header}\n${matches.map(detail).join('\n')}`;
	return `${header}\n${matches.slice(0, 40).map((command) => `/${command.name} — ${command.description}`).join('\n')}\n(Pedí un comando puntual para ver sus subcomandos y opciones.)`;
}

/** Para las pruebas. */
export function resetRegistryCache(): void {
	cache = null;
}

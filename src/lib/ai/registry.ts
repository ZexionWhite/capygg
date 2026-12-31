import { container } from '@sapphire/framework';
import { ApplicationCommandOptionType, type ApplicationCommand } from 'discord.js';
import { normalizeText } from './lol-data.js';

/**
 * Lista de comandos reales de CapyGG, leída de lo que Discord tiene registrado (no de memoria ni de un texto fijo),
 * para que la IA nunca invente un comando ni un parámetro. Los comandos solo del dueño no se muestran a los demás.
 */
let cache: { at: number; value: Promise<ApplicationCommand[]> } | null = null;

function uniqueCommands(commands: ApplicationCommand[]): ApplicationCommand[] {
	const unique = new Map<string, ApplicationCommand>();
	for (const command of commands) {
		const previous = unique.get(command.name);
		const quality = (value: ApplicationCommand) => (value.description.trim() ? 10_000 : 0) + (value.options?.length ?? 0) * 100 + value.description.length;
		if (!previous || quality(command) > quality(previous)) unique.set(command.name, command);
	}
	return [...unique.values()];
}

async function registered(): Promise<ApplicationCommand[]> {
	if (cache && Date.now() - cache.at < 10 * 60_000) return cache.value;

	const application = container.client.application;
	const value = (application ? application.commands.fetch().then((commands) => uniqueCommands([...commands.values()])) : Promise.resolve([] as ApplicationCommand[])).catch(() => [] as ApplicationCommand[]);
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

function words(value: string): string[] {
	return value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()
		.split(/\s+/)
		.filter(Boolean);
}

/** Devuelve una consulta si el mensaje pide la lista o información de un comando real. */
export function explicitCommandQuery(value: string, isOwner: boolean): string | null {
	const tokens = words(value);
	const text = tokens.join(' ');
	if (
		/\b(?:comandos capygg|comandos?)\b/.test(text) &&
		/\b(?:todos?|todas|cuales|lista|listame|mostr\w*|decime|capygg)\b/.test(text)
	)
		return '';

	const hidden = ownerOnlyNames();
	const commandNames = [...container.stores.get('commands').keys()];
	const match = commandNames
		.map((name) => ({ name, parts: words(name) }))
		.sort((a, b) => b.parts.length - a.parts.length)
		.find(({ parts }) => parts.length > 0 && tokens.some((_, index) => parts.every((part, offset) => tokens[index + offset] === part)));
	if (!match) return null;
	if (!isOwner && hidden.has(match.name)) return null;

	const commandQuestion = /\b(?:como funciona|como se usa|como uso|que hace|para que sirve|explic\w*|detall\w*|informacion de|info de)\b/.test(text);
	const isBareName = tokens.length === match.parts.length && match.parts.every((part, index) => tokens[index] === part);
	return commandQuestion || isBareName || value.includes(`/${match.name}`) ? match.name : null;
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
		.map((option) => `${option.name}${option.required ? ' (obligatorio)' : ''}`)
		.join(', ');

function detail(command: ApplicationCommand): string {
	const options = (command.options ?? []) as unknown as Option[];
	const subcommands = options.filter((option) => option.type === ApplicationCommandOptionType.Subcommand || option.type === ApplicationCommandOptionType.SubcommandGroup);
	const description = command.description.trim() || 'Sin descripción registrada.';
	const lines = [`/${command.name} — ${description}${command.defaultMemberPermissions ? ' [pide permisos de administrador]' : ''}`];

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
	const exact = wanted ? commands.filter((command) => normalizeText(command.name) === wanted) : [];
	const matches = exact.length > 0 ? exact : wanted ? commands.filter((command) => normalizeText(command.name).includes(wanted) || normalizeText(command.description).includes(wanted) || (command.options ?? []).some((option) => normalizeText(option.name).includes(wanted))) : commands;
	if (matches.length === 0) return `No encontré ningún comando que coincida con "${query}".`;

	if (matches.length <= 3) return matches.map(detail).join('\n');
	return matches
		.map((command) => `/${command.name} — ${command.description.trim() || 'Sin descripción registrada.'}`)
		.join('\n');
}

/** Para las pruebas. */
export function resetRegistryCache(): void {
	cache = null;
}

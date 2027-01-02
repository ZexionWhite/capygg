import { container } from '@sapphire/framework';
import { DiscordAPIError, RESTJSONErrorCodes, type Guild } from 'discord.js';
import { normalizeText } from './lol-data.js';

/* -------------------------------------------------------------------------- */
/*  Datos que la persona dijo de sí misma                                      */
/* -------------------------------------------------------------------------- */

/** Solo se guarda lo que la persona declaró. Nunca se deduce del nombre, del avatar ni de cómo escribe. */
export const FACT_VALUES = {
	genero: ['hombre', 'mujer', 'no-binario'],
	tratamiento: ['el', 'ella', 'elle']
} as const;

export type FactKey = keyof typeof FACT_VALUES;

export function isValidFact(key: string, value: string): key is FactKey {
	return key in FACT_VALUES && (FACT_VALUES[key as FactKey] as readonly string[]).includes(value);
}

export async function setFact(discordId: string, key: FactKey, value: string): Promise<void> {
	await container.prisma.orm.public.UserFact.upsert({ create: { discordId, key, value }, update: { value } });
}

export async function getFacts(discordIds: readonly string[]): Promise<Map<string, Record<string, string>>> {
	const facts = new Map<string, Record<string, string>>();
	if (discordIds.length === 0) return facts;

	const rows = await container.prisma.orm.public.UserFact.where((fact) => fact.discordId.in([...discordIds]))
		.select('discordId', 'key', 'value')
		.all();
	for (const row of rows) facts.set(row.discordId, { ...(facts.get(row.discordId) ?? {}), [row.key]: row.value });
	return facts;
}

/** Cómo se lo cuenta al modelo: solo lo declarado, y diciendo que lo es. */
export function describeFacts(facts: Record<string, string> | undefined): string | null {
	if (!facts) return null;
	const labels: string[] = [];
	if (facts.genero) labels.push(`género: ${facts.genero}`);
	if (facts.tratamiento) labels.push(`prefiere que le hablen en ${facts.tratamiento === 'el' ? 'masculino' : facts.tratamiento === 'ella' ? 'femenino' : 'neutro (elle)'}`);
	return labels.length > 0 ? `lo dijo la propia persona: ${labels.join('; ')}` : null;
}

/* -------------------------------------------------------------------------- */
/*  Alias                                                                      */
/* -------------------------------------------------------------------------- */

const MAX_LEARNED_ALIASES = 6;

export type AliasResult = { ok: true; alias: string } | { ok: false; reason: 'invalid' | 'limit' };

/** Alias válido: 2 a 24 letras o números (con espacios internos), sin menciones ni links. */
export function cleanAlias(raw: string): string | null {
	const text = raw.replace(/\s+/g, ' ').trim();
	if (text.length < 2 || text.length > 24) return null;
	if (/[<>@#]|https?:/i.test(text)) return null;
	return normalizeText(text).length >= 2 ? text : null;
}

export async function addAlias(guildId: string, discordId: string, raw: string, source: 'manual' | 'learned'): Promise<AliasResult> {
	const display = cleanAlias(raw);
	if (!display) return { ok: false, reason: 'invalid' };

	const { prisma } = container;
	if (
		source === 'learned' &&
		(await prisma.orm.public.UserAlias.where({ guildId, discordId, source: 'learned' }).aggregate((aggregate) => ({ count: aggregate.count() })))
			.count >= MAX_LEARNED_ALIASES
	)
		return { ok: false, reason: 'limit' };

	const alias = normalizeText(display);
	await prisma.orm.public.UserAlias.upsert({ create: { guildId, discordId, alias, display, source }, update: { display }, conflictOn: ['guildId', 'discordId', 'alias'] });
	aliasCache.delete(guildId);
	return { ok: true, alias: display };
}

export async function removeAlias(guildId: string, discordId: string, raw: string): Promise<boolean> {
	const removed = await container.prisma.orm.public.UserAlias.where({ guildId, discordId, alias: normalizeText(raw) }).deleteAndCount();
	aliasCache.delete(guildId);
	return removed > 0;
}

export async function listAliases(guildId: string, discordId?: string): Promise<Array<{ discordId: string; display: string; source: string }>> {
	return container.prisma.orm.public.UserAlias.where({ guildId })
		.with((aliases) => discordId && aliases.where({ discordId }))
		.orderBy((alias) => alias.id.asc())
		.select('discordId', 'display', 'source')
		.all();
}

const aliasCache = new Map<string, { at: number; byAlias: Map<string, Set<string>> }>();

async function aliasIndex(guildId: string): Promise<Map<string, Set<string>>> {
	const cached = aliasCache.get(guildId);
	if (cached && Date.now() - cached.at < 60_000) return cached.byAlias;

	const rows = await container.prisma.orm.public.UserAlias.where({ guildId }).select('alias', 'discordId').all();
	const byAlias = new Map<string, Set<string>>();
	for (const row of rows) byAlias.set(row.alias, (byAlias.get(row.alias) ?? new Set()).add(row.discordId));
	aliasCache.set(guildId, { at: Date.now(), byAlias });
	return byAlias;
}

/* -------------------------------------------------------------------------- */
/*  Resolver nombres a personas                                                */
/* -------------------------------------------------------------------------- */

export interface MemberRef {
	id: string;
	name: string;
}

function memberName(guild: Guild, id: string): string {
	const member = guild.members.cache.get(id);
	return (member?.displayName ?? member?.user?.globalName ?? member?.user?.username ?? id).replace(/[*_~`|>\\]/g, '');
}

/** Candidatos para un nombre: primero por alias, después por nombre exacto y por último por nombres que lo contienen. */
export async function findMembers(guild: Guild, query: string): Promise<MemberRef[]> {
	const wanted = normalizeText(query);
	if (!wanted) return [];

	const exact = new Map<string, MemberRef>();
	const partial: MemberRef[] = [];
	const members = new Map(guild.members.cache);

	const searchQuery = query.trim().replace(/^@+/, '');
	if (normalizeText(searchQuery).length >= 2) {
		const searched = await guild.members.search({ query: searchQuery, limit: 100 });
		for (const [id, member] of searched) members.set(id, member);
	}

	for (const id of (await aliasIndex(guild.id)).get(wanted) ?? []) {
		let member = members.get(id);
		if (!member) {
			try {
				member = await guild.members.fetch(id);
				members.set(id, member);
			} catch (error) {
				if (!(error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember)) throw error;
			}
		}
		if (member) exact.set(id, { id, name: member.displayName });
	}

	for (const member of members.values()) {
		const names = [member.displayName, member.user?.username, member.user?.globalName ?? ''].map((value) => normalizeText(value ?? ''));
		const ref = { id: member.id, name: member.displayName || member.user?.globalName || member.user?.username || member.id };
		if (names.includes(wanted)) exact.set(member.id, ref);
		else if (wanted.length >= 3 && names.some((name) => name.includes(wanted))) partial.push(ref);
	}
	return exact.size > 0 ? [...exact.values()] : partial;
}

export interface DetectedReference {
	/** Lo que se escribió. */
	text: string;
	candidates: MemberRef[];
}

/**
 * Personas a las que se refiere un texto ("el Vico", "Vic", "Santi") por alias o por nombre de usuario.
 * Si una palabra puede ser de más de una persona, se devuelve con todos los candidatos: la IA tiene que preguntar, no asumir.
 */
export async function detectReferences(guild: Guild, text: string, skip: ReadonlySet<string>, max = 4): Promise<DetectedReference[]> {
	const words = text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.split(/[^a-z0-9ñ']+/)
		.filter((word) => word.length > 1);

	const byAlias = await aliasIndex(guild.id);
	const nameIndex = new Map<string, Set<string>>();
	for (const member of guild.members.cache.values()) {
		for (const value of [member.displayName, member.user?.username, member.user?.globalName ?? '']) {
			const normalized = normalizeText(value ?? '');
			if (normalized.length >= 3) nameIndex.set(normalized, (nameIndex.get(normalized) ?? new Set()).add(member.id));
		}
	}

	const found = new Map<string, DetectedReference>();
	for (let i = 0; i < words.length && found.size < max; i++) {
		for (let size = 2; size >= 1; size--) {
			if (i + size > words.length) continue;
			const candidate = normalizeText(words.slice(i, i + size).join(''));
			// Alias y nombres se juntan: si "Facu" es el apodo de una persona y el nombre de otra, es ambiguo, no de la primera.
			const aliasIds = byAlias.get(candidate);
			const nameIds = candidate.length >= 3 ? nameIndex.get(candidate) : undefined;
			if (!aliasIds && !nameIds) continue;
			const ids = new Set([...(aliasIds ?? []), ...(nameIds ?? [])]);

			const people = [...ids].filter((id) => !skip.has(id) && guild.members.cache.has(id));
			if (people.length === 0) continue;

			found.set(candidate, { text: words.slice(i, i + size).join(' '), candidates: people.map((id) => ({ id, name: memberName(guild, id) })) });
			i += size - 1;
			break;
		}
	}
	return [...found.values()];
}

/** Borra todo lo que el bot recuerda de una persona (para `/ia olvidarme`). */
export async function forgetPerson(discordId: string): Promise<void> {
	const { prisma } = container;
	await Promise.all([
		prisma.orm.public.UserFact.where({ discordId }).deleteAll(),
		prisma.orm.public.UserMoment.where({ discordId }).deleteAll(),
		prisma.orm.public.UserRelation.where({ discordId }).deleteAll(),
		prisma.orm.public.UserAlias.where({ discordId, source: 'learned' }).deleteAll()
	]);
	aliasCache.clear();
}

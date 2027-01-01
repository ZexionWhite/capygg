import { container } from '@sapphire/framework';
import { or } from '@prisma/orm-postgres/orm-client';
import { addAlias, isValidFact, setFact, type FactKey, type MemberRef } from './identity.js';
import { normalizeText } from './lol-data.js';

/**
 * Relación del bot con cada persona. No es un puntaje de "bien o mal": son varias dimensiones que se mueven de a poco con
 * cada charla y se relajan solas con el tiempo (por eso hay reconciliación), más un puñado de momentos que valen la pena
 * recordar. Los momentos de un canal privado solo se vuelven a usar en ese mismo canal.
 */
const DAY_MS = 86_400_000;
const HALF_LIFE_DAYS = { familiarity: 120, trust: 60, affinity: 21, rivalry: 21, tension: 10 } as const;
const MAX_DELTA = 0.12;
const MOMENTS_PER_PERSON = 40;
const MOMENT_KINDS = new Set(['chiste', 'logro', 'conflicto', 'dato', 'otro']);

export interface RelationState {
	familiarity: number;
	affinity: number;
	trust: number;
	rivalry: number;
	tension: number;
	interactions: number;
	lastInteractionAt: Date;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** El valor se acerca a 0 con el tiempo: a la mitad cada `halfLifeDays`. */
export function decay(value: number, days: number, halfLifeDays: number): number {
	return value * 0.5 ** (Math.max(0, days) / halfLifeDays);
}

export function relax(relation: RelationState, now: Date): RelationState {
	const days = (now.getTime() - relation.lastInteractionAt.getTime()) / DAY_MS;
	return {
		...relation,
		familiarity: decay(relation.familiarity, days, HALF_LIFE_DAYS.familiarity),
		affinity: decay(relation.affinity, days, HALF_LIFE_DAYS.affinity),
		trust: decay(relation.trust, days, HALF_LIFE_DAYS.trust),
		rivalry: decay(relation.rivalry, days, HALF_LIFE_DAYS.rivalry),
		tension: decay(relation.tension, days, HALF_LIFE_DAYS.tension)
	};
}

const blank = (now: Date): RelationState => ({ familiarity: 0, affinity: 0, trust: 0, rivalry: 0, tension: 0, interactions: 0, lastInteractionAt: now });

export async function readRelation(guildId: string, discordId: string, now = new Date()): Promise<RelationState | null> {
	const row = await container.prisma.orm.public.UserRelation.where({ guildId, discordId })
		.select('familiarity', 'affinity', 'trust', 'rivalry', 'tension', 'interactions', 'lastInteractionAt')
		.first();
	return row ? relax(row, now) : null;
}

async function writeRelation(guildId: string, discordId: string, state: RelationState): Promise<void> {
	const data = {
		familiarity: state.familiarity,
		affinity: state.affinity,
		trust: state.trust,
		rivalry: state.rivalry,
		tension: state.tension,
		interactions: state.interactions,
		lastInteractionAt: state.lastInteractionAt
	};
	await container.prisma.orm.public.UserRelation.upsert({ create: { guildId, discordId, ...data }, update: data });
}

/** Cada charla suma trato: se van conociendo de a poco, y el resto de las dimensiones se relaja con el tiempo. */
export async function touchRelation(guildId: string, discordId: string, now = new Date()): Promise<void> {
	const current = (await readRelation(guildId, discordId, now)) ?? blank(now);
	await writeRelation(guildId, discordId, { ...current, familiarity: current.familiarity + 0.015 * (1 - current.familiarity), interactions: current.interactions + 1, lastInteractionAt: now });
}

/** Lo que se le cuenta al modelo de la relación, en palabras y sin números. */
export function describeRelation(name: string, relation: RelationState | null, now = new Date()): string {
	if (!relation || relation.interactions === 0) return `${name}: no lo conocés todavía (primera vez que hablan, o casi).`;

	const { familiarity, affinity, trust, rivalry, tension } = relation;
	const trato = familiarity < 0.1 ? 'recién se conocen' : familiarity < 0.35 ? 'poco trato' : familiarity < 0.7 ? 'ya lo conocés' : 'es de la casa';
	const parts = [trato];
	parts.push(affinity <= -0.5 ? 'te cae muy mal' : affinity <= -0.2 ? 'te cae mal' : affinity >= 0.55 ? 'te cae muy bien' : affinity >= 0.2 ? 'te cae bien' : 'trato neutro');
	if (trust >= 0.6) parts.push('le tenés confianza');
	else if (trust > 0.2) parts.push('algo de confianza');
	if (rivalry >= 0.5) parts.push('rivalidad fuerte (se pican seguido)');
	else if (rivalry >= 0.2) parts.push('se pican un poco');
	if (tension >= 0.4) parts.push('hay tensión reciente entre ustedes');

	const days = Math.floor((now.getTime() - relation.lastInteractionAt.getTime()) / DAY_MS);
	return `${name}: ${parts.join(', ')} (${relation.interactions} charlas, la última ${days <= 0 ? 'hoy' : `hace ${days} día${days === 1 ? '' : 's'}`}).`;
}

/* -------------------------------------------------------------------------- */
/*  Momentos                                                                   */
/* -------------------------------------------------------------------------- */

export interface MomentView {
	text: string;
	kind: string;
	createdAt: Date;
}

/** Momentos que se pueden usar en este canal: los públicos, y los privados solo si se está en el canal donde nacieron. */
export async function getMoments(guildId: string, discordId: string, channelId: string, limit = 5): Promise<MomentView[]> {
	return container.prisma.orm.public.UserMoment.where({ guildId, discordId })
		.where((moment) => or(moment.isPrivate.eq(false), moment.channelId.eq(channelId)))
		.orderBy([(moment) => moment.importance.desc(), (moment) => moment.createdAt.desc()])
		.limit(limit)
		.select('text', 'kind', 'createdAt')
		.all();
}

export function describeMoments(moments: readonly MomentView[], now = new Date()): string[] {
	return moments.map((moment) => {
		const days = Math.floor((now.getTime() - moment.createdAt.getTime()) / DAY_MS);
		return `- (${days <= 0 ? 'hoy' : `hace ${days} d`}, ${moment.kind}) ${moment.text}`;
	});
}

/** Texto de un momento: corto y sin links, menciones ni datos que no corresponde guardar (mails, teléfonos, claves). */
export function cleanMomentText(raw: string): string | null {
	// Primero se revisa el texto original: si se limpiaran antes las menciones, a un mail se le caería la @ y no se detectaría.
	if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(raw) || /\d{7,}/.test(raw) || /\b(contrase[ñn]a|password|token|dni|cbu|clave|pin)\b/i.test(raw)) return null;

	const text = raw
		.replace(/https?:\/\/\S+/g, '')
		.replace(/<[@#&!]?\d+>|@(?=\w)/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 160);

	return text.length < 4 ? null : text;
}

async function addMoment(ctx: MemoryContext, person: MemberRef, rawText: string, rawKind: unknown, rawImportance: unknown): Promise<boolean> {
	const text = cleanMomentText(rawText);
	if (!text) return false;

	const kind = typeof rawKind === 'string' && MOMENT_KINDS.has(rawKind) ? rawKind : 'otro';
	const importance = clamp(Math.round(number(rawImportance)) || 1, 1, 3);
	const { prisma } = container;

	await prisma.orm.public.UserMoment.create({
		guildId: ctx.guildId,
		discordId: person.id,
		channelId: ctx.channelId,
		isPrivate: ctx.channelPrivate,
		kind,
		text,
		importance
	});

	const { count: total } = await prisma.orm.public.UserMoment.where({ guildId: ctx.guildId, discordId: person.id }).aggregate((aggregate) => ({
		count: aggregate.count()
	}));
	if (total > MOMENTS_PER_PERSON) {
		const surplus = await prisma.orm.public.UserMoment.where({ guildId: ctx.guildId, discordId: person.id })
			.orderBy([(moment) => moment.importance.asc(), (moment) => moment.createdAt.asc()])
			.limit(total - MOMENTS_PER_PERSON)
			.select('id')
			.all();
		await prisma.orm.public.UserMoment.where((moment) => moment.id.in(surplus.map((row) => row.id))).deleteAll();
	}
	return true;
}

/* -------------------------------------------------------------------------- */
/*  Lo que el modelo propone recordar (bloque <memoria>)                       */
/* -------------------------------------------------------------------------- */

export interface MemoryContext {
	guildId: string;
	channelId: string;
	channelPrivate: boolean;
	author: MemberRef;
	/** Personas que el modelo puede nombrar: quien escribe, los mencionados y a quien se responde. */
	known: readonly MemberRef[];
}

export interface MemoryOutcome {
	relation: boolean;
	moment: boolean;
	facts: string[];
	aliases: string[];
	ignored: string[];
}

function resolvePerson(ctx: MemoryContext, name: unknown): MemberRef | null {
	if (typeof name !== 'string') return null;
	const wanted = normalizeText(name);
	return wanted ? (ctx.known.find((person) => person.id === name || normalizeText(person.name) === wanted) ?? null) : null;
}

/**
 * Valida y aplica lo que el modelo propuso recordar. Todo está acotado: los cambios de relación son chicos, los datos
 * personales (género, trato, alias) solo se guardan si se refieren a quien escribe, y nada se toma de personas que no
 * participan de la charla.
 */
export async function applyMemoryBlock(raw: string | null, ctx: MemoryContext, now = new Date()): Promise<MemoryOutcome> {
	const outcome: MemoryOutcome = { relation: false, moment: false, facts: [], aliases: [], ignored: [] };
	if (!raw) return outcome;

	let data: Record<string, unknown>;
	try {
		const parsed: unknown = JSON.parse(raw.replace(/^```(?:json)?|```$/gim, '').trim());
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('no es un objeto');
		data = parsed as Record<string, unknown>;
	} catch {
		outcome.ignored.push('json');
		return outcome;
	}

	const relation = data.relacion as Record<string, unknown> | undefined;
	if (relation && typeof relation === 'object') {
		const person = resolvePerson(ctx, relation.usuario);
		if (person) {
			const current = (await readRelation(ctx.guildId, person.id, now)) ?? blank(now);
			const delta = (value: unknown) => clamp(number(value), -MAX_DELTA, MAX_DELTA);
			await writeRelation(ctx.guildId, person.id, {
				...current,
				affinity: clamp(current.affinity + delta(relation.afinidad), -1, 1),
				trust: clamp(current.trust + delta(relation.confianza), 0, 1),
				rivalry: clamp(current.rivalry + delta(relation.rivalidad), 0, 1),
				tension: clamp(current.tension + delta(relation.tension), 0, 1),
				lastInteractionAt: now
			});
			outcome.relation = true;
		} else {
			outcome.ignored.push('relacion: persona desconocida');
		}
	}

	const moment = data.momento as Record<string, unknown> | undefined;
	if (moment && typeof moment === 'object' && typeof moment.texto === 'string') {
		const person = resolvePerson(ctx, moment.usuario);
		if (person && (await addMoment(ctx, person, moment.texto, moment.tipo, moment.importancia))) outcome.moment = true;
		else outcome.ignored.push('momento');
	}

	// Lo que la persona dice de sí misma: solo vale si habla de quien escribe.
	const facts = data.dato as Record<string, unknown> | undefined;
	if (facts && typeof facts === 'object') {
		for (const [key, value] of Object.entries(facts)) {
			if (typeof value === 'string' && isValidFact(key, value.toLowerCase())) {
				await setFact(ctx.author.id, key as FactKey, value.toLowerCase());
				outcome.facts.push(`${key}=${value.toLowerCase()}`);
			} else {
				outcome.ignored.push(`dato ${key}`);
			}
		}
	}

	const aliases = Array.isArray(data.alias) ? data.alias : typeof data.alias === 'string' ? [data.alias] : [];
	for (const alias of aliases.slice(0, 2)) {
		if (typeof alias !== 'string') continue;
		const result = await addAlias(ctx.guildId, ctx.author.id, alias, 'learned');
		if (result.ok) outcome.aliases.push(result.alias);
		else outcome.ignored.push(`alias ${alias}`);
	}

	return outcome;
}

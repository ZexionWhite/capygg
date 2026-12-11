import { dataDragonVersion, ddragonUrls, localImage, positionIconPath, rankEmblemPath, remoteImageAny, type PositionKey } from '../profile/assets.js';
import { nextId } from '../profile/icons.js';
import { C, image, line, pillShape, rasterize, text, textWidth, tierColor, type ProfileRank } from '../profile/render.js';
import { formatClock } from '../profile/stats.js';
import { CARD_W, CARD_X, cardRect, crestImage, fitText, footer, iconGroup, minicrestPath, swordsIcon, tierParts, WIDTH, type Ctx } from '../leaderboard/render.js';
import { championArt, type ChampionArt } from './champion-art.js';
import type { Position } from './positions.js';

/* -------------------------------------------------------------------------- */
/*  Datos que recibe el render                                                 */
/* -------------------------------------------------------------------------- */

export interface LiveRank {
	tier: string;
	division: string;
	lp: number;
}

/** Jugador de la partida (cualquiera de los 10). */
export interface LivePlayer {
	/** Id de Data Dragon del campeón (nombre del archivo de su imagen). Vacío si no se pudo resolver. */
	championKey: string;
	championName: string;
	/** Nombre de LoL sin el tag. `null` si Riot no lo informa. */
	gameName: string | null;
	tagLine: string | null;
	/** Nombre de Discord (ya sin emojis). Solo para usuarios del bot. */
	discordName: string | null;
	/** Es un usuario del bot (tiene la cuenta vinculada). */
	tracked: boolean;
	/** Es un bot de la partida (IA), no un usuario del bot de Discord. */
	aiBot: boolean;
	rank: LiveRank | null;
	/** `false` si no se pudo consultar el rango (distinto de \"sin rango\", que es `rank: null` con `rankKnown: true`). */
	rankKnown: boolean;
	/** Línea estimada. `null` fuera de la grieta. */
	position: Position | null;
}

export interface LiveGameCard {
	queueLabel: string;
	/** Inicio en ms desde epoch, o `null` si la partida todavía está cargando. */
	startedAt: number | null;
	arena: boolean;
	/** Usuarios del bot en la partida (el consultado primero). */
	members: LivePlayer[];
	/** Equipo del consultado (o del primer miembro), con la línea ordenada. Vacío en Arena. */
	allies: LivePlayer[];
	enemies: LivePlayer[];
	/** Elo promedio de la partida (solo con jugadores con rango). */
	average: { rank: LiveRank; players: number } | null;
}

export interface NowLiveRenderData {
	guildName: string;
	games: LiveGameCard[];
	/** Partidas que no entraron en la imagen. */
	hiddenGames: number;
	/** Miembros en partida en total (incluye las partidas ocultas). */
	livePlayers: number;
	/** Cuentas que no se llegaron a revisar. */
	unchecked: number;
	/** Muestra los 10 jugadores (cuando se consulta a una sola persona). */
	detail: boolean;
	now?: Date;
}

/* -------------------------------------------------------------------------- */
/*  Constantes de diseño                                                       */
/* -------------------------------------------------------------------------- */

const LIVE = '#ff5d6c';
const LIVE_SOFT = '#ff8a94';
const ACCENT = '#a58cff';
const ACCENT_DEEP = '#6d4ff0';
const ALLY = '#4f86e8';
const ENEMY = '#e0525f';
const BASE = '#0b0d14';

const HEADER_TOP = 15;
const HEADER_H = 190;
const CARDS_TOP = HEADER_TOP + HEADER_H + 20;
const CARD_GAP = 16;

const COL_W = 552;
const COL_LEFT = 36;
const COL_RIGHT = 612;
const BANNER_H = 86;
const BANNER_PITCH = 94;

const TOP_BAR_H = 64;
const BODY_PAD = 16;
const LIST_BANNER_W = 736;
const MAX_MEMBERS_SHOWN = 6;
const LOBBY_X = 812;
const LOBBY_ICON = 58;

/**
 * Dónde queda la cara del campeón dentro de su imagen: 0..1 de izquierda a derecha y de arriba hacia abajo.
 * En el splash centrado de Riot el campeón ya viene al medio; en el splash original (fallback) puede estar en cualquier lado.
 */
const CENTERED_FOCUS = { x: 0.5, y: 0.36 };
const ORIGINAL_FOCUS = { x: 0.5, y: 0.3 };
/** Alto que se le da al arte dentro del banner, en veces el alto del banner (a más, más zoom sobre la cara). */
const SPLASH_ZOOM = 3.6;
/** La cara queda a esta distancia del borde derecho del banner (entre el elo y la línea). */
const SPLASH_FACE_FROM_RIGHT = 120;
const SPLASH_RATIO = 717 / 1215;
/** Espacio reservado a la derecha para que se vea el campeón, y ancho del chip de elo. */
const ART_SPACE = 100;
const RANK_CHIP_W = 176;

const POSITION_FILE: Record<Position, PositionKey> = { TOP: 'TOP', JUNGLE: 'JUNGLE', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUPPORT' };
const POSITION_LABEL: Record<Position, string> = { TOP: 'Top', JUNGLE: 'Jungla', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };

/** Contexto de dibujo del leaderboard más el arte de campeón de este render. */
type LiveCtx = Ctx & { art: Map<string, ChampionArt | null> };

/* -------------------------------------------------------------------------- */
/*  Punto de entrada                                                           */
/* -------------------------------------------------------------------------- */

export async function renderNowLiveImage(data: NowLiveRenderData): Promise<Buffer> {
	const version = await dataDragonVersion();
	const urls = ddragonUrls(version);

	const splashes = new Set<string>();
	const icons = new Set<string>();
	const tiers = new Set<string>(['UNRANKED']);
	const positions = new Set<Position>();

	const track = (player: LivePlayer, withSplash: boolean, withIcon: boolean) => {
		if (player.championKey) {
			if (withSplash) splashes.add(player.championKey);
			if (withIcon) icons.add(player.championKey);
		}
		if (player.rank) tiers.add(player.rank.tier.toUpperCase());
		if (player.position) positions.add(player.position);
	};

	for (const game of data.games) {
		if (game.average) tiers.add(game.average.rank.tier.toUpperCase());
		for (const member of game.members) track(member, true, true);
		// En el detalle los 10 jugadores son banners; en la lista, solo íconos.
		for (const player of [...game.allies, ...game.enemies]) track(player, data.detail, !data.detail);
	}

	const remote = new Map<string, string | null>();
	const local = new Map<string, string | null>();
	const art = new Map<string, ChampionArt | null>();

	await Promise.all([
		...[...splashes].map(async (key) => art.set(key, await championArt(key, urls.splash(key)))),
		...[...icons].map(async (key) => remote.set(urls.champion(key), await remoteImageAny([urls.champion(key)]))),
		...[...tiers].map(async (tier) => {
			local.set(`emblem:${tier}`, await localImage(rankEmblemPath(tier), { size: 320 }));
			local.set(`crest:${tier}`, await localImage(minicrestPath(tier), { size: 128 }));
		}),
		...[...positions].map(async (position) => local.set(`pos:${position}`, await localImage(positionIconPath(POSITION_FILE[position]), { size: 64 }))),
		localImage('brand/capygg.png', { size: 128 }).then((value) => local.set('logo', value))
	]);

	return rasterize(buildSvg(data, { remote, local, urls, art, now: data.now ?? new Date() }));
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function asRank(rank: LiveRank): ProfileRank {
	return { tier: rank.tier, division: rank.division, lp: rank.lp, wins: 0, losses: 0 };
}

function elapsed(game: LiveGameCard, now: Date): string {
	if (game.startedAt === null) return 'Cargando';
	return formatClock(Math.max(0, Math.floor((now.getTime() - game.startedAt) / 1_000)));
}

/** Ícono de transmisión (círculo con ondas a los costados). */
function liveIcon(x: number, y: number, size: number, stroke: string): string {
	return iconGroup(
		x,
		y,
		size,
		`<circle cx="12" cy="12" r="2.2" fill="${stroke}" stroke="none"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14" stroke="${stroke}" stroke-width="1.7"/>`
	);
}

function clockIcon(x: number, y: number, size: number, stroke: string): string {
	return iconGroup(x, y, size, `<circle cx="12" cy="12" r="9" stroke="${stroke}" stroke-width="1.7"/><path d="M12 7v5.2l3.2 2" stroke="${stroke}" stroke-width="1.7"/>`);
}

/** Logo de Discord (24x24). */
function discordGlyph(x: number, y: number, size: number, fill: string): string {
	return `<g transform="translate(${x} ${y}) scale(${size / 24})"><path fill="${fill}" d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></g>`;
}

/** Texto con una sombra suave detrás, para que se lea sobre la imagen del campeón. */
function shadowText(x: number, y: number, content: string, options: Parameters<typeof text>[3]): string {
	return text(x, y + 1.4, content, { ...options, fill: '#000000' }).replace('<text ', '<text fill-opacity="0.55" ') + text(x, y, content, options);
}

/* -------------------------------------------------------------------------- */
/*  Header                                                                     */
/* -------------------------------------------------------------------------- */

function header(ctx: Ctx, data: NowLiveRenderData): string {
	const out: string[] = [];
	const clip = nextId('nlhdr');
	const glow = nextId('nlglow');
	const iconGrad = nextId('nlic');
	const first = data.games[0];

	out.push(`<defs>
		<clipPath id="${clip}"><rect x="${CARD_X}" y="${HEADER_TOP}" width="${CARD_W}" height="${HEADER_H}" rx="16"/></clipPath>
		<radialGradient id="${glow}" gradientUnits="userSpaceOnUse" cx="1010" cy="100" r="360"><stop offset="0" stop-color="${LIVE}" stop-opacity="0.22"/><stop offset="1" stop-color="${LIVE}" stop-opacity="0"/></radialGradient>
		<linearGradient id="${iconGrad}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9aa3"/><stop offset="1" stop-color="#e5384a"/></linearGradient>
	</defs>`);

	out.push(`<rect x="${CARD_X}" y="${HEADER_TOP}" width="${CARD_W}" height="${HEADER_H}" rx="16" fill="${C.card}"/>`);
	out.push(`<g clip-path="url(#${clip})"><rect x="${CARD_X}" y="${HEADER_TOP}" width="${CARD_W}" height="${HEADER_H}" fill="url(#${glow})"/></g>`);
	out.push(`<rect x="${CARD_X + 0.5}" y="${HEADER_TOP + 0.5}" width="${CARD_W - 1}" height="${HEADER_H - 1}" rx="15.5" fill="none" stroke="${C.cardBorder}"/>`);

	out.push(text(47, 46, 'LEAGUE PROFILE / EN VIVO', { size: 14, weight: 500, fill: '#6c7189', spacing: 2.4 }));
	out.push(liveIcon(54, 62, 104, `url(#${iconGrad})`));
	out.push(text(184, 122, 'Now Live', { font: 'rajdhani', size: 72, weight: 700, fill: '#e6e9f8' }));

	const prefix = data.detail ? 'Detalle de la partida en ' : 'Quién está en partida en ';
	const guild = fitText(data.guildName, 28, Math.max(120, (data.detail ? 560 : 640) - textWidth(prefix, 28, 'rajdhani')), 'rajdhani', 18);
	out.push(text(186, 164, `${prefix}${guild.content}`, { font: 'rajdhani', size: guild.size, weight: 500, fill: '#8a90aa' }));

	if (data.detail && first) {
		// Tipo de partida, al lado del título
		const label = first.queueLabel.toUpperCase();
		const labelFit = fitText(label, 22, 180, 'rajdhani', 15);
		const pillW = textWidth(labelFit.content, labelFit.size, 'rajdhani', 1.2) + 44;
		const pillX = 184 + textWidth('Now Live', 72, 'rajdhani') + 26;
		out.push(pillShape(pillX, 78, pillW, 38, '#1c1350', ACCENT_DEEP));
		out.push(`<circle cx="${pillX + 20}" cy="97" r="4.2" fill="${ACCENT}"/>`);
		out.push(text(pillX + 32, 105, labelFit.content, { font: 'rajdhani', size: labelFit.size, weight: 700, fill: '#e9e4ff', spacing: 1.2 }));

		out.push(statsPanel(ctx, first));
	} else {
		// Contador a la derecha
		out.push(text(1140, 112, String(data.livePlayers), { font: 'rajdhani', size: 84, weight: 700, fill: LIVE_SOFT, anchor: 'end' }));
		out.push(text(1140, 142, data.livePlayers === 1 ? 'JUGADOR EN PARTIDA' : 'JUGADORES EN PARTIDA', { size: 13.5, weight: 500, fill: '#7b8199', spacing: 2.2, anchor: 'end' }));
		const gamesCount = data.games.length + data.hiddenGames;
		out.push(text(1140, 168, `${gamesCount} ${gamesCount === 1 ? 'partida' : 'partidas'}`, { size: 15, fill: C.soft, anchor: 'end' }));
	}

	return out.join('');
}

/** Panel de la derecha del detalle: cuánto lleva la partida y el elo promedio. */
function statsPanel(ctx: Ctx, game: LiveGameCard): string {
	const out: string[] = [];
	const hasAverage = Boolean(game.average);
	const w = hasAverage ? 424 : 210;
	const x = CARD_X + CARD_W - 16 - w;
	const y = HEADER_TOP + 34;
	const h = 122;

	out.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="14" fill="#090b12" stroke="#262a3b"/>`);

	// Duración
	const durationW = hasAverage ? 168 : w;
	const cx = x + durationW / 2;
	out.push(clockIcon(x + 22, y + 22, 24, '#9aa0bd'));
	out.push(text(x + 54, y + 40, 'DURACIÓN', { size: 12.5, weight: 500, fill: '#7b8199', spacing: 1.8 }));
	out.push(text(cx, y + 98, elapsed(game, ctx.now), { font: 'rajdhani', size: 54, weight: 700, fill: '#f0f2fc', anchor: 'middle' }));

	if (game.average) {
		const ax = x + durationW;
		out.push(line(ax, y + 18, ax, y + h - 18, '#262a3b'));

		const rank = asRank(game.average.rank);
		const color = tierColor(rank);
		const parts = tierParts(rank);
		out.push(text(ax + 20, y + 40, 'ELO PROMEDIO', { size: 12.5, weight: 500, fill: '#7b8199', spacing: 1.8 }));
		out.push(crestImage(ctx, game.average.rank.tier, ax + 16, y + 52, 58, 56));
		const detail = fitText(parts.detail, 30, w - durationW - 98, 'rajdhani', 20);
		out.push(text(ax + 84, y + 82, detail.content, { font: 'rajdhani', size: detail.size, weight: 700, fill: color }));
		out.push(text(ax + 85, y + 102, `≈ ${game.average.rank.lp} LP`, { size: 14, fill: C.soft }));
	}

	return out.join('');
}

/* -------------------------------------------------------------------------- */
/*  Banner de jugador                                                          */
/* -------------------------------------------------------------------------- */

interface BannerOptions {
	/** Color del equipo (detalle). En la lista no hay equipo. */
	side: 'ally' | 'enemy' | null;
	/** Muestra la línea (solo en la grieta). */
	lane: boolean;
}

interface Banner {
	/** Resplandor de los usuarios del bot: se dibuja antes que todos los banners para que no tape a los vecinos. */
	glow: string;
	body: string;
}

function playerBanner(ctx: LiveCtx, player: LivePlayer, x: number, y: number, w: number, h: number, options: BannerOptions): Banner {
	const out: string[] = [];
	const clip = nextId('nlbn');
	const fade = nextId('nlfd');
	const tint = nextId('nltn');
	const sideColor = options.side === 'ally' ? ALLY : options.side === 'enemy' ? ENEMY : '#2b2f44';
	const accent = player.tracked ? ACCENT : sideColor;
	const cy = y + h / 2;

	const art = player.championKey ? ctx.art.get(player.championKey) : null;
	const icon = player.championKey ? ctx.remote.get(ctx.urls.champion(player.championKey)) : null;

	// El degradé oscuro se acomoda según dónde queda la cara: opaco bajo el texto y casi transparente sobre el campeón.
	const faceAt = w - SPLASH_FACE_FROM_RIGHT;
	const stop = (px: number) => Math.min(1, Math.max(0, px / w)).toFixed(3);

	out.push(`<defs>
		<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/></clipPath>
		<linearGradient id="${fade}" gradientUnits="userSpaceOnUse" x1="${x}" y1="0" x2="${x + w}" y2="0">
			<stop offset="0" stop-color="${BASE}" stop-opacity="0.98"/><stop offset="${stop(faceAt - 200)}" stop-color="${BASE}" stop-opacity="0.95"/><stop offset="${stop(faceAt - 95)}" stop-color="${BASE}" stop-opacity="0.55"/><stop offset="${stop(faceAt - 25)}" stop-color="${BASE}" stop-opacity="0.12"/><stop offset="1" stop-color="${BASE}" stop-opacity="0.04"/>
		</linearGradient>
		<linearGradient id="${tint}" gradientUnits="userSpaceOnUse" x1="${x}" y1="0" x2="${x + w}" y2="0"><stop offset="0" stop-color="${ACCENT_DEEP}" stop-opacity="0.3"/><stop offset="1" stop-color="${ACCENT_DEEP}" stop-opacity="0.04"/></linearGradient>
	</defs>`);

	out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${BASE}"/>`);
	out.push(`<g clip-path="url(#${clip})">`);

	if (art) {
		const focus = art.centered ? CENTERED_FOCUS : ORIGINAL_FOCUS;
		const sh = h * SPLASH_ZOOM;
		const sw = sh / SPLASH_RATIO;
		const sx = x + faceAt - sw * focus.x;
		const sy = cy - sh * focus.y;
		out.push(`<image xlink:href="${art.href}" x="${sx.toFixed(1)}" y="${sy.toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" preserveAspectRatio="xMidYMid slice"/>`);
	} else if (icon) {
		// Sin splash: el ícono del campeón, grande y tenue, en el lugar de la imagen.
		out.push(`<image xlink:href="${icon}" x="${x + w - h * 1.5}" y="${y - h * 0.25}" width="${h * 1.5}" height="${h * 1.5}" preserveAspectRatio="xMidYMid slice" opacity="0.5"/>`);
	} else {
		out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#141726"/>`);
		out.push(text(x + w - 120, cy + 10, player.championName, { font: 'rajdhani', size: 28, weight: 700, fill: '#3a3f58', anchor: 'middle' }));
	}

	out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${fade})"/>`);
	if (player.tracked) out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${tint})"/>`);
	out.push(`<rect x="${x}" y="${y}" width="5" height="${h}" fill="${accent}"/>`);
	out.push('</g>');
	out.push(
		player.tracked
			? `<rect x="${x + 0.8}" y="${y + 0.8}" width="${w - 1.6}" height="${h - 1.6}" rx="11.4" fill="none" stroke="${ACCENT}" stroke-width="1.6"/>`
			: `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="11.5" fill="none" stroke="${options.side ? sideColor : C.panelBorder}" stroke-opacity="${options.side ? 0.45 : 1}"/>`
	);

	// Derecha: línea
	const laneIcon = options.lane && player.position ? ctx.local.get(`pos:${player.position}`) : null;
	let rightEdge = x + w - 16;
	if (options.lane && player.position) {
		const r = 18;
		const lx = x + w - 18 - r;
		out.push(`<circle cx="${lx}" cy="${cy}" r="${r}" fill="#07080d" fill-opacity="0.72" stroke="#ffffff" stroke-opacity="0.14"/>`);
		if (laneIcon) out.push(`<image xlink:href="${laneIcon}" x="${lx - 11}" y="${cy - 11}" width="22" height="22" preserveAspectRatio="xMidYMid meet"/>`);
		else out.push(text(lx, cy + 5, POSITION_LABEL[player.position].charAt(0), { font: 'rajdhani', size: 17, weight: 700, fill: '#e9ecf8', anchor: 'middle' }));
		rightEdge = lx - r - 14;
	}

	// Elo, en un chip oscuro para que se lea sobre cualquier imagen. Deja libre el espacio donde queda la cara del campeón.
	const chipH = 52;
	const chipX = rightEdge - ART_SPACE - RANK_CHIP_W;
	const chipY = cy - chipH / 2;
	out.push(`<rect x="${chipX + 0.5}" y="${chipY + 0.5}" width="${RANK_CHIP_W - 1}" height="${chipH - 1}" rx="11" fill="#06070b" fill-opacity="0.66" stroke="#ffffff" stroke-opacity="0.09"/>`);
	if (player.rank) {
		const rank = asRank(player.rank);
		const parts = tierParts(rank);
		const detail = fitText(parts.detail, 20, RANK_CHIP_W - 62, 'rajdhani', 14);
		out.push(crestImage(ctx, player.rank.tier, chipX + 8, chipY + 6, 40, 40));
		out.push(text(chipX + 54, cy - 2, detail.content, { font: 'rajdhani', size: detail.size, weight: 700, fill: tierColor(rank) }));
		out.push(text(chipX + 55, cy + 16, `${player.rank.lp} LP`, { size: 13, weight: 500, fill: '#c3c8de' }));
	} else if (player.rankKnown) {
		out.push(crestImage(ctx, 'UNRANKED', chipX + 8, chipY + 8, 36, 36));
		out.push(text(chipX + 54, cy + 7, 'Sin rango', { font: 'rajdhani', size: 20, weight: 600, fill: '#b4b9cf' }));
	} else {
		out.push(text(chipX + RANK_CHIP_W / 2, cy + 7, '—', { font: 'rajdhani', size: 22, weight: 600, fill: '#8b91a8', anchor: 'middle' }));
	}
	const rankX = chipX;

	// Nombre: usuarios del bot con su nombre de Discord arriba y el de LoL abajo; el resto, solo el de LoL.
	const textX = x + 24;
	const maxName = Math.max(90, rankX - textX - 14);
	if (player.tracked && player.discordName) {
		const glyphW = 22;
		const name = fitText(player.discordName, 20, maxName - glyphW, 'inter', 14);
		out.push(shadowText(textX, cy - 5, name.content, { size: name.size, weight: 600, fill: '#f4f5fd' }));
		// El SemiBold es más ancho que la tabla de medidas (que es del Regular): se agrega margen para que el logo no pise el nombre.
		out.push(discordGlyph(textX + textWidth(name.content, name.size, 'inter') * 1.08 + 8, cy - 5 - 13.5, 17, '#b9a6ff'));
		const riot = fitText(`${player.gameName ?? player.championName}${player.tagLine ? `#${player.tagLine}` : ''}`, 14, maxName, 'inter', 11);
		out.push(shadowText(textX, cy + 17, riot.content, { size: riot.size, fill: '#c3c8de' }));
	} else {
		const label = player.aiBot ? `${player.championName} (Bot)` : (player.gameName ?? player.championName);
		const name = fitText(label, 19, maxName, 'inter', 13);
		out.push(shadowText(textX, cy + 6.5, name.content, { size: name.size, weight: 600, fill: '#eceffa' }));
	}

	const glow = player.tracked
		? `<defs><filter id="${clip}g" x="-12%" y="-60%" width="124%" height="220%"><feGaussianBlur stdDeviation="7"/></filter></defs><rect x="${x - 1}" y="${y - 1}" width="${w + 2}" height="${h + 2}" rx="13" fill="${ACCENT}" opacity="0.6" filter="url(#${clip}g)"/>`
		: '';

	return { glow, body: out.join('') };
}

/** Dibuja banners en una columna. Los resplandores van primero para no tapar al banner de arriba. */
function bannerColumn(ctx: LiveCtx, players: readonly LivePlayer[], x: number, y: number, w: number, options: BannerOptions): string {
	const banners = players.map((player, index) => playerBanner(ctx, player, x, y + index * BANNER_PITCH, w, BANNER_H, options));
	return banners.map((banner) => banner.glow).join('') + banners.map((banner) => banner.body).join('');
}

/* -------------------------------------------------------------------------- */
/*  Detalle: los dos equipos                                                   */
/* -------------------------------------------------------------------------- */

function teamHeading(label: string, color: string, x: number, y: number): string {
	const out: string[] = [];
	out.push(swordsIcon(x, y, 26, color));
	out.push(text(x + 36, y + 21, label, { font: 'rajdhani', size: 25, weight: 700, fill: color }));
	const lineX = x + 36 + textWidth(label, 25, 'rajdhani') + 14;
	out.push(line(lineX, y + 14, x + COL_W, y + 14, '#262a3b'));
	return out.join('');
}

function detailBody(ctx: LiveCtx, game: LiveGameCard, top: number): { svg: string; bottom: number } {
	const out: string[] = [];
	const lane = game.allies.concat(game.enemies).some((player) => player.position !== null);
	const rows = Math.max(game.allies.length, game.enemies.length);

	out.push(teamHeading('Equipo Aliado', ALLY, COL_LEFT, top));
	out.push(teamHeading('Equipo Rival', ENEMY, COL_RIGHT, top));

	const bannersY = top + 44;
	out.push(bannerColumn(ctx, game.allies, COL_LEFT, bannersY, COL_W, { side: 'ally', lane }));
	out.push(bannerColumn(ctx, game.enemies, COL_RIGHT, bannersY, COL_W, { side: 'enemy', lane }));

	return { svg: out.join(''), bottom: bannersY + rows * BANNER_PITCH - (BANNER_PITCH - BANNER_H) };
}

/* -------------------------------------------------------------------------- */
/*  Lista: una tarjeta por partida                                             */
/* -------------------------------------------------------------------------- */

function lobbyPanel(ctx: Ctx, game: LiveGameCard, y: number, height: number): string {
	const out: string[] = [];
	const gap = 8;
	const blockH = LOBBY_ICON * 2 + 34;
	const top = y + Math.max(0, (height - blockH) / 2);

	const row = (players: readonly LivePlayer[], rowY: number, border: string) => {
		const glows: string[] = [];
		const icons: string[] = [];

		players.slice(0, 5).forEach((player, index) => {
			const px = LOBBY_X + index * (LOBBY_ICON + gap);
			const id = nextId('nllb');
			const href = player.championKey ? ctx.remote.get(ctx.urls.champion(player.championKey)) : null;

			if (player.tracked) {
				glows.push(`<defs><filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5"/></filter></defs><rect x="${px}" y="${rowY}" width="${LOBBY_ICON}" height="${LOBBY_ICON}" rx="11" fill="${ACCENT}" opacity="0.65" filter="url(#${id})"/>`);
			}

			icons.push(image(href, px, rowY, LOBBY_ICON, LOBBY_ICON, { radius: 10, fallbackFill: '#1a1d2b', fallbackLetter: '?' }));
			icons.push(`<rect x="${px + 1}" y="${rowY + 1}" width="${LOBBY_ICON - 2}" height="${LOBBY_ICON - 2}" rx="9.5" fill="none" stroke="${player.tracked ? ACCENT : border}" stroke-opacity="${player.tracked ? 1 : 0.6}" stroke-width="${player.tracked ? 2.6 : 1.5}"/>`);
		});

		out.push(glows.join('') + icons.join(''));
	};

	row(game.allies, top, ALLY);
	out.push(text(LOBBY_X + (5 * LOBBY_ICON + 4 * gap) / 2, top + LOBBY_ICON + 23, 'VS', { size: 14, weight: 600, fill: C.faint, anchor: 'middle', spacing: 2 }));
	row(game.enemies, top + LOBBY_ICON + 34, ENEMY);

	return out.join('');
}

function gameCard(ctx: LiveCtx, game: LiveGameCard, y: number): { svg: string; height: number } {
	const out: string[] = [];
	const hasLobby = !game.arena && game.allies.length > 0;
	const shown = game.members.slice(0, MAX_MEMBERS_SHOWN);
	const lane = game.members.some((player) => player.position !== null);
	const columns = hasLobby ? 1 : 2;
	const rows = Math.ceil(shown.length / columns);
	const membersH = rows * BANNER_PITCH - (BANNER_PITCH - BANNER_H);
	const lobbyH = LOBBY_ICON * 2 + 34;
	const bodyH = hasLobby ? Math.max(membersH, lobbyH) : membersH;
	const height = TOP_BAR_H + BODY_PAD + bodyH + BODY_PAD + (game.members.length > shown.length ? 18 : 0);
	const glow = nextId('nlgd');

	out.push(`<defs><radialGradient id="${glow}"><stop offset="0" stop-color="${LIVE}" stop-opacity="0.35"/><stop offset="1" stop-color="${LIVE}" stop-opacity="0"/></radialGradient></defs>`);
	out.push(cardRect(y, height));

	// Barra superior: punto "en vivo", cola, tiempo y elo promedio
	out.push(`<circle cx="54" cy="${y + 33}" r="13" fill="url(#${glow})"/><circle cx="54" cy="${y + 33}" r="5.5" fill="${LIVE}"/>`);
	const label = fitText(game.queueLabel, 30, 360, 'rajdhani', 20);
	out.push(text(76, y + 43, label.content, { font: 'rajdhani', size: label.size, weight: 700, fill: C.strong }));

	const clock = elapsed(game, ctx.now);
	const pillW = Math.max(72, textWidth(clock, 20, 'rajdhani') + 32);
	const pillX = 76 + textWidth(label.content, label.size, 'rajdhani') + 16;
	out.push(pillShape(pillX, y + 19, pillW, 30, '#2a1216', '#6b2a31'));
	out.push(text(pillX + pillW / 2, y + 40, clock, { font: 'rajdhani', size: 20, weight: 700, fill: LIVE_SOFT, anchor: 'middle' }));

	const count = game.members.length;
	const countText = `${count} ${count === 1 ? 'jugador' : 'jugadores'} del servidor`;
	out.push(text(1148, y + 40, countText, { size: 15, fill: C.muted, anchor: 'end' }));

	if (game.average) {
		const rank = asRank(game.average.rank);
		const parts = tierParts(rank);
		const chipW = 20 + 30 + 8 + textWidth(parts.detail, 20, 'rajdhani') + 10 + textWidth(`≈ ${game.average.rank.lp} LP`, 14) + 18;
		const chipX = 1148 - textWidth(countText, 15) - 22 - chipW;
		out.push(pillShape(chipX, y + 17, chipW, 34, '#0e1018', '#262a3b'));
		out.push(crestImage(ctx, game.average.rank.tier, chipX + 12, y + 20, 30, 28));
		out.push(text(chipX + 50, y + 41, parts.detail, { font: 'rajdhani', size: 20, weight: 700, fill: tierColor(rank) }));
		out.push(text(chipX + 50 + textWidth(parts.detail, 20, 'rajdhani') + 10, y + 40, `≈ ${game.average.rank.lp} LP`, { size: 14, fill: C.soft }));
	}
	out.push(line(36, y + TOP_BAR_H, 1164, y + TOP_BAR_H));

	// Usuarios del bot
	const bodyY = y + TOP_BAR_H + BODY_PAD;
	const bannerW = hasLobby ? LIST_BANNER_W : COL_W;
	const placed = shown.map((player, index) => {
		const column = hasLobby ? 0 : index % 2;
		const row = hasLobby ? index : Math.floor(index / 2);
		const bx = column === 0 ? COL_LEFT : COL_RIGHT;
		const side = null;
		return playerBanner(ctx, player, bx, bodyY + row * BANNER_PITCH, bannerW, BANNER_H, { side, lane });
	});
	out.push(placed.map((banner) => banner.glow).join('') + placed.map((banner) => banner.body).join(''));

	if (game.members.length > shown.length) {
		out.push(text(36 + bannerW, bodyY + membersH + 14, `+${game.members.length - shown.length} más`, { size: 14, fill: C.faint, anchor: 'end' }));
	}

	if (hasLobby) out.push(lobbyPanel(ctx, game, bodyY, bodyH));

	return { svg: out.join(''), height };
}

/* -------------------------------------------------------------------------- */
/*  Documento                                                                  */
/* -------------------------------------------------------------------------- */

function buildSvg(data: NowLiveRenderData, ctx: LiveCtx): string {
	const parts: string[] = [header(ctx, data)];
	let y = CARDS_TOP;

	const detailGame = data.detail ? data.games[0] : undefined;
	if (detailGame && !detailGame.arena && detailGame.allies.length > 0) {
		const body = detailBody(ctx, detailGame, y + 2);
		parts.push(body.svg);
		y = body.bottom + 22;
	} else {
		for (const game of data.games) {
			const card = gameCard(ctx, game, y);
			parts.push(card.svg);
			y += card.height + CARD_GAP;
		}
	}

	// Avisos al pie de la lista
	const notes: string[] = [];
	if (data.hiddenGames > 0) notes.push(`y ${data.hiddenGames} ${data.hiddenGames === 1 ? 'partida más' : 'partidas más'}`);
	if (data.unchecked > 0) notes.push(`no llegué a revisar a ${data.unchecked} ${data.unchecked === 1 ? 'miembro' : 'miembros'}, probá de nuevo en un momento`);
	if (notes.length) {
		parts.push(text(600, y + 14, notes.join(' · '), { size: 15, fill: C.faint, anchor: 'middle' }));
		y += 34;
	}

	const footerY = y + 28;
	parts.push(footer(ctx, footerY));

	const height = footerY + 38;
	const bg = nextId('nlbg');

	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
<defs><linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.pageTop}"/><stop offset="1" stop-color="${C.pageBottom}"/></linearGradient></defs>
<rect width="${WIDTH}" height="${height}" fill="url(#${bg})"/>
${parts.join('\n')}
</svg>`;
}


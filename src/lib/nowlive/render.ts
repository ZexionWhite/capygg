import { dataDragonVersion, ddragonUrls, localImage, rankEmblemPath, remoteImageAny } from '../profile/assets.js';
import { nextId } from '../profile/icons.js';
import { C, image, line, pillShape, rasterize, text, textWidth, tierColor, type ProfileRank } from '../profile/render.js';
import { formatClock } from '../profile/stats.js';
import { CARD_W, CARD_X, cardRect, crestImage, fitText, footer, iconGroup, minicrestPath, tierParts, WIDTH, type Ctx } from '../leaderboard/render.js';

/* -------------------------------------------------------------------------- */
/*  Datos que recibe el render                                                 */
/* -------------------------------------------------------------------------- */

export interface LiveRank {
	tier: string;
	division: string;
	lp: number;
}

/** Miembro del servidor que está jugando. */
export interface LiveMember {
	/** Nombre de Discord (ya sin emojis). */
	displayName: string;
	gameName: string;
	tagLine: string;
	/** Id de Data Dragon del campeón (nombre del archivo del ícono). Vacío si no se pudo resolver. */
	championKey: string;
	championName: string;
	rank: LiveRank | null;
}

/** Jugador del lobby (cualquiera de los 10). */
export interface LiveLobbyPlayer {
	championKey: string;
	championName: string;
	riotId: string | null;
	tracked: boolean;
}

export interface LiveGameCard {
	queueLabel: string;
	/** Inicio en ms desde epoch, o `null` si la partida todavía está cargando. */
	startedAt: number | null;
	arena: boolean;
	members: LiveMember[];
	/** Equipo del primer miembro. Vacío en Arena. */
	allies: LiveLobbyPlayer[];
	enemies: LiveLobbyPlayer[];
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
	/** Muestra los 10 jugadores con su Riot ID (cuando se consulta a una sola persona). */
	detail: boolean;
	now?: Date;
}

/* -------------------------------------------------------------------------- */
/*  Constantes de diseño                                                       */
/* -------------------------------------------------------------------------- */

const LIVE = '#ff5d6c';
const LIVE_SOFT = '#ff8a94';
const ACCENT = '#a58cff';
const ALLY_BORDER = '#3b66b8';
const ENEMY_BORDER = '#a8444d';

const HEADER_TOP = 15;
const HEADER_H = 200;
const CARDS_TOP = HEADER_TOP + HEADER_H + 20;
const CARD_GAP = 16;

const TOP_BAR_H = 64;
const BODY_PAD = 16;
const ROW_H = 60;
const ROW_PITCH = 66;
const LOBBY_MIN_H = 140;
const ROSTER_ROW = 44;

/* -------------------------------------------------------------------------- */
/*  Punto de entrada                                                           */
/* -------------------------------------------------------------------------- */

export async function renderNowLiveImage(data: NowLiveRenderData): Promise<Buffer> {
	const version = await dataDragonVersion();
	const urls = ddragonUrls(version);

	const champions = new Set<string>();
	const tiers = new Set<string>(['UNRANKED']);
	for (const game of data.games) {
		for (const member of game.members) {
			if (member.championKey) champions.add(member.championKey);
			if (member.rank) tiers.add(member.rank.tier.toUpperCase());
		}
		for (const player of [...game.allies, ...game.enemies]) if (player.championKey) champions.add(player.championKey);
	}

	const remote = new Map<string, string | null>();
	const local = new Map<string, string | null>();

	await Promise.all([
		...[...champions].map(async (key) => remote.set(urls.champion(key), await remoteImageAny([urls.champion(key)]))),
		...[...tiers].map(async (tier) => {
			local.set(`emblem:${tier}`, await localImage(rankEmblemPath(tier), { size: 320 }));
			local.set(`crest:${tier}`, await localImage(minicrestPath(tier), { size: 128 }));
		}),
		localImage('brand/capygg.png', { size: 128 }).then((value) => local.set('logo', value))
	]);

	return rasterize(buildSvg(data, { remote, local, urls, now: data.now ?? new Date() }));
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function championIcon(ctx: Ctx, key: string, x: number, y: number, size: number, radius: number): string {
	const href = key ? ctx.remote.get(ctx.urls.champion(key)) : null;
	return image(href, x, y, size, size, { radius, fallbackFill: '#1a1d2b', fallbackLetter: '?' });
}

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

/* -------------------------------------------------------------------------- */
/*  Header                                                                     */
/* -------------------------------------------------------------------------- */

function header(data: NowLiveRenderData): string {
	const out: string[] = [];
	const clip = nextId('nlhdr');
	const glow = nextId('nlglow');
	const iconGrad = nextId('nlic');

	out.push(`<defs>
		<clipPath id="${clip}"><rect x="${CARD_X}" y="${HEADER_TOP}" width="${CARD_W}" height="${HEADER_H}" rx="16"/></clipPath>
		<radialGradient id="${glow}" gradientUnits="userSpaceOnUse" cx="1010" cy="110" r="360"><stop offset="0" stop-color="${LIVE}" stop-opacity="0.22"/><stop offset="1" stop-color="${LIVE}" stop-opacity="0"/></radialGradient>
		<linearGradient id="${iconGrad}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9aa3"/><stop offset="1" stop-color="#e5384a"/></linearGradient>
	</defs>`);

	out.push(`<rect x="${CARD_X}" y="${HEADER_TOP}" width="${CARD_W}" height="${HEADER_H}" rx="16" fill="${C.card}"/>`);
	out.push(`<g clip-path="url(#${clip})"><rect x="${CARD_X}" y="${HEADER_TOP}" width="${CARD_W}" height="${HEADER_H}" fill="url(#${glow})"/></g>`);
	out.push(`<rect x="${CARD_X + 0.5}" y="${HEADER_TOP + 0.5}" width="${CARD_W - 1}" height="${HEADER_H - 1}" rx="15.5" fill="none" stroke="${C.cardBorder}"/>`);

	out.push(text(47, 46, 'LEAGUE PROFILE / EN VIVO', { size: 14, weight: 500, fill: '#6c7189', spacing: 2.4 }));
	out.push(liveIcon(54, 66, 104, `url(#${iconGrad})`));
	out.push(text(184, 126, 'Now Live', { font: 'rajdhani', size: 72, weight: 700, fill: '#e6e9f8' }));

	const prefix = data.detail ? 'Detalle de la partida en ' : 'Quién está en partida en ';
	const guild = fitText(data.guildName, 28, Math.max(120, 560 - textWidth(prefix, 28, 'rajdhani')), 'rajdhani', 18);
	out.push(text(186, 168, `${prefix}${guild.content}`, { font: 'rajdhani', size: guild.size, weight: 500, fill: '#8a90aa' }));

	// Contador a la derecha
	out.push(text(1140, 122, String(data.livePlayers), { font: 'rajdhani', size: 84, weight: 700, fill: LIVE_SOFT, anchor: 'end' }));
	out.push(text(1140, 152, data.livePlayers === 1 ? 'JUGADOR EN PARTIDA' : 'JUGADORES EN PARTIDA', { size: 13.5, weight: 500, fill: '#7b8199', spacing: 2.2, anchor: 'end' }));
	const gamesCount = data.games.length + data.hiddenGames;
	out.push(text(1140, 178, `${gamesCount} ${gamesCount === 1 ? 'partida' : 'partidas'}`, { size: 15, fill: C.soft, anchor: 'end' }));

	return out.join('');
}

/* -------------------------------------------------------------------------- */
/*  Tarjeta de partida                                                         */
/* -------------------------------------------------------------------------- */

function memberRow(ctx: Ctx, member: LiveMember, x: number, y: number, width: number): string {
	const out: string[] = [];
	const color = member.rank ? tierColor(asRank(member.rank)) : tierColor(undefined);

	out.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${ROW_H - 1}" rx="12" fill="${C.panel}" stroke="${C.panelBorder}"/>`);

	// Campeón con aro del color del elo
	const cx = x + 16 + 23;
	const cy = y + ROW_H / 2;
	out.push(image(member.championKey ? ctx.remote.get(ctx.urls.champion(member.championKey)) : null, cx - 23, cy - 23, 46, 46, { circle: true, fallbackFill: '#1a1d2b', fallbackLetter: '?' }));
	out.push(`<circle cx="${cx}" cy="${cy}" r="22.5" fill="none" stroke="${color}" stroke-width="2.5"/>`);

	const name = fitText(member.displayName, 21, 250, 'inter', 15);
	out.push(text(x + 74, y + 28, name.content, { size: name.size, weight: 600, fill: C.strong }));
	const riotId = fitText(`${member.gameName}#${member.tagLine}`, 14.5, 250, 'inter', 12);
	out.push(text(x + 74, y + 48, riotId.content, { size: riotId.size, fill: C.faint }));

	out.push(text(x + 360, y + 25, 'CAMPEÓN', { size: 11.5, weight: 500, fill: C.faint, spacing: 1.8 }));
	const champion = fitText(member.championName, 25, 190, 'rajdhani', 16);
	out.push(text(x + 360, y + 49, champion.content, { font: 'rajdhani', size: champion.size, weight: 700, fill: C.strong }));

	// Elo (el último que guardó el bot, sin consultar a Riot de nuevo)
	const rankX = x + width - 190;
	out.push(crestImage(ctx, member.rank?.tier ?? 'UNRANKED', rankX, y + 10, 40, 40));
	if (member.rank) {
		const parts = tierParts(asRank(member.rank));
		out.push(text(rankX + 50, y + 29, parts.detail, { font: 'rajdhani', size: 24, weight: 700, fill: color }));
		out.push(text(rankX + 50, y + 49, `${member.rank.lp} LP`, { size: 14, fill: C.soft }));
	} else {
		out.push(text(rankX + 50, y + 36, 'Sin rango', { font: 'rajdhani', size: 22, weight: 600, fill: C.muted }));
	}

	return out.join('');
}

function lobbyGrid(ctx: Ctx, game: LiveGameCard, x: number, y: number, height: number): string {
	const out: string[] = [];
	const size = 50;
	const gap = 11;
	const startX = x + 12;
	const blockH = size * 2 + 34;
	const top = y + Math.max(0, (height - blockH) / 2);

	const row = (players: LiveLobbyPlayer[], rowY: number, border: string) => {
		players.slice(0, 5).forEach((player, index) => {
			const px = startX + index * (size + gap);
			out.push(championIcon(ctx, player.championKey, px, rowY, size, 10));
			out.push(`<rect x="${px + 1}" y="${rowY + 1}" width="${size - 2}" height="${size - 2}" rx="9" fill="none" stroke="${player.tracked ? ACCENT : border}" stroke-width="${player.tracked ? 3 : 1.5}"/>`);
		});
	};

	row(game.allies, top, ALLY_BORDER);
	out.push(text(startX + (5 * size + 4 * gap) / 2, top + size + 22, 'VS', { size: 14, weight: 600, fill: C.faint, anchor: 'middle', spacing: 2 }));
	row(game.enemies, top + size + 34, ENEMY_BORDER);

	return out.join('');
}

function roster(ctx: Ctx, game: LiveGameCard, y: number): string {
	const out: string[] = [];
	const columns: Array<{ label: string; players: LiveLobbyPlayer[]; x: number; border: string }> = [
		{ label: 'EQUIPO ALIADO', players: game.allies, x: 36, border: ALLY_BORDER },
		{ label: 'EQUIPO RIVAL', players: game.enemies, x: 612, border: ENEMY_BORDER }
	];

	for (const column of columns) {
		out.push(text(column.x + 4, y + 18, column.label, { size: 13, weight: 500, fill: '#7b8199', spacing: 2.2 }));
		column.players.slice(0, 5).forEach((player, index) => {
			const ry = y + 32 + index * ROSTER_ROW;
			out.push(`<rect x="${column.x + 0.5}" y="${ry + 0.5}" width="551" height="${ROSTER_ROW - 7}" rx="10" fill="${player.tracked ? '#15122b' : C.panel}" stroke="${player.tracked ? ACCENT : C.panelBorder}"/>`);
			out.push(championIcon(ctx, player.championKey, column.x + 6, ry + 4, 28, 7));
			out.push(`<rect x="${column.x + 6.5}" y="${ry + 4.5}" width="27" height="27" rx="6.5" fill="none" stroke="${column.border}"/>`);
			const label = fitText(player.riotId ?? player.championName, 16, 330, 'inter', 12);
			out.push(text(column.x + 46, ry + 24, label.content, { size: label.size, weight: player.tracked ? 600 : 400, fill: player.tracked ? C.strong : C.soft }));
			out.push(text(column.x + 540, ry + 24, player.championName, { font: 'rajdhani', size: 18, weight: 600, fill: C.muted, anchor: 'end' }));
		});
	}

	return out.join('');
}

function gameHeight(game: LiveGameCard, detail: boolean): number {
	const members = Math.min(game.members.length, 6);
	const membersH = members * ROW_PITCH - (ROW_PITCH - ROW_H);
	const hasLobby = !game.arena && game.allies.length > 0;

	if (detail && hasLobby) return TOP_BAR_H + BODY_PAD + membersH + 14 + 32 + 5 * ROSTER_ROW + BODY_PAD - 6;
	if (hasLobby) return TOP_BAR_H + BODY_PAD + Math.max(membersH, LOBBY_MIN_H) + BODY_PAD;
	return TOP_BAR_H + BODY_PAD + membersH + BODY_PAD;
}

function gameCard(ctx: Ctx, game: LiveGameCard, y: number, detail: boolean): { svg: string; height: number } {
	const out: string[] = [];
	const height = gameHeight(game, detail);
	const hasLobby = !game.arena && game.allies.length > 0;
	const glow = nextId('nlgd');

	out.push(`<defs><radialGradient id="${glow}"><stop offset="0" stop-color="${LIVE}" stop-opacity="0.35"/><stop offset="1" stop-color="${LIVE}" stop-opacity="0"/></radialGradient></defs>`);
	out.push(cardRect(y, height));

	// Barra superior: punto "en vivo", cola y tiempo
	out.push(`<circle cx="54" cy="${y + 33}" r="13" fill="url(#${glow})"/><circle cx="54" cy="${y + 33}" r="5.5" fill="${LIVE}"/>`);
	const label = fitText(game.queueLabel, 30, 420, 'rajdhani', 20);
	out.push(text(76, y + 43, label.content, { font: 'rajdhani', size: label.size, weight: 700, fill: C.strong }));

	const clock = elapsed(game, ctx.now);
	const pillW = Math.max(72, textWidth(clock, 20, 'rajdhani') + 32);
	const pillX = 76 + textWidth(label.content, label.size, 'rajdhani') + 16;
	out.push(pillShape(pillX, y + 19, pillW, 30, '#2a1216', '#6b2a31'));
	out.push(text(pillX + pillW / 2, y + 40, clock, { font: 'rajdhani', size: 20, weight: 700, fill: LIVE_SOFT, anchor: 'middle' }));

	const count = game.members.length;
	out.push(text(1148, y + 40, `${count} ${count === 1 ? 'jugador' : 'jugadores'} del servidor`, { size: 15, fill: C.muted, anchor: 'end' }));
	out.push(line(36, y + TOP_BAR_H, 1164, y + TOP_BAR_H));

	// Miembros
	const bodyY = y + TOP_BAR_H + BODY_PAD;
	const shown = game.members.slice(0, 6);
	const rowWidth = hasLobby && !detail ? 770 : 1128;
	shown.forEach((member, index) => out.push(memberRow(ctx, member, 36, bodyY + index * ROW_PITCH, rowWidth)));

	if (game.members.length > shown.length) {
		out.push(text(36 + rowWidth, bodyY + shown.length * ROW_PITCH - 2, `+${game.members.length - shown.length} más`, { size: 14, fill: C.faint, anchor: 'end' }));
	}

	// Lobby: íconos al costado, o plantilla completa si se consultó a una sola persona
	if (hasLobby && !detail) {
		const bodyH = height - TOP_BAR_H - BODY_PAD * 2;
		out.push(lobbyGrid(ctx, game, 830, bodyY, bodyH));
	} else if (hasLobby && detail) {
		const rosterY = bodyY + shown.length * ROW_PITCH - (ROW_PITCH - ROW_H) + 14;
		out.push(line(36, rosterY - 4, 1164, rosterY - 4));
		out.push(roster(ctx, game, rosterY));
	}

	return { svg: out.join(''), height };
}

/* -------------------------------------------------------------------------- */
/*  Documento                                                                  */
/* -------------------------------------------------------------------------- */

function buildSvg(data: NowLiveRenderData, ctx: Ctx): string {
	const parts: string[] = [header(data)];

	let y = CARDS_TOP;
	for (const game of data.games) {
		const card = gameCard(ctx, game, y, data.detail);
		parts.push(card.svg);
		y += card.height + CARD_GAP;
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

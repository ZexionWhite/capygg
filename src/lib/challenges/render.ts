import { fitText, type Ctx } from '../leaderboard/render.js';
import { dataDragonVersion, ddragonUrls, localImage, remoteImageAny } from '../profile/assets.js';
import { nextId, vectorIcon } from '../profile/icons.js';
import { C, image, line, pillShape, rasterize, text, textWidth } from '../profile/render.js';
import { BONUS_BY_POSITION } from './engine.js';
import { formatDayMonth, formatTimeLeft } from './time.js';

/* -------------------------------------------------------------------------- */
/*  Datos                                                                      */
/* -------------------------------------------------------------------------- */

export interface BoardChallenge {
	title: string;
	description: string;
	basePoints: number;
	target: number;
	/** Solo en el desafío del campeón de la semana. */
	championKey?: string;
	completedBy: number;
}

export interface BoardData {
	guildName: string;
	weekStart: Date;
	weekEnd: Date;
	challenges: BoardChallenge[];
	/** Miembros verificados que pueden participar. */
	participants: number;
	now?: Date;
}

export interface PodiumFinisher {
	displayName: string;
	profileIconId: number;
	position: number;
	bonus: number;
}

export interface PodiumChallenge {
	title: string;
	basePoints: number;
	finishers: PodiumFinisher[];
}

export interface PodiumData {
	guildName: string;
	weekStart: Date;
	weekEnd: Date;
	challenges: PodiumChallenge[];
	now?: Date;
}

export interface RankingEntry {
	position: number;
	displayName: string;
	gameName: string;
	tagLine: string;
	profileIconId: number;
	points: number;
	completed: number;
	podiums: number;
}

export interface RankingData {
	guildName: string;
	/** "Diciembre 2026" */
	monthLabel: string;
	/** "Se reinicia el 1 de enero" */
	resetLabel: string;
	entries: RankingEntry[];
	/** Cuántos tienen puntos este mes (puede ser más que los que entran en la imagen). */
	totalParticipants: number;
	/** Resumen del mes que terminó. */
	final: boolean;
}

export interface PersonalChallenge {
	title: string;
	description: string;
	basePoints: number;
	target: number;
	progress: number;
	completed: boolean;
	position: number | null;
	points: number;
	championKey?: string;
}

export interface PersonalData {
	displayName: string;
	gameName: string;
	tagLine: string;
	profileIconId: number;
	weekStart: Date;
	weekEnd: Date;
	challenges: PersonalChallenge[];
	weekPoints: number;
	monthPoints: number;
	monthLabel: string;
	monthPosition: number | null;
	monthParticipants: number;
	now?: Date;
}

/* -------------------------------------------------------------------------- */
/*  Diseño                                                                     */
/* -------------------------------------------------------------------------- */

const WIDTH = 1000;
const MARGIN = 48;
const HEADER_H = 150;
const ACCENT = '#a58cff';
const SUCCESS = '#4ade80';
const GOLD = '#f0c24b';
const SILVER = '#c9cde0';
const BRONZE = '#d18b4f';

/** Color de la insignia de puntos: cuanto más vale, más llamativo. */
const POINT_COLORS: Record<number, string> = { 1: '#8a90aa', 2: '#4d8bff', 3: ACCENT, 4: '#f0b43c', 5: '#ff7a59' };
const pointColor = (points: number) => POINT_COLORS[Math.min(5, Math.max(1, points))] ?? ACCENT;

function medalColor(position: number): string {
	if (position === 1) return GOLD;
	if (position === 2) return SILVER;
	if (position === 3) return BRONZE;
	return '#7b8199';
}

/** Parte un texto en renglones que entren en el ancho; el último se corta con "…" si sobra. */
function wrapLines(content: string, size: number, maxWidth: number, maxLines: number, font: 'inter' | 'rajdhani' = 'inter'): string[] {
	const words = content.split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let current = '';

	for (const word of words) {
		const candidate = current ? `${current} ${word}` : word;
		if (textWidth(candidate, size, font) <= maxWidth || !current) {
			current = candidate;
			continue;
		}
		lines.push(current);
		current = word;
	}
	if (current) lines.push(current);

	if (lines.length > maxLines) {
		const kept = lines.slice(0, maxLines);
		kept[maxLines - 1] = fitText(`${kept[maxLines - 1]} …`, size, maxWidth, font, size).content;
		return kept;
	}
	return lines;
}

interface HeaderOptions {
	label: string;
	title: string;
	subtitle: string;
	accent: string;
	right?: { big: string; caption: string; small?: string };
	chip?: { label: string; color: string; fill: string };
}

function header(options: HeaderOptions): string {
	const out: string[] = [];
	const glow = nextId('chglow');
	const clip = nextId('chclip');

	out.push(`<defs>
		<clipPath id="${clip}"><rect x="16" y="16" width="${WIDTH - 32}" height="${HEADER_H}" rx="18"/></clipPath>
		<radialGradient id="${glow}" gradientUnits="userSpaceOnUse" cx="820" cy="90" r="340"><stop offset="0" stop-color="${options.accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${options.accent}" stop-opacity="0"/></radialGradient>
	</defs>`);
	out.push(`<rect x="16" y="16" width="${WIDTH - 32}" height="${HEADER_H}" rx="18" fill="${C.card}"/>`);
	out.push(`<g clip-path="url(#${clip})"><rect x="16" y="16" width="${WIDTH - 32}" height="${HEADER_H}" fill="url(#${glow})"/></g>`);
	out.push(`<rect x="16.5" y="16.5" width="${WIDTH - 33}" height="${HEADER_H - 1}" rx="17.5" fill="none" stroke="${C.cardBorder}"/>`);

	out.push(text(MARGIN, 52, options.label, { size: 13.5, weight: 500, fill: '#6c7189', spacing: 2.4 }));
	const title = fitText(options.title, 58, 540, 'rajdhani', 34);
	out.push(text(MARGIN, 112, title.content, { font: 'rajdhani', size: title.size, weight: 700, fill: '#e6e9f8' }));
	const subtitle = fitText(options.subtitle, 21, 540, 'rajdhani', 15);
	out.push(text(MARGIN, 144, subtitle.content, { font: 'rajdhani', size: subtitle.size, weight: 500, fill: '#8a90aa' }));

	if (options.right) {
		out.push(text(952, 108, options.right.big, { font: 'rajdhani', size: 62, weight: 700, fill: options.accent, anchor: 'end' }));
		out.push(text(952, 132, options.right.caption, { size: 12.5, weight: 500, fill: '#7b8199', spacing: 2.2, anchor: 'end' }));
		if (options.right.small) out.push(text(952, 153, options.right.small, { size: 14, fill: C.soft, anchor: 'end' }));
	}

	if (options.chip) {
		const width = textWidth(options.chip.label, 14, 'rajdhani', 1.8) + 30;
		out.push(pillShape(952 - width, 30, width, 26, options.chip.fill, options.chip.color));
		out.push(text(952 - width / 2, 48, options.chip.label, { font: 'rajdhani', size: 14, weight: 700, fill: options.chip.color, spacing: 1.8, anchor: 'middle' }));
	}

	return out.join('');
}

/** Insignia redonda con los puntos base del desafío. */
function pointsBadge(cx: number, cy: number, points: number, completed = false): string {
	const color = completed ? SUCCESS : pointColor(points);
	return [
		`<circle cx="${cx}" cy="${cy}" r="30" fill="#0e1018" stroke="${color}" stroke-width="3"/>`,
		text(cx, cy + 6, String(points), { font: 'rajdhani', size: 30, weight: 700, fill: color, anchor: 'middle' }),
		text(cx, cy + 21, 'PTS', { size: 9.5, weight: 600, fill: '#6c7189', spacing: 1.4, anchor: 'middle' })
	].join('');
}

function panel(x: number, y: number, w: number, h: number, options: { fill?: string; stroke?: string } = {}): string {
	return `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="14" fill="${options.fill ?? C.panel}" stroke="${options.stroke ?? C.panelBorder}"/>`;
}

function footerBlock(ctx: Ctx, y: number, note?: string): { svg: string; height: number } {
	const out: string[] = [];
	const logo = ctx.local.get('logo');
	if (note) out.push(text(MARGIN, y, note, { size: 13.5, fill: '#6c7189' }));
	out.push(text(MARGIN, y + 30, 'DATA FROM RIOT GAMES API', { size: 11.5, fill: '#4c5068', spacing: 1.6 }));
	out.push(text(952, y + 33, 'CapyGG', { size: 17, weight: 600, fill: '#c9cde0', anchor: 'end' }));
	const logoX = 952 - textWidth('CapyGG', 17) - 34;
	out.push(logo ? `<image xlink:href="${logo}" x="${logoX}" y="${y + 15}" width="28" height="24" preserveAspectRatio="xMidYMid meet"/>` : vectorIcon('capybara', logoX, y + 14, 26));
	return { svg: out.join(''), height: y + 56 };
}

function wrapDocument(parts: string[], height: number): string {
	const bg = nextId('chbg');
	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
<defs><linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.pageTop}"/><stop offset="1" stop-color="${C.pageBottom}"/></linearGradient></defs>
<rect width="${WIDTH}" height="${height}" fill="url(#${bg})"/>
${parts.join('\n')}
</svg>`;
}

async function loadContext(options: { champions?: string[]; icons?: number[] }): Promise<Ctx> {
	const version = await dataDragonVersion();
	const urls = ddragonUrls(version);
	const remote = new Map<string, string | null>();
	const local = new Map<string, string | null>();

	await Promise.all([
		...[...new Set(options.champions ?? [])].map(async (key) => remote.set(urls.champion(key), await remoteImageAny([urls.champion(key)]))),
		...[...new Set(options.icons ?? [])].map(async (iconId) => remote.set(urls.profileIcon(iconId), await remoteImageAny([urls.profileIcon(iconId), urls.profileIconFallback(iconId)]))),
		localImage('brand/capygg.png', { size: 128 }).then((href) => local.set('logo', href))
	]);

	return { remote, local, urls, now: new Date() };
}

function championIcon(ctx: Ctx, key: string | undefined, x: number, y: number, size: number): string {
	return image(key ? ctx.remote.get(ctx.urls.champion(key)) : null, x, y, size, size, { radius: 10, fallbackFill: '#1a1d2b', fallbackLetter: '?' });
}

function profileIcon(ctx: Ctx, iconId: number, cx: number, cy: number, size: number, ring: string, fallback: string): string {
	const href = ctx.remote.get(ctx.urls.profileIcon(iconId));
	return [
		image(href, cx - size / 2, cy - size / 2, size, size, { circle: true, fallbackFill: '#1a1d2b', fallbackLetter: fallback.charAt(0).toUpperCase() }),
		`<circle cx="${cx}" cy="${cy}" r="${size / 2 - 0.5}" fill="none" stroke="${ring}" stroke-width="2.5"/>`
	].join('');
}

const weekLabel = (start: Date, end: Date) => `Del ${formatDayMonth(start)} al ${formatDayMonth(new Date(end.getTime() - 60_000))}`;

/** Leyenda del bonus de cada puesto ("1º +4", "2º +3", …), alineada a la derecha. */
function bonusLegend(right: number, y: number): string {
	const itemWidth = 66;
	return BONUS_BY_POSITION.map((bonus, index) => {
		const x = right - (BONUS_BY_POSITION.length - index) * itemWidth;
		return text(x, y, `${index + 1}º`, { font: 'rajdhani', size: 19, weight: 700, fill: medalColor(index + 1) }) + text(x + 24, y, `+${bonus}`, { font: 'rajdhani', size: 19, weight: 600, fill: '#dde2f3' });
	}).join('');
}

/* -------------------------------------------------------------------------- */
/*  1. Desafíos de la semana                                                   */
/* -------------------------------------------------------------------------- */

const BOARD_ROW_H = 96;
const BOARD_ROW_PITCH = 106;

export async function renderBoardImage(data: BoardData): Promise<Buffer> {
	const ctx = await loadContext({ champions: data.challenges.flatMap((challenge) => (challenge.championKey ? [challenge.championKey] : [])) });
	ctx.now = data.now ?? new Date();
	const left = formatTimeLeft(data.weekEnd, ctx.now);

	const parts: string[] = [
		header({
			label: 'LEAGUE PROFILE / CHALLENGES',
			title: 'Challenges',
			subtitle: `${weekLabel(data.weekStart, data.weekEnd)} · ${data.guildName}`,
			accent: ACCENT,
			right: { big: left.value, caption: `${left.unit} RESTANTES`, small: `${data.challenges.length} desafíos` }
		})
	];

	let y = 16 + HEADER_H + 20;
	for (const challenge of data.challenges) {
		parts.push(panel(MARGIN, y, 904, BOARD_ROW_H));
		parts.push(pointsBadge(MARGIN + 46, y + BOARD_ROW_H / 2, challenge.basePoints));

		const textX = challenge.championKey ? MARGIN + 154 : MARGIN + 94;
		if (challenge.championKey) parts.push(championIcon(ctx, challenge.championKey, MARGIN + 94, y + 22, 52));

		const textWidthMax = 936 - 232 - textX;
		const title = fitText(challenge.title, 26, textWidthMax, 'rajdhani', 17);
		parts.push(text(textX, y + 36, title.content, { font: 'rajdhani', size: title.size, weight: 700, fill: C.strong }));
		wrapLines(challenge.description, 15, textWidthMax, 2).forEach((lineText, index) => parts.push(text(textX, y + 59 + index * 19, lineText, { size: 15, fill: C.soft })));

		// Cuántos lo completaron
		const done = challenge.completedBy;
		const ratio = data.participants > 0 ? Math.min(1, done / data.participants) : 0;
		parts.push(text(936, y + 40, done === 0 ? 'Nadie lo completó' : `${done} ${done === 1 ? 'completó' : 'completaron'}`, { size: 14.5, fill: done === 0 ? C.faint : C.soft, anchor: 'end' }));
		parts.push(`<rect x="736" y="${y + 54}" width="200" height="8" rx="4" fill="#1a1d2b"/>`);
		if (ratio > 0) parts.push(`<rect x="736" y="${y + 54}" width="${Math.max(8, 200 * ratio).toFixed(1)}" height="8" rx="4" fill="${pointColor(challenge.basePoints)}"/>`);
		parts.push(text(936, y + 80, `Meta: ${challenge.target}`, { size: 13, fill: C.faint, anchor: 'end' }));

		y += BOARD_ROW_PITCH;
	}

	// Leyenda del bonus
	parts.push(line(MARGIN, y + 2, 952, y + 2));
	parts.push(text(MARGIN, y + 34, 'BONUS A LOS PRIMEROS EN COMPLETAR CADA DESAFÍO', { size: 12, weight: 500, fill: '#7b8199', spacing: 1.8 }));
	parts.push(bonusLegend(952, y + 34));

	const footer = footerBlock(ctx, y + 66);
	parts.push(footer.svg);
	return rasterize(wrapDocument(parts, footer.height));
}

/* -------------------------------------------------------------------------- */
/*  2. Primeros en completar                                                   */
/* -------------------------------------------------------------------------- */

const PODIUM_ROW_H = 118;
const PODIUM_ROW_PITCH = 128;
const CHIP_W = 112;
const CHIP_GAP = 8;

export async function renderPodiumImage(data: PodiumData): Promise<Buffer> {
	const ctx = await loadContext({ icons: data.challenges.flatMap((challenge) => challenge.finishers.map((finisher) => finisher.profileIconId)) });
	const completions = data.challenges.reduce((total, challenge) => total + challenge.finishers.length, 0);

	const parts: string[] = [
		header({
			label: 'LEAGUE PROFILE / PRIMEROS EN COMPLETAR',
			title: 'Los más rápidos',
			subtitle: `${weekLabel(data.weekStart, data.weekEnd)} · ${data.guildName}`,
			accent: GOLD,
			right: { big: String(completions), caption: completions === 1 ? 'PUESTO CON BONUS' : 'PUESTOS CON BONUS', small: `de ${data.challenges.length * BONUS_BY_POSITION.length} posibles` }
		})
	];

	let y = 16 + HEADER_H + 20;
	for (const challenge of data.challenges) {
		parts.push(panel(MARGIN, y, 904, PODIUM_ROW_H));
		parts.push(pointsBadge(MARGIN + 46, y + 44, challenge.basePoints));

		wrapLines(challenge.title, 18, 250, 2, 'rajdhani').forEach((lineText, index, all) =>
			parts.push(text(MARGIN + 16, y + (all.length === 1 ? 104 : 94) + index * 19, lineText, { font: 'rajdhani', size: 18, weight: 700, fill: C.strong }))
		);

		BONUS_BY_POSITION.forEach((bonus, index) => {
			const position = index + 1;
			const x = 344 + index * (CHIP_W + CHIP_GAP);
			const chipY = y + 12;
			const finisher = challenge.finishers.find((entry) => entry.position === position);
			const color = medalColor(position);

			if (!finisher) {
				parts.push(`<rect x="${x + 0.5}" y="${chipY + 0.5}" width="${CHIP_W - 1}" height="${PODIUM_ROW_H - 25}" rx="12" fill="none" stroke="#2c3042" stroke-width="1.5" stroke-dasharray="6 5"/>`);
				parts.push(text(x + 12, chipY + 26, `${position}º`, { font: 'rajdhani', size: 18, weight: 700, fill: '#4c5068' }));
				parts.push(text(x + CHIP_W - 12, chipY + 26, `+${bonus}`, { font: 'rajdhani', size: 18, weight: 700, fill: '#4c5068', anchor: 'end' }));
				parts.push(text(x + CHIP_W / 2, chipY + 66, 'Libre', { size: 14.5, fill: '#4c5068', anchor: 'middle' }));
				return;
			}

			parts.push(`<rect x="${x + 0.5}" y="${chipY + 0.5}" width="${CHIP_W - 1}" height="${PODIUM_ROW_H - 25}" rx="12" fill="#10111e" stroke="${color}" stroke-opacity="0.55"/>`);
			parts.push(text(x + 12, chipY + 26, `${position}º`, { font: 'rajdhani', size: 19, weight: 700, fill: color }));
			parts.push(text(x + CHIP_W - 12, chipY + 26, `+${bonus}`, { font: 'rajdhani', size: 19, weight: 700, fill: SUCCESS, anchor: 'end' }));
			parts.push(profileIcon(ctx, finisher.profileIconId, x + CHIP_W / 2, chipY + 56, 40, color, finisher.displayName));
			const name = fitText(finisher.displayName, 14.5, CHIP_W - 16, 'inter', 11);
			parts.push(text(x + CHIP_W / 2, chipY + 90, name.content, { size: name.size, weight: 600, fill: C.strong, anchor: 'middle' }));
		});

		y += PODIUM_ROW_PITCH;
	}

	const footer = footerBlock(ctx, y + 14, 'El orden sale de la hora en que terminó la partida que completó el desafío.');
	parts.push(footer.svg);
	return rasterize(wrapDocument(parts, footer.height));
}

/* -------------------------------------------------------------------------- */
/*  3. Ranking mensual                                                         */
/* -------------------------------------------------------------------------- */

const RANK_ROW_H = 68;
const RANK_ROW_PITCH = 76;

export async function renderRankingImage(data: RankingData): Promise<Buffer> {
	const ctx = await loadContext({ icons: data.entries.map((entry) => entry.profileIconId) });

	const parts: string[] = [
		header({
			label: 'LEAGUE PROFILE / RANKING',
			title: data.final ? 'Ranking final' : 'Ranking mensual',
			subtitle: `${data.monthLabel} · ${data.guildName}`,
			accent: GOLD,
			right: { big: String(data.totalParticipants), caption: data.totalParticipants === 1 ? 'JUGADOR CON PUNTOS' : 'JUGADORES CON PUNTOS', small: data.resetLabel },
			chip: data.final ? { label: 'MES CERRADO', color: GOLD, fill: '#2a220c' } : undefined
		})
	];

	let y = 16 + HEADER_H + 20;

	if (data.entries.length === 0) {
		parts.push(panel(MARGIN, y, 904, 120));
		parts.push(text(500, y + 66, 'Todavía nadie sumó puntos este mes', { font: 'rajdhani', size: 26, weight: 600, fill: C.muted, anchor: 'middle' }));
		parts.push(text(500, y + 94, 'Completá challenges para aparecer acá.', { size: 15, fill: C.faint, anchor: 'middle' }));
		y += 136;
	}

	for (const entry of data.entries) {
		const color = medalColor(entry.position);
		const top = entry.position <= 3;
		parts.push(panel(MARGIN, y, 904, RANK_ROW_H, { fill: entry.position === 1 ? '#1a1608' : C.panel, stroke: entry.position === 1 ? '#5c4a1a' : C.panelBorder }));

		parts.push(text(MARGIN + 44, y + 46, String(entry.position), { font: 'rajdhani', size: 34, weight: 700, fill: color, anchor: 'middle' }));
		parts.push(profileIcon(ctx, entry.profileIconId, MARGIN + 112, y + RANK_ROW_H / 2, 48, top ? color : '#3a3f55', entry.gameName));

		const name = fitText(entry.displayName, 22, 300, 'inter', 14);
		parts.push(text(MARGIN + 154, y + 30, name.content, { size: name.size, weight: 600, fill: C.strong }));
		const riotId = fitText(`${entry.gameName}#${entry.tagLine}`, 14, 300, 'inter', 11);
		parts.push(text(MARGIN + 154, y + 52, riotId.content, { size: riotId.size, fill: C.faint }));

		parts.push(text(580, y + 30, `${entry.completed} ${entry.completed === 1 ? 'completado' : 'completados'}`, { size: 15, fill: C.soft }));
		parts.push(text(580, y + 52, `${entry.podiums} ${entry.podiums === 1 ? 'podio' : 'podios'}`, { size: 14, fill: C.faint }));

		parts.push(text(936, y + 40, String(entry.points), { font: 'rajdhani', size: 38, weight: 700, fill: top ? color : '#dde2f3', anchor: 'end' }));
		parts.push(text(936, y + 58, 'PTS', { size: 11, weight: 600, fill: '#6c7189', spacing: 1.6, anchor: 'end' }));

		y += RANK_ROW_PITCH;
	}

	const hidden = data.totalParticipants - data.entries.length;
	const footer = footerBlock(ctx, y + 14, hidden > 0 ? `y ${hidden} ${hidden === 1 ? 'jugador más' : 'jugadores más'}` : undefined);
	parts.push(footer.svg);
	return rasterize(wrapDocument(parts, footer.height));
}

/* -------------------------------------------------------------------------- */
/*  4. Tu progreso (/challenges)                                               */
/* -------------------------------------------------------------------------- */

const PERSONAL_ROW_H = 84;
const PERSONAL_ROW_PITCH = 94;

export async function renderPersonalImage(data: PersonalData): Promise<Buffer> {
	const ctx = await loadContext({
		champions: data.challenges.flatMap((challenge) => (challenge.championKey ? [challenge.championKey] : [])),
		icons: [data.profileIconId]
	});
	ctx.now = data.now ?? new Date();

	const completedCount = data.challenges.filter((challenge) => challenge.completed).length;
	const position = data.monthPosition !== null ? `#${data.monthPosition} de ${data.monthParticipants} en el ranking` : 'Todavía sin puntos este mes';

	const parts: string[] = [
		header({
			label: 'LEAGUE PROFILE / TUS CHALLENGES',
			title: data.displayName,
			subtitle: `${weekLabel(data.weekStart, data.weekEnd)} · ${completedCount} de ${data.challenges.length} completados`,
			accent: ACCENT,
			right: { big: String(data.monthPoints), caption: `PTS EN ${data.monthLabel.split(' ')[0]!.toUpperCase()}`, small: position }
		})
	];

	let y = 16 + HEADER_H + 20;
	for (const challenge of data.challenges) {
		parts.push(panel(MARGIN, y, 904, PERSONAL_ROW_H, challenge.completed ? { fill: '#0d1a14', stroke: '#1f4a35' } : {}));
		parts.push(pointsBadge(MARGIN + 46, y + PERSONAL_ROW_H / 2, challenge.basePoints, challenge.completed));

		const textX = challenge.championKey ? MARGIN + 154 : MARGIN + 94;
		if (challenge.championKey) parts.push(championIcon(ctx, challenge.championKey, MARGIN + 94, y + 16, 52));
		const maxWidth = 640 - textX;

		const title = fitText(challenge.title, 24, maxWidth, 'rajdhani', 16);
		parts.push(text(textX, y + 34, title.content, { font: 'rajdhani', size: title.size, weight: 700, fill: C.strong }));
		const description = wrapLines(challenge.description, 14.5, maxWidth, 2);
		description.forEach((lineText, index) => parts.push(text(textX, y + 56 + index * 18, lineText, { size: 14.5, fill: C.soft })));

		if (challenge.completed) {
			parts.push(pillShape(780, y + 16, 156, 28, '#0f2418', SUCCESS));
			parts.push(text(858, y + 35, 'COMPLETADO', { font: 'rajdhani', size: 15, weight: 700, fill: SUCCESS, spacing: 1.6, anchor: 'middle' }));
			const place = challenge.position !== null ? `${challenge.position}º en llegar · ` : '';
			parts.push(text(936, y + 66, `${place}+${challenge.points} pts`, { size: 14.5, weight: 600, fill: C.strong, anchor: 'end' }));
		} else {
			const ratio = challenge.target > 0 ? Math.min(1, challenge.progress / challenge.target) : 0;
			parts.push(text(936, y + 34, `${challenge.progress}/${challenge.target}`, { font: 'rajdhani', size: 26, weight: 700, fill: challenge.progress > 0 ? '#dde2f3' : C.muted, anchor: 'end' }));
			parts.push(`<rect x="716" y="${y + 46}" width="220" height="8" rx="4" fill="#1a1d2b"/>`);
			if (ratio > 0) parts.push(`<rect x="716" y="${y + 46}" width="${Math.max(8, 220 * ratio).toFixed(1)}" height="8" rx="4" fill="${pointColor(challenge.basePoints)}"/>`);
			parts.push(text(936, y + 74, `${challenge.basePoints} pts + bonus`, { size: 13, fill: C.faint, anchor: 'end' }));
		}

		y += PERSONAL_ROW_PITCH;
	}

	// Resumen de la semana
	parts.push(line(MARGIN, y + 2, 952, y + 2));
	parts.push(text(MARGIN, y + 34, `Sumaste ${data.weekPoints} ${data.weekPoints === 1 ? 'punto' : 'puntos'} esta semana`, { font: 'rajdhani', size: 22, weight: 600, fill: '#dde2f3' }));
	parts.push(text(600, y + 33, 'BONUS', { size: 12, weight: 500, fill: '#7b8199', spacing: 1.8, anchor: 'end' }));
	parts.push(bonusLegend(952, y + 34));

	const footer = footerBlock(ctx, y + 62);
	parts.push(footer.svg);
	return rasterize(wrapDocument(parts, footer.height));
}

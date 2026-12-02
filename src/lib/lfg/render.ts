import { crestImage, fitText, minicrestPath, type Ctx } from '../leaderboard/render.js';
import { dataDragonVersion, ddragonUrls, localImage, positionIconPath, remoteImageAny } from '../profile/assets.js';
import { nextId, vectorIcon } from '../profile/icons.js';
import { C, image, pillShape, rasterize, text, textWidth, tierColor, tierName, winRate, type ProfileRank } from '../profile/render.js';
import type { PositionKey } from '../profile/stats.js';
import { LFG_QUEUES, laneLabel, type LfgQueue } from './constants.js';

export type LfgStatus = 'OPEN' | 'FULL' | 'CLOSED' | 'EXPIRED';

export interface LfgRenderMember {
	/** Nombre de Discord (ya sin emojis). */
	displayName: string;
	gameName: string;
	tagLine: string;
	profileIconId: number;
	rank: ProfileRank | null;
	/** Líneas principales, hasta 2. */
	positions: PositionKey[];
	isHost: boolean;
}

export interface LfgRenderData {
	queue: LfgQueue;
	kind: 'LFG' | 'DUO';
	slots: number;
	members: LfgRenderMember[];
	status: LfgStatus;
	guildName: string;
	/** Solo en dúos: la línea del que busca y la que busca. */
	duo?: { hostRole: string | null; seekRole: string };
	now?: Date;
}

const WIDTH = 1000;
const ACCENT = '#a58cff';
const SUCCESS = '#4ade80';
const HEADER_H = 150;
const TILE_H = 84;
const TILE_PITCH = 94;
const MARGIN = 48;

const POSITION_SHORT: Record<string, string> = { TOP: 'TOP', JUNGLE: 'JG', MID: 'MID', ADC: 'ADC', SUPPORT: 'SUP', FILL: 'FILL' };

export async function renderLfgImage(data: LfgRenderData): Promise<Buffer> {
	const version = await dataDragonVersion();
	const urls = ddragonUrls(version);

	const remote = new Map<string, string | null>();
	const local = new Map<string, string | null>();
	const tiers = new Set<string>(['UNRANKED']);
	const positions = new Set<PositionKey>();

	for (const member of data.members) {
		if (member.rank) tiers.add(member.rank.tier.toUpperCase());
		for (const position of member.positions) positions.add(position);
	}

	await Promise.all([
		...data.members.map(async (member) => {
			const url = urls.profileIcon(member.profileIconId);
			remote.set(url, await remoteImageAny([url, urls.profileIconFallback(member.profileIconId)]));
		}),
		...[...tiers].map(async (tier) => local.set(`crest:${tier}`, await localImage(minicrestPath(tier), { size: 128 }))),
		...[...positions].map(async (position) => local.set(`pos:${position}`, await localImage(positionIconPath(position), { size: 128 }))),
		localImage('brand/capygg.png', { size: 128 }).then((href) => local.set('logo', href))
	]);

	return rasterize(buildSvg(data, { remote, local, urls, now: data.now ?? new Date() }));
}

/* -------------------------------------------------------------------------- */

function statusChip(status: LfgStatus): { label: string; color: string; fill: string } {
	switch (status) {
		case 'OPEN':
			return { label: 'BUSCANDO', color: ACCENT, fill: '#17122e' };
		case 'FULL':
			return { label: 'COMPLETO', color: SUCCESS, fill: '#0f2418' };
		case 'CLOSED':
			return { label: 'CERRADA', color: '#8a90aa', fill: '#161826' };
		case 'EXPIRED':
			return { label: 'VENCIDA', color: '#8a90aa', fill: '#161826' };
	}
}

function header(data: LfgRenderData): string {
	const out: string[] = [];
	const chip = statusChip(data.status);
	const glow = nextId('lfgglow');
	const clip = nextId('lfgclip');
	const queue = LFG_QUEUES[data.queue];
	const open = data.status === 'OPEN';
	const accent = data.status === 'FULL' ? SUCCESS : open ? ACCENT : '#6c7189';

	out.push(`<defs>
		<clipPath id="${clip}"><rect x="16" y="16" width="${WIDTH - 32}" height="${HEADER_H}" rx="18"/></clipPath>
		<radialGradient id="${glow}" gradientUnits="userSpaceOnUse" cx="820" cy="90" r="340"><stop offset="0" stop-color="${accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
	</defs>`);
	out.push(`<rect x="16" y="16" width="${WIDTH - 32}" height="${HEADER_H}" rx="18" fill="${C.card}"/>`);
	out.push(`<g clip-path="url(#${clip})"><rect x="16" y="16" width="${WIDTH - 32}" height="${HEADER_H}" fill="url(#${glow})"/></g>`);
	out.push(`<rect x="16.5" y="16.5" width="${WIDTH - 33}" height="${HEADER_H - 1}" rx="17.5" fill="none" stroke="${C.cardBorder}"/>`);

	out.push(text(MARGIN, 52, data.kind === 'DUO' ? 'LEAGUE PROFILE / BUSCO DÚO' : 'LEAGUE PROFILE / BUSCO GRUPO', { size: 13.5, weight: 500, fill: '#6c7189', spacing: 2.4 }));

	const title = fitText(queue.label, 58, 520, 'rajdhani', 36);
	out.push(text(MARGIN, 112, title.content, { font: 'rajdhani', size: title.size, weight: 700, fill: '#e6e9f8' }));

	const subtitle =
		data.kind === 'DUO' && data.duo
			? `${data.duo.hostRole ? `${laneLabel(data.duo.hostRole)} busca` : 'Busca'} ${data.duo.seekRole === 'ANY' ? 'cualquier rol' : laneLabel(data.duo.seekRole)}`
			: `en ${data.guildName}`;
	const sub = fitText(subtitle, 22, 520, 'rajdhani', 16);
	out.push(text(MARGIN, 146, sub.content, { font: 'rajdhani', size: sub.size, weight: 500, fill: '#8a90aa' }));

	// Contador y estado
	const counter = `${data.members.length}/${data.slots}`;
	out.push(text(952, 116, counter, { font: 'rajdhani', size: 66, weight: 700, fill: accent === '#6c7189' ? '#8a90aa' : accent, anchor: 'end' }));
	out.push(text(952, 142, data.slots === 1 ? 'JUGADOR' : 'JUGADORES', { size: 12.5, weight: 500, fill: '#7b8199', spacing: 2.2, anchor: 'end' }));

	const chipW = textWidth(chip.label, 14, 'rajdhani', 1.8) + 30;
	out.push(pillShape(952 - chipW, 30, chipW, 26, chip.fill, chip.color));
	out.push(text(952 - chipW / 2, 48, chip.label, { font: 'rajdhani', size: 14, weight: 700, fill: chip.color, spacing: 1.8, anchor: 'middle' }));

	return out.join('');
}

function positionChips(ctx: Ctx, member: LfgRenderMember, right: number, y: number, withLabel: boolean): string {
	const out: string[] = [];
	let x = right;

	for (const position of [...member.positions].reverse()) {
		const label = POSITION_SHORT[position] ?? position;
		const width = withLabel ? 12 + 22 + 6 + textWidth(label, 16, 'rajdhani', 1) + 12 : 38;
		x -= width;
		out.push(pillShape(x, y, width, 34, '#10111e', '#4c5068'));

		const href = ctx.local.get(`pos:${position}`);
		const iconX = withLabel ? x + 11 : x + 8;
		if (href) out.push(`<image xlink:href="${href}" x="${iconX}" y="${y + 6}" width="22" height="22" preserveAspectRatio="xMidYMid meet" opacity="0.95"/>`);
		if (withLabel) out.push(text(x + 12 + 22 + 6, y + 23, label, { font: 'rajdhani', size: 16, weight: 600, fill: '#dde2f3', spacing: 1 }));
		x -= 8;
	}

	return out.join('');
}

function memberTile(ctx: Ctx, member: LfgRenderMember, x: number, y: number, w: number, compact: boolean): string {
	const out: string[] = [];
	const color = tierColor(member.rank ?? undefined);
	const cy = y + TILE_H / 2;

	out.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${TILE_H - 1}" rx="14" fill="${member.isHost ? '#13112a' : C.panel}" stroke="${member.isHost ? '#4a3f8f' : C.panelBorder}"/>`);

	// Ícono con aro del color del elo
	const iconHref = ctx.remote.get(ctx.urls.profileIcon(member.profileIconId));
	out.push(image(iconHref, x + 16, cy - 28, 56, 56, { circle: true, fallbackFill: '#1a1d2b', fallbackLetter: member.gameName.charAt(0).toUpperCase() }));
	out.push(`<circle cx="${x + 44}" cy="${cy}" r="27" fill="none" stroke="${color}" stroke-width="3"/>`);

	// Nombre
	const nameWidth = compact ? 100 : 210;
	const name = fitText(member.displayName, 23, nameWidth, 'inter', 14);
	out.push(text(x + 88, y + 36, name.content, { size: name.size, weight: 600, fill: C.strong }));
	const riotId = fitText(`${member.gameName}#${member.tagLine}`, 14, nameWidth, 'inter', 11);
	out.push(text(x + 88, y + 58, riotId.content, { size: riotId.size, fill: C.faint }));

	if (member.isHost) {
		const hostX = x + 88 + textWidth(name.content, name.size, 'inter', 0) + 10;
		if (hostX + 58 < x + (compact ? 192 : 345)) {
			out.push(pillShape(hostX, y + 18, 58, 22, '#17122e', ACCENT));
			out.push(text(hostX + 29, y + 34, 'LÍDER', { font: 'rajdhani', size: 13, weight: 700, fill: ACCENT, spacing: 1.4, anchor: 'middle' }));
		}
	}

	// Elo
	const rankX = x + (compact ? 198 : 356);
	const crest = compact ? 40 : 46;
	const rankTextX = rankX + crest + 10;
	const rankWidth = compact ? 128 : 200;
	out.push(crestImage(ctx, member.rank?.tier ?? 'UNRANKED', rankX, cy - crest / 2, crest, crest));
	if (member.rank) {
		const tier = fitText(tierName(member.rank), compact ? 20 : 22, rankWidth, 'rajdhani', 13);
		out.push(text(rankTextX, cy - 3, tier.content, { font: 'rajdhani', size: tier.size, weight: 700, fill: color }));
		out.push(text(rankTextX, cy + 18, `${member.rank.lp} LP`, { size: 13.5, fill: C.soft }));
	} else {
		out.push(text(rankTextX, cy + 7, 'Sin rango', { font: 'rajdhani', size: 19, weight: 600, fill: C.muted }));
	}

	// Win rate (solo en las tarjetas anchas)
	if (!compact && member.rank && member.rank.wins + member.rank.losses > 0) {
		const wr = winRate(member.rank.wins, member.rank.losses);
		out.push(text(x + 600, cy - 3, `${wr}% WR`, { font: 'rajdhani', size: 22, weight: 700, fill: wr >= 50 ? C.winText : C.lossText }));
		out.push(text(x + 600, cy + 19, `${member.rank.wins}V ${member.rank.losses}D`, { size: 14, fill: C.soft }));
	}

	out.push(positionChips(ctx, compact ? { ...member, positions: member.positions.slice(0, 1) } : member, x + w - 16, cy - 17, !compact));
	return out.join('');
}

function emptyTile(x: number, y: number, w: number): string {
	const cy = y + TILE_H / 2;
	return [
		`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${TILE_H - 1}" rx="14" fill="none" stroke="#2c3042" stroke-width="1.5" stroke-dasharray="7 6"/>`,
		`<circle cx="${x + 44}" cy="${cy}" r="22" fill="none" stroke="#2c3042" stroke-width="2" stroke-dasharray="4 4"/>`,
		`<path d="M${x + 44} ${cy - 8}v16M${x + 36} ${cy}h16" stroke="#4c5068" stroke-width="2.2" stroke-linecap="round"/>`,
		text(x + 88, cy + 7, 'Cupo libre', { font: 'rajdhani', size: 22, weight: 600, fill: '#4c5068' })
	].join('');
}

function buildSvg(data: LfgRenderData, ctx: Ctx): string {
	const parts: string[] = [header(data)];
	const twoColumns = data.slots > 5;
	const columns = twoColumns ? 2 : 1;
	const tileWidth = twoColumns ? 437 : 904;
	const rows = Math.ceil(data.slots / columns);
	const top = 16 + HEADER_H + 20;

	for (let index = 0; index < data.slots; index++) {
		const column = twoColumns ? Math.floor(index / rows) : 0;
		const row = twoColumns ? index % rows : index;
		const x = MARGIN + column * (tileWidth + 30);
		const y = top + row * TILE_PITCH;
		const member = data.members[index];
		parts.push(member ? memberTile(ctx, member, x, y, tileWidth, twoColumns) : emptyTile(x, y, tileWidth));
	}

	const bodyBottom = top + rows * TILE_PITCH - (TILE_PITCH - TILE_H);
	const footerY = bodyBottom + 36;
	const logo = ctx.local.get('logo');

	parts.push(text(MARGIN, footerY, 'DATA FROM RIOT GAMES API', { size: 11.5, fill: '#4c5068', spacing: 1.6 }));
	parts.push(text(952, footerY + 3, 'CapyGG', { size: 17, weight: 600, fill: '#c9cde0', anchor: 'end' }));
	const logoX = 952 - textWidth('CapyGG', 17) - 34;
	parts.push(logo ? `<image xlink:href="${logo}" x="${logoX}" y="${footerY - 18}" width="28" height="24" preserveAspectRatio="xMidYMid meet"/>` : vectorIcon('capybara', logoX, footerY - 19, 26));

	const height = footerY + 26;
	const bg = nextId('lfgbg');

	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
<defs><linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.pageTop}"/><stop offset="1" stop-color="${C.pageBottom}"/></linearGradient></defs>
<rect width="${WIDTH}" height="${height}" fill="url(#${bg})"/>
${parts.join('\n')}
</svg>`;
}

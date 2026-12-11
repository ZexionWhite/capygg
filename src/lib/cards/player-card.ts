import { championDisplayNames } from '../ddragon.js';
import { emblemImage, fitText, type Ctx } from '../leaderboard/render.js';
import { dataDragonVersion, ddragonUrls, localImage, positionIconPath, rankEmblemPath, remoteImage, remoteImageAny } from '../profile/assets.js';
import { nextId, vectorIcon } from '../profile/icons.js';
import { C, image, line, pillShape, rasterize, text, textWidth, tierColor, tierName, winRate, type ProfileRank, type ProfileRenderData } from '../profile/render.js';

/** Datos de la tarjeta de jugador: la misma que se manda por DM en /duo y al verificarse. */
export interface PlayerCardData {
	profile: ProfileRenderData;
	/** Usuario de Discord (sin la @). */
	discordUsername: string;
	/** Cola cuyo elo se muestra. */
	queue: 'SOLO' | 'FLEX';
	/** Cinta superior opcional (por ejemplo "BUSCA DÚO" o "CUENTA VERIFICADA"). */
	ribbon?: { chips: string[]; tone: 'accent' | 'success' };
}

const WIDTH = 1000;
const HEIGHT = 470;
const ACCENT = '#a58cff';
const SUCCESS = '#4ade80';
const WIN_BLUE = '#4d8bff';
const LOSS_RED = '#ff5a6e';

const POSITION_LABELS: Record<string, string> = { TOP: 'TOP', JUNGLE: 'JUNGLA', MID: 'MID', ADC: 'ADC', SUPPORT: 'SUPPORT', FILL: 'FILL' };

export async function renderPlayerCard(data: PlayerCardData): Promise<Buffer> {
	const version = await dataDragonVersion();
	const urls = ddragonUrls(version);
	const { profile } = data;
	const pool = profile.championPool.slice(0, 3);
	const names = await championDisplayNames(version);

	const iconUrl = urls.profileIcon(profile.profileIconId);
	const remote = new Map<string, string | null>();
	const local = new Map<string, string | null>();

	const tiers = new Set<string>(['UNRANKED']);
	const shown = rankOf(data);
	if (shown) tiers.add(shown.tier.toUpperCase());

	await Promise.all([
		remoteImageAny([iconUrl, urls.profileIconFallback(profile.profileIconId)]).then((href) => remote.set(iconUrl, href)),
		...pool.map(async (champion) => remote.set(urls.champion(champion.championName), await remoteImage(urls.champion(champion.championName)))),
		...[...tiers].map(async (tier) => local.set(`emblem:${tier}`, await localImage(rankEmblemPath(tier), { size: 320 }))),
		...profile.positions.map(async (position) => local.set(`pos:${position.key}`, await localImage(positionIconPath(position.key), { size: 128 }))),
		localImage('brand/capygg.png', { size: 128 }).then((href) => local.set('logo', href))
	]);

	const ctx: Ctx = { remote, local, urls, now: profile.now ?? new Date() };
	return rasterize(buildSvg(data, ctx, names));
}

function rankOf(data: PlayerCardData): ProfileRank | undefined {
	return data.queue === 'FLEX' ? data.profile.flex : data.profile.solo;
}

/** Victorias y derrotas para la torta: las de la cola mostrada o, si no tiene, las de las últimas partidas. */
function rateSource(data: PlayerCardData): { wins: number; losses: number; caption: string } {
	const rank = rankOf(data);
	if (rank && rank.wins + rank.losses > 0) return { wins: rank.wins, losses: rank.losses, caption: data.queue === 'FLEX' ? 'WIN RATE FLEX' : 'WIN RATE SOLO/DUO' };

	const recent = data.profile.recent;
	if (recent.wins + recent.losses > 0) return { wins: recent.wins, losses: recent.losses, caption: 'ÚLTIMAS PARTIDAS' };
	return { wins: 0, losses: 0, caption: 'WIN RATE' };
}

/** Torta hueca (como la de op.gg): azul las victorias y rojo las derrotas, con el porcentaje al centro. */
function donut(cx: number, cy: number, radius: number, wins: number, losses: number): string {
	const out: string[] = [];
	const stroke = 15;
	const games = wins + losses;
	const circumference = 2 * Math.PI * radius;

	if (games === 0) {
		out.push(`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#242738" stroke-width="${stroke}"/>`);
		out.push(text(cx, cy + 11, '—', { font: 'rajdhani', size: 34, weight: 700, fill: C.muted, anchor: 'middle' }));
		return out.join('');
	}

	const winLength = (wins / games) * circumference;
	out.push(`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${LOSS_RED}" stroke-width="${stroke}"/>`);
	if (wins > 0) {
		out.push(
			`<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${WIN_BLUE}" stroke-width="${stroke}" stroke-dasharray="${winLength.toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`
		);
	}
	out.push(text(cx, cy + 4, `${winRate(wins, losses)}%`, { font: 'rajdhani', size: 34, weight: 700, fill: C.strong, anchor: 'middle' }));
	out.push(text(cx, cy + 26, `${wins}V ${losses}D`, { size: 13.5, fill: C.soft, anchor: 'middle' }));
	return out.join('');
}

function ribbon(data: PlayerCardData): string {
	if (!data.ribbon?.chips.length) return '';

	const out: string[] = [];
	const accent = data.ribbon.tone === 'success' ? SUCCESS : ACCENT;
	let x = 48;

	data.ribbon.chips.forEach((chip, index) => {
		const width = textWidth(chip, 15, 'rajdhani', 1.6) + 34;
		const first = index === 0;
		out.push(pillShape(x, 34, width, 32, first ? (data.ribbon!.tone === 'success' ? '#0f2418' : '#17122e') : '#10111e', first ? accent : '#4c5068'));
		out.push(text(x + width / 2, 55, chip, { font: 'rajdhani', size: 15, weight: 700, fill: first ? accent : '#dde2f3', spacing: 1.6, anchor: 'middle' }));
		x += width + 10;
	});

	return out.join('');
}

function identity(data: PlayerCardData, ctx: Ctx): string {
	const { profile } = data;
	const out: string[] = [];
	const color = tierColor(rankOf(data));
	const iconHref = ctx.remote.get(ctx.urls.profileIcon(profile.profileIconId));

	// Ícono de invocador con aro del color del elo y nivel
	out.push(image(iconHref, 44, 92, 128, 128, { circle: true, fallbackFill: '#1a1d2b', fallbackLetter: profile.gameName.charAt(0).toUpperCase() }));
	out.push(`<circle cx="108" cy="156" r="62" fill="none" stroke="${color}" stroke-width="4"/>`);
	out.push(pillShape(76, 207, 64, 26, '#0c0e18', color));
	out.push(text(108, 226, `NV ${profile.summonerLevel}`, { font: 'rajdhani', size: 16, weight: 700, fill: C.strong, anchor: 'middle' }));

	// Nombres
	const name = fitText(profile.displayName, 52, 300, 'rajdhani', 30);
	out.push(text(202, 140, name.content, { font: 'rajdhani', size: name.size, weight: 700, fill: C.strong }));

	const riotId = fitText(`${profile.gameName}#${profile.tagLine}`, 21, 200, 'inter', 14);
	out.push(text(202, 174, riotId.content, { size: riotId.size, fill: C.soft }));
	const regionX = 202 + textWidth(riotId.content, riotId.size) + 12;
	out.push(pillShape(regionX, 156, textWidth(profile.region, 15, 'rajdhani', 1.2) + 24, 26, '#10111e', '#4c5068'));
	out.push(text(regionX + (textWidth(profile.region, 15, 'rajdhani', 1.2) + 24) / 2, 175, profile.region, { font: 'rajdhani', size: 15, weight: 700, fill: '#dde2f3', spacing: 1.2, anchor: 'middle' }));

	const discord = fitText(`Discord · @${data.discordUsername}`, 17, 290, 'inter', 13);
	out.push(text(202, 206, discord.content, { size: discord.size, fill: C.faint }));

	return out.join('');
}

function eloBlock(data: PlayerCardData, ctx: Ctx): string {
	const rank = rankOf(data);
	const out: string[] = [];
	const color = tierColor(rank);

	const tier = fitText(rank ? tierName(rank) : 'UNRANKED', 38, 196, 'rajdhani', 24);

	out.push(emblemImage(ctx, rank?.tier ?? 'UNRANKED', 512, 90, 112, 112));
	out.push(text(636, 124, data.queue === 'FLEX' ? 'RANKED FLEX' : 'RANKED SOLO/DUO', { size: 12.5, weight: 500, fill: C.faint, spacing: 1.8 }));
	out.push(text(636, 166, tier.content, { font: 'rajdhani', size: tier.size, weight: 700, fill: color }));
	out.push(text(636, 194, rank ? `${rank.lp} LP` : 'Sin partidas', { size: 17, fill: C.soft }));

	return out.join('');
}

function rolesBlock(data: PlayerCardData, ctx: Ctx): string {
	const out: string[] = [text(48, 296, 'ROLES', { size: 12.5, weight: 500, fill: C.faint, spacing: 2 })];
	const positions = data.profile.positions;

	if (!positions.length) {
		out.push(text(48, 336, 'Sin datos suficientes', { size: 15, fill: C.faint }));
		return out.join('');
	}

	let x = 48;
	for (const position of positions.slice(0, 3)) {
		const label = POSITION_LABELS[position.key] ?? position.key;
		const share = position.share !== undefined ? ` ${Math.round(position.share * 100)}%` : '';
		const width = 14 + 24 + 8 + textWidth(label + share, 18, 'rajdhani', 1) + 16;
		const href = ctx.local.get(`pos:${position.key}`);

		out.push(pillShape(x, 308, width, 40, '#10111e', '#4c5068'));
		if (href) out.push(`<image xlink:href="${href}" x="${x + 13}" y="316" width="24" height="24" preserveAspectRatio="xMidYMid meet" opacity="0.95"/>`);
		out.push(text(x + 46, 334, label + share, { font: 'rajdhani', size: 18, weight: 600, fill: '#dde2f3', spacing: 1 }));
		x += width + 10;
		if (x > 420) break;
	}

	// Últimas partidas
	const { recent, streak } = data.profile;
	if (recent.wins + recent.losses > 0) {
		out.push(text(48, 384, 'ÚLTIMAS 10', { size: 12.5, weight: 500, fill: C.faint, spacing: 2 }));
		out.push(text(48, 412, `${recent.wins}V ${recent.losses}D`, { font: 'rajdhani', size: 26, weight: 700, fill: recent.wins >= recent.losses ? C.winText : C.lossText }));
		if (streak && streak.count >= 2) {
			out.push(text(150, 412, `${streak.count} ${streak.type === 'WIN' ? 'victorias' : 'derrotas'} seguidas`, { size: 15, fill: C.soft }));
		}
	}

	return out.join('');
}

function championsBlock(data: PlayerCardData, ctx: Ctx, names: Map<string, string>): string {
	const out: string[] = [text(464, 296, 'CAMPEONES MÁS JUGADOS', { size: 12.5, weight: 500, fill: C.faint, spacing: 2 })];
	const pool = data.profile.championPool.slice(0, 3);

	if (!pool.length) {
		out.push(text(464, 336, 'Todavía no hay partidas suficientes', { size: 15, fill: C.faint }));
		return out.join('');
	}

	pool.forEach((champion, index) => {
		const x = 464 + index * 166;
		const wr = winRate(champion.wins, champion.games - champion.wins);
		const displayName = names.get(champion.championName) ?? champion.championName;

		out.push(`<rect x="${x + 0.5}" y="308.5" width="155" height="104" rx="12" fill="${C.panel}" stroke="${C.panelBorder}"/>`);
		out.push(image(ctx.remote.get(ctx.urls.champion(champion.championName)), x + 11, 320, 50, 50, { radius: 10, fallbackFill: '#1a1d2b', fallbackLetter: displayName.charAt(0) }));

		const name = fitText(displayName, 20, 78, 'rajdhani', 14);
		out.push(text(x + 70, 340, name.content, { font: 'rajdhani', size: name.size, weight: 700, fill: C.strong }));
		out.push(text(x + 70, 360, `${champion.games} partidas`, { size: 13, fill: C.soft }));

		out.push(text(x + 14, 398, `${wr}% WR`, { font: 'rajdhani', size: 20, weight: 700, fill: wr >= 50 ? C.winText : C.lossText }));
		if (champion.masteryLevel) out.push(text(x + 143, 398, `M${champion.masteryLevel}`, { font: 'rajdhani', size: 17, weight: 600, fill: C.muted, anchor: 'end' }));
	});

	return out.join('');
}

function buildSvg(data: PlayerCardData, ctx: Ctx, names: Map<string, string>): string {
	const rank = rankOf(data);
	const color = tierColor(rank);
	const source = rateSource(data);
	const bg = nextId('pcbg');
	const glow = nextId('pcglow');
	const clip = nextId('pcclip');
	const logo = ctx.local.get('logo');

	const header = data.ribbon ? ribbon(data) : text(48, 55, `LEAGUE PROFILE / ${data.profile.region}`, { size: 14, weight: 500, fill: '#6c7189', spacing: 2.4 });

	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<defs>
	<linearGradient id="${bg}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.pageTop}"/><stop offset="1" stop-color="${C.pageBottom}"/></linearGradient>
	<radialGradient id="${glow}" gradientUnits="userSpaceOnUse" cx="800" cy="150" r="380"><stop offset="0" stop-color="${color}" stop-opacity="0.2"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>
	<clipPath id="${clip}"><rect x="16" y="16" width="${WIDTH - 32}" height="${HEIGHT - 32}" rx="18"/></clipPath>
</defs>
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#${bg})"/>
<rect x="16" y="16" width="${WIDTH - 32}" height="${HEIGHT - 32}" rx="18" fill="${C.card}"/>
<g clip-path="url(#${clip})"><rect x="16" y="16" width="${WIDTH - 32}" height="${HEIGHT - 32}" fill="url(#${glow})"/></g>
<rect x="16.5" y="16.5" width="${WIDTH - 33}" height="${HEIGHT - 33}" rx="17.5" fill="none" stroke="${C.cardBorder}"/>
${header}
${identity(data, ctx)}
${eloBlock(data, ctx)}
${donut(898, 150, 50, source.wins, source.losses)}
${text(898, 232, source.caption, { size: 11.5, weight: 500, fill: C.faint, spacing: 1.6, anchor: 'middle' })}
${line(48, 268, 952, 268)}
${rolesBlock(data, ctx)}
${championsBlock(data, ctx, names)}
${text(48, 443, 'DATA FROM RIOT GAMES API', { size: 11.5, fill: '#4c5068', spacing: 1.6 })}
${text(952, 446, 'CapyGG', { size: 17, weight: 600, fill: '#c9cde0', anchor: 'end' })}
${logo ? `<image xlink:href="${logo}" x="${952 - textWidth('CapyGG', 17) - 34}" y="429" width="28" height="24" preserveAspectRatio="xMidYMid meet"/>` : vectorIcon('capybara', 952 - textWidth('CapyGG', 17) - 34, 428, 26)}
</svg>`;
}

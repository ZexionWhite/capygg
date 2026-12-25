import { container } from '@sapphire/framework';
import { QUEUES } from '../constants.js';

/**
 * Resumen en texto de lo que el bot sabe de la cuenta de LoL de una persona (rango, partidas recientes, campeones).
 * Sale solo de la base de datos: si algo no está, lo dice, no lo inventa.
 */
export async function summarizeMember(discordId: string, name: string): Promise<string> {
	const { prisma } = container;
	const account = await prisma.riotAccount.findUnique({ where: { discordId } });
	if (!account) return `${name} no tiene una cuenta de LoL vinculada: no hay datos.`;

	const [solo, recent] = await Promise.all([
		prisma.rankSnapshot.findFirst({ where: { puuid: account.puuid, queue: QUEUES.SOLO }, orderBy: { createdAt: 'desc' } }),
		prisma.matchParticipant.findMany({ where: { puuid: account.puuid }, orderBy: { match: { gameStartTimestamp: 'desc' } }, take: 30, select: { win: true, championName: true } })
	]);

	const lines = [`${name}: ${account.gameName}#${account.tagLine} (${account.region}).`];
	lines.push(solo && solo.tier !== 'UNRANKED' ? `Solo/Duo: ${solo.tier} ${solo.division} ${solo.lp} LP (${solo.wins}V ${solo.losses}D).` : 'Solo/Duo: sin rango guardado.');

	if (recent.length > 0) {
		const wins = recent.filter((row: { win: boolean }) => row.win).length;
		const counts = new Map<string, number>();
		for (const row of recent as Array<{ championName: string }>) counts.set(row.championName, (counts.get(row.championName) ?? 0) + 1);
		const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([champion, games]) => `${champion} (${games})`);
		lines.push(`Últimas ${recent.length} partidas guardadas: ${wins}V ${recent.length - wins}D. Más jugados: ${top.join(', ')}.`);
	} else {
		lines.push('No hay partidas guardadas todavía.');
	}

	return lines.join('\n');
}

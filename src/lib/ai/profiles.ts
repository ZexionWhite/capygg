import { container } from '@sapphire/framework';
import { QUEUES } from '../constants.js';

/**
 * Resumen en texto de lo que el bot sabe de la cuenta de LoL de una persona (rango, partidas recientes, campeones).
 * Sale solo de la base de datos: si algo no está, lo dice, no lo inventa.
 */
export async function summarizeMember(discordId: string, name: string): Promise<string> {
	const { prisma } = container;
	const account = await prisma.orm.public.RiotAccount.where({ discordId }).first();
	if (!account) return `${name} no tiene una cuenta de LoL vinculada: no hay datos.`;

	const [solo, recent] = await Promise.all([
		prisma.orm.public.RankSnapshot.where({ puuid: account.puuid, queue: QUEUES.SOLO })
			.orderBy((snapshot) => snapshot.createdAt.desc())
			.first(),
		prisma.orm.public.MatchParticipant.where({ puuid: account.puuid })
			.orderBy((participant) => participant.match.gameStartTimestamp.desc())
			.limit(30)
			.select('win', 'championName')
			.all()
	]);

	const lines = [`${name}: ${account.gameName}#${account.tagLine} (${account.region}) · nivel ${account.summonerLevel ?? 'sin dato'}.`];
	const syncLabel = (value: Date | null) => (value ? value.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }) : 'sin sincronización registrada');
	lines.push(
		solo && solo.tier !== 'UNRANKED'
			? `Solo/Duo: ${solo.tier} ${solo.division} ${solo.lp} LP (${solo.wins}V ${solo.losses}D; actualizado ${syncLabel(account.rankSyncedAt)}).`
			: `Solo/Duo: sin rango guardado (última consulta ${syncLabel(account.rankSyncedAt)}).`
	);

	if (recent.length > 0) {
		const wins = recent.filter((row) => row.win).length;
		const byChampion = new Map<string, { games: number; wins: number }>();
		for (const row of recent) {
			const stats = byChampion.get(row.championName) ?? { games: 0, wins: 0 };
			stats.games++;
			if (row.win) stats.wins++;
			byChampion.set(row.championName, stats);
		}
		const top = [...byChampion.entries()]
			.sort((a, b) => b[1].games - a[1].games)
			.slice(0, 5)
			.map(([champion, stats]) => `${champion} (${stats.games} partidas, ${Math.round((stats.wins / stats.games) * 100)}% WR)`);
		lines.push(
			`Últimas ${recent.length} partidas guardadas: ${wins}V ${recent.length - wins}D (${Math.round((wins / recent.length) * 100)}% WR; sincronizadas ${syncLabel(account.matchesSyncedAt)}). Campeones: ${top.join(', ')}.`
		);
	} else {
		lines.push('No hay partidas guardadas todavía.');
	}

	return lines.join('\n');
}

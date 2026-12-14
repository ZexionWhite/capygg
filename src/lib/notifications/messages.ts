import type { PlayerEvent } from './detect.js';
import { isApex, rankLabel, tierLabel } from './ranks.js';

/** Una línea por aviso: el nombre y la razón, nada más. */
export function formatEvent(name: string, event: PlayerEvent): string {
	switch (event.type) {
		case 'promotion': {
			const peak = event.newPeak ? ' · nuevo peak' : '';
			return isApex(event.to) && event.tierChange
				? `👑 **${name}** llegó a **${tierLabel(event.to)}**${peak}`
				: `📈 **${name}** subió a **${rankLabel(event.to)}**${peak}`;
		}
		case 'demotion':
			return `📉 **${name}** bajó a **${rankLabel(event.to)}**`;
		case 'lp-milestone':
			return `⚡ **${name}** llegó a **${event.lp} LP** en **${tierLabel(event.ordinal)}**`;
		case 'win-streak':
			return `🔥 **${name}** lleva **${event.length} victorias seguidas** en Solo/Duo`;
		case 'loss-streak':
			return `🧊 **${name}** lleva **${event.length} derrotas seguidas** en Solo/Duo`;
	}
}

import { container } from '@sapphire/framework';

/**
 * Contadores persistentes (sobreviven a los reinicios) para no pasarse de los planes gratis.
 * Un solo proceso escribe, así que leer y luego sumar alcanza.
 */
export async function usageCount(key: string): Promise<number> {
	const row = await container.prisma.aiUsage.findUnique({ where: { key } });
	return row?.count ?? 0;
}

export async function addUsage(key: string, amount = 1): Promise<void> {
	await container.prisma.aiUsage.upsert({ where: { key }, create: { key, count: amount }, update: { count: { increment: amount } } });
}

export const dayKey = (prefix: string, date = new Date()) => `${prefix}:day:${date.toISOString().slice(0, 10)}`;
export const monthKey = (prefix: string, date = new Date()) => `${prefix}:month:${date.toISOString().slice(0, 7)}`;

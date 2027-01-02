import { container } from '@sapphire/framework';

/**
 * Contadores persistentes (sobreviven a los reinicios) para no pasarse de los planes gratis.
 * Un solo proceso escribe, así que leer y luego sumar alcanza.
 */
export async function usageCount(key: string): Promise<number> {
	const row = await container.prisma.orm.public.AiUsage.where({ key }).first();
	return row?.count ?? 0;
}

export async function addUsage(key: string, amount = 1): Promise<void> {
	const plan = container.prisma.raw.sql`
		INSERT INTO "public"."AiUsage" ("key", "count", "updatedAt")
		VALUES (${key}, ${amount}, now())
		ON CONFLICT ("key") DO UPDATE
		SET "count" = "AiUsage"."count" + EXCLUDED."count", "updatedAt" = EXCLUDED."updatedAt"
	`
		.affectedCount()
		.build();
	await container.prisma.execute(plan);
}

export const dayKey = (prefix: string, date = new Date()) => `${prefix}:day:${date.toISOString().slice(0, 10)}`;
export const monthKey = (prefix: string, date = new Date()) => `${prefix}:month:${date.toISOString().slice(0, 7)}`;

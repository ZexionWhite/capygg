import { container } from '@sapphire/framework';
import { Team } from 'discord.js';
import { createLogger } from './logger.js';

const logger = createLogger('owner');

/** Se guarda solo cuando se resolvió al menos un dueño, así un fallo momentáneo de Discord no deja el bot sin dueño hasta reiniciar. */
let cachedOwnerIds: Set<string> | null = null;

/**
 * Dueños del bot: los de `OWNER_IDS` (IDs de Discord separados por coma, opcional) más el dueño de la aplicación en el
 * Developer Portal (si es un equipo, su owner). Es la única fuente de verdad sobre quién es el creador: se decide por ID
 * de Discord, nunca por lo que alguien diga ser.
 */
export async function getOwnerIds(): Promise<Set<string>> {
	if (cachedOwnerIds) return cachedOwnerIds;

	const ids = new Set((process.env.OWNER_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean));

	try {
		const application = await container.client.application?.fetch();
		const owner = application?.owner;
		if (owner instanceof Team) {
			if (owner.ownerId) ids.add(owner.ownerId);
		} else if (owner) {
			ids.add(owner.id);
		}
	} catch (error) {
		logger.warn('No pude consultar el dueño de la aplicación en Discord.', error);
	}

	if (ids.size > 0) cachedOwnerIds = ids;
	return ids;
}

export async function isBotOwner(userId: string): Promise<boolean> {
	return (await getOwnerIds()).has(userId);
}

/** Para las pruebas. */
export function resetOwnerCache(): void {
	cachedOwnerIds = null;
}

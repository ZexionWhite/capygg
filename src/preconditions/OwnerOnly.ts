import { container, Precondition } from '@sapphire/framework';
import { Team, type ChatInputCommandInteraction } from 'discord.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('owner-only');

/** Se guarda solo cuando se resolvió al menos un dueño, así un fallo momentáneo de Discord no deja el bot sin dueño hasta reiniciar. */
let cachedOwnerIds: Set<string> | null = null;

/**
 * Dueños del bot: los de `OWNER_IDS` (IDs de Discord separados por coma, opcional) más el dueño de la aplicación en el
 * Developer Portal (si es un equipo, su owner).
 */
async function getOwnerIds(): Promise<Set<string>> {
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

/** Para comandos que solo puede usar el dueño del bot, en cualquier servidor (los `/force-*`). */
export class OwnerOnlyPrecondition extends Precondition {
	public override async chatInputRun(interaction: ChatInputCommandInteraction) {
		const owners = await getOwnerIds();
		return owners.has(interaction.user.id)
			? this.ok()
			: this.error({ identifier: 'preconditionOwnerOnly', message: 'Este comando es solo para el dueño del bot.' });
	}
}

declare module '@sapphire/framework' {
	interface Preconditions {
		OwnerOnly: never;
	}
}

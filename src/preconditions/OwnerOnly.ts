import { Precondition } from '@sapphire/framework';
import type { ChatInputCommandInteraction } from 'discord.js';
import { isBotOwner } from '../lib/owner.js';

/** Para comandos que solo puede usar el dueño del bot, en cualquier servidor (los `/force-*`). */
export class OwnerOnlyPrecondition extends Precondition {
	public override async chatInputRun(interaction: ChatInputCommandInteraction) {
		return (await isBotOwner(interaction.user.id))
			? this.ok()
			: this.error({ identifier: 'preconditionOwnerOnly', message: 'Este comando es solo para el dueño del bot.' });
	}
}

declare module '@sapphire/framework' {
	interface Preconditions {
		OwnerOnly: never;
	}
}

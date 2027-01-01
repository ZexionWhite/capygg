import type { prisma } from './prisma.js';

declare module '@sapphire/pieces' {
	interface Container {
		prisma: typeof prisma;
	}
}

import { getAccountColumnWidths } from './format.js';
import type { TerminalSize } from './hooks/useTerminalSize.js';

/** Medidas derivadas del tamaño de la terminal. */
export function getLayout(size: TerminalSize) {
	const maxListRows = Math.max(3, Math.min(28, size.rows - 16));
	const maxCronRows = Math.max(1, Math.min(10, Math.floor((size.rows - 16) / 4)));
	const sidebarWidth = size.columns >= 120 ? 34 : size.columns >= 95 ? 30 : 26;
	const accountColumnWidths = getAccountColumnWidths(size.columns - sidebarWidth - 14);

	return { maxListRows, maxCronRows, sidebarWidth, accountColumnWidths };
}

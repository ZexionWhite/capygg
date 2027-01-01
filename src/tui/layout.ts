import { getAccountColumnWidths } from './format.js';
import type { TerminalSize } from './hooks/useTerminalSize.js';

/** Medidas derivadas del tamaño de la terminal. */
export function getLayout(size: TerminalSize) {
	const compact = size.columns < 125 || size.rows < 36;
	const dense = compact || size.rows < 48;
	const showSidebar = size.columns >= 132 && size.rows >= 36;
	const sidebarWidth = showSidebar ? (size.columns >= 130 ? 34 : 28) : 0;
	const headerRows = compact ? 6 : 10;
	const maxListRows = Math.max(1, Math.min(20, size.rows - headerRows - 16));
	const maxCronRows = Math.max(1, Math.min(6, Math.floor((maxListRows - 2) / 4)));
	const contentWidth = Math.max(24, size.columns - sidebarWidth - (showSidebar ? 5 : 4));
	const accountColumnWidths = getAccountColumnWidths(contentWidth - 2);
	const maxOverviewLogRows = Math.max(1, Math.min(12, size.rows - headerRows - (compact ? 20 : 25)));
	const statWidth = Math.max(12, Math.floor((contentWidth - 3) / 4));
	const thirdStatWidth = Math.max(12, Math.floor((contentWidth - 2) / 3));

	return {
		compact,
		dense,
		showSidebar,
		sidebarWidth,
		contentWidth,
		statWidth,
		thirdStatWidth,
		maxListRows,
		maxCronRows,
		maxOverviewLogRows,
		accountColumnWidths
	};
}

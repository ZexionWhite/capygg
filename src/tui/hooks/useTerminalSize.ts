import { useEffect, useState } from 'react';

export interface TerminalSize {
	columns: number;
	rows: number;
}

function readSize(): TerminalSize {
	return { columns: process.stdout.columns ?? 100, rows: process.stdout.rows ?? 40 };
}

/** Tamaño actual de la terminal; se actualiza con el evento `resize`. */
export function useTerminalSize(): TerminalSize {
	const [size, setSize] = useState<TerminalSize>(readSize);

	useEffect(() => {
		const update = () => setSize(readSize());
		process.stdout.on('resize', update);

		return () => {
			process.stdout.off('resize', update);
		};
	}, []);

	return size;
}

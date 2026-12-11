/** Argentina no tiene horario de verano: siempre es UTC-3. Las semanas y los meses de los challenges se cuentan en esa hora. */
export const ART_OFFSET_MS = -3 * 60 * 60 * 1_000;
export const ART_TIMEZONE = 'America/Argentina/Buenos_Aires';
const DAY_MS = 24 * 60 * 60 * 1_000;

/** Semana de lunes 00:00 a lunes 00:00 (hora de Argentina) que contiene la fecha. */
export function weekRange(date: Date): { start: Date; end: Date } {
	const local = new Date(date.getTime() + ART_OFFSET_MS);
	const dayOfWeek = (local.getUTCDay() + 6) % 7; // lunes = 0
	const startLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dayOfWeek);
	const start = new Date(startLocal - ART_OFFSET_MS);
	return { start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

/** Mes calendario (hora de Argentina) que contiene la fecha, con una clave `AAAA-MM`. */
export function monthRange(date: Date): { start: Date; end: Date; key: string } {
	const local = new Date(date.getTime() + ART_OFFSET_MS);
	const year = local.getUTCFullYear();
	const month = local.getUTCMonth();
	return {
		start: new Date(Date.UTC(year, month, 1) - ART_OFFSET_MS),
		end: new Date(Date.UTC(year, month + 1, 1) - ART_OFFSET_MS),
		key: `${year}-${String(month + 1).padStart(2, '0')}`
	};
}

/** Rango de un mes a partir de su clave `AAAA-MM`. */
export function monthRangeFromKey(key: string): { start: Date; end: Date; key: string } {
	const [year, month] = key.split('-').map(Number) as [number, number];
	return monthRange(new Date(Date.UTC(year, month - 1, 15)));
}

const dayMonth = new Intl.DateTimeFormat('es-AR', { timeZone: ART_TIMEZONE, day: 'numeric', month: 'long' });
const monthYear = new Intl.DateTimeFormat('es-AR', { timeZone: ART_TIMEZONE, month: 'long', year: 'numeric' });
const monthOnly = new Intl.DateTimeFormat('es-AR', { timeZone: ART_TIMEZONE, month: 'long' });

/** "1 de diciembre" */
export function formatDayMonth(date: Date): string {
	return dayMonth.format(date);
}

/** "diciembre de 2026" con la primera letra en mayúscula. */
export function formatMonthYear(date: Date): string {
	const value = monthYear.format(date).replace(' de ', ' ');
	return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatMonthName(date: Date): string {
	const value = monthOnly.format(date);
	return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Texto de lo que falta para una fecha: "3 días", "5 horas" o "menos de una hora". */
export function formatTimeLeft(until: Date, now: Date = new Date()): { value: string; unit: string } {
	const ms = Math.max(0, until.getTime() - now.getTime());
	const days = Math.floor(ms / DAY_MS);
	if (days >= 1) return { value: String(days), unit: days === 1 ? 'DÍA' : 'DÍAS' };
	const hours = Math.floor(ms / (60 * 60 * 1_000));
	if (hours >= 1) return { value: String(hours), unit: hours === 1 ? 'HORA' : 'HORAS' };
	return { value: '<1', unit: 'HORA' };
}

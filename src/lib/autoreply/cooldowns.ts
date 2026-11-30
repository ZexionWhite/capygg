/**
 * Cooldowns en memoria con tope de tamaño: nunca crecen sin límite aunque pasen miles de canales o personas distintas.
 */
export class CooldownMap {
	private readonly entries = new Map<string, number>();

	public constructor(private readonly maxSize = 5_000) {}

	public isActive(key: string, now = Date.now()): boolean {
		const until = this.entries.get(key);
		if (until === undefined) return false;
		if (until <= now) {
			this.entries.delete(key);
			return false;
		}
		return true;
	}

	public start(key: string, durationMs: number, now = Date.now()): void {
		// Reinsertar mueve la clave al final: el orden del Map pasa a ser "del más viejo al más nuevo".
		this.entries.delete(key);
		this.entries.set(key, now + durationMs);
		if (this.entries.size > this.maxSize) this.prune(now);
	}

	public get size(): number {
		return this.entries.size;
	}

	private prune(now: number): void {
		for (const [key, until] of this.entries) if (until <= now) this.entries.delete(key);

		// Si siguen siendo demasiadas, se descartan las más viejas.
		let excess = this.entries.size - Math.floor(this.maxSize * 0.8);
		for (const key of this.entries.keys()) {
			if (excess-- <= 0) break;
			this.entries.delete(key);
		}
	}
}

/** Cuenta eventos por clave en la última hora (como mucho `limit` marcas por clave). */
export class HourlyCounter {
	private readonly stamps = new Map<string, number[]>();

	public constructor(private readonly limit: number) {}

	private recent(key: string, now: number): number[] {
		const list = (this.stamps.get(key) ?? []).filter((stamp) => now - stamp < 3_600_000);
		if (list.length === 0) this.stamps.delete(key);
		else this.stamps.set(key, list);
		return list;
	}

	public isFull(key: string, now = Date.now()): boolean {
		return this.recent(key, now).length >= this.limit;
	}

	public add(key: string, now = Date.now()): void {
		const list = this.recent(key, now);
		list.push(now);
		this.stamps.set(key, list);
	}
}

/** Recorre todos los elementos en orden aleatorio antes de repetir, y nunca repite el último al empezar otra vuelta. */
export class ShuffleBag<T> {
	private queue: T[] = [];
	private last: T | undefined;

	public constructor(private items: readonly T[]) {}

	public replaceItems(items: readonly T[]): void {
		this.items = items;
		this.queue = [];
	}

	public next(rng: () => number = Math.random): T | undefined {
		if (this.items.length === 0) return undefined;

		if (this.queue.length === 0) {
			this.queue = [...this.items];
			for (let index = this.queue.length - 1; index > 0; index--) {
				const swap = Math.floor(rng() * (index + 1));
				[this.queue[index], this.queue[swap]] = [this.queue[swap]!, this.queue[index]!];
			}
			if (this.queue.length > 1 && this.queue[this.queue.length - 1] === this.last) {
				[this.queue[this.queue.length - 1], this.queue[0]] = [this.queue[0]!, this.queue[this.queue.length - 1]!];
			}
		}

		this.last = this.queue.pop();
		return this.last;
	}
}

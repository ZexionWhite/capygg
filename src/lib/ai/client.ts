import { createLogger } from '../logger.js';
import { instrumentedFetch } from '../riot/fetch.js';
import { AI, aiConfigured } from './config.js';

const log = createLogger('ai');

export interface ToolCall {
	id: string;
	type: 'function';
	function: { name: string; arguments: string };
}

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string | null;
	tool_calls?: ToolCall[];
	tool_call_id?: string;
}

export interface ToolSpec {
	type: 'function';
	function: { name: string; description: string; parameters: Record<string, unknown> };
}

export type LlmErrorKind = 'disabled' | 'breaker' | 'busy' | 'rate_limited' | 'timeout' | 'http' | 'bad_response';

export class LlmError extends Error {
	constructor(
		public readonly kind: LlmErrorKind,
		message: string,
		public readonly status?: number
	) {
		super(message);
		this.name = 'LlmError';
	}
}

export interface ChatResult {
	content: string;
	toolCalls: ToolCall[];
	ms: number;
	tokens: { prompt: number; completion: number } | null;
	/** `length` = el modelo se quedó sin lugar y la respuesta está cortada. */
	finishReason: string | null;
}

/* -------------------------------------------------------------------------- */
/*  Límite de pedidos por minuto y de pedidos en paralelo                      */
/* -------------------------------------------------------------------------- */

const sentAt: number[] = [];
let inFlight = 0;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Reserva un lugar. Si no hay lugar en `maxQueueWaitMs`, se rinde: es mejor contestar con las reglas que hacer esperar. */
async function acquire(): Promise<void> {
	const deadline = Date.now() + AI.maxQueueWaitMs;

	for (;;) {
		const now = Date.now();
		while (sentAt.length > 0 && now - sentAt[0]! >= 60_000) sentAt.shift();

		if (sentAt.length < AI.requestsPerMinute && inFlight < AI.maxConcurrent) {
			sentAt.push(now);
			inFlight++;
			return;
		}

		const nextFree = sentAt.length >= AI.requestsPerMinute ? sentAt[0]! + 60_000 : now + 150;
		if (nextFree > deadline) throw new LlmError('busy', 'La IA está al límite de pedidos por minuto.');
		await sleep(Math.min(Math.max(nextFree - now, 50), 500));
	}
}

/* -------------------------------------------------------------------------- */
/*  Corte automático                                                           */
/* -------------------------------------------------------------------------- */

let failures = 0;
let openUntil = 0;
let openReason = '';
let toolsUnsupportedUntil = 0;
/** Algunos endpoints rechazan `chat_template_kwargs`: se prueba sin él y se recuerda un rato. */
let templateKwargsUnsupportedUntil = 0;

function openBreaker(ms: number, reason: string): void {
	openUntil = Date.now() + ms;
	openReason = reason;
	log.warn(`IA en pausa por ${Math.round(ms / 1000)} s: ${reason}`);
}

function recordFailure(): void {
	failures++;
	if (failures >= AI.breaker.failuresToOpen) {
		failures = 0;
		openBreaker(AI.breaker.openMs, 'fallos seguidos del proveedor');
	}
}

/** Estado para mostrar en `/ia estado`. */
export function aiHealth(): { available: boolean; reason: string | null; retryInMs: number; requestsLastMinute: number } {
	const now = Date.now();
	while (sentAt.length > 0 && now - sentAt[0]! >= 60_000) sentAt.shift();
	return {
		available: now >= openUntil,
		reason: now < openUntil ? openReason : null,
		retryInMs: Math.max(0, openUntil - now),
		requestsLastMinute: sentAt.length
	};
}

/** `true` si el proveedor rechazó las herramientas hace poco: se contesta sin ellas un rato en vez de fallar cada vez. */
export function toolsUnsupported(): boolean {
	return Date.now() < toolsUnsupportedUntil;
}

export function markToolsUnsupported(): void {
	toolsUnsupportedUntil = Date.now() + 10 * 60_000;
}

/** Para las pruebas. */
export function resetAiClient(): void {
	sentAt.length = 0;
	inFlight = 0;
	failures = 0;
	openUntil = 0;
	openReason = '';
	toolsUnsupportedUntil = 0;
	templateKwargsUnsupportedUntil = 0;
}

/* -------------------------------------------------------------------------- */
/*  Pedido al modelo                                                           */
/* -------------------------------------------------------------------------- */

interface ChatRequest {
	messages: ChatMessage[];
	tools?: ToolSpec[];
	toolChoice?: 'auto' | 'required';
	maxTokens?: number;
	temperature?: number;
}

const MAX_PROVIDER_ERROR_CHARS = 1500;
const PROVIDER_ERROR_FIELDS = ['type', 'title', 'status', 'detail', 'instance', 'code', 'error', 'message', 'request_id'] as const;

function redactProviderText(value: string): string {
	return value
		.replace(/(function id\s+['"])[^'"]+(['"])/gi, '$1[redacted]$2')
		.replace(/(account\s+['"])[^'"]+(['"])/gi, '$1[redacted]$2')
		.replace(/\b(?:nvapi|sk)-[A-Za-z0-9_-]{12,}\b/g, '[redacted]');
}

export function formatProviderError(status: number, body: string, requestId?: string | null): string {
	let detail = body.trim();
	try {
		const parsed: unknown = JSON.parse(body);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			const source = parsed as Record<string, unknown>;
			const summary: Record<string, string | number> = {};
			for (const field of PROVIDER_ERROR_FIELDS) {
				const value = source[field];
				if (typeof value === 'string' && value.trim()) summary[field] = redactProviderText(value.trim()).slice(0, 500);
				else if (typeof value === 'number' && Number.isFinite(value)) summary[field] = value;
			}
			if (Object.keys(summary).length > 0) detail = JSON.stringify(summary);
		}
	} catch {
		// Keep a bounded text response when the upstream does not return JSON.
	}
	const requestReference = requestId?.trim().slice(0, 200);
	return `HTTP ${status}: ${redactProviderText(detail).slice(0, MAX_PROVIDER_ERROR_CHARS)}${requestReference ? ` (request id: ${requestReference})` : ''}`;
}

/** Un pedido de chat a un modelo compatible con la API de OpenAI (NVIDIA por defecto). */
export async function chatCompletion(request: ChatRequest): Promise<ChatResult> {
	if (!aiConfigured()) throw new LlmError('disabled', 'Falta NVIDIA_API_KEY.');
	if (Date.now() < openUntil) throw new LlmError('breaker', `IA en pausa: ${openReason}`);

	await acquire();
	const startedAt = Date.now();

	try {
		const body: Record<string, unknown> = {
			model: AI.model,
			messages: request.messages,
			temperature: request.temperature ?? AI.temperature,
			top_p: AI.topP,
			max_tokens: request.maxTokens ?? AI.maxTokens
		};

		// Nemotron 3 piensa por defecto: para chatear se apaga (si no, cada respuesta tarda mucho y gasta tokens).
		// `force_nonempty_content` hace que la respuesta venga siempre en `content` y no solo en el razonamiento.
		const sendsTemplateKwargs = Date.now() >= templateKwargsUnsupportedUntil;
		if (sendsTemplateKwargs) body.chat_template_kwargs = { enable_thinking: AI.thinking, force_nonempty_content: true };

		if (request.tools && request.tools.length > 0) {
			body.tools = request.tools;
			body.tool_choice = request.toolChoice ?? 'auto';
		}

		let response: Response;
		try {
			response = await instrumentedFetch(`${AI.baseUrl}/chat/completions`, {
				method: 'POST',
				headers: { Authorization: `Bearer ${AI.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(AI.requestTimeoutMs)
			});
		} catch (error) {
			recordFailure();
			const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
			throw new LlmError(timedOut ? 'timeout' : 'http', timedOut ? 'La IA tardó demasiado.' : `No pude conectar con la IA: ${String(error)}`);
		}

		if (response.status === 429) {
			const retryAfter = Number(response.headers.get('retry-after'));
			openBreaker(
				Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : AI.breaker.rateLimitOpenMs,
				'límite de pedidos del proveedor (429)'
			);
			throw new LlmError('rate_limited', 'Límite de pedidos de la IA.', 429);
		}

		if (response.status === 401 || response.status === 403) {
			openBreaker(AI.breaker.authOpenMs, `clave rechazada (${response.status}); revisá NVIDIA_API_KEY`);
			throw new LlmError('http', 'La clave de la IA fue rechazada.', response.status);
		}

		if (!response.ok) {
			const responseBody = await response.text().catch(() => '');
			const requestId = response.headers.get('x-request-id') ?? response.headers.get('request-id') ?? response.headers.get('x-correlation-id');
			const detail = formatProviderError(response.status, responseBody, requestId);

			// El endpoint no entiende `chat_template_kwargs`: se reintenta una vez sin él (y se deja de mandarlo por un rato).
			if (
				response.status === 400 &&
				sendsTemplateKwargs &&
				/chat_template|enable_thinking|force_nonempty|extra|unknown|unsupported/i.test(responseBody)
			) {
				templateKwargsUnsupportedUntil = Date.now() + 10 * 60_000;
				log.warn('El proveedor rechazó chat_template_kwargs (HTTP 400); se contesta sin él por unos minutos.');
				inFlight--;
				try {
					return await chatCompletion(request);
				} finally {
					inFlight++;
				}
			}

			// Un 400 puede ser "tools no soportadas": quien llama decide si reintenta sin ellas, y no cuenta como falla del proveedor.
			if (response.status >= 500) recordFailure();
			throw new LlmError('http', detail, response.status);
		}

		let data: unknown;
		try {
			data = await response.json();
		} catch {
			recordFailure();
			throw new LlmError('bad_response', 'La IA devolvió algo que no es JSON.');
		}

		const firstChoice = (data as { choices?: Array<{ finish_reason?: unknown; message?: { content?: unknown; tool_calls?: unknown } }> })
			.choices?.[0];
		const choice = firstChoice?.message;
		if (!choice) {
			recordFailure();
			throw new LlmError('bad_response', 'La IA no devolvió ninguna respuesta.');
		}

		const toolCalls = Array.isArray(choice.tool_calls)
			? (choice.tool_calls as Array<{ id?: unknown; function?: { name?: unknown; arguments?: unknown } }>)
					.filter((call) => typeof call.function?.name === 'string')
					.map((call, index): ToolCall => ({
						id: typeof call.id === 'string' && call.id ? call.id : `call_${index}`,
						type: 'function',
						function: {
							name: String(call.function!.name),
							arguments:
								typeof call.function!.arguments === 'string'
									? call.function!.arguments
									: JSON.stringify(call.function!.arguments ?? {})
						}
					}))
			: [];

		const usage = (data as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
		failures = 0;

		return {
			content: typeof choice.content === 'string' ? choice.content : '',
			toolCalls,
			ms: Date.now() - startedAt,
			tokens: usage ? { prompt: usage.prompt_tokens ?? 0, completion: usage.completion_tokens ?? 0 } : null,
			finishReason: typeof firstChoice?.finish_reason === 'string' ? firstChoice.finish_reason : null
		};
	} finally {
		inFlight--;
	}
}

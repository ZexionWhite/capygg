/**
 * Configuración de la IA de CapyGG. Las claves y el proveedor salen del entorno (.env); los límites viven acá.
 *
 *   NVIDIA_API_KEY   clave de build.nvidia.com (obligatoria para que la IA funcione)
 *   LLM_MODEL        por defecto nvidia/nemotron-3-ultra-550b-a55b
 *   LLM_BASE_URL     por defecto https://integrate.api.nvidia.com/v1 (cualquier API compatible con OpenAI sirve)
 *   LLM_THINKING     "on" para dejar el razonamiento prendido (más lento); por defecto apagado
 *   TAVILY_API_KEY   clave de Tavily para buscar en internet (opcional: sin ella no busca)
 */
const env = (name: string): string => (process.env[name] ?? '').trim();

export const AI = {
	/** Leídos cada vez (no al importar) para que un cambio de entorno o una prueba no necesite reiniciar módulos. */
	get apiKey() {
		return env('NVIDIA_API_KEY');
	},
	get baseUrl() {
		return (env('LLM_BASE_URL') || 'https://integrate.api.nvidia.com/v1').replace(/\/$/, '');
	},
	get model() {
		return env('LLM_MODEL') || 'nvidia/nemotron-3-ultra-550b-a55b';
	},
	get thinking() {
		return env('LLM_THINKING').toLowerCase() === 'on';
	},
	get tavilyKey() {
		return env('TAVILY_API_KEY');
	},
	get tavilyBaseUrl() {
		return (env('TAVILY_BASE_URL') || 'https://api.tavily.com').replace(/\/$/, '');
	},

	/** El plan gratis de NVIDIA da 40 pedidos por minuto compartidos con todo lo demás que uses (OpenCode, etc.): se deja margen. */
	requestsPerMinute: 30,
	maxConcurrent: 3,
	/** Cuánto se espera un lugar libre antes de rendirse y contestar con las reglas. */
	maxQueueWaitMs: 6_000,
	requestTimeoutMs: 40_000,
	/** Presupuesto de salida normal. Si el modelo se queda sin lugar (finish_reason = length) se reintenta con `retryMaxTokens`. */
	maxTokens: 1400,
	retryMaxTokens: 3200,
	temperature: 0.9,
	topP: 0.95,

	/** Cortes automáticos cuando el proveedor falla. */
	breaker: { failuresToOpen: 3, openMs: 5 * 60_000, rateLimitOpenMs: 60_000, authOpenMs: 30 * 60_000 },

	/** Frecuencia máxima de respuestas de IA, para no gastar el cupo ni llenar el canal. */
	userCooldownMs: 6_000,
	guildHourlyCap: 60,

	/**
	 * Participación sin mención. Después de hablar, el bot queda "enganchado" en el canal un rato y evalúa los mensajes de
	 * quienes están en la conversación. Cada evaluación es un pedido al modelo, así que hay intervalo mínimo y tope por hora.
	 */
	engagement: {
		windowMs: 4 * 60_000,
		extendMs: 3 * 60_000,
		maxMs: 10 * 60_000,
		/** Mínimo entre dos evaluaciones en el mismo canal. */
		minGapMs: 15_000,
		/** Un mensaje de alguien más cuenta como parte de la charla si llega hasta este tiempo después de uno de los participantes. */
		flowGapMs: 60_000,
		guildHourlyCap: 30
	},

	/** Contexto del canal que se le pasa a la IA. */
	context: { messages: 8, maxAgeMs: 20 * 60_000, maxCharsPerMessage: 350 },
	/** Largo máximo de lo que se publica en total (las respuestas normales son cortas; esto solo habilita explicaciones largas). */
	replyMaxChars: 5400,
	/** Discord tolera 2000 caracteres por mensaje: lo más largo se manda en varios mensajes en vez de cortarlo. */
	messageChunkChars: 1900,
	maxMessageParts: 3,
	/** Cuánto se le muestra de lo que escribió la persona. */
	userMessageMaxChars: 700,

	search: {
		/** El plan gratis de Tavily da 1.000 créditos por mes y una búsqueda básica cuesta 1. */
		dailyCap: 40,
		monthlyCap: 900,
		maxResults: 4,
		snippetChars: 450,
		timeoutMs: 12_000
	},

	/** Datos de campeones inyectados automáticamente cuando se los nombra en el mensaje. */
	maxChampionsInjected: 2,
	/** Rondas de herramientas por respuesta (cada una es un pedido más al modelo). */
	maxToolRounds: 1
} as const;

/** `true` si hay clave del modelo (sin ella el bot sigue con las respuestas por reglas). */
export function aiConfigured(): boolean {
	return AI.apiKey.length > 0;
}

/** Todo lo ajustable del autoreply en un solo lugar. */
export const AUTOREPLY = {
	/** Solo se mira el principio de cada mensaje. */
	maxContentLength: 400,

	/** Espera mínima entre dos respuestas en un mismo canal. */
	channelCooldownMs: 60_000,
	/** Cuando alguien le habla directo al bot, puede contestar más seguido. */
	addressedChannelCooldownMs: 8_000,
	/** Espera mínima entre dos comentarios "porque sí" en un mismo canal. */
	ambientChannelCooldownMs: 20 * 60_000,
	/** Para que el bot no persiga a una persona. */
	userCooldownMs: 3 * 60_000,
	/** Tope de respuestas automáticas por servidor y por hora (sin contar cuando le hablan directo). */
	guildHourlyCap: 30,

	/** Probabilidad de comentar un mensaje cualquiera (sin palabra clave) y largo mínimo del mensaje. */
	ambientChance: 0.004,
	ambientMinLength: 30,
	/** Probabilidad de que un comentario "porque sí" venga con meme. */
	ambientImageChance: 0.12,

	/** Probabilidad de convertir una oportunidad ambiental en una pequeña secuencia de bait. */
	baitChance: 0.18,
	/** Tiempo durante el que el primer mensaje humano del canal puede responder al bait. */
	baitWindowMs: 12_000,
	/** Pausa entre la pregunta inocente y el remate. */
	baitSequenceDelayMs: 650,
	/** Límite global de secuencias pendientes para evitar crecimiento ilimitado. */
	conversationMaxPending: 1_000,

	/** Cuánto "tipea" antes de contestar, para que parezca que piensa. */
	typingMinMs: 700,
	typingMaxMs: 3_000,
	typingPerCharMs: 22,

	/** Tamaño máximo de una imagen local (Discord rechaza archivos grandes). */
	maxAttachmentBytes: 8 * 1024 * 1024,
	/** Cada cuánto se vuelve a leer la carpeta de assets. */
	assetListingTtlMs: 5 * 60_000
} as const;

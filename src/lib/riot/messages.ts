import { RiotApiError } from './client.js';

export function riotErrorMessage(error: unknown): string {
	if (!(error instanceof RiotApiError)) return 'Algo salió mal al consultar a Riot. Probá de nuevo en un rato.';

	switch (error.kind) {
		case 'NOT_FOUND':
			return 'No encontré esa cuenta. Revisá que el Riot ID y la región estén bien.';
		case 'RATE_LIMITED':
			return 'Riot está recibiendo muchas consultas en este momento. Esperá un par de minutos y probá de nuevo.';
		case 'KEY_INVALID_OR_EXPIRED':
			return 'Ahora mismo no puedo hablar con Riot. No es un problema de tu cuenta: hay que revisarlo del lado del bot, así que avisale a un administrador.';
		case 'UNAVAILABLE':
			return 'Los servidores de Riot no responden en este momento. Probá de nuevo más tarde.';
		case 'UNKNOWN':
			return 'Riot respondió algo que no esperaba. Probá de nuevo más tarde.';
		case 'INVALID_PUUID':
			return 'No pude actualizar los datos de esa cuenta. Si cambiaste tu Riot ID, desvinculala con `/unlink` y volvé a verificarla desde el panel.';
	}
}

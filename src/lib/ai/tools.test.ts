import assert from 'node:assert/strict';
import test from 'node:test';
import { detectExplicitToolIntent, detectRequestedMatchCount, detectRequestedQueue } from './tools.js';

test('routes coaching requests to the tactical analysis tool and factual requests to match detail', () => {
	assert.equal(detectExplicitToolIntent('analiza la última partida de Zexion'), 'analizar_partida');
	assert.equal(detectExplicitToolIntent('Analiza mi última partida y decime qué hice bien'), 'analizar_partida');
	assert.equal(detectExplicitToolIntent('Identificá mis puntos fuertes en la última partida'), 'analizar_partida');
	assert.equal(detectExplicitToolIntent('¿Tuve mala suerte en mi última partida?'), 'analizar_partida');
	assert.equal(detectExplicitToolIntent('Identificá mis puntos débiles'), 'perfil_conductual');
	assert.equal(detectExplicitToolIntent('¿Qué pasó en la última partida?'), 'analizar_partida');
	assert.equal(detectExplicitToolIntent('mostrame el detalle de la última partida'), 'detalle_partida');
	assert.equal(detectExplicitToolIntent('Analizá mi estilo de juego y mis patrones'), 'perfil_conductual');
	assert.equal(detectExplicitToolIntent('¿Soy un jugador agresivo o pasivo?'), 'perfil_conductual');
	assert.equal(detectExplicitToolIntent('¿Soy bueno con Ahri?'), 'perfil_conductual');
});

test('requires a current web lookup for dynamic League advice but uses official facts for rune descriptions', () => {
	assert.equal(detectExplicitToolIntent('¿Cuál es la mejor build actual para Ahri?'), 'buscar_web');
	assert.equal(detectExplicitToolIntent('¿Qué campeones están fuertes ahora en mid?'), 'buscar_web');
	assert.equal(detectExplicitToolIntent('¿Qué hace la runa Electrocutar?'), 'datos_runa');
	assert.equal(detectExplicitToolIntent('¿Qué runas me recomendás para Ahri?'), 'buscar_web');
});

test('does not force optional web search when Tavily is not configured', () => {
	assert.equal(detectExplicitToolIntent('¿Cuál es la mejor build actual para Ahri?', false), null);
	assert.equal(detectExplicitToolIntent('¿Qué campeones están fuertes ahora en mid?', false), null);
	assert.equal(detectExplicitToolIntent('buscá en internet el último parche', false), 'buscar_web');
});

test('routes recent match requests and parses requested queue and count aliases', () => {
	assert.equal(detectExplicitToolIntent('mis últimas 20 SoloQ'), 'historial_partidas');
	assert.equal(detectExplicitToolIntent('pasame mis últimos 35 juegos de Flex'), 'historial_partidas');
	assert.equal(detectExplicitToolIntent('mostrame 35 SoloQ'), 'historial_partidas');
	assert.equal(detectRequestedQueue('mis últimas 20 SoloQ'), 'solo');
	assert.equal(detectRequestedQueue('mis últimos 35 juegos de Flex'), 'flex');
	assert.equal(detectRequestedQueue('mis últimas partidas clasificatorias'), 'ranked');
	assert.equal(detectRequestedQueue('mis últimas partidas'), null);
	assert.equal(detectRequestedMatchCount('mis últimas 20 SoloQ'), 20);
	assert.equal(detectRequestedMatchCount('mostrame 35 SoloQ'), 35);
	assert.equal(detectRequestedMatchCount('historial de las últimas 500 partidas'), 500);
	assert.equal(detectRequestedMatchCount('mis últimas partidas'), null);
});

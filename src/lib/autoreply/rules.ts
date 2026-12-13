import { all, any, words, type Matcher } from './normalize.js';
import type { PoolName } from './responses.js';

export type MediaKind = 'meme' | 'emote';

export interface AutoReplyRule {
	id: string;
	/** Se evalúa sobre el texto normalizado (minúsculas, sin tildes). */
	matches: Matcher;
	/** Probabilidad (0 a 1) de que realmente conteste cuando la regla calza. Es baja a propósito. */
	chance: number;
	pool: PoolName;
	/** Probabilidad de que la respuesta lleve una imagen, y de qué tipo. */
	image?: { kind: MediaKind; chance: number };
}

/** Palabras que indican que se está hablando del lol (para no confundir "plata" dinero con "plata" rango). */
const lolContext = words(
	'lol',
	'league',
	'ranked',
	'rankeds',
	'rank',
	'elo',
	'lp',
	'soloq',
	'solo q',
	'duoq',
	'flex',
	'division',
	'liga',
	'clasificatoria',
	'clasificatorias',
	'partida',
	'partidas',
	'grieta'
);

/**
 * Reglas por palabra clave, en orden de prioridad: gana la primera que calza.
 * Se tira UN dado por mensaje con la probabilidad de esa regla; si pierde, el bot se queda callado.
 */
export const RULES: readonly AutoReplyRule[] = [
	/* ---------------------------------- LoL --------------------------------- */
	{
		id: 'lol-loss',
		matches: all(
			words(
				'perdi',
				'perdimos',
				'perdiste',
				'pierdo',
				'pierdes',
				'perdio',
				'perdieron',
				'derrota',
				'derrotas',
				'me comi un remake',
				'otra derrota'
			),
			lolContext
		),
		chance: 0.3,
		pool: 'lolLoss',
		image: { kind: 'emote', chance: 0.25 }
	},
	{
		id: 'lol-win',
		matches: all(words('gane', 'ganamos', 'ganaste', 'gano', 'victoria', 'subi', 'subimos', 'promo', 'promocione', 'promocionamos'), lolContext),
		chance: 0.25,
		pool: 'lolWin',
		image: { kind: 'emote', chance: 0.25 }
	},
	{
		id: 'lol-tilt',
		matches: words(
			'tilt',
			'tilteado',
			'tilteada',
			'tiltee',
			'tilteo',
			'inteo',
			'inteando',
			'intea',
			'intear',
			'inteo',
			'troll',
			'trolls',
			'int',
			'inting',
			'gap',
			'troleo',
			'trolleando',
			'ragequit',
			'toxico',
			'toxicos'
		),
		chance: 0.2,
		pool: 'lolTilt',
		image: { kind: 'emote', chance: 0.2 }
	},
	{
		id: 'lol-elohell',
		matches: words('elo hell', 'elohell', 'hardstuck', 'hard stuck', 'estancado', 'estancada', 'no subo', 'no puedo subir'),
		chance: 0.35,
		pool: 'lolEloHell'
	},
	{ id: 'lol-dodge', matches: words('dodge', 'dodgee', 'dodgear', 'dodgeo', 'dodgeamos', 'dodgeando'), chance: 0.3, pool: 'lolDodge' },
	{
		id: 'lol-surrender',
		matches: words('ff', 'ff15', 'ff 15', '/ff', 'surrender', 'rendirse', 'rendirnos', 'nos rendimos'),
		chance: 0.2,
		pool: 'lolSurrender'
	},
	{ id: 'lol-smurf', matches: words('smurf', 'smurfs', 'smurfeando', 'smurfear', 'smurfeo'), chance: 0.3, pool: 'lolSmurf' },
	{
		id: 'lol-lag',
		matches: words('lag', 'laggeo', 'laggea', 'laggeando', 'ping alto', 'mucho ping', 'laguea', 'lagueo', 'lagueando'),
		chance: 0.18,
		pool: 'lolLag'
	},
	{ id: 'lol-jungle', matches: words('jungla', 'jungle', 'jungler', 'jg', 'jg diff', 'junglero', 'cazador'), chance: 0.12, pool: 'lolJungle' },
	{ id: 'lol-yuumi', matches: words('yuumi apretadita', 'yuumi'), chance: 0.16, pool: 'lolYuumi' },
	{ id: 'lol-support', matches: words('soporte', 'support', 'supp'), chance: 0.1, pool: 'lolSupport' },
	{ id: 'lol-femboy', matches: words('femboy', 'femboys', 'pick de femboy'), chance: 0.2, pool: 'lolFemboy' },
	{ id: 'lol-adc', matches: words('adc', 'adcs', 'tirador', 'bot lane', 'botlane'), chance: 0.1, pool: 'lolAdc' },
	{
		id: 'lol-midtop',
		matches: words('mid diff', 'top diff', 'mid gap', 'top gap', 'midlane', 'mid lane', 'toplane', 'top lane', 'mid o feed'),
		chance: 0.1,
		pool: 'lolMidTop'
	},
	{ id: 'lol-yasuo', matches: words('yasuo', 'yone', 'zed', 'kassadin'), chance: 0.12, pool: 'lolYasuo', image: { kind: 'emote', chance: 0.15 } },
	{ id: 'lol-teemo', matches: words('teemo'), chance: 0.3, pool: 'lolTeemo', image: { kind: 'emote', chance: 0.2 } },
	{ id: 'lol-objectives', matches: words('baron', 'dragon', 'nexo', 'inhibidor', 'heraldo', 'nashor'), chance: 0.08, pool: 'lolObjectives' },
	{
		id: 'lol-ranks',
		matches: any(
			words(
				'hierro',
				'bronce',
				'esmeralda',
				'diamante',
				'challenger',
				'grandmaster',
				'master',
				'platino',
				'iron',
				'bronze',
				'silver',
				'gold',
				'platinum',
				'emerald',
				'diamond'
			),
			any(all(words('plata'), lolContext), all(words('oro'), lolContext))
		),
		chance: 0.06,
		pool: 'lolRanks'
	},
	{
		id: 'lol-ranked',
		matches: words(
			'ranked',
			'rankeds',
			'rankear',
			'rankeando',
			'soloq',
			'solo q',
			'solo duo',
			'duoq',
			'duo q',
			'clasificatoria',
			'clasificatorias',
			'flex'
		),
		chance: 0.06,
		pool: 'lolRanked'
	},
	{
		id: 'lol-generic',
		matches: words('lol', 'league of legends', 'league', 'liga de leyendas', 'lolcito'),
		chance: 0.03,
		pool: 'lolGeneric',
		image: { kind: 'emote', chance: 0.2 }
	},

	/* ------------------------------ Programación ----------------------------- */
	{
		id: 'dev-mymachine',
		matches: words('en mi maquina', 'en mi pc', 'funciona en mi', 'anda en mi maquina', 'en mi compu', 'en local funciona', 'en local anda'),
		chance: 0.5,
		pool: 'devMyMachine'
	},
	{
		id: 'dev-friday-deploy',
		matches: all(words('viernes'), words('deploy', 'deployar', 'deployo', 'produccion', 'prod', 'subir')),
		chance: 0.5,
		pool: 'devDeploy',
		image: { kind: 'meme', chance: 0.25 }
	},
	{
		id: 'dev-deploy',
		matches: words('deploy', 'deployar', 'deployo', 'deployando', 'produccion', 'prod', 'hotfix', 'hot fix', 'rollback'),
		chance: 0.15,
		pool: 'devDeploy'
	},
	{
		id: 'dev-git',
		matches: words(
			'git',
			'github',
			'gitlab',
			'merge',
			'merge conflict',
			'conflicto de merge',
			'rebase',
			'commit',
			'commits',
			'force push',
			'pull request'
		),
		chance: 0.1,
		pool: 'devGit'
	},
	{
		id: 'dev-bug',
		matches: words(
			'bug',
			'bugs',
			'bugueado',
			'buggeado',
			'error',
			'errores',
			'no funciona',
			'no anda',
			'no compila',
			'stack trace',
			'stacktrace',
			'undefined',
			'null',
			'exception',
			'excepcion',
			'crashea',
			'crasheo',
			'se rompio'
		),
		chance: 0.1,
		pool: 'devBug',
		image: { kind: 'meme', chance: 0.15 }
	},
	{
		id: 'dev-ai',
		matches: words(
			'ia',
			'chatgpt',
			'gpt',
			'copilot',
			'claude',
			'gemini',
			'inteligencia artificial',
			'openai',
			'llm',
			'prompt',
			'prompts',
			'cursor',
			'deepseek'
		),
		chance: 0.15,
		pool: 'devAi'
	},
	{
		id: 'dev-lang',
		matches: words(
			'javascript',
			'typescript',
			'python',
			'java',
			'php',
			'rust',
			'c++',
			'c#',
			'react',
			'node',
			'nodejs',
			'css',
			'html',
			'sql',
			'vue',
			'angular',
			'golang',
			'django',
			'tailwind'
		),
		chance: 0.06,
		pool: 'devLang'
	},
	{
		id: 'dev-tools',
		matches: words('npm', 'node modules', 'pnpm', 'yarn', 'docker', 'dockerfile', 'legacy', 'regex', 'backup', 'base de datos', 'database'),
		chance: 0.08,
		pool: 'devTools'
	},

	/* ----------------------------- Charla general ---------------------------- */
	{
		id: 'sleepy',
		matches: words('me voy a dormir', 'me voy a la cama', 'a dormir', 'buenas noches', 'me duermo', 'hora de dormir'),
		chance: 0.18,
		pool: 'sleepy'
	},
	{
		id: 'dev-sleep',
		matches: words('cafe', 'cafecito', 'insomnio', 'no dormi', 'no pude dormir', 'trasnoche', 'trasnochar', 'desvelado', 'desvelada', 'sueno'),
		chance: 0.1,
		pool: 'devSleep'
	},
	{
		id: 'school',
		matches: words(
			'parcial',
			'parciales',
			'examen',
			'examenes',
			'final',
			'finales',
			'facultad',
			'tp',
			'tps',
			'tarea',
			'tareas',
			'recuperatorio',
			'cursada',
			'universidad',
			'terciario'
		),
		chance: 0.1,
		pool: 'school'
	},
	{ id: 'monday', matches: words('lunes', 'es lunes', 'odio los lunes'), chance: 0.25, pool: 'monday' },
	{
		id: 'food',
		matches: words(
			'hambre',
			'pizza',
			'asado',
			'milanesa',
			'empanada',
			'empanadas',
			'fernet',
			'mate',
			'facturas',
			'helado',
			'hamburguesa',
			'cena',
			'almuerzo',
			'merienda',
			'choripan',
			'pancho'
		),
		chance: 0.1,
		pool: 'food',
		image: { kind: 'meme', chance: 0.1 }
	},
	{ id: 'bored', matches: words('aburrido', 'aburrida', 'me aburro', 'aburridisimo', 'sin nada que hacer'), chance: 0.22, pool: 'bored' },
	{ id: 'heat', matches: words('calor', 'calorcito', 'que calor', 'mucho calor'), chance: 0.12, pool: 'heat' },
	{
		id: 'greeting',
		matches: words('hola', 'holaa', 'holis', 'buenas', 'buen dia', 'buenos dias', 'buenas tardes'),
		chance: 0.05,
		pool: 'greeting'
	},
	{
		id: 'laugh',
		matches: { test: (text) => /(?<![a-z0-9])(?:(?:ja){2,}j?|(?:js){2,}|xd+|kek|lmao|lmfao)(?![a-z0-9])/.test(text) },
		chance: 0.015,
		pool: 'laugh'
	},
	{
		id: 'question',
		matches: all(
			{ test: (text) => text.includes('?') },
			words(
				'alguien',
				'alguno',
				'sabe',
				'saben',
				'opinan',
				'opina',
				'recomiendan',
				'recomienda',
				'como se hace',
				'que hago',
				'ayuda',
				'ayudenme'
			)
		),
		chance: 0.05,
		pool: 'question'
	}
];

/* ------------------------------ Hablarle al bot ------------------------------ */

/** Palabras que significan "te estoy hablando a vos, bot". */
export const BOT_NAME = words('capygg', 'capy', 'capybara', 'capibara', 'carpincho', 'carpinchito', 'bot');

export const ADDRESSED_INSULT = words(
	'tonto',
	'puto',
	'puta',
	'pelotudo',
	'pelotuda',
	'boludo',
	'boluda',
	'idiota',
	'imbecil',
	'idiota',
	'imbecil',
	'gil',
	'gilipollas',
	'gilipollas',
	'gilipollas',
	'gilipollas',
	'tonta',
	'inutil',
	'basura',
	'horrible',
	'pesimo',
	'pesima',
	'trucho',
	'trucha',
	'no sirve',
	'callate',
	'cerra el orto',
	'molesto',
	'pesado',
	'aburrido',
	'malisimo',
	'roto',
	'lento'
);
/**
 * Insultos que sí justifican un timeout. Es una lista mucho más corta que ADDRESSED_INSULT a propósito: esa incluye cosas
 * como "lento", "roto" o "aburrido" (quejas, no insultos) y "boludo" (en Argentina suele ser cariñoso), y un timeout
 * es una sanción de verdad. Se escriben ya normalizados (sin tildes ni mayúsculas).
 */
export const ADDRESSED_INSULT_STRONG = words(
	'pelotudo',
	'pelotuda',
	'idiota',
	'imbecil',
	'gilipollas',
	'inutil',
	'basura',
	'callate',
	'cerra el orto',
	'hijo de puta',
	'andate a la mierda'
);

export const ADDRESSED_THANKS = words(
	'gracias',
	'graciass',
	'buen bot',
	'genio',
	'genia',
	'crack',
	'capo',
	'capa',
	'idolo',
	'grande',
	'te amo',
	'te quiero',
	'mejor bot',
	'te adoro',
	'sos lo mas'
);

/** Probabilidades cuando le hablan al bot: `mention` = lo mencionan o le responden; `named` = solo dicen su nombre. */
export const ADDRESSED_CHANCE = {
	mention: { insult: 0.95, thanks: 0.95, question: 0.9, generic: 0.85 },
	named: { insult: 0.8, thanks: 0.8, question: 0.6, generic: 0.35 }
} as const;

/** Probabilidad de que una respuesta al bot lleve un meme. */
export const ADDRESSED_IMAGE_CHANCE = 0.08;

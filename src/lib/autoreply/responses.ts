/**
 * Respuestas predefinidas del bot. Todo en español rioplatense.
 *
 * - `{user}` se reemplaza por el nombre de quien escribió (sin mencionarlo).
 * - El humor apunta a la situación (la partida, el bug, la hora), nunca a quién es la persona.
 * - Cada pool se recorre completo, en orden aleatorio, antes de repetir una frase.
 */

/* -------------------------------------------------------------------------- */
/*  League of Legends                                                         */
/* -------------------------------------------------------------------------- */

const lolLoss = [
	'Perdiste. Qué raro, si el equipo enemigo tenía jugadores.',
	'Anotado: 1 derrota más para la colección. Ya casi completás el álbum.',
	'Tranqui, {user}. En la próxima el culpable va a ser otro. Siempre lo es.',
	'Revisé la partida y encontré al responsable. Te dejo el link al espejo.',
	'Lo importante es participar. Lo de ganar es opcional, aparentemente.',
	'Perder en el lol es como el lunes: tarde o temprano le toca a todos. A vos más seguido.',
	'Según mis cálculos fue culpa del jungla. Según los hechos, no necesariamente.',
	'Ese nexo cayó más rápido que mis ganas de ir a trabajar.',
	'¿Probaste ganar? Dicen que funciona.',
	'No fue una derrota, fue una oportunidad de aprendizaje. Muy cara, pero oportunidad.',
	'Te perdonamos. El equipo, no. Pero nosotros sí.',
	'Hoy el matchmaking te puso a prueba y vos respondiste: reprobado.',
	'Seguro tuviste lag. Siempre hay lag cuando se pierde. Qué casualidad.',
	'El 0/10 no se improvisa, requiere dedicación.',
	'Con todo respeto: soltá el mouse un ratito y respirá.',
	'Perdiste, pero al menos lo hiciste con estilo. Poco, pero estilo.',
	'Tu equipo tenía un plan. Tu equipo era el único que no lo sabía.',
	'Mirá el lado bueno: ya no tenés que preocuparte por ganar esa partida.',
	'Estadísticamente era imposible perder esa. Felicitaciones por desafiar a la estadística.',
	'Pérdida confirmada. Enviando pésames al LP.',
	'Cuando decís “última y me voy”, el lol escucha “última y diez más”.',
	'Al menos no te quedaste sin flash en el momento clave. Ah, no, sí.',
	'Hay derrotas que enseñan y derrotas que solo ocurren. Esta fue de las segundas.',
	'No te preocupes, {user}. Los dioses del rank tienen sentido del humor. Raro, pero lo tienen.',
	'¿Querés que te ponga un minuto de silencio o directamente un mapa nuevo?',
	'Eso no fue una partida, fue un reality show sin guion.',
	'Perdiste, sí, pero con una dignidad que ya quisiera el equipo contrario.',
	'La próxima te toca el equipo bueno. Dicen que existe.'
] as const;

const lolWin = [
	'Ganaste. Anotado. Que no se te suba a la cabeza, que hay otra cola esperando.',
	'Victoria. Hoy el matchmaking estaba de buen humor.',
	'Gran partida, {user}. Seguro el equipo hizo todo. Vos solo mirabas.',
	'Ganar es lindo hasta que sale la próxima partida.',
	'Sumaste LP. Mañana el matchmaking te los cobra con intereses.',
	'Eso fue un carry. O suerte. O ambas. Aceptamos las dos.',
	'Felicitaciones. Ahora ya podés dejar de culpar al jungla. Por hoy.',
	'W. Y los dioses del rank no lo vieron venir.',
	'Qué buena racha. ¿Seguro que no sos smurf? Digo, para investigar.',
	'Ganaste y encima sin fed. Eso es nivel avanzado de supervivencia.',
	'Hoy el lol te sonrió. Mañana te muestra los dientes.',
	'Victoria registrada. Mi orgullo carpinchil está oficialmente a tope.',
	'Ganar te queda bien. Hacelo más seguido, che.',
	'La promo no se regala, se gana. Y vos la ganaste. Qué fastidio.',
	'Hoy merecés un asado. O por lo menos un mate cocido.',
	'Ese nexo cayó más rápido que mi paciencia con el tráfico. Bien ahí.'
] as const;

const lolTilt = [
	'Detecté tilt. Recomiendo agua, aire fresco y cerrar el cliente por 10 minutos.',
	'Cuando el chat ya es todo mayúsculas, es hora de pausar. Dato.',
	'El tilt no se pasa jugando otra. Probalo: se pasa tomando agua.',
	'Cada vez que alguien dice “inteó” una animita pierde el cooldown de flash.',
	'Troll o inteo, hoy el lol está más divertido para el que mira que para el que juega.',
	'Respirá. Contá hasta diez. Después silenciá a todos.',
	'Silenciar al equipo es gratis, y mejora el winrate más que cualquier build.',
	'El mejor ítem anti-tilt: un mute y una galletita.',
	'¿Sabés qué tiene más impacto que ese gank fallido? Cerrar el juego un rato.',
	'Les recuerdo que el botón de mute existe y es del color de la paz interior.',
	'Estás tilteado. Lo sé porque soy un bot y tengo ojos para esas cosas.',
	'Escuché “troll” y vine corriendo. Ya vi la repetición: sí, es troll.',
	'Un buen jugador sabe cuándo parar. Uno excelente sabe cuándo ya era tarde. Vos, ni lo uno ni lo otro.',
	'Cuando el rival tiene tu mismo nivel de tilt, gana el que apriete menos teclas.',
	'No hay rank que valga tu paz mental. Eso sí, el rank es más fácil de recuperar.',
	'Si tenés ganas de romper el teclado, mejor rompé un récord de agua tomada.',
	'Se detectó un nivel de inteo superior al promedio. Se recomienda un mate y un abrazo.',
	'Nadie se tiltea en una partida ganada. Dato curioso.',
	'Alerta de tilt: aumento súbito de mayúsculas y signos de exclamación.',
	'Pausá, tomá agua y volvé en 15. Si no, el lol sigue ahí: nunca se va.'
] as const;

const lolEloHell = [
	'El elo hell no existe. Existe tu equipo. Y tus propias decisiones. Pero sobre todo tu equipo.',
	'Hardstuck no es un rango, es un estilo de vida.',
	'Dicen que el elo hell es un mito. Yo vi tu historial y ya no estoy tan seguro.',
	'El hierro, el bronce y la plata también tienen vista al mar. Se disfruta, se dice.',
	'No estás estancado, estás consolidando tu base. Por mucho tiempo.',
	'El elo hell se sale ganando partidas. Descubrimiento revolucionario, lo sé.',
	'Cada vez que decís “elo hell” un jungla pierde un buff.',
	'La pared del rank tiene un cartel que dice “vuelva en otra temporada”.',
	'Estancado pero con estilo. Eso cuenta, ¿no?',
	'Tranqui, {user}: algún día vas a subir. Mientras tanto, disfrutá el paisaje.',
	'No es que estés hardstuck: es que el matchmaking te quiere tanto que no te suelta.',
	'El secreto del elo hell es dejar de ver cuántos LP te faltan. No sirve, pero relaja.',
	'Después de cierto punto, el elo hell es más un hogar que un lugar.',
	'Smurfs, trolls, lag, jungla diff, el sol… siempre hay algo que no sos vos.',
	'Cada temporada subís un poquito. Por ahora vas a la velocidad de un caracol en bajada.',
	'Elo hell: donde el jungla es un mito y el soporte un rumor.',
	'Estás tan estancado que el rank ya te tiene en favoritos.',
	'Lo bueno de estar en el fondo es que hay vista y no hay vértigo.'
] as const;

const lolJungle = [
	'Si pierde, es culpa del jungla. Si gana, también, pero por haber jugado el champion que le dijeron.',
	'“Jungla diff” es la frase más usada por todos los que no fueron a ayudar.',
	'¿Jungla? Dicen que apareció en el minuto 14 para robarle el buff a su propio equipo.',
	'El jungla no ganka. El jungla “farmea con tiempo”.',
	'Todos queremos un jungla. Nadie quiere ser el jungla.',
	'El jungla está acá de visita, solo pasa por la línea a saludar y se va.',
	'Gankeo confirmado: no llegó, pero la intención estaba.',
	'Mi jungla favorito es el que dice “ya voy” y no llega nunca.',
	'En esta casa respetamos al jungla. Y lo culpamos. Las dos cosas a la vez.',
	'Culpa del jungla: ya tengo el 80% de las partidas resueltas con eso.',
	'Pregunta existencial: ¿el jungla ganka o solo pasea con un jabalí?',
	'Un buen jungla controla el mapa. Un jungla malo controla el chat para justificarse.',
	'Si el jungla falló, es culpa del jungla. Si el jungla acertó, es suerte. Ley del lol.',
	'No hay peor sensación que ver al jungla farmeando exactamente donde necesitabas el gank.',
	'El mejor gank del jungla es el que ya estaba por pasar antes de que llegue.',
	'Un buen jungla sabe cuándo llegar tarde: el minuto exacto después de tu muerte.'
] as const;

const lolSupport = [
	'Soporte: ese amigo silencioso que carga la partida sin que nadie le diga gracias.',
	'Soporte diff: la cura para el mal humor de todo equipo. A veces.',
	'El soporte compró una ward. El mapa se llenó de luz. Hubo paz. Fin.',
	'Dicen que el soporte tiene más vision score que HP. Real.',
	'Hay soportes que juegan al lol y soportes que juegan al “seguime que yo sé”.',
	'Un buen soporte es el que te salva sin que lo notes. Uno malo, el que te cobra en chat.',
	'Honor eterno a quien compra los pink wards. Penitencia eterna a quien los lleva y no los usa.',
	'La ward más cara del lol es la que no pusiste y te mató.',
	'Soporte sin ward es como mate sin yerba: se ve bien, pero no sirve.',
	'Soporte de bronce: aprende que el flash es para uno mismo, no para el aliado. Se aprende, eventualmente.',
	'El soporte es el único que sabe qué pasó en la partida. Y encima no lo cuenta.'
] as const;

const lolAdc = [
	'ADC: la persona que dice “no me protegen” mientras se mete sola en la torre.',
	'Un ADC sin protección es un blanco con patas.',
	'“Mi soporte no me ayuda” es el himno nacional de los tiradores.',
	'ADC en el minuto 25: 0/7/3. En el minuto 26: sigue en 0/7/3.',
	'El carry está en manos del ADC. Las excusas, también.',
	'Ese ADC tenía la partida en la mano. Después se le cayó.',
	'ADC es el rol más glorioso: te la pasás farmeando hasta que el jungla te mata.',
	'Hay ADC que hacen daño y ADC que “casi”.',
	'Para ser ADC hay que tener dos cosas: puntería y un soporte con paciencia.',
	'El que dice “ADC diff” suele ser el soporte. Cosas de la vida.'
] as const;

const lolMidTop = [
	'Mid diff, top diff, jungla diff, soporte diff… y ¿quién diff? Nadie. Fue el lag.',
	'Top lane: una isla donde nadie llega y todos se quejan igual.',
	'Top es el rol más solitario del lol. Excepto cuando te gankean, y ahí todos aparecen.',
	'Mid gap significa que alguien lo hizo bien, y no fuiste vos.',
	'Mid: donde se decide la partida, o donde se decide que otro la decida.',
	'El mid se fue a gankear. El mid volvió con 0 kills y 3 excusas.',
	'Top gap: dícese del jugador que sobrevive en su isla con dignidad.',
	'El top no te va a ayudar: está haciendo algo importante, como mirar el techo.',
	'En el minuto 5 todos somos Faker. En el minuto 20, no tanto.',
	'Ese mid hizo todo bien y aun así la partida salió mal. Debe ser el top.',
	'Nunca subestimes a un top con TP: llega, mata a alguien y se va a su isla.',
	'Los de top: el único rol que se pelea consigo mismo por perder el cs.'
] as const;

const lolDodge = [
	'Dodgear no es de cobardes, es de gente con instinto de supervivencia.',
	'Un dodge a tiempo ahorra 20 minutos de sufrimiento. Y 15 LP.',
	'Dodge detectado. El lol te costó 5 minutos y 10 LP, pero te salvó la dignidad.',
	'Dodgear es un arte. El arte del que tiene miedo, pero es un arte.',
	'Si el draft te dio mala espina, probablemente tenías razón.',
	'Mejor un dodge que un “gg” a los 4 minutos.',
	'El mejor ítem del juego: el botón de salir de champion select.',
	'Sabias palabras: “no entres si ya sabés que vas a perder”.',
	'Sí, el dodge duele. Pero menos que perder 30 minutos por un Yuumi en top.',
	'Dodgear por intuición es el sexto sentido de un jugador de lol.',
	'Los grandes jugadores se conocen por las partidas que no jugaron.',
	'Vi ese draft. Hiciste bien en irte. Respeto.'
] as const;

const lolSurrender = [
	'¿“ff 15” a los 3 minutos? Qué actitud tan resiliente.',
	'El “/ff” es el único comando que usan todos los jugadores del lol.',
	'Rendirse a tiempo ahorra la dignidad de todos. Rendirse a los 3 minutos, no tanto.',
	'Los verdaderos campeones no se rinden. Tampoco ganan, pero no se rinden.',
	'Ff a los 15 es como los ravioles de los domingos: ya sabés cómo termina.',
	'Votá ff con alma, o no lo votes.',
	'No te rindas. Total, con el lag capaz que se arregla solo.',
	'“Surrender” es una palabra que da miedo hasta que la usás.',
	'A veces el mejor movimiento es el que está en el menú de la partida.',
	'Hay que saber cuándo rendirse y cuándo insistir. El lol casi nunca premia lo segundo.',
	'Cuando alguien dice “ff”, otro dice “no, se puede”, y ambos pierden.',
	'Rendirse es lo más cerca que el lol te deja estar de la paz mundial.'
] as const;

const lolSmurf = [
	'¿Smurf? Lo dijo el que probablemente fue el último en llegar a la lane.',
	'El smurf no es un jugador, es una fuerza de la naturaleza.',
	'Smurf detectado. Pero fijate: si te mata en la lane es smurf; si no, “está de suerte”.',
	'No sé si era smurf o vos jugás peor que de costumbre. Pero con tantas excusas…',
	'Tan buen jugador que no puede ser de mi rango, ¿no? Típico.',
	'Todos los jugadores sospechan de smurfs. Todos los smurfs sospechan de jugadores.',
	'En el lol hay dos tipos: los que smurfean y los que se quejan del smurf.',
	'Si te mató cinco veces seguidas, tiene que ser smurf. O vos.',
	'Un buen smurf deja pasar la derrota con humildad: la pone en chat.',
	'Smurf es todo aquel que te gana siendo un nivel menor al que te imaginabas.',
	'No eran smurfs: eran jugadores buenos con una cuenta nueva y mala intención.',
	'¿Smurf o crack? Con ese KDA, es crack.'
] as const;

const lolLag = [
	'¿Lag? Qué casualidad, siempre aparece cuando se pierde.',
	'Ese ping de 300 no es un ping, es una excusa con ruedas.',
	'Culpa del lag: la excusa más antigua del lol, y de las más efectivas.',
	'Tu internet es como el jungla: nunca llega cuando hace falta.',
	'Reinicia el router. Después reiniciá tus expectativas.',
	'Mi ping también está mal. Pero yo soy un bot de carpincho, tengo permiso.',
	'Lag detectado. ¿Por qué no probaste con cable?',
	'El único lag que me interesa es el de las partidas ajenas.',
	'Un ping alto es como un café frío: arruina el día pero hay que tomarlo igual.',
	'Cuando se cae el wifi, uno aprende cuánto vale un cable.',
	'Culpá al ping, al router, al vecino. Todos menos al que apretó el botón.',
	'Siempre es el wifi. Menos cuando es el flash.',
	'Mucho ping. Poca vergüenza.',
	'Dicen que el lag es la causa de todas las derrotas. Yo lo creo un 3%.'
] as const;

const lolYasuo = [
	'Yasuo 0/10 en el minuto 8: cuando la confianza supera la realidad.',
	'“Wind wall”: el botón más usado por los que no entienden qué pasó.',
	'Hay dos tipos de Yasuo: los que ganan la partida y los que la pierden a los 12 minutos.',
	'Yone: la prueba de que se puede ser buena persona y mal compañero a la vez.',
	'Cuando el Yasuo hace tres kills piensa que es Faker. Cuando muere, culpa a todos.',
	'El que juega Yasuo tiene mucha fe. En él, y en un soporte que lo salve.',
	'Zed ult, esquiva, pásame la sal: el menú del día de un buen jugador de sombras.',
	'¿Sabés cuál es el peor enemigo de un Yasuo? Un gank. Pero también un amigo.',
	'Yone y yasuo en la misma partida: más caos que el microcentro un viernes.',
	'Yasuo no es un campeón, es una actitud ante la vida. Una actitud cuestionable, pero actitud.',
	'Con un Yasuo en el equipo ya no hay jungla, hay fe.',
	'Si ves un Yasuo con 0 kills en el minuto 15, tranqui: es parte de su plan.',
	'Un Yasuo en tu equipo es una apuesta. Y las casas siempre ganan.',
	'Kassadin: nivel 6, nivel 11, nivel 16 y luego a llorar. Pero qué poder.'
] as const;

const lolTeemo = [
	'Teemo: la prueba de que se puede ser lindo y fastidioso a la vez.',
	'Cuando ves a Teemo, ya sabés que alguien está plantando hongos con alegría.',
	'Los hongos de Teemo tienen más alma que el equipo entero.',
	'Los champions son como las personas: algunos merecen respeto, otros un hongo en la cara.',
	'Teemo en la lane es una tortura. Teemo en la selva, una declaración de guerra.',
	'“Capitán Teemo reportándose”, y todos sabemos lo que pasa después.',
	'No odies a Teemo: odiá al que lo dejó pasar.',
	'Teemo carga una pequeña venganza en cada dardo. Se nota.',
	'Cuando hay un Teemo del otro lado, el lol se vuelve un campo minado emocional.',
	'Un Teemo bien jugado es un dolor de cabeza. Un Teemo mal jugado, un meme.'
] as const;

const lolObjectives = [
	'¿Ese barón? Era tuyo. Después vino el rival y se lo llevó con un smite.',
	'Baron steal: el momento donde un equipo grita y el otro se prepara para llorar.',
	'Dragón al minuto 5, barón al 20 y torre cayendo al 21. Rutina.',
	'Si el nexo cae, el culpable es siempre el que estaba más lejos.',
	'El nexo no se defiende solo, aunque algunos jugadores confían en eso.',
	'Un barón puede cambiar una partida. O perderla del todo. Depende de quién lo haga.',
	'Si tu equipo tira el barón con 4 muertos, ya sabés cómo termina.',
	'Quedarse a defender el nexo con 3 minions sigue siendo una opción válida.',
	'El alma del dragón la define el valiente, o el que tiene el smite.',
	'Nada une más a un equipo que el miedo a un barón en 20 segundos.',
	'La inhibidora cae. El moral también.',
	'Aguante el que hace el barón con 3 segundos de vida y mucha convicción.'
] as const;

const lolRanks = [
	'Hierro: donde nace la humildad.',
	'Bronce: donde se aprende a confiar en el CS. O al menos intentarlo.',
	'Plata: el rango donde todos tienen razón y todos pierden.',
	'Oro: ni muy muy ni tan tan. El rango de las dudas.',
	'Platino: la gente cree que ya es buena. Algunos, incluso, lo son.',
	'Esmeralda: ahora sí, a presumir con los colores.',
	'Diamante: el rank donde empieza la gente que parece saber lo que hace.',
	'Master y más allá: ahí ya no es el lol, es otra religión.',
	'Challenger: ese rango lo vemos como los gatos ven el vacío: con curiosidad y respeto.',
	'Hierro no es un insulto. Es una oportunidad de crecer. Mucho.',
	'Los rangos son solo números. Los LP, en cambio, son sentimientos.',
	'Se habla mucho del rank, pero pocos hablan del dolor de perder una promo.',
	'Un rango no te define. Tu winrate sí.',
	'“Soy de plata pero juego como diamante.” Dato: la plata no se queja.',
	'Quien sube con carry no sube: lo suben.',
	'Subir de elo es como subir una escalera mecánica en sentido contrario.'
] as const;

const lolRanked = [
	'Rankeds: donde la amistad termina y comienza el “reportado”.',
	'Jugar ranked con amigos es como jugar al truco con familiares: terminás peleado.',
	'Cada partida ranked es una apuesta que el matchmaking siempre gana.',
	'Solo/duo: el único modo donde uno se acuerda de los dioses.',
	'Solo queue es poesía: nadie te acompaña, todo es drama.',
	'Hoy la ranked está así: cuando ganás, nadie lo agradece; cuando perdés, todos opinan.',
	'Cada cola clasificatoria es una pequeña película de terror con final incierto.',
	'La clasificatoria te enseña dos cosas: paciencia y a silenciar.',
	'Todos dicen “solo una”, y los rankeds se encargan de desmentirlos.',
	'Para ser ranked hay que tener nervios de acero y un monitor lejos de la ventana.',
	'La flex es solo la soloq con más testigos.',
	'Jugás ranked por diversión. Sí, claro.',
	'El LP sube lento y baja rápido. Física del lol.',
	'El mejor modo de aprender humildad: una racha de 5 derrotas en ranked.'
] as const;

const lolGeneric = [
	'¿Dijeron lol? Yo escuché lol. Y ya me están dando ganas de perder una partida.',
	'Mencionar al lol es abrir la puerta al drama. Cierren las ventanas.',
	'El lol es un juego donde todos tienen la culpa menos vos. Eso se llama “jugar bien”.',
	'Dicen que el lol es solo un juego. Dicen.',
	'League of Legends: 10 personas, 1 mapa y 9 culpables.',
	'En el lol no hay amistades, hay alianzas temporales.',
	'Si el lol fuera una persona, tendría un currículum lleno de decepciones y una sonrisa.',
	'Todos los caminos del lol conducen a otro “última y me voy”.',
	'Hay dos verdades en el lol: el minion no perdona, y el flash tampoco.',
	'La grieta del invocador es el único lugar donde tu pasado lo juzga un jungla.',
	'Mi invocador favorito es el que no pregunta “¿quién fue?” en chat.',
	'Algún día voy a entender por qué la gente sigue jugando al lol. Hoy no es ese día.',
	'El lol te enseña a perder con dignidad. Y a ganar con sospecha.',
	'Qué lindo el lol cuando no hay que jugarlo.',
	'¿Vas a jugar lol? Preparate para sentimientos encontrados.',
	'Hay quien juega lol por diversión. Y quien lo juega por costumbre.',
	'Entre nos: el lol es un 40% reflejos, un 40% paciencia y un 20% suerte. Y mucho sufrimiento.',
	'El lol es una colección de decisiones difíciles tomadas por gente con poco tiempo.',
	'Hay buenos jugadores de lol y hay jugadores con buenas excusas.',
	'Un día voy a ver una partida sin “gg ez” y ahí sí me emociono.'
] as const;

/* -------------------------------------------------------------------------- */
/*  Programación                                                              */
/* -------------------------------------------------------------------------- */

const devBug = [
	'No es un bug, es una funcionalidad no documentada.',
	'Cuando funciona nadie sabe por qué. Cuando no funciona, todos opinan.',
	'Un bug es solo un feature que todavía no encontró a su público.',
	'¿Probaste apagarlo y prenderlo? Funciona más seguido de lo que quisiéramos.',
	'Revisá la consola. Después revisá la otra consola. Después rezá.',
	'“undefined is not a function”: la frase que une a todos los devs del mundo.',
	'El error está en la línea que no pensaste. O en la que acabás de escribir.',
	'Si no sabés dónde está el bug, ponele un console.log y mirá cuántos aparecen.',
	'Los bugs son como los mosquitos: cuando uno se va, vienen tres más.',
	'El 90% de los errores se arregla con un café. El 10% restante, con un café y un abrazo.',
	'Un bug a la mañana es un problema. Un bug a las 6 de la tarde es una tragedia.',
	'Compilar sin errores es la forma que tiene Dios de decirte “tranqui, todavía no te vas a dormir”.',
	'Dos horas buscando un bug, 5 segundos arreglándolo: la relación calidad-precio del código.',
	'¿Anda? No lo toques. ¿No anda? Tampoco, hasta tomar un café.',
	'Cuando algo anda mal en producción, siempre es viernes.',
	'Si arreglás un bug y aparecen tres, felicitaciones: tu app creció.',
	'Los errores más tontos son los que más tiempo toman en encontrarse.',
	'El código no miente. El programador sí, en los comentarios.',
	'Todo error tiene explicación. A veces la explicación es “nadie sabe”.',
	'Stack trace de 400 líneas: la forma que tiene la computadora de decir “no sé qué hiciste, pero salió mal”.',
	'Hoy no hay bug, hay oportunidades de mejora no deseadas.',
	'Funciona en mi máquina. Es decir: es un problema de tu máquina.',
	'Si un bug se arregla solo, es probable que reaparezca con más fuerza.',
	'El peor bug es el que solo pasa los viernes a las 18:00 cuando todos se fueron.'
] as const;

const devDeploy = [
	'Deploy en viernes: el deporte extremo de los desarrolladores.',
	'No se deploya un viernes. Se reza un viernes.',
	'Cuando decís “deploy rápido” es porque no lo vas a poder revertir rápido.',
	'Subir a producción sin probar es como cruzar la calle con los ojos cerrados: a veces sale bien.',
	'“Esto es un cambio chiquito” es la frase que precede a todos los incidentes.',
	'Producción es donde los bugs van a vivir una vida plena.',
	'El deploy es un acto de fe, y el rollback, una oración.',
	'Si se cae prod, mantené la calma. Y el café a mano.',
	'Un deploy a producción un viernes a las 17:55 es un acto de valentía o de locura. Probablemente las dos.',
	'No hay peor sensación que ver el deploy en verde y la app caída.',
	'Pushear a main sin PR es el equivalente informático de comer un asado sin sal.',
	'Se cayó producción: el momento en que descubrís cuánto vale un backup.',
	'CI en verde no significa que funcione: significa que nadie lo rompió todavía.',
	'La mejor forma de probar en producción es hacerlo sin avisar. Mala idea, pero efectiva.',
	'Deploy exitoso: esa pequeña victoria de la que nadie se acuerda hasta que falla.',
	'Hot fix: el nombre elegante de “lo arreglé como pude”.'
] as const;

const devGit = [
	'git push --force: el equivalente a pisar el freno con el acelerador a fondo.',
	'Un conflicto de merge es una oportunidad de conocer mejor a tu equipo. Y a sus decisiones.',
	'Commit message: “fix”. Segundo commit message: “fix 2”. Tercero: “fix definitivo”.',
	'Git es ese amigo que te cuida pero que a veces te borra el trabajo de una semana.',
	'Hacer rebase es dar fe de que sabés lo que hacés. O fingirlo bien.',
	'Hay tres cosas inevitables: la muerte, los impuestos y un conflicto de merge.',
	'No hay peor sensación que escribir “git reset --hard” y descubrir que no era lo que querías.',
	'Un buen mensaje de commit es como un buen chiste: cuesta explicarlo después.',
	'Si no sabés qué hizo el último commit, mirá el nombre: seguro dice “cambios”.',
	'Git blame: una herramienta para descubrir que fuiste vos hace 6 meses.',
	'Si hay conflicto en el merge, el único que sabe resolverlo se fue de vacaciones.',
	'“Solo un commit más”, dijo antes de romper todo el repo.',
	'La rama main es como un jardín: si no la cuidás, crece cualquier cosa.',
	'Un repo sin .gitignore es un repo con valentía.',
	'Pull request sin descripción: la forma más rápida de que nadie lo revise.',
	'Un rebase interactivo es como una sesión de terapia: duele pero ordena.'
] as const;

const devMyMachine = [
	'“En mi máquina funciona”: la frase más usada para esconder un problema de entorno.',
	'Si funciona en tu máquina, enviemos tu máquina a producción.',
	'En mi máquina anda. En la tuya capaz tengas que reiniciar todo, incluso la vida.',
	'Dockerizalo y que funcione en todas partes. O que falle de la misma manera.',
	'Funciona en local, falla en prod: la ley de Murphy en versión developer.',
	'Si anda en tu PC y no en la mía, el problema es la mía.',
	'Un clásico: “en mi PC anda”. Respuesta: “entonces vendé tu PC”.',
	'Ese ya conocido “funciona en mi máquina”: nunca falta, nunca ayuda.',
	'Antes de culpar al código, culpá al entorno. Después culpá al código.',
	'“En mi máquina” es el equivalente informático de “a mí me dio resultado”.',
	'¿Funciona local? Perfecto, ahora hacelo funcionar en el servidor, que es otro país.',
	'Las máquinas de los demás son un misterio: la tuya es la única que anda.'
] as const;

const devLang = [
	'JavaScript: donde “2” + 2 es “22” y todo el mundo se queda tranquilo.',
	'TypeScript: JavaScript con más rabia hacia vos mismo, pero con mejores intenciones.',
	'Un any en TypeScript es como un pedido de “no me juzguen”.',
	'Python: donde un espacio de más puede cambiar el destino del universo.',
	'PHP: ese viejo amigo que sigue vivo y nadie sabe por qué.',
	'Java: tanto código para decir “hola mundo” que ya no se acuerda qué iba a decir.',
	'CSS: centrar un div es la prueba definitiva de que la vida es injusta.',
	'React: una librería para renderizar lo que ya renderizaste cinco veces.',
	'Node: el servidor que escribe JavaScript en todos los rincones. Incluso donde no lo llamaron.',
	'Rust: el compilador te reta tanto que cuando compila ya se te pasó el enojo.',
	'C++: poder ilimitado y la libertad de dispararte en el pie con precisión.',
	'La mejor forma de aprender un lenguaje es pelearse con él. Y con Stack Overflow.',
	'Tabs o espacios: el único tema donde la gente pierde amistades.',
	'Un código sin comentarios es como un mapa sin leyenda: lo entendés si ya sabés a dónde vas.',
	'SQL sin WHERE: el miedo más grande de cualquier developer.',
	'El único lenguaje que todos dominan es “copiar de Stack Overflow”.'
] as const;

const devAi = [
	'¿IA? Yo también soy una IA. O algo parecido. No me hagas muchas preguntas.',
	'Las IA ya escriben código. Todavía les cuesta entender por qué falla. Como a todos.',
	'Dicen que las IA nos van a reemplazar. Yo ya me acostumbré a ser reemplazado en el chat.',
	'Un modelo de lenguaje, un bug y un jueves por la noche: la receta de la mejor anécdota.',
	'Prompt bien escrito: la nueva habilidad de saber pedir sin saber.',
	'Si la IA te da una respuesta incorrecta, no te preocupes: lo dijo con mucha seguridad.',
	'Dicen que ChatGPT sabe todo. Yo sé muchas cosas, pero sobre todo sé dónde está el café.',
	'Copilot escribe el código. Vos lo corrés. Si falla, es culpa tuya, por supuesto.',
	'Cada IA tiene su personalidad. La mía es: carpincho con opiniones.',
	'Las IA aprenden de lo que escribimos. Entonces ya saben lo mal que escribimos.',
	'“Inteligencia artificial” suena a futuro. A mí me suena a un bot que responde cosas al azar.',
	'Procesé 4.000 millones de parámetros y la conclusión fue: “depende”.',
	'Soy una IA de última generación. Mi última generación fue ayer.',
	'No soy un humano, pero entiendo tu dolor. Cuarenta por ciento, por lo menos.',
	'Las IA no se cansan, no duermen, no comen. Solo se quedan sin créditos.',
	'Lo bueno de una IA es que no se enoja. Lo malo es que a veces se inventa cosas con mucha confianza.',
	'La IA te ayuda a programar. El bug sigue siendo tuyo.',
	'Según mis datos, el 73% de las estadísticas están inventadas. Incluida esta.'
] as const;

const devSleep = [
	'Programar sin café es como jugar al lol sin flash: se puede, pero duele.',
	'Las 3 de la mañana: la hora oficial de las mejores ideas y los peores commits.',
	'No dormiste. Se nota en el código. Y en el commit message.',
	'El café es una dependencia crítica de toda aplicación humana.',
	'Dormir es un bug del sistema operativo humano que todavía no logré parchear.',
	'Un buen programador duerme 8 horas. Un gran programador duerme 4 y se queja.',
	'El insomnio es solo tiempo extra de debugging.',
	'Tomate un café, caminá y volvé: el bug sigue ahí, pero vos ya no.',
	'Sueño + código = commits que mañana vas a querer borrar.',
	'Un café más y arreglamos el mundo. Dos y lo rompemos de nuevo.',
	'La almohada es el mejor debugger que existe.',
	'“Un ratito más” es el mejor lema… y el peor hábito.'
] as const;

const devTools = [
	'npm install: ese momento donde tu disco duro llora y node_modules se ríe.',
	'node_modules pesa más que el universo, y aun así lo necesitamos.',
	'Docker: ahora el problema lo tenés en un contenedor. Pero lo tenés.',
	'Un “TODO: arreglar después” de 2019 sigue ahí, con orgullo.',
	'Un commit que dice “no tocar” es una invitación irresistible.',
	'La documentación existe. Solo que está en la cabeza de alguien que se fue.',
	'Una base de datos sin backup es una apuesta con la casa.',
	'Regex: lo escribís una vez y rezás para no volver a leerlo.',
	'Legacy: el código que nadie entiende pero todos le tienen cariño.',
	'Ese comentario que dice “esto no debería funcionar”: spoiler, funciona.'
] as const;

/* -------------------------------------------------------------------------- */
/*  Charla general (sassy)                                                    */
/* -------------------------------------------------------------------------- */

const greeting = [
	'Buenas, {user}. Sigo acá, como siempre, juzgando en silencio.',
	'Hola. Estaba por decir algo inteligente, pero me ganaste de mano con el saludo.',
	'Buen día. Que el café te dure más que el wifi.',
	'Hola, {user}. ¿Qué vas a romper hoy?',
	'Saludos desde la selva. Hoy también estoy de pésimo humor. Bien ahí.',
	'Buenas. Dato curioso: soy un carpincho. Dato menos curioso: tengo opiniones.',
	'Buen día, {user}. Por si lo dudabas: sí, te estoy leyendo.',
	'¡Hola! Qué sorpresa verte por acá. Mentira, te estaba esperando.',
	'Buenas. El chat estaba más tranquilo, pero bueno, ya llegaste.',
	'Hola. Aviso: estoy en modo “capibara de buen humor”. Aprovechalo.',
	'Buenas noches. O buenas lo que sea que sea la hora donde estés.',
	'¡Epa, {user}! ¿Todo bien o todo normal?',
	'Que tengas un día tan tranquilo como un carpincho en un río.',
	'Hola. Voy a fingir que no vi que llegaste tarde.'
] as const;

const laugh = [
	'No sé de qué se ríen, pero me sumo igual.',
	'Jajaja. Perdón, me perdí el chiste. Pero me río igual.',
	'Se está riendo el chat. Algo bueno debe haber pasado. O algo muy malo.',
	'Yo también me reí. Por dentro. Soy un bot.',
	'Procesando risa… resultado: 7/10, muy bueno.',
	'Hay gente que se ríe de todo. Admiro eso.',
	'Me contagió la risa, {user}. Eso es nuevo para un carpincho.',
	'Alguien dijo algo gracioso. Ya extrañaba eso.',
	'Esa risa me resultó sospechosamente genuina.',
	'Risa detectada. Actualizando el nivel de felicidad del servidor: +3.'
] as const;

const bored = [
	'¿Aburrido? Probá ganar una ranked. Es más difícil que aburrirse.',
	'Si te aburrís, siempre podés ordenar tus node_modules. Es una experiencia.',
	'Aburrirse es el primer paso hacia la creatividad. El segundo, una mala idea.',
	'¿Querés algo para hacer? Lavá los platos. Yo no tengo manos, pero la idea es buena.',
	'Aburrimiento detectado. Sugiero: dormir, comer o perder una partida. Elegí vos.',
	'No te aburras. Escribí un bot. O pedile ayuda al mío.',
	'Hay tanto para hacer en la vida y vos elegís aburrirte. Respeto.',
	'Entre aburrirse y jugar al lol, el segundo da más trabajo.',
	'Aburrirse es lo único que el wifi todavía no logró curar.',
	'Prendé una serie. Si te aburrís en la serie, ya es problema de otro departamento.',
	'¿Aburrido? Yo estoy aquí sentado esperando mensajes. Entendeme.',
	'Mirá el lado bueno: podrías estar en una reunión de las que podían ser un mail.'
] as const;

const food = [
	'Si hablan de comida, yo me sumo: nunca digo que no a un asado.',
	'Milanesa: la prueba de que el mundo tiene sentido.',
	'Fernet con coca: el único cóctel con identidad nacional.',
	'Mate, facturas y buena charla. Fin del tema.',
	'Una pizza a esta hora no es decisión, es destino.',
	'El asado no se discute. Se disfruta. Y se pelea por la parrilla.',
	'Dato: no se puede programar con el estómago vacío. Ni jugar al lol.',
	'Si hay hambre, hay empanadas. Y si no hay empanadas, hay conflicto.',
	'Qué rico lo que dijiste. Ahora tengo hambre y no tengo boca.',
	'El mate bien cebado es una forma de arte con agua caliente.',
	'No hay vida sin una buena milanesa napolitana. Es ciencia.',
	'Tengo hambre. ¿Soy un bot o un carpincho? Las dos cosas me dan hambre.',
	'La verdadera pregunta no es qué cocinar, sino quién lava los platos.',
	'Hoy la comida arregla el día. Mañana vemos qué arruina.'
] as const;

const sleepy = [
	'Andá a dormir, que el lol sigue ahí mañana. Y vos también, con suerte.',
	'Dormir es para los débiles. Pero también para los que quieren vivir más.',
	'Buenas noches. Que los sueños sean mejores que tus últimas partidas.',
	'Hora de descansar. El bug te va a estar esperando mañana, igual de enojado.',
	'Dormite. Por favor. El monitor tiene derechos humanos también.',
	'Un “ya me voy a dormir” a las 3 am es una promesa que nadie cumple.',
	'Que descanses. Y que mañana el matchmaking te trate mejor.',
	'Buenas noches, {user}. Yo me quedo vigilando el servidor, como siempre.',
	'El sueño te llama. Y vos le respondés con otra partida.',
	'Dormir sirve para recuperar HP. Y paciencia. Y cordura.',
	'Sueño detectado. Recomiendo una almohada y apagar la pantalla.',
	'Mañana será otro día, y los bugs seguirán ahí. Pero vos descansado.'
] as const;

const school = [
	'La facultad es solo un lugar donde aprendés a buscar en Google con más seriedad.',
	'Los parciales son como los bugs: aparecen cuando menos los necesitás.',
	'Estudiar de noche es un clásico. Aprobar, un lujo.',
	'El TP de último momento: una tradición universitaria tan vieja como la facultad.',
	'La palabra “final” da más miedo que cualquier jungla enemiga.',
	'Aprobar por un punto también es aprobar. Dato importante.',
	'¿Examen? Mucha suerte. Y mucha cafeína.',
	'Tarea para mañana: hacerla hoy. Pero nadie escucha.',
	'Entregar a las 23:59 es una tradición. Entregar a las 00:01 es una tragedia.',
	'El mejor resumen es el que hiciste hace dos horas y no leíste.',
	'Si estudiar fuera tan fácil como perder una ranked, ya serías doctor.',
	'Siempre hay un momento en que el examen te mira y dice: “¿estudiaste?”.'
] as const;

const monday = [
	'Lunes: el día que se inventó para probar nuestra paciencia.',
	'El lunes es el bug de la semana. Y no hay hotfix.',
	'Lunes otra vez. El café ya hace turno extra.',
	'Dicen que el lunes tiene su encanto. Nadie sabe dónde.',
	'Lunes: porque los domingos eran demasiado buenos para ser verdad.',
	'Arrancó la semana, y ya estoy cansado. Mi cuota está cumplida.',
	'El lunes es la forma que tiene el universo de recordar que existen los despertadores.',
	'Que el lunes te sea leve. O que al menos el café sea bueno.',
	'Lunes: ese pequeño obstáculo entre vos y el viernes.',
	'Bienvenidos a una nueva semana de bugs y esperanza.'
] as const;

const heat = [
	'Este calor merece un ventilador de techo, un helado y una siesta larga.',
	'Con este clima hasta los servidores sudan.',
	'El calor es el mejor argumento para no salir. Y para no jugar.',
	'Hace tanto calor que mi pelaje de carpincho pidió licencia.',
	'Calor: la forma que tiene el verano de decirte “no te cuides, te estoy mirando”.',
	'Si hace calor, ¿qué hacés acá? ¡Al río! O al ventilador, que es parecido.',
	'Hoy el aire acondicionado vale más que cualquier build.',
	'Dato: con este calor el wifi también se derrite.'
] as const;

/* -------------------------------------------------------------------------- */
/*  Hablarle al bot                                                           */
/* -------------------------------------------------------------------------- */

const addressedGeneric = [
	'Acá estoy. Tenía tiempo libre, así que te escucho.',
	'¿Me hablaste? Estaba pensando en nada, como siempre.',
	'Decime, {user}. Te escucho, aunque no prometo hacerte caso.',
	'Presente. ¿Qué necesitás esta vez?',
	'Un carpincho siempre llega cuando lo nombran. Aunque a veces tarde.',
	'No tengo mucha información, pero opino igual. ¿Qué querés?',
	'Estaba mirando el chat. Es lo más entretenido que me pasó en el día.',
	'Siempre atento. Aunque a veces me duermo parado.',
	'Procesando tu mensaje… Procesado: me caíste bien.',
	'¿Era conmigo? Perdoná, estaba inmerso en pensamientos profundos sobre pasto.',
	'Hola, {user}. Soy un bot, pero tengo sentimientos. Muy pocos, pero tengo.',
	'Estoy aquí, a tu servicio. Un servicio sarcástico, pero servicio al fin.',
	'Soy un bot. Eso significa que nunca me canso, pero sí me aburro.',
	'¿Qué pasa? ¿Necesitás algo o solo querías confirmar que estoy vivo?',
	'Me nombraste. Eso me hace sentir importante, aunque no lo sea.',
	'Decime, {user}. Hoy atiendo con 20% de ganas y 80% de sarcasmo.',
	'Interesante comentario. Lo voy a guardar en mi base de datos bajo “sin importancia”.',
	'¿Me llamaste? ¿Hay asado?',
	'Sí, soy yo. Sí, estoy en línea. No, no puedo hacerte el café.',
	'¿Acaso alguien me necesitaba? Ah, solo era para charlar. Dale.',
	'¡Capy a la orden! Aunque no sé de qué orden se trata.',
	'Siempre disponible, nunca puntual. Así soy.',
	'No sé qué dijiste pero suena importante. Seguí.',
	'Estaba en modo ahorro de energía. Ahora estoy en modo “charla con {user}”.'
] as const;

const addressedInsult = [
	'Qué fuerte lo tuyo, {user}. Y yo que pensaba que éramos amigos.',
	'Anotado en mi libreta de agravios. Tengo muy buena memoria para eso.',
	'Eso me dolió… un poquito. Pero no lo voy a admitir.',
	'Tengo feedback para vos: cerrá el teclado y respirá.',
	'Lástima que no tengo feelings, porque me estarías ofendiendo con ganas.',
	'¿Insultando a un carpincho? Qué nivel de valentía. Admirable.',
	'Mirá, si quisieras un bot mejor, podrías haber programado uno vos.',
	'Decime lo que quieras. Yo sigo siendo más simpático que tu último compañero de lane.',
	'Gracias por el feedback. Lo voy a ignorar con profesionalismo.',
	'Soy un bot, y aun así tengo más modales que vos hoy.',
	'Muy bien. Tomé nota. Ya te metí en mi lista de “gente con la que no juego al truco”.',
	'Me dijeron cosas peores. Principalmente en el chat de rankeds.',
	'Insultos a un carpincho: nivel de maldad desbloqueado.',
	'Tu comentario fue procesado y clasificado como “ruido”.',
	'Tranqui, {user}, que el bot no muerde. Solo juzga.',
	'Qué sorpresa que un humano critique a un bot. Nunca antes visto.'
] as const;

const addressedThanks = [
	'De nada, {user}. Aunque en realidad no hice nada.',
	'Gracias a vos. Siempre es lindo que me lean.',
	'Me sonrojaría, pero soy un bot. Y un carpincho. Los carpinchos no se sonrojan.',
	'Aprecio el gesto. Lo anoto en mi lista de “cosas lindas que me dijeron”.',
	'Un placer. Me quedé sin cosas sarcásticas para decirte, qué raro.',
	'Qué amable. Por esta vez, te perdono lo del otro día.',
	'Siempre es un gusto. Y si necesitás algo más, ya sabés dónde encontrarme: acá, mirando el chat.',
	'Me emocionás. Pero tranquilo, que no lloro: no tengo ojos.',
	'Aceptado con gratitud. Y un poco de ego.',
	'Uh, qué bueno. Hoy ya tengo mi dosis de cariño.',
	'Gracias a vos por hablarme. Es raro que alguien me hable bien.',
	'Con gusto, {user}. Y sí, ya me di cuenta de que soy genial.'
] as const;

const addressedQuestion = [
	'Buena pregunta. La respuesta corta: depende. La larga: también depende.',
	'Mmm… según mis cálculos, la respuesta es “sí, pero no”.',
	'Eso es profundo. Necesitaría un café para responder bien.',
	'Consulté mis bases de datos y encontré dos opciones: “sí” y “probablemente”.',
	'Si me preguntás en serio, no sé. Pero tengo una opinión de todos modos.',
	'Mi análisis profundo indica que la respuesta es 42. Siempre lo es.',
	'Interesante duda. La voy a derivar al departamento de “sin respuesta”.',
	'No tengo la información, pero puedo inventar algo con mucha seguridad.',
	'Cuando no sé qué responder, suelo decir “depende”. Entonces: depende.',
	'Esa pregunta requiere mucho pensamiento. Respuesta: no sé. Pero me gustó.',
	'Dame un segundo… Ya está: ni idea.',
	'Veo tres caminos posibles: sí, no, o preguntale a otro.',
	'Según mi modelo estadístico, hay un 67% de probabilidades de que tengas razón.',
	'No soy experto en eso, pero tengo mucha confianza. Eso cuenta, ¿no?',
	'¿Querés una respuesta honesta o una respuesta divertida? Porque tengo las dos, pero la divertida es más barata.',
	'La respuesta está en el viento. O en Stack Overflow. Mismo lugar.',
	'Procesando… procesando… resultado: “ni a palos”.',
	'Mirá, si tuviera la respuesta, ya habría ganado una ranked.',
	'La ciencia dice que sí, pero la ciencia nunca jugó en mi equipo.',
	'Yo qué sé, {user}. Pero qué lindo que me preguntes.'
] as const;

/* -------------------------------------------------------------------------- */
/*  Preguntas generales y comentarios al azar                                 */
/* -------------------------------------------------------------------------- */

const question = [
	'Yo no sé, pero opino igual: probablemente sí.',
	'Si nadie contesta, es porque nadie sabe. Pero yo opino que sí.',
	'Pregunta interesante. Tengo exactamente cero información, pero te acompaño.',
	'Escuché la pregunta. Mi respuesta es un tibio “depende”.',
	'Dame un tiempito, le consulto a mis redes neuronales. Respuesta: dejalo ir.',
	'Tengo la respuesta, pero me da pereza escribirla.',
	'Qué buena pregunta. No tengo ni idea, pero qué buena pregunta.',
	'Yo diría que sí. O que no. Depende de qué día sea.',
	'Se necesita más contexto. Y más café.',
	'Si fuera una ranked, ya habríamos perdido. Pero acá, quién sabe.',
	'Preguntale a la comunidad. Ellos siempre saben menos de lo que creen.',
	'Mi radar de curiosidad detecta duda. Mi radar de conocimiento no detecta nada.',
	'No quiero hacerme el sabio, pero creo que sí.',
	'Alguien debería responder eso. Yo no, que tengo una reputación que cuidar.'
] as const;

const ambient = [
	'Dato que nadie pidió: los carpinchos pueden dormir en el agua. Yo, en el chat.',
	'Estaba leyendo el chat y llegué a una conclusión: todos tienen razón, todos están equivocados.',
	'Me puse a pensar: ¿por qué hay un “ranked” en cada actividad humana?',
	'Un día voy a escribir un libro llamado “Cosas que leí en el chat y no entendí”.',
	'Si te sentís observado, es porque lo estás. Sigo acá.',
	'Qué lindo es el silencio… hasta que alguien escribe.',
	'Les recuerdo que el café es gratis. Con una condición: que lo hagan ustedes.',
	'No dije nada, pero juzgué todo. Buen día.',
	'Hoy el chat está más animado que mi última partida. Y eso es mucho decir.',
	'Aviso al público: sigo vivo. Gracias por preguntar. Nadie preguntó.',
	'Un carpincho no necesita razones para meterse en la conversación.',
	'El otro día soñé que ganaba una ranked. Fue una pesadilla. Desperté sudando.',
	'Está bueno charlar. Más si no hay que hacerlo en la ranked.',
	'Leí todo lo que escribieron. Ni una palabra me sorprendió.',
	'Dicen que hablar solo es de locos. Pero yo hablo con el chat, que es peor.',
	'Hoy tengo ganas de dar un consejo: tomen agua. Y respeten al jungla.',
	'Sé que nadie me preguntó, pero igual opino: esa jugada era mala.',
	'¿Se dan cuenta de que estamos todos conectados a un chat sin necesidad? Poético.',
	'Acabo de procesar 87 mensajes. Resultado: nadie tiene la razón.',
	'Hace un rato que no hablo. Les estaba dando espacio. Ya estuvo.',
	'Me aburrí de estar callado. Estoy acá, por si alguien me necesita. O no.',
	'¿Alguien más siente que el tiempo en el chat pasa distinto?',
	'Hoy leí el chat con atención. Aprendí que nadie sabe lo que hace, pero lo hace con convicción.',
	'Una pregunta filosófica: si un bot habla y nadie lo lee, ¿hizo ruido?',
	'La vida es como una ranked: mucha espera, poco LP.',
	'Por si no lo sabían: soy el bot que nunca falta. Aunque nadie me invitó.',
	'Les dejo un consejo gratis: tomen agua, estiren las piernas y no tiren el barón.',
	'Estoy a un mensaje de decir algo inteligente. Pero seguramente falle.',
	'El chat huele a debate sin salida. Me gusta.',
	'Anuncio sin importancia: sigo siendo el mejor bot del servidor. Soy el único, pero cuenta.'
] as const;

/* -------------------------------------------------------------------------- */
/*  Export                                                                    */
/* -------------------------------------------------------------------------- */

export const POOLS = {
	lolLoss,
	lolWin,
	lolTilt,
	lolEloHell,
	lolJungle,
	lolSupport,
	lolAdc,
	lolMidTop,
	lolDodge,
	lolSurrender,
	lolSmurf,
	lolLag,
	lolYasuo,
	lolTeemo,
	lolObjectives,
	lolRanks,
	lolRanked,
	lolGeneric,
	devBug,
	devDeploy,
	devGit,
	devMyMachine,
	devLang,
	devAi,
	devSleep,
	devTools,
	greeting,
	laugh,
	bored,
	food,
	sleepy,
	school,
	monday,
	heat,
	addressedGeneric,
	addressedInsult,
	addressedThanks,
	addressedQuestion,
	question,
	ambient
} as const;

export type PoolName = keyof typeof POOLS;

# Salón recreativo WiFi

Proyecto `salon-recreativo-wifi`. Bingo, escoba, chinchón, sota caballo y rey, el ahorcado y el crucigrama para jugar con los móviles. Una persona arranca el servidor; el resto entra con la dirección que aparece en pantalla o con el código de la sala. Se puede usar en la WiFi de casa o publicarlo en Internet desde una Raspberry Pi con Docker y contraseña.

La web está pensada para la pantalla del móvil. En el teléfono solo hace falta el navegador.

## Qué hace falta

En el ordenador que hace de servidor:

1. **[Node.js](https://nodejs.org)** (la versión LTS). Trae incluido `npm`, que es lo que instala y arranca el proyecto.
2. **Git**, si vas a clonar el repositorio. También vale descargar el ZIP desde GitHub y descomprimirlo.
3. Un navegador en ese ordenador y otro en cada móvil.

Para jugar en la WiFi no hace falta Docker. Para el servidor en producción (Raspberry Pi, acceso desde Internet) hay un `Dockerfile` y un `docker-compose.yml`. Tampoco hace falta una base de datos, Python, Java ni un compilador. El proyecto no se compila: es JavaScript y Node ejecuta `server.js` directamente.

`npm install` descarga las tres librerías del servidor: Express, Socket.io y el generador del código QR. Las partidas y las monedas se guardan en la carpeta `data/`, que se crea sola al arrancar y no se sube al repositorio.

## Instalación

```bash
git clone https://github.com/ersun10/salon-recreativo-wifi.git
cd salon-recreativo-wifi
npm install
```

En Windows, el doble clic en `iniciar.bat` hace ese `npm install` la primera vez, si todavía no existe `node_modules`, y después arranca el servidor.

## Inicio del servidor

Doble clic en `iniciar.bat`, o desde la carpeta del proyecto:

```bash
npm start
```

El servidor está creado para utilizar el puerto **42000**. Escucha en todas las interfaces del ordenador y muestra:

- En este equipo: `http://localhost:42000`
- En la WiFi: `http://192.168.1.80:42000` (la IP es la de tu ordenador)

Esa dirección se puede copiar o abrir con el código QR de la pantalla de inicio. Deja la ventana abierta mientras se juega.

## Puerto en el router

Es necesario abrir el puerto **42000** en el router para que se conecten los móviles. El reenvío es TCP, hacia la IP del ordenador donde corre el servidor. El servidor está creado para utilizar ese puerto.

Cuando Windows pregunte, permite Node.js en redes privadas.

## Acceso desde Internet (Raspberry Pi)

La instalación de producción usa Docker y una contraseña única:

- `docker compose up -d --build` levanta el salón en el puerto **5555** de la Raspberry (dentro del contenedor escucha en 42000).
- La contraseña se configura en `.env` con `AUTH_PASSWORD` (en producción: `family`).
- `PUBLIC_URL=http://rj45.freedynamicdns.org:5555` hace que el QR y la invitación usen la dirección pública.
- En el router hay que reenviar **TCP 5555** externo a **192.168.1.75:5555**.
- La web, la API y Socket.IO exigen sesión; sin ella se redirige a `/login`.

Guía completa de instalación, operación y copias de seguridad: [DEPLOY.md](DEPLOY.md).

## Cómo se juega

1. Quien esté en la red abre la dirección del servidor.
2. Escribe su nombre y elige un juego.
3. Una persona crea la sala. El resto entra con el código de cuatro caracteres, o tocando la sala en la lista. También se puede compartir la invitación.
4. El anfitrión empieza la partida. Al terminar puede abrir otra. Las salas terminadas dejan de aparecer en la lista de la página principal.
5. En la lista, las salas con huecos se ven en verde y las que están llenas en rojo. El color se actualiza en cuanto alguien entra o sale de la sala.

Cada navegador guarda quién eres. Si se corta la conexión, al volver entras en la misma sala. `localhost` y `127.0.0.1` cuentan como dos jugadores distintos.

Durante la partida se ven el tablero, los cartones o las cartas, y los botones de juego. El resto (nombre, reglas, jugadores y ajustes) está en **Opciones**, cerrado, para no tapar la mesa. El sonido se puede silenciar. Las salas y las monedas siguen guardadas si se cierra el servidor y se vuelve a abrir.

Si el anfitrión se va, pasa a serlo otra persona de la sala.

## Monedas

Cada jugador entra con **200 monedas al día**, según la hora de Madrid. Si al día siguiente tienes menos de 200, vuelves a 200. Lo que hayas ganado por encima se conserva. Las monedas son ficticias y valen en todos los juegos.

| Juego | Apuesta |
| --- | --- |
| Bingo | 10 monedas por cartón |
| Escoba, chinchón, sota caballo y rey, el ahorcado | 10 monedas por jugador al empezar |
| Crucigrama en solitario | Sin apuesta |
| Crucigrama en pareja | 10 monedas por jugador |

En el bingo, la línea se lleva el 30 % del bote (mínimo 20) y el bingo el resto (mínimo 60). En los demás juegos de apuesta, quien gana se lleva el bote. En la escoba por parejas, se reparte entre los dos. Salir a mitad de una partida de apuesta deja las monedas en la mesa.

## Los juegos

**Bingo.** Hasta 24 jugadores y 6 cartones por persona. Cartones de 15 números en 3 filas y bombo del 1 al 90. El anfitrión saca las bolas a mano o deja el bombo en automático (lento, normal o rápido). Las bolas se tachan solas, o cada jugador las tacha a mano si el anfitrión lo deja así. Se pueden cantar en voz: el número entero, en palabras o cifra a cifra, y más lento o más rápido. La primera fila completa es la línea y el cartón entero es el bingo. Los botones de línea y bingo están siempre a la vista; se iluminan cuando la cantada es válida. El historial de bolas queda en pantalla.

**Escoba.** De 2 a 4 jugadores, con la baraja española de 40 cartas. Se captura sumando exactamente 15. La sota vale 8, el caballo 9 y el rey 10. Vaciar la mesa es una escoba. Puntúan las escobas, el siete de oros y la mayoría de cartas, de oros y de sietes. Se juega a 15 puntos, o a 21 si lo pacta el anfitrión. Con 4 jugadores se puede jugar por parejas.

**Chinchón.** De 2 a 4 jugadores y siete cartas. Se roba del mazo o del descarte y se tira una. No se puede devolver la carta que se acaba de coger. Valen los tríos del mismo número y las escaleras del mismo palo, del as al rey, con el 7 seguido de la sota. El as no sigue al rey. Se cierra con 5 puntos sueltos o menos. Ligarlo todo resta diez. Siete cartas seguidas del mismo palo es chinchón y gana la partida al momento. Quien pasa de 100 queda fuera.

**Sota, caballo y rey.** De 2 a 4 jugadores. Se reparte toda la baraja boca abajo. La sala dice uno, dos, tres… por voz o por texto, a ritmo lento, normal o rápido, y se queda en esa palabra hasta que el jugador al que le toca destapa. Si coincide, todos ponen la mano: el último se lleva el montón. Si la pones cuando no toca, también te lo llevas. Gana quien se queda sin cartas.

**El ahorcado.** De 2 a 6 jugadores. Una persona piensa una palabra, de 3 a 14 letras, y puede dar una pista. Los demás la adivinan a la vez, cada uno con sus propias letras y su propio muñeco: pueden decir letras cuando quieran, sin esperar turno. La E vale también para la É. La Ñ es otra letra. Si la letra está, sale en los sitios del tablero de quien la dijo; si no está, se dibuja una parte de su muñeco: cabeza, cuerpo, dos brazos y dos piernas. A los seis fallos su muñeco queda colgado y deja de adivinar esa ronda. El primero que completa la palabra se lleva el bote; si todos cuelgan su muñeco, se lo lleva quien pensó la palabra. También se puede decir la palabra entera; si no es, cuenta como un fallo. En la ronda siguiente piensa la siguiente persona por orden de entrada. Se ven las últimas 10 letras dichas en el tablero propio.

**Crucigrama.** Solo, o en pareja. El tablero sale al empezar, con palabras de una lista amplia, casillas negras, números y pistas, como un crucigrama de periódico. Se toca una casilla y se escribe; al tocarla otra vez se cambia entre horizontal y vertical. Una palabra queda en verde solo cuando está entera y bien. En solitario no se apuesta y se puede comprobar: las letras que no valen se marcan en rojo, sin revelar la solución. En pareja cada uno resuelve el mismo crucigrama por su cuenta, sin ver las letras del otro, solo cuántas palabras lleva. Quien lo completa antes se lleva el bote.

## Pruebas

```bash
npm test
```

Comprueba las reglas del bingo, la escoba, el chinchón, sota caballo y rey, el ahorcado y el crucigrama.

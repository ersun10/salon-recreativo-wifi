# Salón recreativo WiFi

Proyecto `salon-recreativo-wifi`. Bingo, escoba, chinchón, sota caballo y rey, el ahorcado y el crucigrama para jugar con los móviles. Una persona arranca el servidor en el ordenador de casa; el resto entra con la dirección que aparece en pantalla o con el código de la sala.

No hace falta instalar nada en el teléfono. La web está pensada para la pantalla del móvil.

## Instalación

Hace falta [Node.js](https://nodejs.org).

En la carpeta del proyecto:

```bash
npm install
```

La primera vez descarga Express y Socket.io. Las partidas y las monedas se guardan en `data/`, que no se sube al repositorio.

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

## Cómo se juega

1. Quien esté en la red abre la dirección del servidor.
2. Escribe su nombre y elige un juego.
3. Una persona crea la sala. El resto entra con el código de cuatro caracteres, o tocando la sala en la lista.
4. El anfitrión empieza la partida. En los juegos de mesa, al terminar puede abrir otra.

Cada navegador guarda su identidad. `localhost` y `127.0.0.1` cuentan como dos jugadores distintos.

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

**Bingo.** Hasta 24 jugadores. Cartones de 15 números en 3 filas y bombo del 1 al 90. Las bolas se tachan solas, o a mano si se pacta al crear la sala. La primera fila completa es la línea y el cartón entero es el bingo; hay que cantarlo. El anfitrión saca las bolas.

**Escoba.** De 2 a 4 jugadores, con la baraja española de 40 cartas. Se captura sumando exactamente 15. La sota vale 8, el caballo 9 y el rey 10. Vaciar la mesa es una escoba. Puntúan las escobas, el siete de oros y la mayoría de cartas, de oros y de sietes. Se juega a 15 puntos, o a 21 si lo pacta el anfitrión. Con 4 jugadores se puede jugar por parejas.

**Chinchón.** De 2 a 4 jugadores y siete cartas. Se roba del mazo o del descarte y se tira una. No se puede devolver la carta que se acaba de coger. Valen los tríos del mismo número y las escaleras del mismo palo, del as al rey, con el 7 seguido de la sota. El as no sigue al rey. Se cierra con 5 puntos sueltos o menos. Ligarlo todo resta diez. Siete cartas seguidas del mismo palo es chinchón y gana la partida al momento. Quien pasa de 100 queda fuera.

**Sota, caballo y rey.** De 2 a 4 jugadores. Se reparte toda la baraja boca abajo. La sala dice uno, dos, tres… por voz o por texto, al ritmo que elija quien abre la sala, y se queda en esa palabra hasta que el jugador al que le toca destapa. Si coincide, todos ponen la mano: el último se lleva el montón. Si la pones cuando no toca, también te lo llevas. Gana quien se queda sin cartas.

**El ahorcado.** De 2 a 4 jugadores. Una persona piensa una palabra, de 3 a 14 letras, y puede dar una pista. Los demás dicen una letra por turno. La E vale también para la É. La Ñ es otra letra. Si la letra está, sale en todos sus sitios. Si no está, se dibuja una parte del muñeco: cabeza, cuerpo, dos brazos y dos piernas. A los seis fallos queda colgado y gana quien pensó la palabra. Quien completa la palabra se lleva el bote. Se puede decir la palabra entera; si no es, cuenta como un fallo. En la siguiente palabra piensa otro jugador. Se ven las últimas 10 letras dichas.

**Crucigrama.** Solo o en pareja. El tablero tiene casillas negras, números y pistas, como un crucigrama de periódico. Se toca una casilla y se escribe; al tocarla otra vez se cambia entre horizontal y vertical. Una palabra queda en verde solo cuando está entera y bien. En solitario no se apuesta y se puede comprobar: las letras que no valen se marcan en rojo, sin revelar la solución. En pareja cada uno resuelve el mismo crucigrama por su cuenta, sin ver las letras del otro, solo cuántas palabras lleva. Quien lo completa antes se lleva el bote.

## Pruebas

```bash
npm test
```

Comprueba las reglas del bingo, la escoba, el chinchón, sota caballo y rey, el ahorcado y el crucigrama.

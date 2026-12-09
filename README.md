# Salón

Bingo, escoba y chinchón para jugar con los móviles que estén en la misma WiFi. Una persona arranca el servidor en el ordenador de casa; el resto entra con la dirección que aparece en pantalla o con el código de la sala.

No hace falta instalar nada en el teléfono. La web está pensada para la pantalla del móvil.

## Cómo se entra

1. En el ordenador, abre `iniciar.bat` o ejecuta `npm start`.
2. El servidor escucha en el puerto **4200** y muestra la dirección de la WiFi, por ejemplo `http://192.168.1.80:4200`.
3. Esa misma dirección se puede copiar o abrir con el código QR.
4. Alguien crea la sala (bingo, escoba o chinchón) y los demás entran con el código de cuatro caracteres, o tocando la sala en la lista.

Si un móvil no entra, Windows suele estar bloqueando Node.js. Hay que permitirle las redes privadas cuando lo pregunte.

## Los tres juegos

**Bingo.** Cartones de 15 números y bombo del 1 al 90. Las bolas se tachan solas. La primera fila completa es la línea y el cartón entero es el bingo; hay que cantarlo. El anfitrión puede sacar las bolas a mano o dejar que salgan solas.

**Escoba.** Baraja española de 40 cartas, de 2 a 4 jugadores. Se captura sumando exactamente 15. La sota vale 8, el caballo 9 y el rey 10. Vaciar la mesa es una escoba. Puntúan las escobas, el siete de oros y la mayoría de cartas, de oros y de sietes. Se juega a 15 puntos, o a 21 si lo pacta el anfitrión. Con 4 jugadores se puede jugar por parejas.

**Chinchón.** La misma baraja y de 2 a 4 jugadores, con siete cartas. Se roba del mazo o del descarte y se descarta una; no se puede devolver la carta que se acaba de coger. Valen los tríos del mismo número y las escaleras del mismo palo, del as al rey. Se cierra con 5 puntos sueltos o menos. Ligarlo todo resta diez. Siete cartas seguidas del mismo palo es chinchón y gana la partida al momento. Quien pasa de 100 queda eliminado; gana el último que sigue.

## Monedas

Cada jugador entra con **200 monedas al día**, según la hora de Madrid. Si al día siguiente tienes menos de 200, vuelves a 200. Lo que hayas ganado por encima se conserva.

- En el bingo cada cartón cuesta **10 monedas**. La línea se lleva el 30 % del bote (mínimo 20) y el bingo el resto (mínimo 60).
- En la escoba y el chinchón cada jugador apuesta **10 monedas** al empezar la partida. Quien gana se lleva todas las de la mesa. Por parejas, el bote se reparte entre los dos. Salir a mitad de la partida es perder la apuesta.

Las monedas son ficticias y las comparten los tres juegos. Se guardan en el navegador de cada persona, así que `localhost` y `127.0.0.1` cuentan como jugadores distintos.

## Arranque

Hace falta [Node.js](https://nodejs.org).

Doble clic en `iniciar.bat`, o desde la carpeta del proyecto:

```bash
npm install
npm start
```

En este equipo: [http://localhost:4200](http://localhost:4200).

`npm test` comprueba las reglas del bingo, la escoba y el chinchón.

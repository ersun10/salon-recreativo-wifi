# Producción en la Raspberry Pi

El salón corre como un contenedor Docker (`salon-recreativo`) publicado en el puerto
**5555** de la Raspberry y protegido con una única contraseña.

```
Internet ──▶ rj45.freedynamicdns.org:5555 ──▶ router (TCP 5555) ──▶ 192.168.1.75:5555 ──▶ contenedor (42000)
```

## Requisitos

- Raspberry Pi con Raspberry Pi OS / Debian (`aarch64`), Docker Engine y el plugin `docker compose`.
- Reenvío en el router: **TCP 5555** externo → **192.168.1.75:5555** interno.
- DNS dinámico `rj45.freedynamicdns.org` apuntando a la IP pública del router.

El reenvío se puede crear a mano en el router o dejar que la Raspberry lo pida por UPnP
(como está configurado en esta instalación, con `miniupnpc` y el script
`deploy/upnp-map.sh`). Si el router tiene el UPnP desactivado, hay que abrir el puerto
manualmente en su panel de administración.

## Puesta en marcha

```bash
cd /opt/salon-recreativo
cp .env.example .env          # la primera vez; ajusta AUTH_SECRET y PUBLIC_URL
nano .env
sudo docker compose up -d --build
```

El comando `docker compose` se puede usar sin `sudo` si el usuario está en el grupo `docker`.

La carpeta `data/` se monta dentro del contenedor y guarda las salas, las monedas y
`wallets.json`. No se pierde al reconstruir la imagen.

## Actualizar la aplicación

La Raspberry no tiene un clon de Git: el código está en `/opt/salon-recreativo` y los
datos en `data/`, fuera de la imagen. Para pasar una versión nueva sin tocar los datos
ni el `.env`, desde la carpeta del proyecto en el equipo de desarrollo:

```bash
git archive --format=tar -o salon.tar HEAD
scp salon.tar rj45@192.168.1.75:/tmp/salon.tar
ssh rj45@192.168.1.75 'cd /opt/salon-recreativo && ./deploy/backup.sh && tar -xf /tmp/salon.tar -C /opt/salon-recreativo && docker compose up -d --build'
```

`git archive` solo incluye los archivos versionados, así que no pisa `data/` ni `.env`.
La copia de seguridad se hace antes de extraer el código nuevo. Después se reconstruye
la imagen y se reinicia solo el contenedor del salón.

## Operación diaria

```bash
sudo docker compose ps                 # estado y healthcheck
sudo docker compose logs -f --tail=100 # ver lo que pasa
sudo docker compose restart            # reiniciar
sudo docker compose down               # parar
sudo docker compose up -d --build      # actualizar tras cambiar el código
```

El contenedor arranca solo al encender la Raspberry (`restart: unless-stopped`).

## Copias de seguridad

Los datos están en `/opt/salon-recreativo/data`. Copia esa carpeta de vez en cuando:

```bash
sudo tar -czf /home/rj45/salon-$(date +%F).tar.gz -C /opt/salon-recreativo data
```

El script `deploy/backup.sh` hace esa copia con fecha y hora y borra las de más de 14
días. Se puede programar en cron:

```cron
30 4 * * * rj45 /opt/salon-recreativo/deploy/backup.sh >/dev/null 2>&1
```

Las copias quedan en `/home/rj45/salon-backups`.

## Cron instalado

```cron
@reboot rj45 /opt/salon-recreativo/deploy/upnp-map.sh >/dev/null 2>&1
15 5 * * * rj45 /opt/salon-recreativo/deploy/upnp-map.sh 0 >/dev/null 2>&1
30 4 * * * rj45 /opt/salon-recreativo/deploy/backup.sh >/dev/null 2>&1
```

El primero y el segundo vuelven a pedir el reenvío del puerto por UPnP; el tercero hace
la copia diaria de `data/`.

## Cambiar la contraseña o la dirección pública

Edita `/opt/salon-recreativo/.env` y ejecuta:

```bash
sudo docker compose up -d --force-recreate
```

Cambiar `AUTH_SECRET` invalida las sesiones abiertas (habrá que volver a entrar).

## Seguridad

- El tráfico va por HTTP en el puerto 5555: la contraseña viaja sin cifrar. Para una
  exposición pública seria conviene HTTPS (por ejemplo, con Caddy y los puertos 80/443,
  o un túnel). Si más adelante se pone detrás de un proxy que termine TLS, hay que
  actualizar `PUBLIC_URL` a `https://...` y confiar en el proxy.
- Hay límite de 5 intentos fallidos de contraseña cada 10 minutos por IP.
- La contraseña `family` es cómoda pero débil; cámbiala si el salón queda expuesto
  mucho tiempo a Internet.
- El proyecto no tiene usuarios individuales: todos comparten la misma clave.

## Pruebas rápidas

```bash
curl -I http://127.0.0.1:5555/                 # 302 a /login sin sesión
curl -s http://127.0.0.1:5555/healthz          # ok
curl -s http://127.0.0.1:5556/api/health       # estado de Sun CV Creator
```

En la Raspberry conviven dos aplicaciones:

| Aplicación | Contenedor | Puerto | Comprobación |
| --- | --- | --- | --- |
| Salón recreativo (Bingo) | `salon-recreativo` | 5555 | `/healthz` |
| Web CV (Sun CV Creator) | `sun-cv-creator-app-1` | 5556 | `/api/health` |

`docker ps` tiene que mostrar los dos contenedores como `healthy` y con pocos o ningún
reinicio.

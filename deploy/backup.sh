#!/usr/bin/env bash
# Copia de seguridad de las salas y monedas del salón. Pensado para cron diario.
set -euo pipefail

src="${SALON_DATA:-/opt/salon-recreativo/data}"
dest="${SALON_BACKUPS:-/home/rj45/salon-backups}"
keep="${SALON_KEEP_DAYS:-14}"

mkdir -p "$dest"
stamp="$(date +%F-%H%M%S)"
tar -czf "$dest/salon-$stamp.tar.gz" -C "$(dirname "$src")" "$(basename "$src")"
find "$dest" -name 'salon-*.tar.gz' -mtime +"$keep" -delete

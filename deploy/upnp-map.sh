#!/usr/bin/env bash
# Pide al router (por UPnP) el reenvío TCP 5555 -> esta Raspberry.
# Se usa desde cron al arrancar y una vez al día por si el router se reinicia.
set -uo pipefail

delay="${1:-20}"
sleep "$delay"

command -v upnpc >/dev/null 2>&1 || exit 0
ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -n "$ip" ] || exit 0

upnpc -e Salon -a "$ip" 5555 5555 TCP >/dev/null 2>&1 || true

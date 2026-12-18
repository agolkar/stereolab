#!/usr/bin/env bash
# Stereo Lab: avvio e arresto sulla Jetson / start and stop on the Jetson.
#   ./stereo-lab.sh start | stop | restart | status | log
#
# Per impostazione predefinita il server ascolta solo sull'indirizzo Tailscale (se presente) e su 127.0.0.1:
# la pagina non ha password. Per una rete locale senza Tailscale:  HOST=0.0.0.0 ./stereo-lab.sh restart
# By default the server listens only on the Tailscale address (if any) and on 127.0.0.1: the page has
# no password. For a local network without Tailscale:  HOST=0.0.0.0 ./stereo-lab.sh restart
#
# Impostazioni locali facoltative in data/local.env, che resta fuori dal repository, per esempio:
# Optional local settings in data/local.env, which stays out of the repository, for example:
#   HOST=0.0.0.0
#   PORT=8090
#   STEREOLAB_IMU=off                                   # sensore inerziale escluso / inertial sensor disabled
#   STEREOLAB_YOLO_ENGINE=/percorso/yolo.engine         # motore YOLO altrove / YOLO engine elsewhere
#   BUSY_PROCESS='altro-server.py'                      # programma che usa le camere / program holding the cameras
#   BUSY_HINT='come fermarlo / how to stop it'
cd "$(dirname "$0")" || exit 1
if [ -f data/local.env ]; then
  _given=$(export -p)                 # i valori dati sulla riga di comando hanno la precedenza / command-line values win
  set -a; . data/local.env; set +a
  eval "$_given"
fi
PORT=${PORT:-8090}
PIDFILE=.stereo-lab.pid
LOG=stereo-lab.log

running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

default_host() {
  local ts
  ts=$(tailscale ip -4 2>/dev/null | head -1)
  if [ -n "$ts" ]; then echo "$ts,127.0.0.1"; else echo "0.0.0.0"; fi
}

start() {
  if running; then echo "Stereo Lab è già acceso / already running (pid $(cat "$PIDFILE"))"; return 0; fi
  if [ -n "${BUSY_PROCESS:-}" ] && pgrep -f "$BUSY_PROCESS" > /dev/null; then
    echo "Un altro programma sta usando le camere / another program is holding the cameras: $BUSY_PROCESS"
    [ -n "${BUSY_HINT:-}" ] && echo "  $BUSY_HINT"
    return 1
  fi
  local host=${HOST:-$(default_host)}
  setsid nohup python3 run.py --host "$host" --port "$PORT" >> "$LOG" 2>&1 < /dev/null &
  echo $! > "$PIDFILE"
  sleep 2
  if running; then
    echo "Stereo Lab acceso / started (pid $(cat "$PIDFILE"))"
    for h in ${host//,/ }; do
      [ "$h" = 0.0.0.0 ] && h=$(hostname -I | awk '{print $1}')
      echo "  http://$h:$PORT"
    done
    echo "I sensori si accendono quando apri la pagina e tornano in standby 25 secondi dopo averla chiusa."
    echo "The sensors start when you open the page and go back to standby 25 seconds after you close it."
  else
    echo "Avvio non riuscito / start failed. Ultime righe del registro / last log lines:"; tail -n 20 "$LOG"; rm -f "$PIDFILE"; return 1
  fi
}

stop() {
  if ! running; then echo "Stereo Lab è già spento / already stopped"; rm -f "$PIDFILE"; return 0; fi
  local pid; pid=$(cat "$PIDFILE")
  kill -TERM "$pid"
  for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid"; echo "Stereo Lab fermato a forza / killed"; else echo "Stereo Lab spento / stopped"; fi
  rm -f "$PIDFILE"
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  restart) stop; sleep 1; start ;;
  status) if running; then echo "acceso / running (pid $(cat "$PIDFILE")), porta / port $PORT"; else echo "spento / stopped"; fi ;;
  log) tail -n 60 -f "$LOG" ;;
  *) echo "uso / usage: $0 start|stop|restart|status|log"; exit 1 ;;
esac

#!/bin/bash
# Запуск NeonFit на macOS двойным кликом.
# Поднимает локальный сервер (только на этом компьютере) и открывает игру в браузере.

cd "$(dirname "$0")" || exit 1
PORT=8642
URL="http://localhost:$PORT"

open_browser() {
  sleep 1
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" "$URL"
  else
    open "$URL"
  fi
}

if command -v node >/dev/null 2>&1; then
  open_browser &
  exec node serve.mjs "$PORT"
elif /usr/bin/python3 -c "" >/dev/null 2>&1; then
  echo "NeonFit запущен: $URL (Ctrl+C или закрыть окно, чтобы остановить)"
  open_browser &
  exec /usr/bin/python3 -m http.server "$PORT" --bind 127.0.0.1
else
  echo "Для запуска нужен Node.js (версия LTS): https://nodejs.org"
  echo "Установи его и запусти start.command ещё раз."
  read -r -p "Нажми Enter, чтобы закрыть окно…"
fi

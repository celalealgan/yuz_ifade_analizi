#!/usr/bin/env bash
# Duvar ekranını kiosk modunda başlatır.
# Kullanım: ./scripts/baslat.sh [modül-yolu]   (varsayılan: Modül 1)
set -e
cd "$(dirname "$0")/.."
PORT=8080
MODULE="${1:-modules/01-yuz-ifadesi/index.html}"

python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER' EXIT
sleep 1

BROWSER=$(command -v google-chrome || command -v chromium || command -v chromium-browser)
"$BROWSER" --kiosk --noerrdialogs --disable-infobars --no-first-run \
  --autoplay-policy=no-user-gesture-required \
  --use-fake-ui-for-media-stream \
  --overscroll-history-navigation=0 --disable-pinch \
  "http://127.0.0.1:$PORT/$MODULE"

#!/usr/bin/env bash
# Builds screenshots/09-signalr.png: two real browser windows (1280x800 each) side by side,
# captured by 04-signalr.js, with short captions in the МузЛото red-burgundy style.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
S="$ROOT/defense/screenshots"
OUT="$S/09-signalr.png"
FONT="Liberation-Sans-Bold"
BODY="Liberation-Sans"

W=1920; H=1080
PW=880; PH=550          # panel size (1280x800 scaled by 0.6875)

magick -size ${W}x${H} gradient:'#3d0d16-#150609' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 46 -gravity northwest -annotate +60+46 'SignalR: одна игра — два сотрудника, обновление без перезагрузки' \
  -fill '#d9a441' -font "$BODY" -pointsize 26 -annotate +62+112 'МузЛото · демонстрационный стенд · http://localhost:5080/bookings/pending' \
  /tmp/opencode/sig-bg.png

for i in 1 2; do
  magick "$S/x-signalr-window${i}-after.png" -resize ${PW}x${PH}\! \
    -bordercolor '#8f1f2c' -border 2 /tmp/opencode/sig-panel${i}.png
done

# panel captions
magick -size ${PW}x60 xc:none -fill '#f3e7e2' -font "$FONT" -pointsize 24 -gravity northwest \
  -annotate +4+6 'Окно 1 · manager1 — изменил количество 5 → 7 (AJAX-форма)' /tmp/opencode/sig-cap1.png
magick -size ${PW}x60 xc:none -fill '#f3e7e2' -font "$FONT" -pointsize 24 -gravity northwest \
  -annotate +4+6 'Окно 2 · admin — карточка обновилась сама, без F5' /tmp/opencode/sig-cap2.png

magick /tmp/opencode/sig-bg.png \
  /tmp/opencode/sig-cap1.png -geometry +60+150 -composite \
  /tmp/opencode/sig-panel1.png -geometry +58+210 -composite \
  /tmp/opencode/sig-cap2.png -geometry +980+150 -composite \
  /tmp/opencode/sig-panel2.png -geometry +978+210 -composite \
  -fill '#f3e7e2' -font "$BODY" -pointsize 27 -gravity northwest \
  -annotate +62+800 '• Онлайн: 3 — счётчик подключений приходит по хабу в оба окна и в окно manager2' \
  -annotate +62+848 '• Группа игры 08.12 «Русский рок»: событие BookingUpdated получили только её сотрудники' \
  -annotate +62+896 '• manager2 (игра 11.12) — 0 обновлений: изоляция групп по назначениям, а не по роли' \
  -annotate +62+944 '• Обрыв сети 3 с → автоматическое переподключение, список сам догнал изменение 7 → 6' \
  -fill '#d9a441' -font "$FONT" -pointsize 24 -annotate +62+1006 'Проверено: defense/tools/04-signalr.js → tools/out/signalr-evidence.json' \
  "$OUT"

rm -f /tmp/opencode/sig-*.png
echo "wrote $OUT"
magick identify "$OUT"

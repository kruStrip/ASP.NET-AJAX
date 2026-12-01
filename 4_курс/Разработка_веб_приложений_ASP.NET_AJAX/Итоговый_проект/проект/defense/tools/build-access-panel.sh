#!/usr/bin/env bash
# Builds 14-access-denied.png: the same «Тихий час» search for two managers (0 vs 1 card),
# plus the 403 page a plain customer gets on staff-only URLs.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
S="$ROOT/defense/screenshots"
T=/tmp/opencode/accessbuild
mkdir -p "$T"

FONT="Liberation-Sans-Bold"
BODY="Liberation-Sans"

# Main content area only (the sidebar is the same in both shots).
magick "$S/x-access-manager-unassigned.png" -crop 1174x760+266+20 +repage -resize 860x "$T/mgr1.png"
magick "$S/x-access-manager-assigned.png" -crop 1174x760+266+20 +repage -resize 860x "$T/mgr2.png"
magick "$S/x-access-user-denied.png" -crop 1174x300+266+20 +repage -resize 560x "$T/denied.png"

magick -size 1920x1080 gradient:'#3d0d16-#150609' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 44 -gravity northwest -annotate +60+38 'Права доступа: чужую заявку не видно и не изменить' \
  -fill '#d9a441' -font "$BODY" -pointsize 25 -annotate +62+100 'Один и тот же поиск «Тихий час» в «Нужно подтвердить» у двух менеджеров' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 26 -annotate +60+158 'Менеджер 1 — не назначен на игру 11.12' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 26 -annotate +980+158 'Менеджер 2 — назначен на игру 11.12' \
  "$T/bg.png"

magick "$T/bg.png" \
  "$T/mgr1.png" -geometry +60+196 -composite \
  "$T/mgr2.png" -geometry +980+196 -composite \
  "$T/denied.png" -geometry +60+800 -composite \
  -fill '#d9a441' -font "$BODY" -pointsize 21 -gravity northwest \
  -annotate +60+960 'Покупатель без роли на /staff, /bookings/pending,' \
  -annotate +60+992 'на /account/change-password → 403 «Доступ запрещён»' \
  -fill '#f3e7e2' -font "$BODY" -pointsize 22 -gravity northwest \
  -annotate +640+810 '• Заявка 711f95bc: менеджер 1 — «Ничего не найдено», менеджер 2 — карточка с кнопками' \
  -annotate +640+858 '• Прямой POST ?handler=Confirm на чужую заявку → 403, статус в БД не изменился' \
  -annotate +640+906 '• POST без X-CSRF-TOKEN → 400 и пустое тело; выход из аккаунта — только POST' \
  -fill '#d9a441' -font "$FONT" -pointsize 19 -annotate +640+1004 'Проверено: defense/tools/06-security.js → tools/out/security-evidence.json' \
  "$S/14-access-denied.png"

rm -rf "$T"
magick identify "$S/14-access-denied.png"

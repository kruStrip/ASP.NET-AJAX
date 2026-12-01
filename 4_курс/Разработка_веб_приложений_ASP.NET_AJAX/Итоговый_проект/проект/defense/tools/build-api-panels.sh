#!/usr/bin/env bash
# Builds 11-api-401.png, 12-api-200.png and 13-api-versions.png from the real Swagger UI responses
# (x-api-401-raw.png / x-api-200-raw.png) and the JSON saved by 05-api.js. No token is ever rendered.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
S="$ROOT/defense/screenshots"
OUT="$ROOT/defense/tools/out"
T=/tmp/opencode/apibuild
mkdir -p "$T"

FONT="Liberation-Sans-Bold"
BODY="Liberation-Sans"
MONO="Liberation-Mono"

python3 - "$OUT/api-evidence.json" "$T" <<'PY'
import json, sys
ev = json.load(open(sys.argv[1]))
t = sys.argv[2]
jwt = ev['jwt']
claims = [
    '{',
    '  "nameidentifier":',
    '    "%s",' % jwt['nameIdentifier'],
    '  "email": "admin@muzloto.local",',
    '  "role": "Admin",',
    '  "iss": "%s",' % jwt['issuer'],
    '  "aud": "%s",' % jwt['audience'],
    '  "nbf": %s, "exp": %s,' % (jwt['nbf'], jwt['exp']),
    '  "lifetime": "%s s (30 мин)"' % jwt['lifetimeSeconds'],
    '}',
]
open(t + '/claims.txt', 'w').write('\n'.join(claims))

open(t + '/req401.txt', 'w').write('\n'.join([
    'GET /api/v1/events HTTP/1.1',
    'Host: localhost:5080',
    'Accept: application/json',
    '(заголовок Authorization отсутствует)',
]))
open(t + '/req200.txt', 'w').write('\n'.join([
    'GET /api/v1/events HTTP/1.1',
    'Host: localhost:5080',
    'Accept: application/json',
    'Authorization: Bearer <JWT скрыт>',
]))

v1 = json.load(open(t + '/../' + 'api-v1-event.json')) if False else None
PY

# --- 11: no token -> 401 ---------------------------------------------------
magick -size 1920x1080 gradient:'#3d0d16-#150609' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 46 -gravity northwest -annotate +60+46 'REST API без JWT: 401 Unauthorized' \
  -fill '#d9a441' -font "$BODY" -pointsize 26 -annotate +62+112 'Swagger UI → GET /api/v1/events → Execute без авторизации' \
  "$T/bg11.png"

magick -background '#1b0a0e' -fill '#e8d8d3' -font "$MONO" -pointsize 22 -gravity northwest \
  label:@"$T/req401.txt" -bordercolor '#5a1420' -border 18 "$T/req401.png"

magick "$S/x-api-401-raw.png" -resize 1800x "$T/resp401.png"

magick "$T/bg11.png" \
  "$T/req401.png" -geometry +58+180 -composite \
  "$T/resp401.png" -geometry +58+360 -composite \
  -fill '#f3e7e2' -font "$BODY" -pointsize 27 -gravity northwest \
  -annotate +62+740 '• Ответ: 401 Error: Unauthorized, заголовок WWW-Authenticate: Bearer' \
  -annotate +62+790 '• Тело пустое (content-length: 0) — данные не отдаются' \
  -annotate +62+840 '• Схема JwtBearer + [Authorize(Roles = "Admin,Manager")] на контроллере' \
  -annotate +62+890 '• Тот же ответ на поддельный токен: 401 (подпись не проходит проверку)' \
  -fill '#d9a441' -font "$FONT" -pointsize 24 -annotate +62+1006 'Проверено: defense/tools/05-api.js → tools/out/api-evidence.json' \
  "$S/11-api-401.png"

# --- 12: with token -> 200 ------------------------------------------------
magick -background '#1b0a0e' -fill '#e8d8d3' -font "$MONO" -pointsize 22 -gravity northwest \
  label:@"$T/req200.txt" -bordercolor '#5a1420' -border 18 "$T/req200.png"
magick -background '#1b0a0e' -fill '#e8d8d3' -font "$MONO" -pointsize 19 -gravity northwest \
  label:@"$T/claims.txt" -bordercolor '#5a1420' -border 18 "$T/claims.png"
# Status line + first record only, at a readable scale.
magick "$S/x-api-200-raw.png" -crop 1355x305+0+0 +repage -resize 1120x "$T/resp200.png"

magick -size 1920x1080 gradient:'#3d0d16-#150609' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 46 -gravity northwest -annotate +60+46 'REST API с JWT: 200 OK и claims пользователя' \
  -fill '#d9a441' -font "$BODY" -pointsize 26 -annotate +62+112 'POST /api/auth/login → accessToken → Authorize в Swagger UI → Execute' \
  "$T/bg12.png"

magick "$T/bg12.png" \
  "$T/req200.png" -geometry +58+180 -composite \
  "$T/resp200.png" -geometry +58+330 -composite \
  "$T/claims.png" -geometry +1230+330 -composite \
  -fill '#f3e7e2' -font "$BODY" -pointsize 27 -gravity northwest \
  -annotate +62+700 '• Ответ 200 OK, application/json: capacity 40, reserved 8 — данные из PostgreSQL' \
  -annotate +62+750 '• Claims: nameidentifier = Id пользователя, email, role = Admin (из AspNetUserRoles)' \
  -annotate +62+800 '• Срок жизни токена 1800 с (30 минут) — требование «не более часа» выполнено' \
  -annotate +62+850 '• Пароль и подпись JWT в материалы не попадают: токен показан как <JWT скрыт>' \
  -fill '#d9a441' -font "$FONT" -pointsize 24 -annotate +62+1006 'Проверено: defense/tools/05-api.js → tools/out/api-evidence.json' \
  "$S/12-api-200.png"

# --- 13: v1 vs v2 contract ------------------------------------------------
python3 - "$OUT" "$T" <<'PY'
import json, sys
out, t = sys.argv[1], sys.argv[2]
for name in ('api-v1-event.json', 'api-v2-event.json'):
    body = json.load(open(out + '/' + name))
    lines = json.dumps(body, ensure_ascii=False, indent=2).split('\n')
    open(t + '/' + name.replace('.json', '.txt'), 'w').write('\n'.join(lines))
PY
magick -background '#1b0a0e' -fill '#e8d8d3' -font "$MONO" -pointsize 21 -gravity northwest \
  label:@"$T/api-v1-event.txt" -bordercolor '#5a1420' -border 18 "$T/v1.png"
magick -background '#1b0a0e' -fill '#e8d8d3' -font "$MONO" -pointsize 21 -gravity northwest \
  label:@"$T/api-v2-event.txt" -bordercolor '#5a1420' -border 18 "$T/v2.png"

magick -size 1920x1080 gradient:'#3d0d16-#150609' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 46 -gravity northwest -annotate +60+46 'Версионирование: один сеанс в контрактах v1 и v2' \
  -fill '#d9a441' -font "$BODY" -pointsize 26 -annotate +62+112 'GET /api/v1/events/{id} и GET /api/v2/events/{id} — ответы на один и тот же Id' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 28 -annotate +60+170 'v1 — плоский контракт' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 28 -annotate +980+170 'v2 — вложенные location / availability' \
  "$T/bg13.png"

magick "$T/bg13.png" \
  "$T/v1.png" -geometry +58+210 -composite \
  "$T/v2.png" -geometry +978+210 -composite \
  -fill '#f3e7e2' -font "$BODY" -pointsize 26 -gravity northwest \
  -annotate +62+860 '• v1: venue, timeZoneId, capacity, reserved, completed — плоские поля, без поиска' \
  -annotate +62+908 '• v2: location{name,timeZone}, availability{total,sold,remaining}, remainingTickets, mapUrl,' \
  -annotate +84+952 'status строкой ("open"), durationMinutes, ageLimit — тот же сеанс, другой контракт' \
  -annotate +62+996 '• Список v2 — обёртка {page, pageSize, items} и параметр search; в v1 — просто массив' \
  -fill '#d9a441' -font "$FONT" -pointsize 21 -annotate +62+1050 'Плоское тело v1 в POST /api/v2/events → 400: нет location/seats' \
  "$S/13-api-versions.png"

rm -rf "$T"
for f in 11-api-401 12-api-200 13-api-versions; do magick identify "$S/$f.png"; done

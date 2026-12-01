#!/usr/bin/env python3
"""Builds defense/diagrams/database-er.svg and defense/diagrams/architecture.svg.

The ER diagram is written from the live demo schema (docker exec muzloto-demo-pg psql ...),
so table and column names match the migrations exactly.
Run: python3 defense/tools/build-diagrams.py
"""
import os
import subprocess
import textwrap

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'defense', 'diagrams')
os.makedirs(OUT, exist_ok=True)

BG = '#150609'
CARD = '#24090f'
CARD_ALT = '#2b0b13'
STROKE = '#6b1522'
TEXT = '#f3e7e2'
MUTED = '#b9908a'
TYPE = '#9c7a74'
GOLD = '#d9a441'
FK = '#8fb7d9'
LINE = '#c07a86'

FONT = "Liberation Sans, DejaVu Sans, Helvetica, Arial, sans-serif"
MONO = "Liberation Mono, DejaVu Sans Mono, monospace"


def esc(s):
    return (s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))


class Svg:
    def __init__(self, w, h, title):
        self.w, self.h = w, h
        self.parts = [
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
            f'viewBox="0 0 {w} {h}" font-family="{FONT}">',
            f'<defs>'
            f'<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="#3d0d16"/><stop offset="1" stop-color="{BG}"/></linearGradient>'
            f'<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
            f'<path d="M0,0 L10,5 L0,10 z" fill="{LINE}"/></marker>'
            f'<marker id="arrowGold" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
            f'<path d="M0,0 L10,5 L0,10 z" fill="{GOLD}"/></marker>'
            f'</defs>',
            f'<rect width="{w}" height="{h}" fill="url(#bg)"/>',
            f'<title>{esc(title)}</title>',
        ]

    def title(self, text, sub=None):
        self.parts.append(f'<text x="40" y="40" fill="{TEXT}" font-size="26" font-weight="bold">{esc(text)}</text>')
        if sub:
            self.parts.append(f'<text x="40" y="66" fill="{GOLD}" font-size="15">{esc(sub)}</text>')

    def band(self, x, y, w, h, label):
        self.parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="#1d070c" fill-opacity="0.55" '
            f'stroke="#4a0f18" stroke-dasharray="6 5"/>')
        self.parts.append(
            f'<text x="{x + 18}" y="{y + 24}" fill="{GOLD}" font-size="13" font-weight="bold" '
            f'letter-spacing="1.2">{esc(label)}</text>')

    def card(self, x, y, w, title, lines, fill=CARD, title_color=TEXT, line_color=MUTED, fs=13.5):
        lh = 19
        h = 30 + len(lines) * lh + 12
        self.parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{fill}" stroke="{STROKE}"/>')
        self.parts.append(f'<text x="{x + 14}" y="{y + 22}" fill="{title_color}" font-size="14.5" '
                          f'font-weight="bold">{esc(title)}</text>')
        for i, line in enumerate(lines):
            color = line_color
            weight = 'normal'
            if line.startswith('*'):
                line, color, weight = line[1:], GOLD, 'bold'
            self.parts.append(
                f'<text x="{x + 14}" y="{y + 44 + i * lh}" fill="{color}" font-size="{fs}" '
                f'font-weight="{weight}">{esc(line)}</text>')
        return h

    def table(self, x, y, w, name, rows, note=None):
        """rows: (column, type, 'pk'|'fk'|None)"""
        lh = 21
        head = 34
        body = len(rows) * lh + 10 + (18 if note else 0)
        h = head + body
        self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="{CARD}" stroke="{STROKE}"/>')
        self.parts.append(
            f'<path d="M{x} {y + 10} a9 9 0 0 1 9 -9 h{w - 18} a9 9 0 0 1 9 9 v{head - 10} h{-w} z" fill="#5a0f1b"/>')
        self.parts.append(f'<text x="{x + 13}" y="{y + 23}" fill="{TEXT}" font-size="15.5" '
                          f'font-weight="bold">{esc(name)}</text>')
        for i, (col, typ, key) in enumerate(rows):
            ty = y + head + 15 + i * lh
            color = GOLD if key == 'pk' else FK if key == 'fk' else TEXT
            weight = 'bold' if key else 'normal'
            self.parts.append(f'<text x="{x + 13}" y="{ty}" fill="{color}" font-size="13.5" '
                              f'font-weight="{weight}" font-family="{MONO}">{esc(col)}</text>')
            tag = typ if not key else f'{typ}'
            self.parts.append(f'<text x="{x + w - 13}" y="{ty}" fill="{TYPE}" font-size="11.5" '
                              f'text-anchor="end" font-family="{MONO}">{esc(tag)}</text>')
            if key:
                self.parts.append(f'<text x="{x + w - 13}" y="{ty + 10}" fill="{GOLD if key == "pk" else FK}" '
                                  f'font-size="8.5" text-anchor="end" letter-spacing="0.6">{key.upper()}</text>')
        if note:
            self.parts.append(f'<text x="{x + 13}" y="{y + h - 10}" fill="{GOLD}" font-size="11.5">'
                              f'{esc(note)}</text>')
        return h

    def edge(self, points, label=None, lx=None, ly=None, gold=False):
        d = ' '.join(f'{p[0]},{p[1]}' for p in points)
        self.parts.append(f'<polyline points="{d}" fill="none" stroke="{LINE}" stroke-width="1.6" '
                          f'marker-end="url(#{"arrowGold" if gold else "arrow"})"/>')
        if label:
            x, y = (lx, ly) if lx is not None else points[len(points) // 2]
            tw = len(label) * 6.4 + 12
            self.parts.append(f'<rect x="{x - 4}" y="{y - 12}" width="{tw}" height="17" rx="3" '
                              f'fill="{BG}" fill-opacity="0.92"/>')
            self.parts.append(f'<text x="{x + 2}" y="{y}" fill="{GOLD}" font-size="11.5" '
                              f'font-family="{MONO}">{esc(label)}</text>')

    def text(self, x, y, s, color=MUTED, size=12.5, weight='normal', anchor='start'):
        self.parts.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{weight}" '
                          f'text-anchor="{anchor}">{esc(s)}</text>')

    def save(self, name):
        self.parts.append('</svg>')
        path = os.path.join(OUT, name)
        with open(path, 'w', encoding='utf-8') as f:
            f.write('\n'.join(self.parts) + '\n')
        print('  svg ->', os.path.relpath(path, ROOT))


# ---------------------------------------------------------------- ER diagram
def build_er():
    s = Svg(1900, 1080, 'Схема базы данных МузЛото')
    s.title('Схема данных МузЛото — PostgreSQL 16, реальные таблицы EF Core',
            '18 доменных таблиц + 6 таблиц ASP.NET Identity; ключи и связи сняты с работающей БД (\\d)')

    s.table(40, 96, 290, 'AspNetUsers', [
        ('Id', 'text', 'pk'), ('Email', 'varchar', None), ('UserName', 'varchar', None),
        ('PhoneNumber', 'varchar', None), ('PasswordHash', 'text', None),
        ('IsTemporaryCustomer', 'bool', None), ('LockoutEnd', 'timestamptz', None),
        ('SecurityStamp', 'text', None),
    ], note='FK: ConfirmedByUserId, RequestedByUserId,')
    s.text(52, 338, 'ChangedByUserId, EventStaffAssignments.UserId')
    s.table(40, 350, 290, 'AspNetRoles', [
        ('Id', 'text', 'pk'), ('Name', 'varchar', None),
    ], note='Admin · Manager · User')
    s.text(40, 470, 'AspNetUserRoles — роли пользователя (M:N)', size=11.5)
    s.text(40, 488, 'AspNetUserClaims / Logins / Tokens,', size=11.5)
    s.text(40, 506, 'AspNetRoleClaims — стандарт Identity', size=11.5)

    s.table(390, 96, 300, 'Games', [
        ('Id', 'uuid', 'pk'), ('Title', 'varchar', None), ('Description1…5', 'text', None),
    ])
    s.table(390, 250, 300, 'EventStaffAssignments', [
        ('UserId', 'text', 'fk'), ('GameSessionId', 'uuid', 'fk'),
    ], note='менеджер закреплён за игрой (M:N)')
    s.table(390, 560, 300, 'PaymentSettings', [
        ('Id', 'int', 'pk'), ('Instructions', 'varchar', None), ('QrStorageKey', 'varchar', None),
        ('QrVersion', 'int', None), ('UpdatedAt', 'timestamptz', None),
    ], note='одна строка (Id = 1)')

    s.table(740, 96, 340, 'GameSessions', [
        ('Id', 'uuid', 'pk'), ('GameId', 'uuid', 'fk'), ('StartsAt', 'timestamptz', None),
        ('TimeZoneId', 'varchar', None), ('Venue', 'varchar', None), ('MapUrl', 'text', None),
        ('DurationMinutes', 'int', None), ('AgeLimit', 'int', None), ('TicketPrice', 'numeric', None),
        ('Capacity', 'int', None), ('SalesOpen', 'bool', None), ('CompletedAt', 'timestamptz', None),
        ('ArchivedAt', 'timestamptz', None),
    ])
    s.table(740, 470, 340, 'QuantityChanges', [
        ('Id', 'uuid', 'pk'), ('BookingId', 'uuid', 'fk'), ('OldQuantity', 'int', None),
        ('NewQuantity', 'int', None), ('Amount', 'numeric', None), ('Status', 'int', None),
        ('RequestedAt', 'timestamptz', None), ('RequestedByUserId', 'text', None),
        ('CompletedAt', 'timestamptz', None), ('CompletedByUserId', 'text', None),
        ('RefundId', 'uuid', 'fk'),
    ])
    s.table(740, 800, 340, 'GameImages', [
        ('Id', 'uuid', 'pk'), ('GameSessionId', 'uuid', 'fk'), ('StorageKey', 'varchar', None),
        ('SortOrder', 'int', None), ('Version', 'int', None),
    ], note='обложки: файлы вне БД')

    s.table(1130, 96, 360, 'Bookings', [
        ('Id', 'uuid', 'pk'), ('LegacyId', 'text', None), ('GameSessionId', 'uuid', 'fk'),
        ('OwnerUserId', 'text', 'fk'), ('TeamName', 'varchar', None), ('CustomerName', 'varchar', None),
        ('Phone', 'varchar', None), ('Telegram', 'varchar', None), ('Quantity', 'int', None),
        ('TicketPriceSnapshot', 'numeric', None), ('Status', 'int', None), ('CreatedAt', 'timestamptz', None),
        ('ConfirmedAt', 'timestamptz', None), ('CancelledAt', 'timestamptz', None),
        ('ReceiptKey', 'varchar', None), ('ReceiptUploadedAt', 'timestamptz', None),
        ('PrivacyConsentAt', 'timestamptz', None),
    ])
    s.table(1130, 560, 360, 'BookingStatusHistory', [
        ('Id', 'uuid', 'pk'), ('BookingId', 'uuid', 'fk'), ('OldStatus', 'int', None),
        ('NewStatus', 'int', None), ('ChangedAt', 'timestamptz', None),
        ('ChangedByUserId', 'text', None), ('Reason', 'text', None),
    ])
    s.table(1130, 770, 360, 'OutgoingMessages', [
        ('Id', 'uuid', 'pk'), ('BookingId', 'uuid', 'fk'), ('Channel', 'int', None),
        ('Kind', 'int', None), ('Status', 'int', None), ('Text', 'varchar', None),
        ('ContentUri', 'varchar', None), ('Attempts / NextAttemptAt', 'int / tstz', None),
        ('SentAt / LastError', 'tstz / text', None),
    ], note='outbox: пишется в одной транзакции с бронью')

    s.table(1540, 96, 320, 'Payments', [
        ('Id', 'uuid', 'pk'), ('BookingId', 'uuid', 'fk'), ('Amount', 'numeric', None),
        ('Status', 'int', None), ('ConfirmedByUserId', 'text', 'fk'), ('ConfirmedAt', 'timestamptz', None),
    ])
    s.table(1540, 320, 320, 'Refunds', [
        ('Id', 'uuid', 'pk'), ('PaymentId', 'uuid', 'fk'), ('Amount', 'numeric', None),
        ('Status', 'int', None), ('Kind', 'int', None), ('RequestedAt', 'timestamptz', None),
        ('CompletedAt', 'timestamptz', None), ('CancelledAt', 'timestamptz', None),
        ('TransferReference', 'varchar', None),
    ])
    s.table(1540, 610, 320, 'ExternalSubmissions', [
        ('Id', 'uuid', 'pk'), ('Provider', 'varchar', None), ('ExternalSubmissionId', 'varchar', None),
        ('BookingId', 'uuid', 'fk'), ('ReceivedAt', 'timestamptz', None),
    ], note='старые ссылки FormDesigner')

    # edges first (boxes stay on top of nothing, so draw order: lines then boxes is ideal,
    # but the boxes are already emitted; lines here are routed through free gutters)
    s.edge([(690, 128), (740, 128)], 'GameId', 700, 88)
    s.edge([(1080, 150), (1130, 150)], 'GameSessionId', 1086, 88)
    s.edge([(1490, 130), (1540, 130)], 'BookingId', 1494, 88)
    s.edge([(1700, 266), (1700, 320)], 'PaymentId', 1706, 302)
    s.edge([(1200, 497), (1200, 560)], 'BookingId', 1206, 535)
    s.edge([(1490, 452), (1512, 452), (1512, 940), (1490, 940)], 'BookingId', 1516, 870)
    s.edge([(1490, 486), (1500, 486), (1500, 700), (1540, 700)], 'BookingId', 1502, 806)
    s.edge([(1130, 450), (1105, 450), (1105, 520), (1080, 520)])
    s.edge([(1080, 390), (1095, 390), (1095, 830), (1080, 830)])
    s.edge([(330, 150), (362, 150), (362, 430), (1130, 430)], 'OwnerUserId', 640, 448)
    s.edge([(330, 200), (346, 200), (346, 300), (390, 300)], 'UserId', 350, 236)

    s.card(40, 560, 320, 'Статусы (enum → int)', [
        'Booking: Pending · Confirmed · Cancelled',
        'Payment: Pending · Confirmed · Cancelled',
        'Refund: Requested · Completed · Cancelled',
        'OutgoingMessage: Pending · Sent · Failed',
        'BookingStatusHistory — каждое изменение',
    ], fill=CARD_ALT)

    # legend
    s.text(40, 1044, 'PK — первичный ключ', GOLD, 13, 'bold')
    s.text(220, 1044, 'FK — внешний ключ', FK, 13, 'bold')
    s.text(420, 1044, 'numeric — деньги в decimal(10,2), timestamptz — UTC; статусы — enum (int)', MUTED, 13)
    s.text(40, 1068, 'Миграции: src/MuzLoto.Web/Data/Migrations · схема снята с работающего экземпляра '
                     '(docker exec muzloto-demo-pg psql -c "\\d+") · 1 000+ строк демо-данных', MUTED, 12.5)
    s.save('database-er.svg')


# --------------------------------------------------------- architecture
def build_architecture():
    s = Svg(1800, 900, 'Архитектура приложения МузЛото')
    s.title('Архитектура МузЛото — ASP.NET Core 8: Razor Pages + AJAX + SignalR + REST/JWT',
            'Слои: браузер → приложение → сервисы и outbox → PostgreSQL и внешние API')

    s.band(30, 90, 470, 385, 'КЛИЕНТ — БРАУЗЕР')
    s.card(50, 120, 430, 'Razor Pages (HTML)', ['Серверный рендеринг страниц и форм,',
                                               'валидация на сервере и в браузере'])
    s.card(50, 212, 430, 'wwwroot/js/site.js', ['fetch() к page handlers, X-CSRF-TOKEN из',
                                               '<meta>, точечное обновление DOM'])
    s.card(50, 304, 430, 'SignalR JS-клиент', ['@microsoft/signalr (wwwroot/lib/signalr),',
                                              'WebSocket → /hubs/bookings'])
    s.card(50, 396, 430, 'Swagger UI', ['/swagger/index.html, Authorize → Bearer JWT'])

    s.band(540, 90, 700, 540, 'ПРИЛОЖЕНИЕ — MuzLoto.Web (ASP.NET Core 8)')
    s.card(560, 120, 660, 'Razor Pages + Page Handlers (OnGet / OnPost)', [
        'Подтверждение, количество, отмена, возврат, чек, отчёты, сотрудники, реквизиты',
        'AutoValidateAntiforgeryToken + AntiforgeryFailureFilter → 400 без токена',
        'AJAX-ответы: {"ok":true,…} | 409 ProblemDetails | 403 | 400 с пустым телом',
    ])
    s.card(560, 231, 660, 'REST API v1 / v2 — /api/events, /api/bookings, /api/reports, /api/auth', [
        'JWT Bearer (JwtTokenService, 30 мин) · [Authorize(Roles = "Admin,Manager")]',
        'ProblemDetails для 400/401/403/404/409 · Swagger с Bearer-схемой',
    ])
    s.card(560, 323, 660, 'SignalR Hub — /hubs/bookings (BookingHub)', [
        'JoinSession перепроверяет роль и закрепление за игрой при каждом подключении',
        'HubConnectionTracker → «Онлайн: N» · HubAccessRevoker снимает доступ',
    ])
    s.card(560, 415, 660, 'Безопасность', [
        'Identity cookie (HttpOnly, SameSite=Lax) + роли Admin / Manager / User',
        'Ресурсные политики BookingPolicies: CanView / CanEdit / CanManage по заявке',
        'CSP, X-Frame-Options: DENY, nosniff, Referrer-Policy, no-store в кабинете',
    ])
    s.card(560, 526, 660, 'Сервисы домена (DI)', [
        'BookingWorkflow · CapacityCalculator · StaffAccess · SessionCrud · SalesReport',
        'ReceiptNotice · CoverImages · ReceiptLinks (подписанные ссылки на чеки)',
    ])

    s.band(1280, 90, 490, 525, 'ВНЕШНИЕ СИСТЕМЫ И ХРАНИЛИЩА')
    s.card(1300, 120, 450, 'PostgreSQL 16', ['Npgsql + EF Core 8, 20+ таблиц, миграции,',
                                             'транзакции подтверждения и возвратов'])
    s.card(1300, 212, 450, 'Файловое хранилище', ['Обложки игр, чеки клиентов, QR оплаты;',
                                                 'в БД — только ключи и версии'])
    s.card(1300, 304, 450, 'Wazzup API (облако)', ['WhatsApp/Telegram клиенту: подтверждение',
                                                  'брони и копия чека'])
    s.card(1300, 396, 450, 'Telegram Bot API', ['Группа менеджеров: «Подтвердить игру»,',
                                               '«Изменения в бронях», «Связь с клиентом»;',
                                               'через Cloudflare Worker relay'])
    s.card(1300, 507, 450, 'Outbox → MessageDispatcher', ['OutgoingMessages пишется в транзакции',
                                                         'брони; фоновая отправка с повторами'])

    s.band(540, 660, 700, 180, 'ОДИН ЗАПРОС — ОДНА ТРАНЗАКЦИЯ')
    s.card(560, 690, 660, 'Подтверждение оплаты', [
        'Booking.Status → Payments → списание мест считаются атомарно (CapacityCalculator)',
        'В той же транзакции — OutgoingMessages; после коммита — BookingHub обновляет окна',
    ])

    s.edge([(480, 160), (560, 160)], 'HTML', 484, 152)
    s.edge([(480, 252), (522, 252), (522, 271), (560, 271)], 'JSON', 484, 244)
    s.edge([(480, 344), (522, 344), (522, 363), (560, 363)], 'WS', 484, 336)
    s.edge([(480, 425), (540, 425), (540, 292), (560, 292)], 'JWT', 484, 417)

    s.edge([(1220, 470), (1262, 470), (1262, 160), (1300, 160)])
    s.edge([(1220, 500), (1248, 500), (1248, 340), (1300, 340)])
    s.edge([(1220, 540), (1274, 540), (1274, 440), (1300, 440)])

    s.text(40, 856, 'HTML/JSON/WS/JWT — протоколы браузера. Стрелки вправо: Npgsql + EF Core к PostgreSQL 16, '
                    'HTTPS к Wazzup API и Telegram Bot API (через Cloudflare Worker relay).', MUTED, 12.5)
    s.text(40, 878, 'Контроллеры API не используют cookie: [IgnoreAntiforgeryToken] допустим только вместе '
                    'с Bearer-токеном, который браузер сам не отправляет.', MUTED, 12.5)
    s.save('architecture.svg')


build_er()
build_architecture()

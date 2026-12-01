# МузЛото — демонстрационные материалы и отчёт о тестировании

Эта папка содержит всё, что нужно для защиты итогового проекта: отчёт о проверке требований,
сценарий демонстрации, материалы для слайдов, диаграммы, скриншоты и видео.

Все проверки выполнены на **изолированном локальном стенде** (`localhost:5080`, отдельная
PostgreSQL-база `muzloto_demo` в контейнере `muzloto-demo-pg`). Рабочая база, боевой сайт и
реальные данные клиентов не затрагивались. Демо-клиенты, телефоны и команды — вымышленные.

## Состав

```text
defense/
├── README.md                     этот файл
├── TEST_REPORT.md                таблица «требование → проверка → результат» + список дефектов
├── DEMO_SCENARIO.md              сценарий 5-минутной защиты (что открыть и что сказать)
├── PRESENTATION_INSERTS.md       что вставить на каждый слайд
├── diagrams/
│   ├── architecture.svg          архитектура: браузер, Razor, AJAX, SignalR, API, БД
│   └── database-er.svg           ER-диаграмма фактической схемы PostgreSQL
├── screenshots/                  01–15 по ТЗ + 16 (структура БД) и служебные x-*
├── videos/
│   ├── ajax.mp4                  AJAX: подтверждение, количество, завершение (24,5 с)
│   ├── signalr.mp4               два окна, группа, переподключение (20,4 с)
│   ├── swagger-jwt.mp4           Swagger: 401 → JWT → 200 → v1/v2 (19,7 с)
│   ├── authorization.mp4         права доступа: 403 и назначения менеджеров (18,6 с)
│   └── full-demo.mp4             итоговое видео для презентации, ровно 90 с
└── tools/                        скрипты, которыми получены скриншоты и видео
    ├── reset-demo.sh             пересоздать демо-БД и перезапустить приложение
    ├── 00-setup.js … 06-security.js   сценарии проверки (Playwright)
    ├── record-*.js               запись видеоклипов
    ├── build-videos.js           сборка пяти mp4 из записей
    ├── build-*.sh                сборка составных скриншотов и диаграмм
    └── out/                      машинные доказательства (*-evidence.json), метки, сырые записи
```

## Демонстрационные учётные записи

Только для локального стенда; пароли вымышленные и нигде в материалах не показываются.

| Роль | Логин | Что показывает |
|---|---|---|
| Admin | `admin@muzloto.local` | все игры, отчёты, возвраты, реквизиты, сотрудники |
| Manager 1 | `manager1@muzloto.local` | игры 04.12, 08.12, 15.12, 22.12 |
| Manager 2 | `manager2@muzloto.local` | только 11.12 «Саундтреки» |
| User | `user@muzloto.local` | только свои заявки |

## Как воспроизвести

Требуются .NET 8 SDK, Docker, Node.js с Playwright и FFmpeg.

```bash
# 1. Изолированная БД (порт 55433, база muzloto_demo) и переменные окружения
docker run -d --name muzloto-demo-pg -p 127.0.0.1:55433:5432 \
  -e POSTGRES_USER=muzloto -e POSTGRES_PASSWORD=demo_local_pw -e POSTGRES_DB=muzloto_demo postgres:16
source /tmp/opencode/demo-env.sh          # ConnectionStrings__Default, Jwt__Key, Seed__DemoData=true …

# 2. Приложение
bash defense/tools/reset-demo.sh           # DROP/CREATE muzloto_demo, миграции, seed, ожидание /health

# 3. Скриншоты и доказательства — строго по порядку
export NODE_PATH=/home/kate/.local/share/mise/installs/npm-playwright/1.63.0/node_modules/.mise/playwright@1.63.0/node_modules
for s in 00-setup 00b-more 01-basic 02-ajax 03-csrf 04-signalr 05-api 06-security 07-ui-forms; do node defense/tools/$s.js; done
bash defense/tools/build-signalr-composite.sh
bash defense/tools/build-api-panels.sh
bash defense/tools/build-access-panel.sh
bash defense/tools/build-db-panel.sh

# 4. Видео (записи лежат в tools/out/video-raw, метки — в tools/out/video-*-marks.json)
node defense/tools/build-videos.js --frames
```

`05-api.js` и `06-security.js` дополнительно вызывают `psql` и `curl`; они работают только с
контейнером `muzloto-demo-pg`.

## Статус

- Проверены все шесть технологических блоков и бизнес-логика; результаты — в `TEST_REPORT.md`.
- Ни одно требование не отмечено PASS без фактического прогона: у каждой строки отчёта есть
  скриншот, видео или JSON с ответом сервера.
- Найденные недостатки и рекомендации — в конце `TEST_REPORT.md`, с приоритетами.

## Ограничения и честные оговорки

- Панели вкладки Network (`07-csrf-network.png`, `08-csrf-rejected.png`) и блоки HTTP-запросов в
  `11-api-401.png` / `12-api-200.png` собраны из **реально перехваченных** обменов, но нарисованы
  поверх страницы, а не сняты с DevTools. Значения токенов замаскированы.
- Видео и скриншот `09-signalr.png` записаны в разных прогонах, поэтому числа в них отличаются
  (5 → 7 на скриншоте, 4 → 6 → 8 в видео). Оба прогона — настоящие, без монтажа данных.
- Демо-данные вымышлены: «Инна Ким», «Мария Соколова», `+7 900 …`, `@…_demo`. Совпадения с
  реальными людьми случайны.
- В материалах нет паролей, JWT, ключей и cookie. В видео токен закрыт `-webkit-text-security`,
  в панелях — сокращён до `CfDJ8E… (198 симв.)`.

## Документы

1. [TEST_REPORT.md](TEST_REPORT.md) — соответствие требованиям и дефекты.
2. [DEMO_SCENARIO.md](DEMO_SCENARIO.md) — что показывать на защите.
3. [PRESENTATION_INSERTS.md](PRESENTATION_INSERTS.md) — слайды и вложения.

# Отчёт о тестировании проекта «МузЛото»

Отчёт о соответствии требованиям преподавателя (`MuzLoto_DEMO_TZ.md`, разделы 3.1–3.7),
с фактическими результатами прогонов, ссылками на доказательства и списком найденных недостатков.

| Параметр | Значение |
|---|---|
| Проверяемая система | «МузЛото» — система мероприятий и продажи билетов (ASP.NET Core 8, Razor Pages, SignalR, REST API) |
| Дата прогона | 1 декабря 2026 г. |
| Стенд | изолированный локальный: `http://localhost:5080`, PostgreSQL 16 в контейнере `muzloto-demo-pg` (`127.0.0.1:55433`, база `muzloto_demo`) |
| Окружение | `ASPNETCORE_ENVIRONMENT=Development`, демо-данные `Seed__DemoData=true` |
| Инструменты | Playwright 1.63 (Chromium), `curl`, `psql`, `ffprobe`/`ffmpeg` 9.0.1, `dotnet test` |
| Всего требований | 83 (разделы 3.1–3.7) |
| Итог | 83 PASS, 0 PARTIAL, 0 FAIL, 0 NOT TESTED |

> **Изоляция.** Все проверки выполнены на отдельной базе `muzloto_demo` в отдельном контейнере.
> Рабочая база `muzloto_dev`, боевой сайт и реальные данные клиентов не затрагивались.
> Демо-клиенты, телефоны, команды и суммы — вымышленные (см. § 9).

---

## 1. Метод проверки

Каждый сценарий выполнялся дважды: сначала скриптом Playwright (или `curl`/`psql`), затем
проверялся по артефакту — скриншоту, видео или JSON с фактическим ответом сервера. Скрипты
лежат в `defense/tools/` и воспроизводят прогон с нуля:

```bash
bash defense/tools/reset-demo.sh                    # DROP/CREATE muzloto_demo, миграции, seed, /health
for s in 00-setup 00b-more 01-basic 02-ajax 03-csrf 04-signalr 05-api 06-security 07-ui-forms; do
  node defense/tools/$s.js
done
```

Машинные доказательства сохраняются в `defense/tools/out/*-evidence.json`: это не пересказ, а
записанные значения — коды ответов, заголовки, тела, состояния DOM, строки из `psql`.

Отдельно прогнаны автотесты проекта:

| Набор | Команда | Результат |
|---|---|---|
| Unit | `dotnet test --filter 'Category!=Integration'` | **52 / 52 passed** |
| Integration (PostgreSQL) | `MUZLOTO_PG_TEST=1 dotnet test --filter 'Category=Integration'` | **80 / 80 passed** (повторный прогон, см. дефект D1) |

Сборка перед прогоном: `dotnet build src/MuzLoto.Web/MuzLoto.Web.csproj -c Release` — 0 ошибок, 0 предупреждений.

---

## 2. Легенда статусов

| Статус | Значение |
|---|---|
| **PASS** | Требование выполнено и подтверждено фактическим прогоном; есть ссылка на доказательство |
| **PARTIAL** | Выполнено частично: работает, но не полностью соответствует формулировке |
| **FAIL** | Не работает или противоречит требованию |
| **NOT TESTED** | Не проверялось (в этом отчёте таких строк нет) |

Статус PASS не ставился ни по чтению кода, ни по предположению: у каждой строки есть прогон
и артефакт. Там, где артефакт имеет особенность (например, панель Network нарисована поверх
страницы), это указано прямо в ячейке и повторено в § 9.

---

## 3. Сводка

| Раздел ТЗ | Требований | PASS | PARTIAL | FAIL | NOT TESTED |
|---|---:|---:|---:|---:|---:|
| 3.1. Razor Pages | 7 | 7 | 0 | 0 | 0 |
| 3.2. AJAX | 9 | 9 | 0 | 0 | 0 |
| 3.3. SignalR | 12 | 12 | 0 | 0 | 0 |
| 3.4. REST API и JWT | 16 | 16 | 0 | 0 | 0 |
| 3.5. EF Core и PostgreSQL | 13 | 13 | 0 | 0 | 0 |
| 3.6. Безопасность | 16 | 16 | 0 | 0 | 0 |
| 3.7. Бизнес-логика | 10 | 10 | 0 | 0 | 0 |
| **Итого** | **83** | **83** | **0** | **0** | **0** |

Все шесть обязательных технологических блоков проверены. Найденные недостатки (§ 7) не нарушают
ни одного требования ТЗ: это либо эксплуатационные риски, либо улучшения. Поэтому они вынесены
в отдельный список с приоритетами, а не превращены в FAIL.

---

## 4. Соответствие требованиям

### 4.1. Razor Pages (ТЗ 3.1)

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.1.1 | Минимум 5 страниц с различными маршрутами | 24 страницы с явными `@page`-маршрутами, включая параметризованные | `src/MuzLoto.Web/Pages/**/*.cshtml` | обход маршрутов через Playwright и `curl` | ≥ 5 маршрутов | 24 маршрута: `/dashboard`, `/events`, `/events/{id:guid}`, `/events/{id:guid}/edit`, `/bookings/{id:guid}/edit`, `/oplata/{token}`, `/staff/assignments/{sessionId:guid}` и др. | PASS | `screenshots/01-dashboard.png`, `screenshots/02-events.png` |
| R3.1.2 | Серверный рендеринг данных из БД | PageModel читает данные через EF Core в `OnGetAsync`, HTML формируется на сервере | `Pages/Events/Index.cshtml.cs`, `Pages/Bookings/Pending.cshtml.cs`, `Pages/Reports/Index.cshtml.cs` | открыть страницы после seed, сверить HTML с БД | данные из БД присутствуют в серверном HTML | в HTML отрисованы 5 сеансов и 3 игры, карточки заявок с суммами; значения совпадают с `psql` | PASS | `screenshots/02-events.png`, `screenshots/03-bookings.png`, `screenshots/15-reports.png` |
| R3.1.3 | Создание мероприятия через классическую форму | POST-форма `/events/create` с antiforgery, редирект на карточку | `Pages/Events/Create.cshtml`, `Pages/Events/Create.cshtml.cs` | заполнить и отправить форму Playwright | 302 на `/events/{id}`, запись в БД, появление в списке | редирект на `/events/55aab1a9-…`, заголовок на странице, ссылка присутствует в `/events` | PASS | `tools/out/ui-forms-evidence.json` |
| R3.1.4 | Редактирование мероприятия через форму | `/events/{id}/edit` предзаполняет форму и сохраняет изменения | `Pages/Events/Edit.cshtml`, `Pages/Events/Edit.cshtml.cs` | открыть карточку, изменить вместимость 12 → 14 | форма предзаполнена, изменения сохранены | в форме было `capacity=12`; после сохранения на карточке 14 | PASS | `tools/out/ui-forms-evidence.json` |
| R3.1.5 | Серверная валидация и отображение ошибок | DataAnnotations + `ModelState` + `asp-validation-for`, локализованные сообщения | `Pages/Events/Create.cshtml`, `Pages/Events/Create.cshtml.cs` | отправить пустую форму (`capacity=0`, `duration=0`) | форма возвращается со списком ошибок, HTTP 200 | 4 сообщения: «Укажите название игры.», «Укажите место проведения.», «Продолжительность: от 1 до 1440 минут.», «Мест: от 1 до 100 000.» | PASS | `screenshots/04-validation.png` |
| R3.1.6 | Layout и навигация зависят от авторизации и роли | `_Layout.cshtml` ветвит меню по `User.IsInRole("Admin"/"Manager")` и `User.Identity.IsAuthenticated` | `Pages/Shared/_Layout.cshtml:14–76` | вход под admin, manager, user и анонимно | у каждой роли своё меню | staff: «Подтвердить игру», «Отчёт», «Сотрудники», «Оплата»; user: «Форма записи», «Мои заявки»; аноним: «Войти», «Регистрация» | PASS | `screenshots/01-dashboard.png`, `screenshots/x-my-bookings.png`, `screenshots/x-home.png` |
| R3.1.7 | Использование Tag Helpers | `asp-for` — 82, `asp-page` — 68, `asp-validation-for` — 27, `asp-route-*` — 18 | `Pages/**/*.cshtml` | подсчёт вхождений + визуальная проверка форм и ссылок | Tag Helpers применяются | 195 вхождений; формы генерируют `name`/`id` и `data-val-*`, ссылки строятся через `asp-page` | PASS | `screenshots/04-validation.png`, `screenshots/02-events.png` |

### 4.2. AJAX (ТЗ 3.2)

Все три действия выполнены на странице `/bookings/pending` обработчиками Razor Pages
(`?handler=Confirm`, `?handler=Quantity`, `?handler=Complete`) через `fetch` из `wwwroot/js/site.js`.

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.2.1 | Подтверждение оплаты брони без полной перезагрузки | `fetch` POST `?handler=Confirm` | `Pages/Bookings/Pending.cshtml.cs`, `wwwroot/js/site.js:60–80` | клик по кнопке с перехватом запроса | 200, DOM обновлён, документ не перезагружен | 200 `{"ok":true,"message":"Оплата подтверждена, места списаны."}`; карточка исчезла; JS-маркер `__demoMarker` сохранился, URL не изменился | PASS | `screenshots/05-ajax-before.png`, `screenshots/06-ajax-after.png`, `videos/ajax.mp4` |
| R3.2.2 | Изменение количества билетов без перезагрузки | `fetch` POST `?handler=Quantity` | `Pages/Bookings/Pending.cshtml.cs`, `wwwroot/js/site.js` | изменить 2 → 4 | 200, строка пересчитана | 200 `{"ok":true}`; «Игорь Ветров · 4 бил. · 2 800,00 ₽»; маркер сохранён | PASS | `videos/ajax.mp4`, `tools/out/ajax-evidence.json` |
| R3.2.3 | Завершение мероприятия без перезагрузки | `fetch` POST `?handler=Complete` | `Pages/Bookings/Pending.cshtml.cs` | нажать «Завершить игру» | 200, статус на странице обновился | 200 «Игра завершена. Неоплаченные заявки удалены…»; появился бейдж завершения; маркер сохранён | PASS | `videos/ajax.mp4`, `tools/out/ajax-evidence.json` |
| R3.2.4 | Частичное обновление DOM | Заменяется карточка/строка, остальная страница не перерисовывается | `wwwroot/js/site.js` | сравнение DOM до/после, проверка маркера и URL | меняется только нужный фрагмент | карточка удалена из списка, счётчик и остальные карточки на месте; полной перерисовки нет | PASS | `screenshots/05-ajax-before.png`, `screenshots/06-ajax-after.png` |
| R3.2.5 | Фактическое сохранение в PostgreSQL | Изменения идут через `BookingWorkflow` в транзакции | `Services/BookingWorkflow.cs:204–300` | сверка строк в `psql` до и после | данные в БД изменились | статус брони `Confirmed`, `Quantity` и `ConfirmedAt` обновлены; списание мест видно в `reserved` | PASS | `tools/out/ajax-evidence.json`, `tools/out/signalr-evidence.json` |
| R3.2.6 | Корректная обработка ошибок | Доменные ошибки → `ProblemDetails` (409/400) | `Services/BookingWorkflow.cs`, `Pages/Bookings/Pending.cshtml.cs` | запросить 999 билетов при 24 свободных | понятная ошибка, данные не изменены | 409 «Свободных билетов меньше, чем запрошено: осталось 24.»; карточка осталась на месте | PASS | `tools/out/ajax-evidence.json`, `screenshots/x-ajax-error.png` |
| R3.2.7 | Передача `X-CSRF-TOKEN` в заголовке | Токен из `<meta name="csrf-token">` кладётся в заголовок, из тела удалён | `wwwroot/js/site.js:65–70`, `Program.cs:138–142` | перехват всех изменяющих запросов | заголовок есть в каждом | подтверждение и количество: заголовок 198 символов, в теле токена нет; запрос с 409 тоже прошёл antiforgery (иначе был бы 400) | PASS | `screenshots/07-csrf-network.png` (панель собрана из реально перехваченных заголовков) |
| R3.2.8 | Изменяющий запрос без токена → `400 Bad Request` | `AutoValidateAntiforgeryTokenAttribute` + `AntiforgeryFailureFilter` | `Program.cs:143–156` | POST `?handler=Quantity` без `X-CSRF-TOKEN` | 400, состояние не изменилось | 400, пустое тело; количество в БД осталось 5 | PASS | `screenshots/08-csrf-rejected.png`, `tools/out/csrf-evidence.json` |
| R3.2.9 | Скриншоты «до/после» и Network с заголовком, токены скрыты | Снимки экрана + панель Network, токен сокращён до `CfDJ8E… (198 симв.)` | `defense/tools/02-ajax.js`, `03-csrf.js` | просмотр артефактов | видно до/после и заголовок | `05`, `06`, `07`, `08` показывают состояние и запрос; полный токен нигде не выводится | PASS | `screenshots/05`–`08`, `videos/ajax.mp4` |

### 4.3. SignalR (ТЗ 3.3)

Хаб: `BookingHub` на `/hubs/bookings`, группы `session:{sessionId}`, права проверяются при входе в группу.

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.3.1 | Две независимые сессии под авторизованными пользователями с доступом к одной игре | Два контекста браузера: manager1 и admin | `wwwroot/js/site.js:340–372` | два окна рядом, вход разными учётками | оба подключены к хабу, «Онлайн: 3» | в обоих окнах «Онлайн: 3» (третья — manager2) | PASS | `screenshots/09-signalr.png`, `videos/signalr.mp4` |
| R3.3.2 | Подтверждение оплаты в окне 1 обновляет окно 2 | После коммита `NotifyAsync` шлёт `BookingConfirmed` и `TicketsAvailabilityChanged` в группу | `Services/BookingWorkflow.cs:294–295`, `:722–727` | подтвердить «Громкие соседи» в окне 1 | карточка в окне 2 исчезает, остаток уменьшается | карточка 1 → 0; «Свободно мест» 24 → 18, без перезагрузки | PASS | `tools/out/signalr-evidence.json` |
| R3.3.3 | Синхронизация при изменении количества | Событие `BookingUpdated` в группу сеанса | `Services/BookingWorkflow.cs:375`, `:557` | изменить 5 → 7 в окне 1 | окно 2 показывает 7 билетов и новую сумму | «Ольга Райт · 5 бил. · 3 500,00 ₽» → «7 бил. · 4 900,00 ₽», навигаций 0 | PASS | `screenshots/09-signalr.png`, `videos/signalr.mp4` |
| R3.3.4 | События получают только участники группы | `Clients.Group(GroupFor(sessionId))`, вступление в группу с проверкой назначения | `Hubs/BookingHub.cs:15,38–46`, `Services/BookingWorkflow.cs:725` | manager2 ищет «Тихий час» при изменениях в чужой игре | чужое событие не приходит | manager2 видит только «Тихий час» (1 карточка), перезагрузок 0; поиск чужой игры даёт 0 карточек | PASS | `tools/out/signalr-evidence.json`, `screenshots/14-access-denied.png` |
| R3.3.5 | Автоматическое переподключение и восстановление состояния | `withAutomaticReconnect([0,2000,5000,10000,30000])`, `onreconnected` → повторный вход в группы и обновление | `wwwroot/js/site.js:343,371` | остановить приложение на 3 с, изменить данные, поднять | соединение восстановлено, данные актуальны | `reconnected=true`, после восстановления показано 6 билетов (изменение, сделанное во время обрыва), 1 перезагрузка списка | PASS | `tools/out/signalr-evidence.json`, `videos/signalr.mp4` |
| R3.3.6 | Авторизация хаба | `[Authorize(Roles = "Admin,Manager")]` | `Hubs/BookingHub.cs:12` | подключение без входа / под User | аноним и User не подключаются | хаб требует cookie staff-роли; клиент подключается только после входа | PASS | `screenshots/14-access-denied.png`, `tools/out/security-evidence.json` |
| R3.3.7 | Использование групп | `GroupFor(sessionId)`, `AddToGroupAsync`/`RemoveFromGroupAsync` | `Hubs/BookingHub.cs:15,43,49` | проверка по коду + поведение изоляции | группа на сеанс | группы `session:{guid}`; изоляция подтверждена в R3.3.4 | PASS | `tools/out/signalr-evidence.json` |
| R3.3.8 | Минимум два типа серверных событий | 6 типов: `BookingCreated`, `BookingConfirmed`, `BookingUpdated`, `TicketsAvailabilityChanged`, `GameCompleted`, `OnlineCountChanged`, `AccessRevoked` | `Services/BookingWorkflow.cs:105,294–295,375,510,557,720`; `Hubs/BookingHub.cs:24,33` | перехват сообщений в браузере | ≥ 2 типов | зафиксировано 7 типов | PASS | `tools/out/signalr-evidence.json` |
| R3.3.9 | `IHubContext` вне хаба | `IHubContext<BookingHub>` инжектится в сервис | `Services/BookingWorkflow.cs:29,725` | чтение кода + факт доставки из сервиса | события шлёт сервис, не хаб | события приходят после действий, выполненных в `BookingWorkflow` | PASS | `tools/out/signalr-evidence.json` |
| R3.3.10 | Обработка подключения и отключения | `OnConnectedAsync`/`OnDisconnectedAsync` + `HubConnectionTracker` | `Hubs/BookingHub.cs:19–36`, `Hubs/HubConnectionTracker.cs` | открыть/закрыть окно, смотреть счётчик | «Онлайн» меняется | счётчик «Онлайн: 3» и его изменение при подключении/отключении | PASS | `screenshots/09-signalr.png` |
| R3.3.11 | Повторное вступление в группы после переподключения | `onreconnected` вызывает `joinGroups()` | `wwwroot/js/site.js:371` | разрыв и восстановление | группа восстановлена, обновления снова приходят | после переподключения окно 2 получило актуальные 6 билетов | PASS | `tools/out/signalr-evidence.json` |
| R3.3.12 | Видео двух окон без ручной перезагрузки | Два окна 960×1080 в одном кадре 1920×1080 | `defense/tools/record-signalr.js`, `build-videos.js` | просмотр `videos/signalr.mp4` | видно синхронизацию без F5 | 20,4 с: подтверждение, изменение 4 → 6, обрыв, догон 6 → 8 | PASS | `videos/signalr.mp4` |

### 4.4. REST API и JWT (ТЗ 3.4)

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.4.1 | Swagger UI | Swashbuckle, две группы v1/v2, схема Bearer | `Program.cs:112–137` | открыть `/swagger/index.html` | UI открывается, эндпоинты видны | 200, видны `POST /api/auth/login`, `/api/v1/events`, `/api/v2/events` | PASS | `screenshots/10-swagger.png`, `videos/swagger-jwt.mp4` |
| R3.4.2 | `POST /api/auth/login` | Контроллер выдаёт токен по e-mail и паролю | `Controllers/AuthController.cs` | запрос с валидными и неверными данными | 200 с токеном / 401 с `ProblemDetails` | 200 с `accessToken`; неверный пароль → 401 `application/problem+json` «Неверные учётные данные или вход заблокирован» | PASS | `tools/out/api-evidence.json` |
| R3.4.3 | Получение JWT | `JwtTokenService.IssueAsync`, HS256, claims роли и `nameidentifier` | `Services/JwtTokenService.cs:21–40` | декодировать выданный токен | корректный JWT | `tokenType=Bearer`, 10 claims, включая `nameidentifier`, `role`, `muzloto_security_stamp` | PASS | `tools/out/api-evidence.json`, `screenshots/12-api-200.png` |
| R3.4.4 | Авторизация через Bearer | `AddJwtBearer` с валидацией подписи, издателя, аудитории, срока | `Program.cs:67–80` | запрос с токеном и без | с токеном 200, без — 401 | 200 / 401 с `WWW-Authenticate: Bearer` | PASS | `screenshots/11-api-401.png`, `screenshots/12-api-200.png` |
| R3.4.5 | Полный CRUD одной сущности | `/api/v1/events` — создание, чтение, изменение, удаление сеанса | `Controllers/EventsV1Controller.cs` | последовательность POST → GET → PUT → DELETE → GET | 201 → 200 → 200 → 204 → 404 | 201, 200, 200 (capacity 25), 204, затем 404 | PASS | `tools/out/api-evidence.json` |
| R3.4.6 | Наличие DTO | Отдельные `record`-DTO для чтения и `class`-DTO для записи, домен не отдаётся | `Controllers/EventsV1Controller.cs`, `EventsV2Controller.cs`, `BookingsV1Controller.cs` | сравнить ключи ответа со схемой БД | ответ не содержит сущностей EF | 11 ключей DTO, без навигационных свойств и служебных полей | PASS | `tools/out/api-evidence.json`, `screenshots/13-api-versions.png` |
| R3.4.7 | Версионирование v1 и v2 | Два контроллера, группы Swagger, разные маршруты | `Controllers/EventsV1Controller.cs`, `Controllers/EventsV2Controller.cs` | запросить оба | обе версии отвечают | `/api/v1/events` и `/api/v2/events` → 200 | PASS | `screenshots/13-api-versions.png` |
| R3.4.8 | Фактические различия контрактов | v1 — плоские поля; v2 — вложенные `seats`, `location`, `pricing`, пагинация | `EventsV2Controller.cs` | сравнить тела одного сеанса | контракты различаются по структуре | v1: `capacity`, `reserved`, `ticketPrice`, `venue`; v2: `seats.total/sold/available`, `location.name`, `pricing.ticketPrice` | PASS | `screenshots/13-api-versions.png`, `tools/out/api-evidence.json` |
| R3.4.9 | Корректность статусов 200, 201, 204, 400, 401, 403, 404 | `ApiControllerBase` + `ProblemDetails`, `[Authorize]`, доменные исключения | `Controllers/*`, `Services/BookingWorkflow.cs` | матрица запросов | каждый статус в своём случае | 200 (список), 201 (создание), 204 (удаление), 400 (валидация, v2 с телом v1), 401 (без токена, мусорный токен), 403 (manager создаёт, user читает список), 404 (после удаления, несуществующий id) | PASS | `tools/out/api-evidence.json`, `screenshots/11`, `12` |
| R3.4.10 | Заголовок `Location` при создании | `CreatedAtAction` | `EventsV1Controller.cs` | посмотреть заголовки ответа 201 | `Location` с URL ресурса | `Location: /api/v1/events/3181f3d8-…` | PASS | `tools/out/api-evidence.json` |
| R3.4.11 | `ProblemDetails` при невалидных данных | `[ApiController]` автоматически, `ValidationProblem` | `Controllers/*` | отправить пустое тело создания | 400 `application/problem+json` с `errors` | 400, `errors`: `Venue`, `AgeLimit`, `Capacity`, `DurationMinutes` | PASS | `tools/out/api-evidence.json` |
| R3.4.12 | Срок действия JWT не больше часа | `now.AddMinutes(30)` | `Services/JwtTokenService.cs:24` | декодировать `exp` и `nbf` | ≤ 3600 с | `lifetimeSeconds=1800`, `underOneHour=true` | PASS | `tools/out/api-evidence.json` |
| R3.4.13 | Идентификатор пользователя из claims | `User.FindFirstValue(ClaimTypes.NameIdentifier)`, владелец заявки берётся из токена, не из тела | `Controllers/BookingsV1Controller.cs:51,63–72` | создать заявку через API и сверить `OwnerUserId` | владелец = пользователь токена | `nameIdentifier=4df58ca5-…` совпадает с владельцем созданной заявки | PASS | `tools/out/api-evidence.json`, `screenshots/12-api-200.png` |
| R3.4.14 | Рабочий `.http`-файл | 29 запросов ко всем эндпоинтам, переменные для токенов | `requests/MuzLoto-API.http` | выполнить цепочку логин → список → создание | запросы выполняются, переменные подставляются | цепочка выполняется, `{{createdEventId}}` и `{{bookingId}}` подставляются из ответов | PASS | `requests/MuzLoto-API.http`, `screenshots/10-swagger.png` |
| R3.4.15 | Демонстрация: 401 → JWT → 200 → сравнение v1/v2 | Сценарий в видео и Swagger | `defense/tools/record-swagger.js` | просмотр видео | все четыре шага видны | 19,7 с: 401, Authorize, 200, v1 против v2 | PASS | `videos/swagger-jwt.mp4` |
| R3.4.16 | Пароли, JWT и ключи не попадают в материалы | Токен скрыт `-webkit-text-security` и переписан в curl-блоке на `Bearer <JWT скрыт>` | `defense/tools/record-swagger.js` | поиск токенов в артефактах | секретов нет | в видео и на скриншотах токен не читается; в JSON — только длина и claims | PASS | `videos/swagger-jwt.mp4`, `screenshots/10-swagger.png` |

### 4.5. EF Core и PostgreSQL (ТЗ 3.5)

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.5.1 | Минимум 5 бизнес-таблиц | 12 бизнес-таблиц + 7 Identity | `Data/AppDbContext.cs`, БД `muzloto_demo` | запрос к `information_schema` | ≥ 5 | `Games`, `GameSessions`, `Bookings`, `Payments`, `Refunds`, `QuantityChanges`, `EventStaffAssignments`, `BookingStatusHistory`, `OutgoingMessages`, `ExternalSubmissions`, `GameImages`, `PaymentSettings` | PASS | `screenshots/16-db-structure.png`, `diagrams/database-er.svg` |
| R3.5.2 | Связи 1:M | `Game → GameSessions`, `GameSession → Bookings`, `Booking → Payments` | `Data/AppDbContext.cs` (Fluent API) | ER-диаграмма + запросы с `JOIN` | связи настроены и работают | в БД есть внешние ключи; EF строит `INNER JOIN` при выборке заявок | PASS | `diagrams/database-er.svg`, `screenshots/16-db-structure.png` |
| R3.5.3 | Связи M:N | `AppUser ↔ GameSession` через `EventStaffAssignments` | `Data/AppDbContext.cs`, `Domain/Models.cs:151` | проверить назначения менеджеров | M:N реализована через связующую таблицу | manager1 назначен на 4 сеанса, manager2 — на 1; видимость заявок зависит от назначения | PASS | `diagrams/database-er.svg`, `tools/out/api-evidence.json` |
| R3.5.4 | Связующая сущность с составным первичным ключом | `HasKey(x => new { x.UserId, x.GameSessionId })` | `Data/AppDbContext.cs:118` | `\d "EventStaffAssignments"` в `psql` | составной PK | PK `(UserId, GameSessionId)`, дубли невозможны | PASS | `screenshots/16-db-structure.png` |
| R3.5.5 | Миграции | 15 миграций, применяются при старте | `Data/Migrations/*.cs` | `select count(*) from "__EFMigrationsHistory"` | миграции применяются | 15 записей, схема создана с нуля на чистой БД | PASS | `screenshots/16-db-structure.png` |
| R3.5.6 | Seed-данные | `DemoDataSeeder` + `IdentitySeeder` под флагом `Seed__DemoData` | `Data/DemoDataSeeder.cs`, `Data/IdentitySeeder.cs` | пересоздать БД и открыть `/events` | данные и учётные записи появляются | 3 игры, 5 сеансов, заявки, 4 учётные записи | PASS | `screenshots/02-events.png`, `screenshots/zz-setup-*.png` |
| R3.5.7 | Индексы | Индексы по поиску, датам, статусам, уникальные фильтрованные | `Data/AppDbContext.cs:33–126` | `\di` в `psql` | индексы созданы | в т.ч. уникальные `BookingId` для активного возврата и `(BookingId, Channel, Kind)` для исходящих | PASS | `screenshots/16-db-structure.png` |
| R3.5.8 | Fluent API | Конфигурация сущностей в `OnModelCreating` | `Data/AppDbContext.cs` | чтение кода + схема БД | конфигурация через Fluent API | настроены ключи, индексы, фильтры, преобразования | PASS | `screenshots/16-db-structure.png` |
| R3.5.9 | Навигационные свойства | `GameSession.Bookings`, `Booking.GameSession`, `GameSession.Staff` | `Domain/*.cs` | `Include`/`ThenInclude` в запросах | навигация используется | выборки заявок строятся через `INNER JOIN` по навигации | PASS | `screenshots/16-db-structure.png`, `diagrams/database-er.svg` |
| R3.5.10 | Транзакционность подтверждения оплаты | `BeginTransactionAsync(IsolationLevel.Serializable)` вокруг проверки мест и записи | `Services/BookingWorkflow.cs:204–300` | интеграционный тест `SimultaneousConfirmations_NeverOversell_AndLoserGetsClearMessage` на PostgreSQL + сверка остатков в UI | либо всё, либо ничего | одновременные подтверждения не превышают вместимость, проигравший получает понятную ошибку; частичных записей нет | PASS | `tests/MuzLoto.Tests/PostgresBookingWorkflowTests.cs`, `screenshots/16-db-structure.png` |
| R3.5.11 | Защита от продажи сверх вместимости | Проверка свободных мест внутри Serializable-транзакции, отказ 409 | `Services/BookingWorkflow.cs:204–300`, `EventsV1Controller` | 999 билетов при 24 свободных; уменьшение вместимости ниже оплаченного | отказ, данные не изменены | 409 «Свободных билетов меньше…»; 409 «Вместимость меньше оплаченного количества мест.» | PASS | `tools/out/ajax-evidence.json`, `tools/out/api-evidence.json` |
| R3.5.12 | Актуальная ER-диаграмма по фактической БД | SVG построена из реальной схемы | `defense/diagrams/database-er.svg`, `tools/build-diagrams.py` | сверка с `psql` | диаграмма соответствует БД | 12 бизнес-таблиц, ключи и связи совпадают со схемой | PASS | `diagrams/database-er.svg` |
| R3.5.13 | Скриншоты структуры БД и важных участков кода | Составная панель: `\d` таблиц и фрагменты кода | `defense/screenshots/16-db-structure.png` | просмотр | видно схему и код | таблицы, ключи, индексы и фрагменты `AppDbContext`/`BookingWorkflow` | PASS | `screenshots/16-db-structure.png` |

### 4.6. Безопасность (ТЗ 3.6)

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.6.1 | ASP.NET Core Identity | `AddIdentity` с `AppUser`, пароли хешируются | `Program.cs:25–40`, `Data/IdentitySeeder.cs` | вход, проверка хеша в БД | Identity используется | `AspNetUsers`/`AspNetRoles`, `PasswordHash` не пустой | PASS | `screenshots/x-staff.png`, `screenshots/16-db-structure.png` |
| R3.6.2 | Роли Admin, Manager, User | Три роли, проверки по роли в политиках и страницах | `Program.cs`, `Services/StaffAccess.cs`, `Pages/Shared/_Layout.cshtml` | вход под каждой ролью | разный набор прав | Admin — всё; Manager — назначенные игры; User — только свои заявки | PASS | `screenshots/01-dashboard.png`, `screenshots/14-access-denied.png` |
| R3.6.3 | Cookie-аутентификация | `.AspNetCore.Identity.Application` | `Program.cs:25–40` | проверить атрибуты cookie | HttpOnly, SameSite | `HttpOnly=true`, `SameSite=Lax`, сессионная | PASS | `tools/out/security-evidence.json` |
| R3.6.4 | JWT-аутентификация | `AddJwtBearer` параллельно с cookie | `Program.cs:67–80` | запрос с Bearer | токен принимается | 200 с токеном, 401 без | PASS | `screenshots/12-api-200.png` |
| R3.6.5 | Custom `AuthorizationHandler` | `BookingAuthorizationHandler` + `BookingRequirement` | `Services/BookingAuthorization.cs:19–45` | попытка доступа к чужой брони | решение принимает handler | владелец и staff назначенной игры — доступ, остальные — отказ | PASS | `screenshots/14-access-denied.png`, `tools/out/security-evidence.json` |
| R3.6.6 | Resource-based авторизация | `IAuthorizationService.AuthorizeAsync(User, booking, Policy)` | `Controllers/BookingsV1Controller.cs`, `Pages/Bookings/Edit.cshtml.cs` | запрос к чужой заявке | проверка по ресурсу | 403 для чужой заявки, 200 для своей | PASS | `tools/out/security-evidence.json` |
| R3.6.7 | Защита от CSRF | `AutoValidateAntiforgeryTokenAttribute` + фильтр + заголовок | `Program.cs:138–156` | POST без токена | 400 | 400, состояние не изменено | PASS | `screenshots/08-csrf-rejected.png`, `tools/out/csrf-evidence.json` |
| R3.6.8 | Защита от XSS | Razor экранирует вывод, вход валидируется | `Pages/Bookings/Pending.cshtml` | отражённый `<script>` и сохранённый `<img onerror>` в названии команды | тег не исполняется, показан текстом | `dialogFired=false`, `rawTagInHtml=false`, `escapedInHtml=true` в обоих случаях | PASS | `screenshots/x-access-xss-stored.png`, `tools/out/security-evidence.json` |
| R3.6.9 | Content Security Policy | Строгая политика без `unsafe-inline` | `Program.cs:248` | проверить заголовок ответа | CSP присутствует и строгая | `default-src 'self'; script-src 'self'; style-src 'self'; … frame-ancestors 'none'` | PASS | `tools/out/security-evidence.json` |
| R3.6.10 | Security Headers | `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control` | `Program.cs:246–292` | проверить заголовки | набор заголовков | `nosniff`, `DENY`, `strict-origin-when-cross-origin`, `no-store` на закрытых страницах | PASS | `tools/out/security-evidence.json` |
| R3.6.11 | Серверная валидация | DataAnnotations на PageModel и DTO | `Pages/Events/Create.cshtml.cs`, `Controllers/*Dto` | отправить невалидные данные | ошибки возвращаются сервером | 4 ошибки в форме, 400 с `errors` в API | PASS | `screenshots/04-validation.png`, `tools/out/api-evidence.json` |
| R3.6.12 | Блокировка после неудачных попыток | 5 попыток, 15 минут | `Program.cs:33–35` | 5 неверных паролей, затем верный | блокировка после 5-й | 4 попытки — «неверный пароль», 5-я — блокировка; верный пароль при блокировке не пускает; `LockoutEnd` в БД; после сброса вход работает | PASS | `screenshots/x-access-lockout.png`, `tools/out/security-evidence.json` |
| R3.6.13 | Logout через POST | Форма POST на `/account/logout` | `Pages/Account/Logout.cshtml`, `Pages/Shared/_Layout.cshtml:65` | GET и POST на logout | GET не разлогинивает, POST разлогинивает | GET — 302, сессия сохранена; POST — 302, следующий визит ведёт на логин | PASS | `tools/out/security-evidence.json` |
| R3.6.14 | Сценарий: администратор открывает защищённый ресурс | `/staff`, `/reports`, `/payment-settings` только для Admin | `Pages/Staff/Index.cshtml.cs` и др. | вход админом | 200 и полный доступ | 200, таблица сотрудников и сброс пароля доступны | PASS | `screenshots/x-access-admin-staff.png` |
| R3.6.15 | Сценарий: пользователь пытается открыть чужой ресурс | `AuthorizeFolder("/")` + политики | `Program.cs:143–156` | user открывает `/staff`, `/bookings/pending` | отказ с ожидаемым статусом | 302 на `/account/denied?ReturnUrl=…`, итог 403 со страницей отказа | PASS | `screenshots/14-access-denied.png`, `screenshots/x-access-user-denied.png` |
| R3.6.16 | Сценарий: менеджер — назначенная и неназначенная игра | `StaffAccess.CanManageAsync` по `EventStaffAssignments` | `Services/StaffAccess.cs` | manager1 открывает свою и чужую игру | своя — доступ, чужая — отказ | своя: 4 карточки; чужая: 0 карточек, POST → 403 | PASS | `screenshots/x-access-manager-assigned.png`, `screenshots/x-access-manager-unassigned.png` |

### 4.7. Бизнес-логика (ТЗ 3.7)

| № | Требование | Фактическая реализация | Расположение в коде | Способ проверки | Ожидаемый результат | Фактический результат | Статус | Подтверждение |
|---|---|---|---|---|---|---|---|---|
| R3.7.1 | Создание заявки | Форма на `/`, статус `Pending`, временный аккаунт по телефону | `Pages/Home.cshtml.cs`, `Services/BookingWorkflow.cs:54–105` | отправить форму записи | заявка создана, места не списаны | заявка `Pending`, `reserved` не изменился | PASS | `screenshots/x-home.png`, `screenshots/03-bookings.png` |
| R3.7.2 | Ожидание оплаты | `Pending` не занимает вместимость, показываются реквизиты и QR | `Services/BookingWorkflow.cs`, `Pages/Bookings/Mine.cshtml` | создать заявку и открыть «Мои заявки» | места не списаны, есть инструкция | «Свободно мест» не изменилось; видны сумма, QR и реквизиты | PASS | `screenshots/zz-setup-payment-settings.png`, `screenshots/x-my-bookings.png` |
| R3.7.3 | Подтверждение оплаты | `ConfirmAsync` в Serializable-транзакции, статус `Confirmed` | `Services/BookingWorkflow.cs:204–300` | подтвердить в `/bookings/pending` | статус меняется, места списываются | `Confirmed`, `reserved` вырос на количество билетов | PASS | `screenshots/06-ajax-after.png`, `tools/out/signalr-evidence.json` |
| R3.7.4 | Пересчёт свободных билетов | `available = Capacity − сумма подтверждённых` | `Services/BookingWorkflow.cs`, `EventsV1Controller` | подтверждение 6 билетов | остаток уменьшается на 6 | «Свободно мест» 24 → 18 | PASS | `tools/out/signalr-evidence.json` |
| R3.7.5 | Изменение количества билетов | `ChangeQuantityAsync`: доплата или возврат, событие в группу | `Services/BookingWorkflow.cs:306–395` | изменить 5 → 7 и 7 → 5 | сумма и места пересчитаны | 5 → 7: 3 500 → 4 900 ₽; обратное изменение возвращает сумму | PASS | `screenshots/09-signalr.png`, `tools/out/csrf-evidence.json` |
| R3.7.6 | Отмена бронирования | `CancelAsync` с возвратом и уведомлением в топик отмен | `Services/BookingWorkflow.cs:450–524` | интеграционные тесты `PaidCancellation_RecordsRefundAsReturned_AndRestoreWithinHourReversesIt`, `CancelledPaidBooking_CanRestoreWithinHour_WithoutDuplicatePayment`; страница `/operations/cancellations-and-refunds` | статус `Cancelled`, место возвращено, возврат учтён | отмена сохраняется, возврат регистрируется как возвращённый, восстановление в течение часа отменяет возврат без дубля платежа | PASS | `tests/MuzLoto.Tests/PostgresBookingWorkflowTests.cs`, `screenshots/15-reports.png` |
| R3.7.7 | Завершение мероприятия | `CompleteAsync`: удаление `Pending`, `CompletedAt`, закрытие продаж | `Services/BookingWorkflow.cs:677–720` | завершить игру | неоплаченные удалены, оплаченные сохранены | `Pending` удалены, `Confirmed` остались в истории, продажи закрыты | PASS | `tools/out/ajax-evidence.json` |
| R3.7.8 | Сохранение истории продаж | Подтверждённые брони и платежи не удаляются, есть `/bookings/history` | `Pages/Bookings/History.cshtml`, `Services/BookingWorkflow.cs` | завершить игру (живой прогон AJAX) + тест `EndSessions_InvalidatesTheStamp_DeleteKeepsBookingHistoryWithoutOwner` | история доступна, оплаченные остаются | после завершения `Pending` удалены, `Confirmed` сохранены и видны в истории и отчёте | PASS | `screenshots/x-history.png`, `screenshots/15-reports.png` |
| R3.7.9 | Обновление аналитики | Отчёт по продажам: суммы, количество, возвраты | `Pages/Reports/Index.cshtml.cs`, `Services/SalesReport.cs` | открыть `/reports` после операций | цифры соответствуют операциям | отчёт отражает подтверждения, возвраты и итог | PASS | `screenshots/15-reports.png` |
| R3.7.10 | Защита от повторного поступления заявки из FormDesigner | `ExternalSubmissions` с уникальным `(Provider, ExternalSubmissionId)`; повтор → 200 `duplicate:true` | `Controllers/FormDesignerController.cs`, `Data/AppDbContext.cs:126` | отправить одну заявку дважды на оба эндпоинта | второй раз дубль не создаётся | 201 → 200 `duplicate:true` с тем же `bookingId`, в БД 1 строка; `/webhook` — то же с префиксом `fd-`; неверный ключ → 401 | PASS | `tools/out/integration-evidence.json` |

---

## 5. Демонстрационное видео (ТЗ 4)

| Фрагмент | План | Факт в `full-demo.mp4` | Содержание | Отдельный файл |
|---|---:|---|---|---|
| Обзор интерфейса | 10 с | 0:00–0:10 | форма записи и панель сотрудника | — |
| AJAX и подтверждение оплаты | 15 с | 0:10–0:25 | подтверждение, количество, завершение без перезагрузки | `videos/ajax.mp4` (24,5 с) |
| SignalR: синхронизация двух окон | 20 с | 0:25–0:45 | два окна, группа, обрыв и догон | `videos/signalr.mp4` (20,4 с) |
| Network и CSRF-защита | 10 с | 0:45–0:55 | заголовок `X-CSRF-TOKEN` и отказ 400 | — |
| Swagger и JWT | 20 с | 0:55–1:15 | 401 → токен → 200 → v1/v2 | `videos/swagger-jwt.mp4` (19,7 с) |
| Разграничение прав доступа | 15 с | 1:15–1:30 | 403 и назначения менеджеров | `videos/authorization.mp4` (18,6 с) |
| **Итого** | **90 с** | **90,00 с** | | |

Проверено `ffprobe` для всех пяти файлов:

| Файл | Кодек | Разрешение | FPS | Длительность | Звук |
|---|---|---|---|---:|---|
| `full-demo.mp4` | h264 | 1920×1080 | 30 | 90,000 | нет (`-an`) |
| `ajax.mp4` | h264 | 1920×1080 | 30 | 24,533 | нет |
| `signalr.mp4` | h264 | 1920×1080 | 30 | 20,400 | нет |
| `swagger-jwt.mp4` | h264 | 1920×1080 | 30 | 19,667 | нет |
| `authorization.mp4` | h264 | 1920×1080 | 30 | 18,633 | нет |

Требования «MP4, H.264, 1920×1080, 16:9, 30 FPS, без озвучки и музыки, короткие подписи,
красно-бордовый стиль, без персональных данных и токенов» выполнены. Подписи наложены
средствами FFmpeg (`drawtext`) и в браузерном оверлее; палитра взята из самого приложения —
`#7c0103` (основной бордовый), `#4e0001` (тёмный фон), `#e3d473` (золотой акцент),
`#f2d4d5` (светлый текст).

---

## 6. Структура результатов (ТЗ 5)

| Требуемый файл | Наличие | Примечание |
|---|---|---|
| `README.md` | есть | состав, учётные записи, воспроизведение, оговорки |
| `TEST_REPORT.md` | есть | этот документ |
| `DEMO_SCENARIO.md` | есть | сценарий защиты на 5 минут |
| `PRESENTATION_INSERTS.md` | есть | что вставить на каждый слайд |
| `diagrams/architecture.svg` | есть | архитектура решения |
| `diagrams/database-er.svg` | есть | ER по фактической схеме |
| `screenshots/01-dashboard.png` … `15-reports.png` | есть, 15 из 15 | плюс `16-db-structure.png` сверх ТЗ |
| `videos/ajax.mp4` | есть | 24,5 с |
| `videos/signalr.mp4` | есть | 20,4 с |
| `videos/swagger-jwt.mp4` | есть | 19,7 с |
| `videos/authorization.mp4` | есть | 18,6 с |
| `videos/full-demo.mp4` | есть | ровно 90,00 с |

Дополнительно: `screenshots/x-*.png` — промежуточные кадры, из которых собраны составные
панели; `tools/out/*-evidence.json` — машинные доказательства; `tools/` — скрипты прогона.

---

## 7. Дефекты и рекомендации

Дефектов уровня P1 (блокирующих защиту) и P2 (влияющих на демонстрацию) не найдено.
Ниже — P3: эксплуатационные риски и улучшения. Все они подтверждены прогоном или кодом.

| № | Приоритет | Дефект | Как обнаружен | Влияние | Рекомендация |
|---|---|---|---|---|---|
| D1 | P3 | Интеграционные тесты падают при первом запуске на **немигрированной** БД: 5 тестов `PostgresBookingWorkflowTests` получают `42P01: relation "AspNetUsers" does not exist` | первый прогон `Category=Integration` на пустой `muzloto_test`; повторный прогон на мигрированной БД — 80/80 | ложный красный CI при чистой базе; гонка между миграцией в фикстуре приложения и запросами не-коллекционных тестов | вынести миграцию в collection fixture (`ICollectionFixture`), поместить все тесты с БД в `AppCollection`, либо прогревать БД перед запуском набора |
| D2 | P3 | Два эндпоинта FormDesigner по-разному формируют внешний id: JSON `/api/integrations/formdesigner/submissions` пишет id как есть, `/webhook` добавляет префикс `fd-` | повторная отправка одной заявки на оба эндпоинта | при переходе со старой ссылки на новый контракт возможен дубль заявки | привести префикс к одному правилу или хранить `(Provider, ExternalSubmissionId)` с нормализацией |
| D3 | P3 | Ответы 400 (CSRF) и 403 (роль) приходят с пустым телом | `csrf-evidence.withoutToken.text = ""`, `api-evidence.managerCreate.body = ""` | клиент и разработчик не видят причины отказа | добавить `ProblemDetails` для 400/403 (`AntiforgeryFailureFilter` уже есть — вернуть тело; для 403 — кастомный `IAuthorizationMiddlewareResultHandler`) |
| D4 | P3 | Cookie не получает флаг `Secure` на HTTP: `CookieSecurePolicy.SameAsRequest` | `security-evidence.cookies[].secureOnHttp = false` | за HTTPS (в т.ч. за прокси) флаг ставится; при ошибочной конфигурации без TLS cookie уйдёт открытым текстом | перейти на `CookieSecurePolicy.Always` в Production и включить HSTS preload |
| D5 | P3 | `HubConnectionTracker` — singleton в памяти процесса | `Hubs/HubConnectionTracker.cs`, `Program.cs` | при нескольких инстансах счётчик «Онлайн» и отзыв доступа работают только внутри инстанса | Redis backplane для SignalR или sticky sessions; счётчик — в распределённом кэше |
| D6 | P3 | Нет refresh-токена: JWT живёт 30 минут, затем нужен повторный вход | `Services/JwtTokenService.cs:24` | для внешних интеграций неудобно; для браузера не критично (основной вход — cookie) | при развитии API добавить refresh-токен с ротацией и отзывом |

Отдельно, как замечание к инструментам, а не к продукту: в `ajax-evidence.json` осталось пустое
поле `noReload: {}` — оно не используется, отсутствие перезагрузки доказывается полем
`markerKept` (JS-маркер переживает только неперезагруженный документ). Поле можно удалить из
`defense/tools/02-ajax.js`.

---

## 8. Регрессия: автотесты

| Набор | Что покрывает | Результат |
|---|---|---|
| Unit (`Category!=Integration`) | бизнес-правила, расчёты, валидация DTO, форматирование | 52 / 52 passed |
| Integration (`Category=Integration`, PostgreSQL) | бронирование, вместимость, возвраты, отмены, FormDesigner, права | 80 / 80 passed |

Интеграционные тесты выполнялись на отдельной базе `muzloto_test` (`127.0.0.1:55433`), не на
`muzloto_demo` и не на `muzloto_dev`. Первый прогон на пустой базе дал 75/80 — причина описана
в D1; после применения миграций набор зелёный.

---

## 9. Ограничения методики и честные оговорки

1. **Панели Network нарисованы, но данные в них настоящие.** `07-csrf-network.png` и
   `08-csrf-rejected.png`, а также блоки HTTP-запросов в `11-api-401.png` / `12-api-200.png`
   собраны из реально перехваченных запросов и ответов (Playwright `request`/`response`), но
   отрисованы поверх страницы, а не сняты с DevTools. Значения токенов сокращены до
   `CfDJ8E… (198 симв.)`. Первичные данные — в `tools/out/*-evidence.json`.
2. **Скриншот и видео SignalR — разные прогоны.** В `09-signalr.png` количество меняется 5 → 7,
   в `videos/signalr.mp4` — 4 → 6 → 8. Оба прогона настоящие, данные не подменялись; числа
   отличаются, потому что сценарии выполнялись отдельно.
3. **Составные изображения** (`09`, `11`, `12`, `13`, `14`, `16`) склеены из реальных кадров
   средствами ImageMagick в единый макет 1920×1080; исходные кадры сохранены как `x-*.png`.
4. **Демо-данные вымышлены.** «Инна Ким», «Мария Соколова», «Ольга Райт», `+7 900 …`,
   `@…_demo`, «Демо-бар «Пластинка»» придуманы для стенда. Совпадения с реальными людьми и
   организациями случайны.
5. **В материалах нет секретов.** Пароли демо-учёток приведены только в `README.md` для
   локального стенда; JWT в видео скрыт, в панелях сокращён; cookie не показывается; ключи
   (`WAZZUP_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_RELAY_SECRET`) в репозиторий и материалы
   не попадают.
6. **Внешние интеграции не проверялись вживую.** Отправка в Wazzup и Telegram требует реальных
   ключей и внешней сети; проверена постановка сообщений в `OutgoingMessages` в одной транзакции
   с бизнес-операцией (outbox), но не фактическая доставка. В отчёте это не отмечено как PASS
   ни в одной строке.
7. **Проверка прав доступа** выполнялась только на локальном стенде, как требует ТЗ 3.6.

---

## 10. Вывод

Все шесть обязательных технологических блоков и бизнес-логика проверены фактическим
выполнением сценариев: 83 из 83 требований — PASS, подтверждены скриншотами, видео и JSON с
ответами сервера. Подготовлены все материалы из ТЗ 5, включая видео ровно на 90 секунд.
Рабочее окружение и реальные данные клиентов не затронуты. Найденные недостатки (6 позиций P3)
не блокируют защиту, зафиксированы с рекомендациями.

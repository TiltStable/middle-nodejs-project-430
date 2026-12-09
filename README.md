# Бекенд для бронирования авиабилетов (Node.js)

[![hexlet-check](https://github.com/TiltStable/middle-nodejs-project-430/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/TiltStable/middle-nodejs-project-430/actions)
[![ci](https://github.com/TiltStable/middle-nodejs-project-430/actions/workflows/ci.yml/badge.svg)](https://github.com/TiltStable/middle-nodejs-project-430/actions/workflows/ci.yml)

Реализуйте бекенд сервиса бронирования авиабилетов: справочник городов, поиск рейсов,
оформление, просмотр и отмену брони. Код на TypeScript, данные храните в PostgreSQL,
фреймворк выбираете сами.
Фронтенд предоставляет Хекслет — готовое приложение, которое подключается к вашему API
и работает только тогда, когда API отвечает по описанному контракту.

> ✅ **Приложение развёрнуто: https://flight-booking-yk0v.onrender.com**
> (Render, Docker, Auto-Deploy на каждый пуш в main; на бесплатном плане
> сервис засыпает без трафика и просыпается около минуты — первый запрос
> просто дольше).

Учебный проект Хекслета: https://ru.hexlet.io/programs/middle-nodejs
Как это должно работать: https://files.hexlet.app/a/5bi6gu

## Стек

- TypeScript (без сборки: Node исполняет `.ts` напрямую, нужен Node >= 26)
- Fastify 5 + @fastify/static (раздача статики и SPA-fallback)
- PostgreSQL 18 + Drizzle ORM (схема в коде, миграции drizzle-kit)
- Фронтенд Хекслета: npm-пакет @hexlet/js-flight-booking-frontend (готовая сборка)
- Тесты: vitest; линт: oxlint + oxfmt; проверка типов: tsc

## Установка

```bash
git clone https://github.com/TiltStable/middle-nodejs-project-430.git
cd middle-nodejs-project-430
make install
make build
```

Нужен PostgreSQL 18 (данные живут в базе, в памяти процесса ничего нет).
Локально удобнее всего контейнер:

```bash
docker run -d --name flight-booking-pg \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=flight_booking \
  -e PGDATA=/var/lib/postgresql/data \
  -p 5432:5432 \
  -v flight_booking_pgdata:/var/lib/postgresql/data \
  postgres:18-alpine
```

Переменная `DATABASE_URL` берётся из `.env` (`cp -n .env.example .env` и при
необходимости поправьте пароль/имя базы); в проде она приходит из окружения
хостинга. Схему и справочные данные приложение приводит к нужному виду само:
`make start` применяет миграции и заполняет справочник, оба шага повторяемы.

## Использование

```bash
make start
```

Сервер слушает `PORT` (по умолчанию 8080) на `0.0.0.0`. Фронтенд открывается
на `/`, `/booking/<id рейса>` и `/lookup`; API — под `/api/...`:

```bash
curl http://localhost:8080/api/health
# {"status":"ok"}
curl http://localhost:8080/api/cities
# [{"code":"MOW","name":"Москва","country":"Россия"},{"code":"LED",...
curl "http://localhost:8080/api/flights?origin=MOW&destination=LED&date=2026-12-10"
# [{"id":"fl_...","flightNumber":"SU1000","airline":{...},"origin":{...},...
curl http://localhost:8080/api/flights/fl_0_20261210_0
# рейс целиком; неизвестный идентификатор — 404 {"code":"not_found",...}
curl -X POST http://localhost:8080/api/bookings \
  -H "Content-Type: application/json" \
  -d '{"flightId":"fl_0_20261210_0","contact":{"email":"ivan@example.com","phone":"+79991234567"},"passengers":[{"firstName":"Иван","lastName":"Петров","dateOfBirth":"1990-05-20","documentNumber":"1"}]}'
# 201 {"code":"L2XK9B","status":"confirmed","totalPrice":{"amount":3000,"currency":"RUB"},...
# пустой passengers / незаполненное поле / неизвестный flightId — 400
curl "http://localhost:8080/api/bookings/L2XK9B?lastName=%D0%9F%D0%B5%D1%82%D1%80%D0%BE%D0%B2"
# 200 — бронь целиком; регистр и внешние пробелы фамилии не важны;
# неверная фамилия или код — 404, тело одинаково для всех неудач
curl -X POST http://localhost:8080/api/bookings/L2XK9B/cancel \
  -H "Content-Type: application/json" \
  -d '{"lastName":"Петров"}'
# 200 {"code":"L2XK9B","status":"cancelled",...}; повторная отмена допустима
```

Проверки качества: `make lint` (oxlint, oxfmt, tsc) и `make test` (vitest;
для тестов городов нужен запущенный PostgreSQL и `DATABASE_URL`).

## Мониторинг ошибок

Необработанные исключения (ответы 500) отправляются в сборщик ошибок через
Sentry-совместимый SDK. Коллектор задаётся переменной `MONITORING_DSN`
(Sentry-протокол; подходит self-hosted Bugsink): без переменной приложение
работает как обычно, мониторинг выключен. В событие не попадают тело запроса
(номера документов пассажиров) и строки подключения — они вырезаются на
стороне SDK. Ответы 400 и 404 в сборщик не уходят: это нормальная работа API.

<!-- Запись asciinema добавляется по мере развития проекта — именно это смотрит работодатель -->

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.

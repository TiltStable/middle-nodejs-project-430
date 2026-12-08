# Бекенд для бронирования авиабилетов (Node.js)

[![hexlet-check](https://github.com/TiltStable/middle-nodejs-project-430/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/TiltStable/middle-nodejs-project-430/actions)
[![ci](https://github.com/TiltStable/middle-nodejs-project-430/actions/workflows/ci.yml/badge.svg)](https://github.com/TiltStable/middle-nodejs-project-430/actions/workflows/ci.yml)

Реализуйте бекенд сервиса бронирования авиабилетов: справочник городов, поиск рейсов,
оформление, просмотр и отмену брони. Код на TypeScript, данные храните в PostgreSQL,
фреймворк выбираете сами.
Фронтенд предоставляет Хекслет — готовое приложение, которое подключается к вашему API
и работает только тогда, когда API отвечает по описанному контракту.

Учебный проект Хекслета: https://ru.hexlet.io/programs/middle-nodejs
Как это должно работать: https://files.hexlet.app/a/5bi6gu

## Стек

- TypeScript (без сборки: Node исполняет `.ts` напрямую, нужен Node >= 26)
- Fastify 5 + @fastify/static (раздача статики и SPA-fallback)
- Фронтенд Хекслета: npm-пакет @hexlet/js-flight-booking-frontend (готовая сборка)
- Тесты: vitest; линт: oxlint + oxfmt; проверка типов: tsc

## Установка

```bash
git clone https://github.com/TiltStable/middle-nodejs-project-430.git
cd middle-nodejs-project-430
make install
make build
```

`make install` ставит зависимости через `npm ci`, `make build` раскладывает статику
фронтенда из пакета в `public/`. Переменная окружения `DATABASE_URL` понадобится
на шаге подключения базы данных.

## Использование

```bash
make start
```

Сервер слушает `PORT` (по умолчанию 8080) на `0.0.0.0`. Фронтенд открывается
на `/`, `/booking/<id рейса>` и `/lookup`; API — под `/api/...`:

```bash
curl http://localhost:8080/api/health
# {"status":"ok"}
```

Проверки качества: `make lint` (oxlint, oxfmt, tsc) и `make test` (vitest).

<!-- Запись asciinema добавляется по мере развития проекта — именно это смотрит работодатель -->

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.

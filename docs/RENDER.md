# Docker + Render + UptimeRobot

## Состав

- Один Docker web service: Express API и собранный React на одном origin.
- PostgreSQL — отдельная база (не внутри контейнера приложения).
- `Dockerfile`: multi-stage Node 24, non-root пользователь, healthcheck, динамический `PORT`, раздача SPA.
- `deploy/start.sh`: миграции, идемпотентный seed категорий/тегов/роли user, затем `exec` сервера для корректного SIGTERM.
- `render.yaml`: бесплатный preview web service. Он не создаёт платных ресурсов и не создаёт PostgreSQL автоматически.

## Размещение из приватного GitHub

1. Разрешить Render GitHub App доступ к новому репозиторию. Одного наличия доступа у MCP GitHub недостаточно для клонирования Render.
2. В Render выбрать нужный workspace и New → Blueprint, затем репозиторий и ветку `main`. Render читает `render.yaml` из корня.
3. Передать `DATABASE_URL` через защищённое поле Render. Не добавлять URL, пароль или `.env` в GitHub. Использовать отдельную базу приложения, не тестовую и не чужую существующую схему.
   Для Neon дополнительно задать `DIRECT_DATABASE_URL` (Connection pooling выключен). Startup использует его только для миграций, а приложение — pooled `DATABASE_URL`. Это предотвращает зависание session advisory locks Prisma в transaction pool.
4. `JWT_SECRET` генерируется Render. Для ручного создания Docker-сервиса добавить самостоятельно случайное значение 32+ символов.
5. Ничего не задавать в Docker Command: стартует CMD из Dockerfile. Build context `.`; Dockerfile `./Dockerfile`; health path `/api/health`.
6. `FRONTEND_ORIGIN` берётся из `RENDER_EXTERNAL_URL`. Для своего домена задать точный HTTPS-origin вручную. `TRUST_PROXY_HOPS=1` соответствует единственному доверенному reverse proxy; при иной топологии проверить значение.
7. После deploy проверить `GET https://<адрес-из-Render>/api/health`: HTTP 200, `{"status":"ok"}`. Это liveness процесса без обращения к PostgreSQL: частые проверки Render/UptimeRobot не держат serverless-базу постоянно активной. Для разовой проверки БД использовать `/api/ready`: выполняет `SELECT 1`, возвращает 200 или 503. Оба endpoint публичные и не кэшируются.
8. Зарегистрировать обычный аккаунт. Seed не содержит демонстрационных логинов или паролей.

## Ограничения бесплатного варианта — важно

Render Free усыпляет web service после 15 минут без входящего трафика. Файлы на локальном диске теряются при redeploy, restart и spin-down; Free не поддерживает persistent disk. Free PostgreSQL истекает через 30 дней, и в workspace может быть только одна такая база. Render может перезапустить бесплатный сервис независимо от мониторинга.

Новые вложения и аватары сохраняются в PostgreSQL, в отдельной таблице `upload_content`, и не зависят от временного диска Render. Миграция применяется автоматически перед стартом. Лимит суммарного содержимого по умолчанию — 200 MiB (`MAX_UPLOAD_STORAGE_MB`); следить за квотой Neon и делать полные резервные копии БД. Для больших объёмов требуется object storage; S3 пока не реализовано. Подробности: `deploy/UPLOADS.md`.

Старые файлы на временном диске не восстанавливаются из одних записей БД. Сохранившиеся байты переносятся при скачивании; для утраченных нужен backup либо повторная загрузка автором. `UPLOAD_DIR` теперь нужен только для чтения таких legacy-файлов.

Диск и платные сервисы не включены в Blueprint намеренно. Render Free PostgreSQL — тестовый вариант со сроком жизни. В опубликованном проекте используется отдельная Neon Free PostgreSQL во Frankfurt, а не Render Free PostgreSQL. Neon Free также имеет квоты на compute и хранилище; проверять их в консоли. Платный тариф не включён.

Официальные ограничения: https://render.com/docs/free
Blueprint: https://render.com/docs/blueprint-spec

## UptimeRobot: каждые 10 минут

Создать монитор **только после получения реального адреса опубликованного сервиса**:

- Name: `Minecraft forum — health`
- Type: HTTP
- URL: `https://<реальный-адрес-Render>/api/health`
- Method: GET
- Interval: **600 seconds** (10 минут)
- Timeout: 60 seconds (первый холодный запуск Render может занять около минуты)
- Success: 200
- SSL errors: проверять

Монитор не требует cookie/JWT, не обращается к пользовательским данным и ничего не публикует. Настройка не запускает новый deploy и не восстанавливает упавшую базу. Периодические запросы не гарантируют отсутствие downtime, исчерпания квоты, maintenance, рестартов или истечения бесплатной БД. Для уведомлений нужно отдельно выбрать контакт, доступный в аккаунте UptimeRobot.

## Проверка поставки

Docker-движок в среде подготовки отсутствует: контейнерный build не запускался. Проверяются shell-синтаксис startup-скрипта, структура YAML, production-сборка TypeScript/React, Prisma и интеграционные тесты с PostgreSQL. Фактический deploy и мониторинг подтверждаются только после успешного создания ресурсов в аккаунтах.

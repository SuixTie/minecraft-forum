# API полного объёма

Все пути ниже начинаются с `/api`. Все изменяющие запросы требуют `Origin`, равный `FRONTEND_ORIGIN`; JSON передаётся с `Content-Type: application/json`. Сессия — HttpOnly cookie `session`. Роль и статус аккаунта проверяются в БД, а не принимаются из клиента. Примеры полей не являются реальными пользовательскими данными.

## Публичное чтение

- `GET /health`, `/ready` — liveness без БД и readiness с проверкой БД соответственно.
- `GET /catalog` — категории по `sort_order`, затем ID; теги.
- `GET /public-settings` — разрешение регистрации и политика вложений.
- `GET /topics` — `q`, `category`, `tag`, `version`, `edition`, `author`, `sort=activity|new|popular`, `page`. Только открытый для публики контент.
- `GET /search` — `q`, `type=topics|messages|users`, фильтры контента, `page`.
- `GET /topics/:id`, `/topics/:id/locate/:message` — обсуждение и страница корневой ветки сообщения.
- `GET /users/:id` — публичный профиль активного пользователя.
- `GET /files/:uuid` — опубликованные вложения и аватары. Черновик доступен только владельцу; файлы поддержки — владельцу обращения и сотрудникам; скрытые материалы — сотрудникам. Для прочих запросов приватный файл возвращает 404.

Невалидная/истёкшая cookie не лишает гостевого доступа к публичному обсуждению и файлам. На защищённых маршрутах она по-прежнему приводит к 401.

## Пользователь

- `POST /auth/register` — `username`, `email`, `password` → 202 с `challenge_id`, `expires_at`, `resend_after`. Аккаунт и сессия ещё не созданы.
- `POST /auth/register/verify` — `challenge_id`, шестизначный `code` (строка) → 201 пользователь + cookie; одноразово, срок 10 минут, до 5 попыток.
- `POST /auth/register/resend` — `challenge_id` → 202 с новым ID, старый код отменяется. Не чаще 60 секунд, до 5 писем/час на адрес.
- Регистрация может быть отключена администратором, включая verify/resend. Для новых аккаунтов нужна работающая отправка Brevo; без настроек 503. Подробности и миграция контракта: `EMAIL.md`.
- `POST /auth/login` — `login`, `password`; `POST /auth/logout` отзывает сессию.
- `GET/PATCH /me` — личный профиль, ник, биография, `avatar_upload_id`.
- `POST /uploads` — multipart `file`. Формат, сигнатура, размер, квоты и допустимые типы проверяются сервером.
- `POST /topics` — `title`, `body`, `category_id`, `tag_ids`, `edition`, `game_version`, `upload_ids`.
- `PATCH /topics/:id` — `title`; `DELETE /topics/:id` — логическое удаление своей темы.
- `POST /topics/:id/messages` — `body`, `parent_message_id`, `upload_ids`.
- `PATCH/DELETE /messages/:id` — собственные сообщения по правилам форума; `DELETE /attachments/:id` — своё вложение.
- `POST /messages/:id/reactions` — `emoji`; повтор снимает реакцию.
- `PUT /topics/:id/bookmark`, `/subscription` — `{ "active": true|false }`.
- `GET /topics?bookmarks=true` — только личные закладки, вход обязателен.
- `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`.
- `POST /complaints` — `target_type=topic|message|user`, `target_id`, `reason`, `explanation`.

## Модератор и администратор

- `GET /mod/complaints?status=pending|reviewed|resolved|rejected&page=1`.
- `PATCH /mod/complaints/:id` — `status=reviewed|resolved|rejected`; reviewer и событие записываются атомарно.
- `GET /mod/content?type=topics|messages&status=hidden|deleted&page=1` — очередь даже для материалов без жалоб.
- `GET /topics/:id` с действительной сессией сотрудника — приватный контекст скрытой/удалённой темы и исходные тексты сообщений.
- `PATCH /mod/topics/:id/status` — `status=open|closed|hidden|deleted`, необязательный `reason`; legacy `pinned` обрабатывается как закрепление.
- `PATCH /mod/topics/:id/pin` — `{ "pinned": true|false }`, независимо от статуса.
- `PATCH /mod/topics/:id/category` — `category_id`.
- `PATCH /mod/messages/:id/status` — `status=visible|hidden|deleted`, `reason`.
- `GET /mod/users?q=...&status=active|banned|deleted&page=1`.
- `POST /mod/users/:id/ban` — `reason`, `duration_days` (1–3650 или `null` для бессрочного бана).
- `POST /mod/users/:id/unban` — снятие блокировки.
- `GET /mod/events?page=1` — журнал сотрудников и автомодерации.

## Только администратор

- `GET /admin/stats` — активные пользователи, неудалённые темы, видимые сообщения, ожидающие жалобы, заблокированные пользователи.
- `GET /admin/online` — текущий месяц UTC до сегодняшнего дня, `{ day, count }`. `count` — уникальные авторизованные пользователи за день; `null` — нет полного исторического покрытия до включения ежедневного учёта, а не нулевая активность. Это не simultaneous/concurrent online.
- `GET /admin/users?q=...&page=1`; `PATCH /admin/users/:id/role` — `role=user|moderator|admin`; `PATCH /admin/users/:id/status` — `active|deleted`.
- `POST/PATCH/DELETE /admin/categories[/:id]` — имя, описание, порядок. Непустую категорию удалить нельзя.
- `POST/PATCH/DELETE /admin/tags[/:id]` — имя и HEX-цвет.
- `GET/POST /admin/banned-words`, `DELETE /admin/banned-words/:id`.
- `GET/PATCH /admin/settings` — `registration_enabled`, `allowed_file_types`, `max_file_size_mb` (1–50), `max_attachments_per_message` (1–5). Типы ограничены серверным безопасным набором.

Последнего активного администратора нельзя разжаловать или удалить; административные переходы сериализованы. Удаление аккаунта и бан отзывают действующие сессии. Первичная выдача роли выполняется только серверной командой из README.

## Поддержка

- `POST /support` — после входа: `kind=technical|account|other`, `contact_email`, `subject` (3–200), `body` (10–5000), `consent=true`, `upload_ids` (до лимита форума). Создаёт приватное обращение, атомарно закрепляет собственные неиспользованные файлы. До 20 обращений в час с IP.
- `GET /support?page=1` — только свои обращения и ответы; по 20 записей.
- `GET /mod/support?status=open|in_progress|closed&page=1` — очередь сотрудников.
- `PATCH /mod/support/:id` — `status`, непустой `answer` (до 5000). Ответ и событие журнала сохраняются атомарно.

Email хранится для связи, но автоматические письма не отправляются. Ответ читается в личной истории `/support`. HTML не выполняется. Очистка файлов сохраняет вложения существующих обращений.

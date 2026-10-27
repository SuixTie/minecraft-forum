import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { SupportDesk } from "./support";
import { api, json } from "./api";
import type { Category, ForumSettings, List, Tag, User } from "./types";

type StaffUser = User & {
  email?: string;
  account_status: "active" | "banned" | "deleted";
  ban_banned_user_id_links?: {
    reason: string;
    ends_at: string | null;
    started_at: string;
  }[];
};
type Complaint = {
  complaint_id: number;
  reason: string;
  explanation: string | null;
  status: "pending" | "reviewed" | "resolved" | "rejected";
  created_at: string;
  reporter_ref: Pick<User, "user_id" | "username">;
  target_topic_ref: { topic_id: number; title: string; status: string } | null;
  target_message_ref: {
    message_id: number;
    body: string;
    topic_id: number;
    status: string;
  } | null;
  target_user_ref: Pick<User, "user_id" | "username"> | null;
};
type ReviewContent = {
  topic_id: number;
  message_id?: number;
  title?: string;
  body?: string;
  status: string;
  created_at: string;
  author_ref: Pick<User, "user_id" | "username">;
};
type ModEvent = {
  event_id: number;
  action: string;
  reason: string | null;
  created_at: string;
  executor_user_ref: { user_id: number; username: string } | null;
  executor_admin_ref?: { admin_id: number; login: string } | null;
  target_user_ref: { user_id: number; username: string } | null;
  topic_ref: { topic_id: number; title: string } | null;
};
type Stats = {
  users: number;
  topics: number;
  messages: number;
  complaints: number;
  bannedUsers: number;
};
type Activity = { day: string; count: number | null };
const fmt = (value?: string | null) =>
  value ? new Date(value).toLocaleString("ru-RU") : "—";
const roleLabels: Record<string, string> = {
  user: "Пользователь",
  moderator: "Модератор",
  admin: "Администратор",
};
const fileTypeLabels: Record<string, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/gif": "GIF",
  "image/webp": "WebP",
  "application/pdf": "PDF",
  "application/zip": "ZIP",
  "text/plain": "TXT (UTF-8)",
};

function ErrorLine({ value }: { value: string }) {
  return value ? (
    <div className="error" role="alert">
      {value}
    </div>
  ) : null;
}
function StaffTabs({
  value,
  onChange,
  items,
}: {
  value: string;
  onChange: (v: string) => void;
  items: [string, string][];
}) {
  return (
    <div className="staff-tabs" role="tablist">
      {items.map(([key, label]) => (
        <button
          key={key}
          role="tab"
          aria-selected={value === key}
          className={value === key ? "selected" : ""}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function ModerationPanel() {
  const [tab, setTab] = useState("complaints");
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [complaints, setComplaints] = useState<List<Complaint> | null>(null);
  const [users, setUsers] = useState<List<StaffUser> | null>(null);
  const [events, setEvents] = useState<List<ModEvent> | null>(null);
  const [content, setContent] = useState<List<ReviewContent> | null>(null);
  const [contentType, setContentType] = useState("topics");
  const [contentStatus, setContentStatus] = useState("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [banTarget, setBanTarget] = useState<StaffUser | null>(null);
  const [banReason, setBanReason] = useState("");
  const [duration, setDuration] = useState("7");

  useEffect(() => {
    let alive = true;
    setError("");
    const params = new URLSearchParams({ page: String(page), status });
    const usersParams = new URLSearchParams({
      page: String(page),
      q: appliedQuery,
    });
    const load =
      tab === "complaints"
        ? api<List<Complaint>>("/mod/complaints?" + params).then((v) => {
            if (alive) setComplaints(v);
          })
        : tab === "users"
          ? api<List<StaffUser>>("/mod/users?" + usersParams).then((v) => {
              if (alive) setUsers(v);
            })
          : tab === "content"
            ? api<List<ReviewContent>>(
                `/mod/content?page=${page}&type=${contentType}&status=${contentStatus}`,
              ).then((v) => {
                if (alive) setContent(v);
              })
            : api<List<ModEvent>>(`/mod/events?page=${page}`).then((v) => {
                if (alive) setEvents(v);
              });
    load.catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [tab, page, status, appliedQuery, revision, contentType, contentStatus]);

  async function act(fn: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await fn();
      setRevision((v) => v + 1);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function review(c: Complaint, next: Complaint["status"]) {
    await act(() =>
      api(`/mod/complaints/${c.complaint_id}`, json("PATCH", { status: next })),
    );
  }
  async function targetAction(
    c: Complaint,
    action: "hide" | "restore" | "delete",
  ) {
    const content = c.target_topic_ref
      ? "topic"
      : c.target_message_ref
        ? "message"
        : null;
    if (!content) return;
    if (
      action === "delete" &&
      !confirm("Удалить материал из публичного доступа?")
    )
      return;
    const status =
      action === "hide"
        ? "hidden"
        : action === "restore"
          ? content === "topic"
            ? "open"
            : "visible"
          : "deleted";
    const url =
      content === "topic"
        ? `/mod/topics/${c.target_topic_ref!.topic_id}/status`
        : `/mod/messages/${c.target_message_ref!.message_id}/status`;
    await act(() =>
      api(url, json("PATCH", { status, reason: `Жалоба #${c.complaint_id}` })),
    );
  }
  async function submitBan(e: React.FormEvent) {
    e.preventDefault();
    if (!banTarget) return;
    const duration_days = duration === "permanent" ? null : Number(duration);
    const saved = await act(() =>
      api(
        `/mod/users/${banTarget.user_id}/ban`,
        json("POST", { reason: banReason, duration_days }),
      ),
    );
    if (saved) {
      setBanTarget(null);
      setBanReason("");
    }
  }
  async function toggleBan(user: StaffUser) {
    if (user.account_status === "banned") {
      await act(() => api(`/mod/users/${user.user_id}/unban`, json("POST")));
      return;
    }
    setBanTarget(user);
    setBanReason("");
    setDuration("7");
  }
  const pageCount = (total?: number, pageSize?: number) =>
    Math.max(1, Math.ceil((total || 0) / (pageSize || 20)));

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ПАНЕЛЬ СОТРУДНИКА</p>
          <h1>Модерация</h1>
          <p className="muted">
            Проверка обращений, управление материалами и блокировками.
          </p>
        </div>
        <button className="secondary" onClick={() => setRevision((v) => v + 1)}>
          Обновить
        </button>
      </div>
      <StaffTabs
        value={tab}
        onChange={(v) => {
          setTab(v);
          setPage(1);
        }}
        items={[
          ["complaints", "Жалобы"],
          ["content", "Скрытые материалы"],
          ["support", "Поддержка"],
          ["users", "Пользователи"],
          ["events", "Журнал"],
        ]}
      />
      <ErrorLine value={error} />
      {tab === "complaints" && (
        <section className="staff-section">
          <div className="staff-toolbar">
            <label>
              Статус жалоб
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="pending">Ожидают</option>
                <option value="reviewed">Рассмотрены</option>
                <option value="resolved">Решены</option>
                <option value="rejected">Отклонены</option>
              </select>
            </label>
          </div>
          {complaints?.items.length ? (
            complaints.items.map((c) => (
              <article className="panel padded staff-card" key={c.complaint_id}>
                <div className="staff-card-heading">
                  <div>
                    <h2>
                      Жалоба #{c.complaint_id}: {c.reason}
                    </h2>
                    <p className="muted">
                      От{" "}
                      <Link to={`/users/${c.reporter_ref.user_id}`}>
                        {c.reporter_ref.username}
                      </Link>{" "}
                      · {fmt(c.created_at)} · {c.status}
                    </p>
                  </div>
                  <span className="status-pill">{c.status}</span>
                </div>
                {c.explanation && <p>{c.explanation}</p>}
                <div className="staff-target">
                  {c.target_topic_ref && (
                    <>
                      <b>Тема:</b>{" "}
                      <Link to={`/topics/${c.target_topic_ref.topic_id}`}>
                        {c.target_topic_ref.title}
                      </Link>{" "}
                      <span className="muted">
                        ({c.target_topic_ref.status})
                      </span>
                    </>
                  )}
                  {c.target_message_ref && (
                    <>
                      <b>Сообщение #{c.target_message_ref.message_id}:</b>{" "}
                      <Link
                        to={`/topics/${c.target_message_ref.topic_id}?message=${c.target_message_ref.message_id}`}
                      >
                        {c.target_message_ref.body.slice(0, 220) ||
                          "Удалённое сообщение"}
                      </Link>
                    </>
                  )}
                  {c.target_user_ref && (
                    <>
                      <b>Пользователь:</b>{" "}
                      <Link to={`/users/${c.target_user_ref.user_id}`}>
                        {c.target_user_ref.username}
                      </Link>
                    </>
                  )}
                  {!c.target_topic_ref &&
                    !c.target_message_ref &&
                    !c.target_user_ref && (
                      <span className="muted">
                        Целевой материал уже удалён.
                      </span>
                    )}
                </div>
                <div className="button-row staff-actions">
                  {c.target_topic_ref && (
                    <>
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          targetAction(
                            c,
                            c.target_topic_ref!.status === "hidden"
                              ? "restore"
                              : "hide",
                          )
                        }
                      >
                        {c.target_topic_ref.status === "hidden"
                          ? "Восстановить тему"
                          : "Скрыть тему"}
                      </button>
                      <button
                        className="danger-text"
                        disabled={busy}
                        onClick={() => targetAction(c, "delete")}
                      >
                        Удалить тему
                      </button>
                    </>
                  )}
                  {c.target_message_ref && (
                    <>
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          targetAction(
                            c,
                            c.target_message_ref!.status === "hidden"
                              ? "restore"
                              : "hide",
                          )
                        }
                      >
                        {c.target_message_ref.status === "hidden"
                          ? "Восстановить сообщение"
                          : "Скрыть сообщение"}
                      </button>
                      <button
                        className="danger-text"
                        disabled={busy}
                        onClick={() => targetAction(c, "delete")}
                      >
                        Удалить сообщение
                      </button>
                    </>
                  )}
                  {c.target_user_ref && (
                    <Link
                      className="secondary"
                      to={`/users/${c.target_user_ref.user_id}`}
                    >
                      Профиль
                    </Link>
                  )}
                  {c.status === "pending" && (
                    <>
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => review(c, "reviewed")}
                      >
                        Взять на рассмотрение
                      </button>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => review(c, "resolved")}
                      >
                        Решено
                      </button>
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => review(c, "rejected")}
                      >
                        Отклонить
                      </button>
                    </>
                  )}
                  {c.status === "reviewed" && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => review(c, "resolved")}
                    >
                      Завершить рассмотрение
                    </button>
                  )}
                </div>
              </article>
            ))
          ) : (
            <div className="panel padded muted">
              {complaints ? "Жалоб с таким статусом нет." : "Загружаем жалобы…"}
            </div>
          )}
          {complaints && (
            <div className="staff-pagination">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Назад
              </button>
              <span>
                Страница {page} из{" "}
                {pageCount(complaints.total, complaints.pageSize)}
              </span>
              <button
                className="secondary"
                disabled={
                  page >= pageCount(complaints.total, complaints.pageSize)
                }
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "users" && (
        <section className="staff-section">
          <form
            className="staff-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query.trim());
              setPage(1);
            }}
          >
            <label>
              Поиск по нику
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={100}
                placeholder="Имя пользователя"
              />
            </label>
            <button className="primary">Найти</button>
          </form>
          {banTarget && (
            <form className="panel padded staff-card" onSubmit={submitBan}>
              <h2>Блокировка: {banTarget.username}</h2>
              <label>
                Причина
                <input
                  required
                  minLength={3}
                  maxLength={500}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                />
              </label>
              <label>
                Срок
                <select
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                >
                  <option value="7">7 дней</option>
                  <option value="30">30 дней</option>
                  <option value="90">90 дней</option>
                  <option value="365">1 год</option>
                  <option value="permanent">Бессрочно</option>
                </select>
              </label>
              <div className="button-row">
                <button className="danger-text" disabled={busy}>
                  Подтвердить блокировку
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setBanTarget(null)}
                >
                  Отмена
                </button>
              </div>
            </form>
          )}
          {users?.items.length ? (
            users.items.map((u) => (
              <article className="panel padded staff-user" key={u.user_id}>
                <div>
                  <Link to={`/users/${u.user_id}`}>
                    <b>{u.username}</b>
                  </Link>
                  <p className="muted">
                    {roleLabels[u.role_ref?.name || "user"]} ·{" "}
                    {u.account_status === "banned"
                      ? "Заблокирован"
                      : u.account_status === "deleted"
                        ? "Удалён"
                        : "Активен"}
                  </p>
                  {u.ban_banned_user_id_links?.[0] && (
                    <small>
                      Причина: {u.ban_banned_user_id_links[0].reason} ·{" "}
                      {u.ban_banned_user_id_links[0].ends_at
                        ? `до ${fmt(u.ban_banned_user_id_links[0].ends_at)}`
                        : "бессрочно"}
                    </small>
                  )}
                </div>
                <button
                  className={
                    u.account_status === "banned" ? "primary" : "secondary"
                  }
                  disabled={
                    busy ||
                    u.role_ref?.name === "admin" ||
                    u.account_status === "deleted"
                  }
                  onClick={() => toggleBan(u)}
                >
                  {u.account_status === "banned"
                    ? "Разблокировать"
                    : "Заблокировать"}
                </button>
              </article>
            ))
          ) : (
            <div className="panel padded muted">
              {users ? "Пользователи не найдены." : "Загружаем пользователей…"}
            </div>
          )}
          {users && (
            <div className="staff-pagination">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Назад
              </button>
              <span>
                Страница {page} из {pageCount(users.total, users.pageSize)}
              </span>
              <button
                className="secondary"
                disabled={page >= pageCount(users.total, users.pageSize)}
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "support" && <SupportDesk staff />}
      {tab === "content" && (
        <section className="staff-section">
          <div className="staff-toolbar">
            <label>
              Материал
              <select
                value={contentType}
                onChange={(e) => {
                  setContentType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="topics">Темы</option>
                <option value="messages">Сообщения</option>
              </select>
            </label>
            <label>
              Статус
              <select
                value={contentStatus}
                onChange={(e) => {
                  setContentStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="hidden">Скрытые</option>
                <option value="deleted">Удалённые</option>
              </select>
            </label>
          </div>
          {content?.items.map((item) => (
            <article
              className="panel padded staff-card"
              key={item.message_id ?? item.topic_id}
            >
              <h2>{item.title ?? `Сообщение #${item.message_id}`}</h2>
              <p className="muted">
                {item.author_ref.username} · {fmt(item.created_at)}
              </p>
              {item.body && (
                <blockquote className="moderation-preview">
                  {item.body}
                </blockquote>
              )}
              <div className="button-row">
                <Link
                  to={`/topics/${item.topic_id}${item.message_id ? `?message=${item.message_id}` : ""}`}
                >
                  Открыть контекст
                </Link>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Восстановить материал в публичном доступе?"))
                      void act(() =>
                        api(
                          `/mod/${item.message_id ? "messages" : "topics"}/${item.message_id ?? item.topic_id}/status`,
                          json("PATCH", {
                            status: item.message_id ? "visible" : "open",
                            reason: "Проверено модератором",
                          }),
                        ),
                      );
                  }}
                >
                  Восстановить
                </button>
              </div>
            </article>
          ))}
          {!content?.items.length && (
            <div className="panel padded muted">
              {content
                ? "Материалов с таким статусом нет."
                : "Загружаем материалы…"}
            </div>
          )}
          {content && (
            <div className="staff-pagination">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Назад
              </button>
              <span>
                Страница {page} из {pageCount(content.total, content.pageSize)}
              </span>
              <button
                className="secondary"
                disabled={page >= pageCount(content.total, content.pageSize)}
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "events" && (
        <section className="staff-section">
          {events?.items.length ? (
            events.items.map((e) => (
              <article className="panel padded staff-event" key={e.event_id}>
                <div>
                  <b>{e.action}</b>
                  <p>{e.reason || "Действие без примечания"}</p>
                  <small className="muted">
                    {e.executor_admin_ref?.login || e.executor_user_ref?.username || "Система"} ·{" "}
                    {fmt(e.created_at)}
                    {e.target_user_ref && (
                      <>
                        {" "}
                        · пользователь{" "}
                        <Link to={`/users/${e.target_user_ref.user_id}`}>
                          {e.target_user_ref.username}
                        </Link>
                      </>
                    )}
                    {e.topic_ref && (
                      <>
                        {" "}
                        ·{" "}
                        <Link to={`/topics/${e.topic_ref.topic_id}`}>
                          {e.topic_ref.title}
                        </Link>
                      </>
                    )}
                  </small>
                </div>
              </article>
            ))
          ) : (
            <div className="panel padded muted">
              {events ? "Журнал пока пуст." : "Загружаем журнал…"}
            </div>
          )}
          {events && (
            <div className="staff-pagination">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Назад
              </button>
              <span>
                Страница {page} из {pageCount(events.total, events.pageSize)}
              </span>
              <button
                className="secondary"
                disabled={page >= pageCount(events.total, events.pageSize)}
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}

export function AdminPanel() {
  const [tab, setTab] = useState("stats");
  const [revision, setRevision] = useState(0);
  const [stats, setStats] = useState<Stats | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [catalog, setCatalog] = useState<{
    categories: Category[];
    tags: Tag[];
  } | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<ForumSettings | null>(
    null,
  );
  const [users, setUsers] = useState<List<StaffUser> | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [words, setWords] = useState<
    { word_id: number; word: string }[] | null
  >(null);
  const [newWord, setNewWord] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");
  const [tagName, setTagName] = useState("");
  const [tagColor, setTagColor] = useState("#547cb0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [roleDrafts, setRoleDrafts] = useState<Record<number, string>>({});

  useEffect(() => {
    let alive = true;
    setError("");
    Promise.all([
      api<Stats>("/admin/stats"),
      api<Activity[]>("/admin/online"),
      api<{ categories: Category[]; tags: Tag[] }>("/catalog"),
      api<{ word_id: number; word: string }[]>("/admin/banned-words"),
      api<List<StaffUser>>(
        `/admin/users?page=${page}&q=${encodeURIComponent(appliedQuery)}`,
      ),
      api<ForumSettings>("/admin/settings"),
    ])
      .then(([s, a, c, w, u, fs]) => {
        if (!alive) return;
        setStats(s);
        setActivity(a);
        setCatalog(c);
        setWords(w);
        setUsers(u);
        setSettingsDraft(fs);
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [revision, page, appliedQuery]);
  async function act(fn: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await fn();
      setRevision((v) => v + 1);
      window.dispatchEvent(new Event("forum-catalog-updated"));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    const saved = await act(() =>
      api(
        "/admin/categories",
        json("POST", { name: categoryName, description: categoryDescription }),
      ),
    );
    if (saved) {
      setCategoryName("");
      setCategoryDescription("");
    }
  }
  async function createTag(e: React.FormEvent) {
    e.preventDefault();
    const saved = await act(() =>
      api("/admin/tags", json("POST", { name: tagName, color: tagColor })),
    );
    if (saved) setTagName("");
  }
  async function addWord(e: React.FormEvent) {
    e.preventDefault();
    const saved = await act(() =>
      api("/admin/banned-words", json("POST", { word: newWord })),
    );
    if (saved) setNewWord("");
  }
  async function setRole(u: StaffUser) {
    const role = roleDrafts[u.user_id] || u.role_ref?.name || "user";
    await act(() =>
      api(`/admin/users/${u.user_id}/role`, json("PATCH", { role })),
    );
  }
  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settingsDraft) return;
    await act(async () => {
      const saved = await api<ForumSettings>(
        "/admin/settings",
        json("PATCH", settingsDraft),
      );
      setSettingsDraft(saved);
      window.dispatchEvent(new Event("forum-settings-updated"));
    });
  }
  async function setAccountStatus(u: StaffUser) {
    const status = u.account_status === "deleted" ? "active" : "deleted";
    const action = status === "deleted" ? "Удалить" : "Восстановить";
    if (!confirm(`${action} учётную запись пользователя «${u.username}»?`))
      return;
    await act(() =>
      api(`/admin/users/${u.user_id}/status`, json("PATCH", { status })),
    );
  }
  const barMax = Math.max(1, ...activity.map((x) => x.count ?? 0));

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ПАНЕЛЬ УПРАВЛЕНИЯ</p>
          <h1>Администрирование</h1>
          <p className="muted">Роли, категории, теги и правила модерации.</p>
        </div>
        <button className="secondary" onClick={() => setRevision((v) => v + 1)}>
          Обновить
        </button>
      </div>
      <StaffTabs
        value={tab}
        onChange={setTab}
        items={[
          ["stats", "Статистика"],
          ["catalog", "Категории и теги"],
          ["users", "Пользователи и роли"],
          ["words", "Запрещённые слова"],
          ["settings", "Настройки форума"],
        ]}
      />
      <ErrorLine value={error} />
      {tab === "stats" && (
        <section className="staff-section">
          <div className="staff-stats">
            {[
              ["Пользователи", stats?.users],
              ["Темы", stats?.topics],
              ["Сообщения", stats?.messages],
              ["Жалобы", stats?.complaints],
              ["Блокировки", stats?.bannedUsers],
            ].map(([label, value]) => (
              <article className="panel padded" key={String(label)}>
                <span className="muted">{label}</span>
                <strong>{value ?? "—"}</strong>
              </article>
            ))}
          </div>
          <section className="panel padded">
            <h2>Активные пользователи за текущий месяц</h2>
            <p className="muted">
              Уникальные авторизованные пользователи по дням (UTC). Дни до
              включения ежедневного учёта отмечены как недоступные в таблице.
            </p>
            <div
              className="activity-chart"
              role="img"
              aria-label="График активных пользователей за текущий месяц"
            >
              {activity.map((x) => (
                <div
                  className="activity-bar-wrap"
                  key={x.day}
                  title={`${x.day}: ${x.count ?? "нет полных данных"}`}
                >
                  <span
                    className="activity-bar"
                    style={{
                      height: `${((x.count ?? 0) / barMax) * 160}px`,
                    }}
                  />
                  <small>{Number(x.day.slice(-2))}</small>
                </div>
              ))}
            </div>
            <details>
              <summary>Данные графика по дням</summary>
              <table>
                <thead>
                  <tr>
                    <th>Дата (UTC)</th>
                    <th>Пользователи</th>
                  </tr>
                </thead>
                <tbody>
                  {activity.map((x) => (
                    <tr key={x.day}>
                      <td>{x.day}</td>
                      <td>{x.count ?? "Нет полных данных"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>
        </section>
      )}
      {tab === "catalog" && (
        <section className="staff-section">
          <div className="staff-grid">
            <form className="panel padded" onSubmit={createCategory}>
              <h2>Добавить категорию</h2>
              <label>
                Название
                <input
                  required
                  maxLength={100}
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                />
              </label>
              <label>
                Описание
                <textarea
                  maxLength={1000}
                  rows={3}
                  value={categoryDescription}
                  onChange={(e) => setCategoryDescription(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Создать категорию
              </button>
            </form>
            <form className="panel padded" onSubmit={createTag}>
              <h2>Добавить тег</h2>
              <label>
                Название
                <input
                  required
                  maxLength={50}
                  value={tagName}
                  onChange={(e) => setTagName(e.target.value)}
                />
              </label>
              <label>
                Цвет
                <input
                  type="color"
                  value={tagColor}
                  onChange={(e) => setTagColor(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Создать тег
              </button>
            </form>
          </div>
          <div className="staff-grid">
            <section className="panel padded">
              <h2>Категории</h2>
              {catalog?.categories.map((c) => (
                <div className="staff-user" key={c.category_id}>
                  <div>
                    <b>{c.name}</b>
                    <p className="muted">
                      {c.description || "Без описания"} ·{" "}
                      {c._count.topic_category_id_links} тем · порядок{" "}
                      {c.sort_order}
                    </p>
                  </div>
                  <div className="button-row">
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        const name = prompt("Название категории", c.name);
                        if (name === null) return;
                        const description = prompt(
                          "Описание",
                          c.description || "",
                        );
                        if (description === null) return;
                        const orderText = prompt(
                          "Порядок отображения (меньше = выше)",
                          String(c.sort_order),
                        );
                        if (orderText === null) return;
                        const sort_order = Number(orderText);
                        if (!Number.isInteger(sort_order) || sort_order < 0) {
                          setError(
                            "Порядок должен быть целым числом не меньше 0",
                          );
                          return;
                        }
                        void act(() =>
                          api(
                            `/admin/categories/${c.category_id}`,
                            json("PATCH", { name, description, sort_order }),
                          ),
                        );
                      }}
                    >
                      Изменить
                    </button>
                    <button
                      className="danger-text"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Удалить категорию «${c.name}»?`))
                          void act(() =>
                            api(
                              `/admin/categories/${c.category_id}`,
                              json("DELETE"),
                            ),
                          );
                      }}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              ))}
            </section>
            <section className="panel padded">
              <h2>Теги</h2>
              {catalog?.tags.map((t) => (
                <div className="staff-user" key={t.tag_id}>
                  <div>
                    <b>
                      <span
                        className="tag"
                        style={t.color ? ({ color: `var(--tag-text, ${t.color})`, "--tag-color": t.color } as React.CSSProperties) : undefined}
                      >
                        {t.name}
                      </span>
                    </b>
                  </div>
                  <div className="button-row">
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        const name = prompt("Название тега", t.name);
                        if (name === null) return;
                        const color = prompt(
                          "Цвет HEX, например #547cb0",
                          t.color || "#547cb0",
                        );
                        if (color === null) return;
                        void act(() =>
                          api(
                            `/admin/tags/${t.tag_id}`,
                            json("PATCH", { name, color }),
                          ),
                        );
                      }}
                    >
                      Изменить
                    </button>
                    <button
                      className="danger-text"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Удалить тег «${t.name}»?`))
                          void act(() =>
                            api(`/admin/tags/${t.tag_id}`, json("DELETE")),
                          );
                      }}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </div>
        </section>
      )}
      {tab === "users" && (
        <section className="staff-section">
          <form
            className="staff-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(userQuery.trim());
              setPage(1);
            }}
          >
            <label>
              Поиск по имени
              <input
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                maxLength={100}
              />
            </label>
            <button className="primary">Найти</button>
          </form>
          {users?.items.map((u) => (
            <article className="panel padded staff-user" key={u.user_id}>
              <div>
                <Link to={`/users/${u.user_id}`}>
                  <b>{u.username}</b>
                </Link>
                <p className="muted">
                  {u.email} · {u.account_status}
                </p>
              </div>
              <div className="staff-role-control">
                <label>
                  Роль
                  <select
                    value={roleDrafts[u.user_id] || u.role_ref?.name || "user"}
                    onChange={(e) =>
                      setRoleDrafts((prev) => ({
                        ...prev,
                        [u.user_id]: e.target.value,
                      }))
                    }
                  >
                    <option value="user">Пользователь</option>
                    <option value="moderator">Модератор</option>
                  </select>
                </label>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => setRole(u)}
                >
                  Сохранить роль
                </button>
                <button
                  className={
                    u.account_status === "deleted" ? "secondary" : "danger-text"
                  }
                  disabled={busy}
                  onClick={() => void setAccountStatus(u)}
                >
                  {u.account_status === "deleted"
                    ? "Восстановить аккаунт"
                    : "Удалить аккаунт"}
                </button>
              </div>
            </article>
          ))}
          {users && (
            <div className="staff-pagination">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Назад
              </button>
              <span>
                Страница {page} /{" "}
                {Math.max(1, Math.ceil(users.total / users.pageSize))}
              </span>
              <button
                className="secondary"
                disabled={
                  page >= Math.max(1, Math.ceil(users.total / users.pageSize))
                }
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "words" && (
        <section className="staff-section">
          <form className="panel padded staff-toolbar" onSubmit={addWord}>
            <label>
              Новое запрещённое слово или выражение
              <input
                required
                maxLength={100}
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              Добавить
            </button>
          </form>
          <section className="panel padded">
            <h2>Словарь запрещённых слов</h2>
            {words?.length ? (
              words.map((w) => (
                <div className="staff-user" key={w.word_id}>
                  <b>{w.word}</b>
                  <button
                    className="danger-text"
                    disabled={busy}
                    onClick={() => {
                      if (confirm(`Удалить «${w.word}» из словаря?`))
                        void act(() =>
                          api(
                            `/admin/banned-words/${w.word_id}`,
                            json("DELETE"),
                          ),
                        );
                    }}
                  >
                    Удалить
                  </button>
                </div>
              ))
            ) : (
              <p className="muted">
                {words ? "Словарь пуст." : "Загружаем словарь…"}
              </p>
            )}
          </section>
        </section>
      )}
      {tab === "settings" && (
        <section className="staff-section">
          {settingsDraft ? (
            <form
              className="panel padded staff-settings"
              onSubmit={saveSettings}
            >
              <div>
                <h2>Общие параметры форума</h2>
                <p className="muted">
                  Изменения применяются к регистрации и новым загрузкам сразу.
                </p>
              </div>
              <label className="setting-checkbox">
                <input
                  type="checkbox"
                  checked={settingsDraft.registration_enabled}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      registration_enabled: e.target.checked,
                    })
                  }
                />
                Разрешить регистрацию новых пользователей
              </label>
              <div className="staff-grid">
                <label>
                  Максимальный размер одного файла (МБ)
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={settingsDraft.max_file_size_mb}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        max_file_size_mb: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label>
                  Максимум вложений на сообщение
                  <input
                    type="number"
                    min={1}
                    max={5}
                    required
                    value={settingsDraft.max_attachments_per_message}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        max_attachments_per_message: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <fieldset className="file-type-options">
                <legend>Разрешённые типы вложений</legend>
                {Object.entries(fileTypeLabels).map(([type, label]) => {
                  const checked =
                    settingsDraft.allowed_file_types.includes(type);
                  return (
                    <label key={type} className="setting-checkbox">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={
                          checked &&
                          settingsDraft.allowed_file_types.length === 1
                        }
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            allowed_file_types: e.target.checked
                              ? [...settingsDraft.allowed_file_types, type]
                              : settingsDraft.allowed_file_types.filter(
                                  (value) => value !== type,
                                ),
                          })
                        }
                      />
                      {label}
                    </label>
                  );
                })}
              </fieldset>
              <div>
                <button className="primary" disabled={busy}>
                  Сохранить настройки
                </button>
              </div>
            </form>
          ) : (
            <div className="panel padded muted">
              Загружаем настройки форума…
            </div>
          )}
        </section>
      )}
    </>
  );
}

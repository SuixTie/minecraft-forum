import React, { useEffect, useState } from "react";
import { api, json } from "./api";
import type { List, Upload, ForumSettings } from "./types";

type Ticket = {
  ticket_id: number;
  kind: string;
  subject: string;
  body: string;
  contact_email: string;
  status: string;
  answer: string | null;
  created_at: string;
  requester: { username: string };
  attachments: { upload_ref: { upload_id: string; file_name: string } }[];
};
const statusLabel: Record<string, string> = {
  open: "Открыто",
  in_progress: "В работе",
  closed: "Закрыто",
};
const kinds: Record<string, string> = {
  technical: "Техническая проблема",
  account: "Вопрос об аккаунте",
  other: "Другое",
};
function StaffAnswer({
  ticket,
  onSaved,
}: {
  ticket: Ticket;
  onSaved: () => void;
}) {
  const [answer, setAnswer] = useState(ticket.answer || ""),
    [status, setStatus] = useState(ticket.status),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api(
            `/mod/support/${ticket.ticket_id}`,
            json("PATCH", { answer, status }),
          );
          onSaved();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <label>
        Ответ сотрудника
        <textarea
          required
          rows={3}
          maxLength={5000}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
      </label>
      <label>
        Статус обращения
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          {Object.entries(statusLabel).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <button className="primary" disabled={busy}>
        {busy ? "Сохраняем…" : "Сохранить ответ"}
      </button>
    </form>
  );
}
export function SupportDesk({ staff = false }: { staff?: boolean }) {
  const [data, setData] = useState<List<Ticket> | null>(null),
    [page, setPage] = useState(1),
    [filter, setFilter] = useState("open"),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(""),
    [kind, setKind] = useState("technical"),
    [email, setEmail] = useState(""),
    [subject, setSubject] = useState(""),
    [body, setBody] = useState(""),
    [consent, setConsent] = useState(false),
    [uploads, setUploads] = useState<Upload[]>([]),
    [settings, setSettings] = useState<ForumSettings | null>(null),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [notice, setNotice] = useState("");
  const refresh = () => setRevision((v) => v + 1);
  useEffect(() => {
    let alive = true;
    setError("");
    setData(null);
    api<List<Ticket>>(
      `${staff ? "/mod/support" : "/support"}?page=${page}&status=${filter}`,
    )
      .then((v) => alive && setData(v))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [staff, page, filter, revision]);
  useEffect(() => {
    if (!staff)
      api<ForumSettings>("/public-settings")
        .then(setSettings)
        .catch((e) => setError(e.message));
  }, [staff]);
  return (
    <section className="staff-section">
      {!staff && (
        <div className="page-heading">
          <div>
            <h1>Служба поддержки</h1>
            <p className="muted">
              Личные обращения сотрудникам форума. Ответ появится на этой
              странице; email-рассылка не выполняется.
            </p>
          </div>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!staff && (
        <form
          className="panel padded support-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || uploading) return;
            setBusy(true);
            setError("");
            setNotice("");
            try {
              const saved = await api<Ticket>(
                "/support",
                json("POST", {
                  kind,
                  contact_email: email,
                  subject,
                  body,
                  consent,
                  upload_ids: uploads.map((u) => u.upload_id),
                }),
              );
              setSubject("");
              setBody("");
              setUploads([]);
              setConsent(false);
              setPage(1);
              refresh();
              setNotice(`Обращение #${saved.ticket_id} сохранено.`);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>Новое обращение</h2>
          <label>
            Тип обращения
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(kinds).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Email для связи
            <input
              type="email"
              required
              maxLength={255}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Тема обращения
            <input
              required
              minLength={3}
              maxLength={200}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
          <label>
            Описание проблемы
            <textarea
              required
              minLength={10}
              maxLength={5000}
              rows={7}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <label>
            Прикрепить файл
            <input
              type="file"
              disabled={
                uploading ||
                busy ||
                uploads.length >= (settings?.max_attachments_per_message ?? 5)
              }
              accept={settings?.allowed_file_types.join(",")}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setUploading(true);
                setError("");
                try {
                  const fd = new FormData();
                  fd.append("file", file);
                  const up = await api<Upload>("/uploads", {
                    method: "POST",
                    body: fd,
                  });
                  setUploads((v) => [...v, up]);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
          <small className="muted">
            До {settings?.max_attachments_per_message ?? 5} файлов по{" "}
            {settings?.max_file_size_mb ?? 10} МБ. Не прикладывайте пароли и
            коды входа.
          </small>
          {uploads.map((u) => (
            <div className="upload-chip" key={u.upload_id}>
              {u.file_name}
              <button
                type="button"
                className="icon"
                aria-label={`Убрать ${u.file_name}`}
                onClick={() =>
                  setUploads((v) =>
                    v.filter((f) => f.upload_id !== u.upload_id),
                  )
                }
              >
                ×
              </button>
            </div>
          ))}
          <label className="setting-checkbox">
            <input
              type="checkbox"
              required
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            Разрешаю использовать указанные данные для обработки обращения
          </label>
          <button className="primary" disabled={busy || uploading}>
            {uploading
              ? "Загружаем файл…"
              : busy
                ? "Отправляем…"
                : "Отправить обращение"}
          </button>
        </form>
      )}
      <div className="staff-toolbar">
        <h2>{staff ? "Обращения в поддержку" : "Мои обращения"}</h2>
        {staff && (
          <label>
            Статус
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
              }}
            >
              {Object.entries(statusLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="secondary" onClick={refresh}>
          Обновить обращения
        </button>
      </div>
      {data?.items.map((t) => (
        <article className="panel padded staff-card" key={t.ticket_id}>
          <h2>
            #{t.ticket_id} · {t.subject}
          </h2>
          <p className="muted">
            {statusLabel[t.status]} · {kinds[t.kind]} ·{" "}
            {new Date(t.created_at).toLocaleString("ru-RU")}
          </p>
          {staff && (
            <p>
              {t.requester.username} · {t.contact_email}
            </p>
          )}
          <p className="support-body">{t.body}</p>
          {t.attachments.map(({ upload_ref: up }) => (
            <p key={up.upload_id}>
              <a href={`/api/files/${up.upload_id}`} download>
                {up.file_name}
              </a>
            </p>
          ))}
          {staff ? (
            <StaffAnswer ticket={t} onSaved={refresh} />
          ) : (
            t.answer && (
              <blockquote className="support-body">
                <b>Ответ сотрудника:</b>
                <p>{t.answer}</p>
              </blockquote>
            )
          )}
        </article>
      ))}
      {!data?.items.length && (
        <p className="muted">
          {data ? "Обращений пока нет." : "Загружаем обращения…"}
        </p>
      )}
      {data && (
        <div className="staff-pagination">
          <button
            className="secondary"
            disabled={page <= 1}
            onClick={() => setPage((v) => v - 1)}
          >
            ← Назад
          </button>
          <span>
            Страница {page} из{" "}
            {Math.max(1, Math.ceil(data.total / data.pageSize))}
          </span>
          <button
            className="secondary"
            disabled={page * data.pageSize >= data.total}
            onClick={() => setPage((v) => v + 1)}
          >
            Вперёд →
          </button>
        </div>
      )}
    </section>
  );
}

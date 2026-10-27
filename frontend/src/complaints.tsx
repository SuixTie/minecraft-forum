import React, { useEffect, useRef, useState } from 'react';
import { api, json } from './api';
import type { List } from './types';
import './complaints.css';

type Person = { user_id: number; username: string; account_status: string };
type Attachment = { attachment_id: number; file_name: string; file_url: string };
type Complaint = {
  complaint_id: number;
  reason: string;
  explanation: string | null;
  created_at: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'rejected';
  reporter_ref: Person;
  reviewed_by_ref: { login: string } | null;
  reviewed_by_user_ref: Person | null;
  target_person: Person | null;
  target_topic_ref: {
    topic_id: number;
    title: string;
    status: string;
    message_topic_id_links: { body: string; attachment_message_id_links: Attachment[] }[];
  } | null;
  target_message_ref: {
    message_id: number;
    topic_id: number;
    body: string;
    status: string;
    attachment_message_id_links: Attachment[];
  } | null;
  target_user_ref: (Person & { bio: string | null }) | null;
  review_started_at: string | null;
  decision_at: string | null;
  decision_reason: string | null;
  content_action: string;
  ban_ref: { reason: string; ends_at: string | null; unban_date: string | null } | null;
  can_review: boolean;
  is_owner: boolean;
};
const labels = {
  pending: 'Ожидает',
  reviewed: 'На рассмотрении',
  resolved: 'Решена',
  rejected: 'Отклонена',
};
const fmt = (v: string | null) => (v ? new Date(v).toLocaleString('ru-RU') : '—');
const reviewer = (c: Complaint) =>
  c.reviewed_by_ref?.login ?? c.reviewed_by_user_ref?.username ?? 'Сотрудник';

export function ComplaintQueue({ revision }: { revision: number }) {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<List<Complaint> | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<Complaint | null>(null);
  const changed = () => setRefresh((v) => v + 1);
  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    api<List<Complaint>>(`/mod/complaints?status=${status}&page=${page}`)
      .then((v) => {
        if (alive) setData(v);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [status, page, refresh, revision]);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 20));
  return (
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
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {data?.items.map((c) => (
        <article className="panel padded staff-card" key={c.complaint_id}>
          <div className="staff-card-heading">
            <div>
              <h2>
                Жалоба #{c.complaint_id}: {c.reason}
              </h2>
              <p className="muted">
                От {c.reporter_ref.username} · {fmt(c.created_at)}
              </p>
            </div>
            <span className="status-pill">{labels[c.status]}</span>
          </div>
          {c.explanation && <p className="complaint-text">{c.explanation}</p>}
          <p>
            {c.target_topic_ref?.title ??
              (c.target_message_ref
                ? `Сообщение #${c.target_message_ref.message_id}`
                : (c.target_person?.username ?? 'Материал удалён'))}
          </p>
          {c.status === 'reviewed' && <p className="muted">Рассматривает: {reviewer(c)}</p>}
          <button className="secondary" onClick={() => setSelected(c)}>
            {c.status === 'pending'
              ? 'Рассмотреть жалобу'
              : c.status === 'reviewed'
                ? c.can_review
                  ? 'Продолжить рассмотрение'
                  : 'Посмотреть жалобу'
                : 'Открыть решение'}
          </button>
        </article>
      ))}
      {!data?.items.length && !error && (
        <p className="panel padded muted">
          {data ? 'Жалоб с таким статусом нет.' : 'Загружаем жалобы…'}
        </p>
      )}
      {data && (
        <div className="staff-pagination">
          <button className="secondary" disabled={page <= 1} onClick={() => setPage((v) => v - 1)}>
            ← Назад
          </button>
          <span>
            Страница {page} из {pages}
          </span>
          <button
            className="secondary"
            disabled={page >= pages}
            onClick={() => setPage((v) => v + 1)}
          >
            Вперёд
          </button>
        </div>
      )}
      {selected && (
        <ComplaintReview
          key={selected.complaint_id}
          initial={selected}
          onClose={() => setSelected(null)}
          onChange={changed}
          onClaim={() => {
            setStatus('reviewed');
            setPage(1);
            changed();
          }}
        />
      )}
    </section>
  );
}

function ComplaintReview({
  initial,
  onClose,
  onChange,
  onClaim,
}: {
  initial: Complaint;
  onClose: () => void;
  onChange: () => void;
  onClaim: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const started = useRef(false);
  const mounted = useRef(true);
  const [c, setCase] = useState(initial);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [decision, setDecision] = useState('resolved');
  const [reason, setReason] = useState('');
  const [contentAction, setContentAction] = useState('none');
  const [ban, setBan] = useState(false);
  const [banReason, setBanReason] = useState('');
  const [duration, setDuration] = useState('7');
  const path = `/mod/complaints/${initial.complaint_id}`;
  useEffect(() => {
    mounted.current = true;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.showModal();
    // One claim even under React development StrictMode.
    if (!started.current) {
      started.current = true;
      const claim = initial.can_review;
      (claim ? api<Complaint>(path, json('PATCH', { status: 'reviewed' })) : api<Complaint>(path))
        .then((v) => {
          if (!mounted.current) return;
          setCase(v);
          if (claim) onClaim();
        })
        .catch(async (e) => {
          if (mounted.current) setError(e.message);
          try {
            const v = await api<Complaint>(path);
            if (mounted.current) setCase(v);
          } catch {
            /* Keep initial read-only evidence; original error is visible. */
          }
        })
        .finally(() => {
          if (mounted.current) setBusy(false);
        });
    }
    return () => {
      mounted.current = false;
      ref.current?.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  const closed = c.status === 'resolved' || c.status === 'rejected';
  const editable = !closed && c.status === 'reviewed' && c.is_owner;
  const hasContent = !!(c.target_message_ref || c.target_topic_ref);
  const target = c.target_person;
  const attachments =
    c.target_message_ref?.attachment_message_id_links ??
    c.target_topic_ref?.message_topic_id_links[0]?.attachment_message_id_links ??
    [];
  async function change(body: object, release = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await api<Complaint>(path, json('PATCH', body));
      setCase(updated);
      onChange();
      if (release) onClose();
    } catch (e) {
      setError((e as Error).message);
      try {
        setCase(await api<Complaint>(path));
      } catch {
        /* Original error remains. */
      }
    } finally {
      setBusy(false);
    }
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editable) return;
    void change({
      status: decision,
      reason,
      content_action: decision === 'resolved' ? contentAction : 'none',
      ...(decision === 'resolved' && ban
        ? {
            ban: {
              reason: banReason,
              duration_days: duration === 'permanent' ? null : Number(duration),
            },
          }
        : {}),
    });
  }
  return (
    <dialog
      ref={ref}
      className="complaint-review"
      aria-label={`Рассмотрение жалобы #${c.complaint_id}`}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="modal-heading">
        <h2>Жалоба #{c.complaint_id}</h2>
        <button
          className="icon"
          type="button"
          aria-label="Закрыть"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">Сохраняем и загружаем данные…</p>}
      <p>
        <b>{labels[c.status]}</b> · {c.reason}
      </p>
      <p className="muted">
        От {c.reporter_ref.username} · {fmt(c.created_at)}
      </p>
      {c.explanation && <div className="complaint-text">{c.explanation}</div>}
      <section className="staff-target complaint-evidence" aria-label="Материал жалобы">
        <h3>Материал жалобы</h3>
        {c.target_message_ref ? (
          <>
            <a
              href={`/topics/${c.target_message_ref.topic_id}?message=${c.target_message_ref.message_id}`}
              target="_blank"
              rel="noreferrer"
            >
              Открыть сообщение #{c.target_message_ref.message_id} ↗
            </a>
            <p className="muted">Статус: {c.target_message_ref.status}</p>
            <div className="complaint-text">{c.target_message_ref.body}</div>
          </>
        ) : c.target_topic_ref ? (
          <>
            <a href={`/topics/${c.target_topic_ref.topic_id}`} target="_blank" rel="noreferrer">
              {c.target_topic_ref.title} ↗
            </a>
            <p className="muted">Статус: {c.target_topic_ref.status}</p>
            <div className="complaint-text">
              {c.target_topic_ref.message_topic_id_links[0]?.body ?? 'Текст отсутствует'}
            </div>
          </>
        ) : c.target_user_ref ? (
          <div className="complaint-text">
            {c.target_user_ref.bio || 'Описание профиля не заполнено.'}
          </div>
        ) : (
          <p>Материал уже удалён. Не назначайте санкции без проверки обстоятельств.</p>
        )}
        {!!attachments.length && (
          <div>
            <b>Вложения:</b>
            <ul>
              {attachments.map((a) => (
                <li key={a.attachment_id}>
                  <a href={a.file_url} target="_blank" rel="noreferrer">
                    {a.file_name} ↗
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {target && (
          <p>
            <b>Пользователь, на которого подана жалоба:</b>{' '}
            <a href={`/users/${target.user_id}`} target="_blank" rel="noreferrer">
              {target.username} ↗
            </a>{' '}
            ·{' '}
            {target.account_status === 'banned'
              ? 'Заблокирован'
              : target.account_status === 'deleted'
                ? 'Удалён'
                : 'Активен'}
          </p>
        )}
      </section>
      {closed ? (
        <section className="complaint-decision" aria-label="Принятое решение">
          <h3>Решение: {labels[c.status]}</h3>
          <p className="muted">
            {reviewer(c)} · {fmt(c.decision_at)}
          </p>
          <p className="complaint-text">
            {c.decision_reason || 'Причина не указана в старой записи.'}
          </p>
          <p>
            Материал:{' '}
            {c.content_action === 'hide'
              ? 'скрыт'
              : c.content_action === 'delete'
                ? 'удалён из публичного доступа'
                : 'без изменений'}
          </p>
          {c.ban_ref && (
            <p>
              Назначена блокировка{' '}
              {c.ban_ref.ends_at ? `до ${fmt(c.ban_ref.ends_at)}` : 'бессрочно'}. Причина:{' '}
              {c.ban_ref.reason}
              {c.ban_ref.unban_date ? ' (уже снята)' : ''}
            </p>
          )}
        </section>
      ) : editable ? (
        <form onSubmit={submit} className="complaint-form">
          <p className="muted">
            Вы рассматриваете эту жалобу. Если закрыть окно, она останется в разделе «На
            рассмотрении». Чтобы передать её другому сотруднику, верните жалобу в очередь.
          </p>
          <label>
            Решение
            <select value={decision} disabled={busy} onChange={(e) => setDecision(e.target.value)}>
              <option value="resolved">Подтвердить нарушение</option>
              <option value="rejected">Отклонить жалобу</option>
            </select>
          </label>
          <label>
            Причина решения
            <textarea
              required
              minLength={3}
              maxLength={2000}
              value={reason}
              disabled={busy}
              placeholder="Опишите результат проверки и основание решения"
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {decision === 'resolved' && (
            <>
              {hasContent && (
                <label>
                  Действие с материалом
                  <select
                    value={contentAction}
                    disabled={busy}
                    onChange={(e) => setContentAction(e.target.value)}
                  >
                    <option value="none">Без изменений</option>
                    <option value="hide">Скрыть материал</option>
                    <option value="delete">Удалить из публичного доступа</option>
                  </select>
                </label>
              )}
              {target && target.account_status !== 'deleted' && (
                <label className="complaint-check">
                  <input
                    type="checkbox"
                    checked={ban}
                    disabled={busy}
                    onChange={(e) => setBan(e.target.checked)}
                  />
                  Заблокировать {target.username}
                </label>
              )}
              {ban && (
                <fieldset>
                  <legend>Блокировка пользователя</legend>
                  <label>
                    Причина блокировки (видна пользователю)
                    <textarea
                      required
                      minLength={3}
                      maxLength={500}
                      value={banReason}
                      disabled={busy}
                      onChange={(e) => setBanReason(e.target.value)}
                    />
                  </label>
                  <label>
                    Срок блокировки
                    <select
                      value={duration}
                      disabled={busy}
                      onChange={(e) => setDuration(e.target.value)}
                    >
                      {[1, 3, 7, 30, 365].map((d) => (
                        <option key={d} value={d}>
                          {d} дн.
                        </option>
                      ))}
                      <option value="permanent">Бессрочно</option>
                    </select>
                  </label>
                  <p className="muted">
                    Будет заблокирован только автор указанного выше материала или профиль, на
                    который подана жалоба.
                  </p>
                </fieldset>
              )}
            </>
          )}
          <div className="button-row">
            <button className="primary" disabled={busy} type="submit">
              {decision === 'rejected'
                ? 'Отклонить жалобу'
                : ban
                  ? 'Заблокировать и завершить'
                  : 'Подтвердить решение'}
            </button>
            <button
              className="secondary"
              type="button"
              disabled={busy}
              onClick={() => void change({ status: 'pending' }, true)}
            >
              Вернуть в очередь
            </button>
          </div>
        </form>
      ) : (
        !busy && (
          <p className="muted">
            Жалобу рассматривает {reviewer(c)}. Изменить решение может только ответственный
            сотрудник.
          </p>
        )
      )}
      <div className="complaint-close">
        <button className="secondary" disabled={busy} onClick={onClose}>
          Закрыть
        </button>
      </div>
    </dialog>
  );
}

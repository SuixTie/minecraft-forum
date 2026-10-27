import { figmaIcons } from "./figma-icons";
import React, {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  useNavigate,
  useParams,
  Navigate,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, json } from "./api";
import type {
  User,
  Category,
  Tag,
  Topic,
  Message,
  Upload,
  List,
  Thread,
  Notice,
  ForumSettings,
} from "./types";
import "./style.css";
import { AppearanceSettings, initializeTheme } from "./theme";
import { noun } from "./russian";
import { emptyGameVersions, versionList, VersionOptions, type GameVersions } from "./minecraft-versions";
import { emptyDraft, readDraft, type TopicDraft } from "./topic-draft";
const AdminPanel = lazy(() => import("./staff").then((m) => ({ default: m.AdminPanel })));
const ModerationPanel = lazy(() => import("./staff").then((m) => ({ default: m.ModerationPanel })));
const SupportDesk = lazy(() => import("./support").then((m) => ({ default: m.SupportDesk })));
const EmojiPicker = lazy(() => import("./emoji-picker"));
const Auth = createContext<{
  user: User | null;
  setUser: (user: User | null) => void;
}>({
  user: null,
  setUser: () => {},
});
const Toast = createContext<(message: string) => void>(() => {});
type ForumCatalog = { categories: Category[]; tags: Tag[]; gameVersions: GameVersions };
const Catalog = createContext<ForumCatalog>({
  categories: [],
  tags: [],
  gameVersions: emptyGameVersions,
});
const defaultForumSettings: ForumSettings = {
  registration_enabled: true,
  allowed_file_types: [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "application/pdf",
    "application/zip",
    "text/plain",
  ],
  max_file_size_mb: 10,
  max_attachments_per_message: 5,
};
const ForumSettingsContext = createContext<ForumSettings>(defaultForumSettings);
const date = (s: string) =>
  new Date(s).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function useLoad<T>(path: string, revision = 0) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [loadedPath, setLoadedPath] = useState(path);
  useEffect(() => {
    let current = true;
    setLoadedPath(path);
    setLoading(true);
    setError("");
    api<T>(path)
      .then((d) => {
        if (current) setData(d);
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [path, revision]);
  return loadedPath === path
    ? { data, error, loading }
    : { data: null, error: "", loading: true };
}
function ForumLogo() {
  return (
    <img
      className="forum-logo"
      src="/brand/forum-logo.svg"
      width="40"
      height="40"
      alt=""
      aria-hidden="true"
    />
  );
}
function Icon({ name }: { name: string }) {
  const source = figmaIcons[name === "document" ? "file" : name];
  if (source)
    return (
      <svg
        className="ui-icon"
        width="22"
        height="22"
        viewBox={source.viewBox}
        fill="none"
        aria-hidden="true"
      >
        {source.paths.map((p, i) => (
          <path
            key={i}
            d={p.d}
            fill={p.solid ? "currentColor" : "none"}
            stroke={p.solid ? "none" : "currentColor"}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>
    );
  const paths: Record<string, React.ReactNode> = {
    home: (
      <>
        <path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9" />
      </>
    ),
    chat: <path d="M3 4h18v14H9l-6 4V4z" />,
    cube: (
      <>
        <path d="m12 2 10 5v10l-10 5-10-5V7l10-5zM2 7l10 5 10-5M12 12v10M7 4.5l10 5V19" />
      </>
    ),
    document: (
      <>
        <path d="M5 2h9l5 5v15H5V2zM14 2v6h5" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2" />
      </>
    ),
    chevron: <path d="m6 9 6 6 6-6" />,
    heart: <path d="M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6l-9 9z" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M12 5v7l5 3" />
      </>
    ),
    reply: (
      <>
        <path d="M9 10H18a3 3 0 0 1 3 3v5M9 10l4-4M9 10l4 4" />
      </>
    ),
    enter: <path d="m9 10-5 5 5 5M20 4v7a4 4 0 0 1-4 4H4" />,
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 4 4" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    logout: (
      <>
        <path d="M9 4H4v16h5m5-12 4 4-4 4m-6-4h12" />
      </>
    ),
    list: (
      <>
        <path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1" />
      </>
    ),
    grid: (
      <>
        <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
      </>
    ),
    bookmark: <path d="M6 3h12v18l-6-4-6 4z" />,
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 22v-3a8 8 0 0 1 16 0v3" />
      </>
    ),
  };
  return (
    <svg
      className="ui-icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.list}
    </svg>
  );
}
function ErrorBox({ error }: { error: string }) {
  return error ? (
    <div className="error" role="alert">
      {error}
    </div>
  ) : null;
}
function Loading() {
  return (
    <div className="state" role="status">
      Загружаем мир обсуждений…
    </div>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="state">
      <span className="empty-cube">◇</span>
      {children}
    </div>
  );
}
function Avatar({ user, size = "" }: { user: User; size?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return user.avatar_url && failedUrl !== user.avatar_url ? (
    <img
      className={`avatar ${size}`}
      src={user.avatar_url}
      alt={`Аватар ${user.username}`}
      onError={() => setFailedUrl(user.avatar_url)}
    />
  ) : (
    <span className={`avatar ${size}`} aria-hidden="true">
      {user.username.slice(0, 2).toUpperCase()}
    </span>
  );
}
function UserLink({ user }: { user: User }) {
  return (
    <Link className="user-link" to={`/users/${user.user_id}`}>
      <Avatar user={user} />
      <span>{user.username}</span>
    </Link>
  );
}
function Pages({
  page,
  total,
  pageSize,
  onChange,
  label = "Страницы",
}: {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
  label?: string;
}) {
  const max = Math.max(1, Math.ceil(total / pageSize));
  const visiblePages = Array.from(
    new Set(
      max <= 7
        ? Array.from({ length: max }, (_, index) => index + 1)
        : [1, page - 1, page, page + 1, max].filter(
            (value) => value >= 1 && value <= max,
          ),
    ),
  ).sort((a, b) => a - b);
  return max > 1 ? (
    <nav className="pagination" aria-label={label}>
      <button
        className="secondary pagination-arrow"
        aria-label="Предыдущая страница"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        ←
      </button>
      {visiblePages.map((value, index) => (
        <React.Fragment key={value}>
          {index > 0 && value - visiblePages[index - 1] > 1 && (
            <span className="pagination-gap" aria-hidden="true">
              …
            </span>
          )}
          <button
            className={value === page ? "primary" : "secondary"}
            aria-label={`Страница ${value}`}
            aria-current={value === page ? "page" : undefined}
            onClick={() => onChange(value)}
          >
            {value}
          </button>
        </React.Fragment>
      ))}
      <button
        className="secondary pagination-arrow"
        aria-label="Следующая страница"
        disabled={page >= max}
        onClick={() => onChange(page + 1)}
      >
        Вперёд
      </button>
    </nav>
  ) : null;
}
function App() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [toast, setToast] = useState(""),
    [catalog, setCatalog] = useState<ForumCatalog>({
      categories: [],
      tags: [],
      gameVersions: emptyGameVersions,
    }),
    [forumSettings, setForumSettings] =
      useState<ForumSettings>(defaultForumSettings);
  useEffect(() => {
    api<User>("/me")
      .then(setUser)
      .catch(() => {})
      .finally(() => setReady(true));
    const expired = () => setUser(null);
    window.addEventListener("session-expired", expired);
    return () => window.removeEventListener("session-expired", expired);
  }, []);
  useEffect(() => {
    let alive = true;
    const refresh = () => api<typeof catalog>("/catalog")
      .then((value) => alive && setCatalog(value))
      .catch((e) => alive && setToast(e.message));
    refresh();
    window.addEventListener("forum-catalog-updated", refresh);
    return () => { alive = false; window.removeEventListener("forum-catalog-updated", refresh); };
  }, [user?.user_id]);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api<ForumSettings>("/public-settings")
        .then((settings) => alive && setForumSettings(settings))
        .catch((e) => alive && setToast(e.message));
    refresh();
    window.addEventListener("forum-settings-updated", refresh);
    return () => {
      alive = false;
      window.removeEventListener("forum-settings-updated", refresh);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!ready) return <Loading />;
  return (
    <Auth.Provider value={{ user, setUser }}>
      <Toast.Provider value={setToast}>
        <ForumSettingsContext.Provider value={forumSettings}>
          <Catalog.Provider value={catalog}>
            <BrowserRouter>
              <Layout />
            </BrowserRouter>
            {toast && (
              <div className="toast" role="status">
                {toast}
                <button
                  className="icon"
                  aria-label="Закрыть уведомление"
                  onClick={() => setToast("")}
                >
                  ×
                </button>
              </div>
            )}
          </Catalog.Provider>
        </ForumSettingsContext.Provider>
      </Toast.Provider>
    </Auth.Provider>
  );
}
function Layout() {
  const { user, setUser } = useContext(Auth),
    forumSettings = useContext(ForumSettingsContext),
    nav = useNavigate(),
    location = useLocation();
  const [search, setSearch] = useState(""),
    [rev, setRev] = useState(0);
  const notices = useLoad<List<Notice> & { unread: number }>(
    user && !user.admin_id ? "/notifications" : "/catalog",
    rev,
  );
  useEffect(() => {
    setRev((v) => v + 1);
  }, [location.pathname]);
  useEffect(() => {
    const refresh = () => setRev((v) => v + 1);
    const t = setInterval(refresh, 45000);
    window.addEventListener("notifications-updated", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("notifications-updated", refresh);
    };
  }, []);
  return (
    <>
      <header className="topbar">
        <div className="header-inner">
          <Link
            className="brand"
            to="/"
            aria-label="Minecraft форум — главная"
            title="Главная"
          >
            <ForumLogo />
          </Link>
          <form
            className="global-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (search.trim())
                nav("/search?q=" + encodeURIComponent(search.trim()));
            }}
          >
            <label className="sr-only" htmlFor="global-search">
              Поиск по форуму
            </label>
            <span aria-hidden="true">
              <Icon name="search" />
            </span>
            <input
              id="global-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Найти тему, сообщение, игрока…"
              maxLength={200}
            />
            <button type="submit" className="icon" aria-label="Найти" title="Найти (Enter)">
              <Icon name="enter" />
            </button>
          </form>
          <div className="header-actions">
            {user ? (
              <>
                {!user.admin_id && <NavLink
                  className="notification-link"
                  to="/notifications"
                  aria-label={`Уведомления, непрочитанных: ${notices.data?.unread ?? 0}`}
                >
                  <Icon name="bell" />
                  {(notices.data?.unread ?? 0) > 0 && (
                    <b>{notices.data!.unread}</b>
                  )}
                </NavLink>}
                {user.role_ref?.name === "admin" && (
                  <Link className="secondary staff-shortcut" to="/admin">
                    Админ-панель
                  </Link>
                )}
                {["moderator", "admin"].includes(user.role_ref?.name || "") && (
                  <Link className="secondary staff-shortcut" to="/mod">
                    Модерация
                  </Link>
                )}
                <Link to={user.admin_id ? "/admin" : "/profile"} className="profile-link">
                  <Avatar user={user} />
                  <span>{user.username}</span>
                </Link>
                {user.admin_id && (
                  <button className="secondary" onClick={async () => {
                    try {
                      await api("/auth/logout", json("POST"));
                      setUser(null);
                      nav("/auth");
                    } catch (e) { window.alert((e as Error).message); }
                  }}>Выйти</button>
                )}
              </>
            ) : (
              <>
                <Link className="secondary" to="/auth">
                  Войти
                </Link>
                {forumSettings.registration_enabled && (
                  <Link className="primary" to="/auth?register=1">
                    Зарегистрироваться
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </header>
      <div className="shell">
        <aside className="sidebar">
          <nav aria-label="Основная навигация">
            {[
              ["/", "home", "Главная"],
              ["/forum", "chat", "Форум"],
              ["/search", "search", "Поиск"],
              ["/help", "document", "Правила и помощь"],
              ...(user && !user.admin_id
                ? [
                    ["/profile", "user", "Мой профиль"],
                    ["/bookmarks", "bookmark", "Закладки"],
                    ["/notifications", "bell", "Уведомления"],
                    ["/settings", "settings", "Настройки"],
                  ]
                : []),
              ...(["moderator", "admin"].includes(user?.role_ref?.name || "")
                ? [["/mod", "shield", "Модерация"]]
                : []),
              ...(user?.role_ref?.name === "admin"
                ? [["/admin", "settings", "Администрирование"]]
                : []),
            ].map(([to, icon, title]) => (
              <NavLink
                key={to}
                end={to === "/"}
                to={to}
                aria-label={title}
                title={title}
              >
                <Icon name={icon} />
                <span>{title}</span>
              </NavLink>
            ))}
          </nav>
        </aside>
        <main id="main">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/forum" element={<ForumPage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route
              path="/settings"
              element={
                <RequireAuth>
                  <SettingsPage />
                </RequireAuth>
              }
            />
            <Route path="/category/:category" element={<ForumPage />} />
            <Route
              path="/bookmarks"
              element={
                <RequireAuth>
                  <ForumPage bookmarks />
                </RequireAuth>
              }
            />
            <Route path="/search" element={<SearchPage />} />
            <Route
              path="/new"
              element={
                <RequireAuth>
                  <NewTopic />
                </RequireAuth>
              }
            />
            <Route
              path="/topics/:id"
              element={<TopicPage key={location.pathname} />}
            />
            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <Profile self />
                </RequireAuth>
              }
            />
            <Route
              path="/users/:id"
              element={<Profile key={location.pathname} />}
            />
            <Route
              path="/notifications"
              element={
                <RequireAuth>
                  <Notifications />
                </RequireAuth>
              }
            />
            <Route path="/auth" element={<AuthScreen />} />
            <Route
              path="/mod"
              element={
                <RequireAuth role="moderator">
                  <Suspense fallback={<Loading />}><ModerationPanel /></Suspense>
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAuth role="admin">
                  <Suspense fallback={<Loading />}><AdminPanel /></Suspense>
                </RequireAuth>
              }
            />
            <Route path="/support" element={<RequireAuth><Suspense fallback={<Loading />}><SupportDesk /></Suspense></RequireAuth>} />
            <Route path="/help" element={<Help />} />
            <Route
              path="*"
              element={
                <Empty>
                  Страница не найдена. <Link to="/">На главную</Link>
                </Empty>
              }
            />
          </Routes>
          <footer className="footer">
            Minecraft · Неофициальный форум сообщества. Не связан с Mojang или
            Microsoft.
          </footer>
        </main>
      </div>
    </>
  );
}
function RequireAuth({
  children,
  role,
}: {
  children: React.ReactNode;
  role?: "moderator" | "admin";
}) {
  const { user } = useContext(Auth);
  if (!user)
    return (
      <section className="panel padded">
        <h1>Требуется вход</h1>
        <p>Войдите, чтобы пользоваться этой страницей.</p>
        <Link className="primary" to="/auth">
          Войти в аккаунт
        </Link>
      </section>
    );
  const current = user.role_ref?.name || "user";
  if (user.admin_id && !role) return <Navigate to="/admin" replace />;
  if (role === "admin" && current !== "admin")
    return (
      <section className="panel padded">
        <h1>Недостаточно прав</h1>
        <p>Раздел доступен администраторам.</p>
        <Link to="/forum">Вернуться на форум</Link>
      </section>
    );
  if (role === "moderator" && !["moderator", "admin"].includes(current))
    return (
      <section className="panel padded">
        <h1>Недостаточно прав</h1>
        <p>Раздел доступен модераторам и администраторам.</p>
        <Link to="/forum">Вернуться на форум</Link>
      </section>
    );
  return <>{children}</>;
}
function AuthScreen() {
  const { setUser, user } = useContext(Auth),
    forumSettings = useContext(ForumSettingsContext),
    nav = useNavigate(),
    [authParams] = useSearchParams(),
    [register, setRegister] = useState(authParams.get("register") === "1"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [login, setLogin] = useState(""),
    [username, setUsername] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirmPassword, setConfirmPassword] = useState("");
  useEffect(() => {
    if (!forumSettings.registration_enabled) setRegister(false);
  }, [forumSettings.registration_enabled]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (register && !forumSettings.registration_enabled) {
      setError("Регистрация временно отключена администратором");
      return;
    }
    if (register && password !== confirmPassword) {
      setError("Пароли не совпадают");
      return;
    }
    setBusy(true);
    try {
      const signedIn = await api<User>(
          register ? "/auth/register" : "/auth/login",
          json(
            "POST",
            register ? { username, email, password } : { login, password },
          ),
        );
      setUser(signedIn);
      nav(signedIn.admin_id ? "/admin" : "/forum");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (user) return <Navigate to={user.admin_id ? "/admin" : "/forum"} replace />;
  return (
    <div className="auth-page">
      <section className="auth-card">
        <div className="auth-symbol">
          <Icon name="user" />
        </div>
        <h2>{register ? "Регистрация" : "Вход на форум"}</h2>
        <p className="muted">
          {register
            ? "Создайте аккаунт, чтобы стать частью форума."
            : "Войдите, чтобы продолжить обсуждение."}
        </p>
        <form onSubmit={submit}>
          <ErrorBox error={error} />
          {register ? (
            <>
              <label>
                Ник
                <input
                  required
                  minLength={3}
                  maxLength={50}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </label>
              <label>
                Email
                <input
                  required
                  type="email"
                  maxLength={255}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            </>
          ) : (
            <label>
              Ник или email
              <input
                required
                autoComplete="username"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
              />
            </label>
          )}
          <label>
            Пароль
            <input
              required
              type="password"
              minLength={register ? 10 : 1}
              autoComplete={register ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {register && (
            <>
              <small className="muted">
                Не менее 10 символов и не более 72 байт.
              </small>
              <label>
                Повторите пароль
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>
            </>
          )}
          <button disabled={busy} className="primary wide">
            {busy ? "Подождите…" : register ? "Создать аккаунт" : "Войти"}
          </button>
        </form>
        {forumSettings.registration_enabled ? (
          <p className="auth-switch">
            {register ? "Уже есть аккаунт?" : "Первый раз здесь?"}{" "}
            <button
              className="text-button"
              onClick={() => {
                setRegister(!register);
                setError("");
                setPassword("");
              }}
            >
              {register ? "Войти" : "Зарегистрироваться"}
            </button>
          </p>
        ) : (
          <p className="muted">
            Регистрация временно отключена администратором.
          </p>
        )}
        <small className="muted">
          Темы, категории и поиск доступны без входа. Войдите, чтобы публиковать
          и взаимодействовать.
        </small>
      </section>
    </div>
  );
}
function TopicRow({ topic }: { topic: Topic }) {
  return (
    <article className="topic-row">
      <div className="topic-glyph" aria-hidden="true">
        <Icon name="chat" />
      </div>
      <div className="topic-copy">
        <div className="topic-meta">
          <Link to={`/category/${topic.category_ref.category_id}`}>
            {topic.category_ref.name}
          </Link>
          {topic.edition && <span>{topic.edition}</span>}
          {topic.game_version && <span>{topic.game_version}</span>}
          {topic.is_pinned && <span>Закреплена</span>}
          {topic.status === "closed" && <span>Закрыта</span>}
        </div>
        <h3>
          <Link to={`/topics/${topic.topic_id}`}>{topic.title}</Link>
        </h3>
        <div className="topic-bottom">
          <Link to={`/users/${topic.author_ref.user_id}`}>
            {topic.author_ref.username}
          </Link>
          <span>· {date(topic.created_at)}</span>
          {topic.topic_tag_topic_id_links.map(({ tag_ref: t }) => (
            <span key={t.tag_id} className="tag">
              {t.name}
            </span>
          ))}
        </div>
      </div>
      <div className="reply-count">
        <b>{Math.max(0, topic._count.message_topic_id_links - 1)}</b>
        <span>
          {noun(
            Math.max(0, topic._count.message_topic_id_links - 1),
            "ответ",
            "ответа",
            "ответов",
          )}
        </span>
      </div>
    </article>
  );
}
function Filters({
  params,
  setParams,
  showCategory = true,
}: {
  params: URLSearchParams;
  setParams: (p: URLSearchParams) => void;
  showCategory?: boolean;
}) {
  const { categories, tags, gameVersions } = useContext(Catalog);
  function update(key: string, value: string) {
    const p = new URLSearchParams(params);
    value ? p.set(key, value) : p.delete(key);
    p.delete("page");
    setParams(p);
  }
  return (
    <div className="filters">
      {showCategory && (
        <label>
          <span className="sr-only">Категория</span>
          <select
            value={params.get("category") || ""}
            onChange={(e) => update("category", e.target.value)}
          >
            <option value="">Все категории</option>
            {categories.map((c) => (
              <option value={c.category_id} key={c.category_id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span className="sr-only">Тег</span>
        <select
          value={params.get("tag") || ""}
          onChange={(e) => update("tag", e.target.value)}
        >
          <option value="">Все теги</option>
          {tags.map((t) => (
            <option value={t.tag_id} key={t.tag_id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="sr-only">Издание Minecraft</span>
        <select
          value={params.get("edition") || ""}
          onChange={(e) => {
            const next = e.target.value;
            const p = new URLSearchParams(params);
            next ? p.set("edition", next) : p.delete("edition");
            if (!versionList(gameVersions, next).some(v => v.id === p.get("version"))) p.delete("version");
            p.delete("page");
            setParams(p);
          }}
        >
          <option value="">Все издания</option>
          <option>Java</option>
          <option>Bedrock</option>
        </select>
      </label>
      <label className="version-filter">
        <span className="sr-only">Версия Minecraft</span>
        <select
          aria-label="Версия Minecraft"
          value={params.get("version") || ""}
          onChange={(e) => update("version", e.target.value)}
          disabled={!gameVersions.updatedAt}
        >
          <option value="">Все версии</option>
          <VersionOptions versions={versionList(gameVersions, params.get("edition") || "")} />
        </select>
      </label>
      {params.size > 0 && (
        <button
          className="text-button"
          onClick={() => {
            const p = new URLSearchParams();
            if (params.get("q")) p.set("q", params.get("q")!);
            if (params.get("type")) p.set("type", params.get("type")!);
            setParams(p);
          }}
        >
          Сбросить фильтры
        </button>
      )}
    </div>
  );
}
function HomePage() {
  const { user } = useContext(Auth);
  const topics = useLoad<List<Topic>>("/topics?sort=activity");
  return (
    <>
      <div className="page-heading">
        <h1>Главная</h1>
        {!user?.admin_id && <Link className="secondary" to="/new">
          ＋ Создать тему
        </Link>}
      </div>
      <section className="home-links" aria-label="Разделы форума">
        {[
          [
            "/forum",
            "chat",
            "Форум",
            "Обсуждения Minecraft, постройки и открытия.",
          ],
          [
            "/help",
            "document",
            "Правила и помощь",
            "Всё, что нужно для общения в сообществе.",
          ],
          [
            "/profile",
            "user",
            "Мой профиль",
            "Ваши темы, сохранённые обсуждения и настройки.",
          ],
        ].filter(([to]) => !user?.admin_id || to !== "/profile").map(([to, icon, title, description]) => (
          <Link className="home-row" to={to} key={to}>
            <Icon name={icon} />
            <div>
              <h2>{title}</h2>
              <p>{description}</p>
            </div>
          </Link>
        ))}
      </section>
      <h2 className="latest-title">Последние обсуждения</h2>
      <ErrorBox error={topics.error} />
      {topics.loading ? (
        <Loading />
      ) : (
        topics.data?.items
          .slice(0, 4)
          .map((t) => <TopicRow key={t.topic_id} topic={t} />)
      )}
      <Link className="text-button" to="/forum">
        Все обсуждения
      </Link>
    </>
  );
}
function CategoriesPage() {
  const { categories } = useContext(Catalog);
  return (
    <>
      <div className="page-heading">
        <h1>Разделы форума</h1>
        <Link className="secondary" to="/forum">
          ← Форум
        </Link>
      </div>
      <section className="category-directory">
        {categories.map((c) => (
          <Link
            className="home-row"
            to={"/category/" + c.category_id}
            key={c.category_id}
          >
            <Icon name="cube" />
            <div>
              <h2>{c.name}</h2>
              <p>{c.description}</p>
              <small>
                {c._count.topic_category_id_links}{" "}
                {noun(c._count.topic_category_id_links, "тема", "темы", "тем")}
              </small>
            </div>
            <Icon name="chevron" />
          </Link>
        ))}
      </section>
    </>
  );
}
function SettingsPage() {
  const { user, setUser } = useContext(Auth),
    toast = useContext(Toast);
  return (
    <>
      <div className="page-heading">
        <h1>Настройки</h1>
      </div>
      <div className="settings-layout">
        <section>
          <h2>Учётная запись</h2>
          <EditProfile
            inline
            user={user!}
            onClose={() => {}}
            onSave={(u) => {
              setUser(u);
              toast("Профиль обновлён");
            }}
          />
        </section>
        <aside>
          <section className="panel padded">
            <Avatar user={user!} size="large" />
            <h2>Ваш профиль</h2>
            <Link className="text-button" to="/profile">
              Открыть профиль
            </Link>
          </section>
          <section className="panel padded">
            <h2>Уведомления и подписки</h2>
            <p>
              Подписка включается кнопкой «Следить за темой» в обсуждении.
              Ответы на ваши сообщения также создают уведомления.
            </p>
            <Link className="text-button" to="/notifications">
              Открыть уведомления
            </Link>
          </section>
        </aside>
      </div>
      <AppearanceSettings />
    </>
  );
}
function ForumPage({ bookmarks = false }: { bookmarks?: boolean }) {
  const { category } = useParams(),
    { user } = useContext(Auth),
    [params, setParams] = useSearchParams(),
    { categories } = useContext(Catalog);
  const p = new URLSearchParams(params);
  if (category) p.set("category", category);
  if (bookmarks) p.set("bookmarks", "true");
  const { data, error, loading } = useLoad<List<Topic>>("/topics?" + p),
    selected = categories.find((c) => String(c.category_id) === category);
  return (
    <>
      <div className={!category && !bookmarks ? "sr-only" : "breadcrumbs"}>
        <Link to="/forum">Форум</Link>
        {selected && <> / {selected.name}</>}
        {bookmarks && " / Закладки"}
      </div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{bookmarks ? "СОХРАНЁННОЕ" : "MINECRAFT"}</p>
          <h1>{bookmarks ? "Мои закладки" : selected?.name || "Форум"}</h1>
          {selected?.description && (
            <p className="muted">{selected.description}</p>
          )}
        </div>
        <div className="heading-actions">
          {!user?.admin_id && <Link
            className={
              !category && !bookmarks ? "primary square-action" : "primary"
            }
            aria-label="Создать тему"
            title="Создать тему"
            to={"/new" + (category ? "?category=" + category : "")}
          >
            {!category && !bookmarks ? <Icon name="plus" /> : "＋ Создать тему"}
          </Link>}
          {!category && !bookmarks && (
            <Link
              className="primary square-action"
              title="Все разделы"
              aria-label="Все разделы"
              to="/categories"
            >
              <Icon name="grid" />
            </Link>
          )}
        </div>
      </div>
      {!category && !bookmarks && (
        <section aria-label="Категории" className="categories">
          {categories.slice(0, 3).map((c, i) => (
            <Link
              className="category-card"
              key={c.category_id}
              to={`/category/${c.category_id}`}
            >
              <span className="category-number">
                <Icon name={i === 1 ? "code" : i === 2 ? "users" : "cube"} />
              </span>
              <h3>{c.name}</h3>
              <p>{c.description}</p>
              <small>
                {c._count.topic_category_id_links}{" "}
                {noun(c._count.topic_category_id_links, "тема", "темы", "тем")}
              </small>
              <span className="category-chevron">
                <Icon name="chevron" />
              </span>
            </Link>
          ))}
        </section>
      )}
      <section className="panel topic-panel">
        {!category && !bookmarks && (
          <div className="tabs forum-tabs">
            <button
              className={
                (params.get("sort") || "activity") !== "popular"
                  ? "selected"
                  : ""
              }
              onClick={() => setParams({ sort: "activity" })}
            >
              <Icon name="clock" /> Последние темы
            </button>
            <button
              className={params.get("sort") === "popular" ? "selected" : ""}
              onClick={() => setParams({ sort: "popular" })}
            >
              <Icon name="heart" /> Популярные
            </button>
          </div>
        )}
        <details
          className={
            !category && !bookmarks
              ? "filter-disclosure"
              : "filter-disclosure always-open"
          }
          open={category || bookmarks ? true : undefined}
        >
          <summary>
            <Icon name="filter" /> Фильтры и сортировка
          </summary>
          <div className="panel-heading">
            <h2>
              {bookmarks
                ? "Сохранённые темы"
                : category
                  ? "Темы категории"
                  : "Все обсуждения"}{" "}
              <span className="muted">{data?.total ?? ""}</span>
            </h2>
            <label>
              <span className="sr-only">Сортировка</span>
              <select
                value={params.get("sort") || "activity"}
                onChange={(e) => {
                  const p = new URLSearchParams(params);
                  p.set("sort", e.target.value);
                  p.delete("page");
                  setParams(p);
                }}
              >
                <option value="activity">Последняя активность</option>
                <option value="new">Сначала новые</option>
                <option value="popular">По популярности</option>
              </select>
            </label>
          </div>
          <Filters
            params={params}
            setParams={setParams}
            showCategory={!category}
          />
        </details>
        <ErrorBox error={error} />
        {loading ? (
          <Loading />
        ) : data?.items.length ? (
          data.items.map((t) => <TopicRow key={t.topic_id} topic={t} />)
        ) : (
          !error && (
            <Empty>
              {bookmarks
                ? "Пока нет закладок. Сохраните интересную тему, чтобы вернуться к ней позже."
                : "Здесь пока тихо. Создайте первую тему!"}
            </Empty>
          )
        )}
        {data && (
          <Pages
            {...data}
            onChange={(page) => {
              const p = new URLSearchParams(params);
              p.set("page", String(page));
              setParams(p);
            }}
          />
        )}
      </section>
    </>
  );
}
function SearchPage() {
  const [params, setParams] = useSearchParams(),
    q = params.get("q") || "",
    type = params.get("type") || "topics";
  const { data, error, loading } = useLoad<
    List<
      | Topic
      | User
      | {
          message_id: number;
          topic_id: number;
          body: string;
          topic_ref: { title: string };
        }
    >
  >(q.trim() ? "/search?" + params : "/topics?");
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ПОИСК ПО ФОРУМУ</p>
          <h1>{q ? `Результаты для «${q}»` : "Поиск"}</h1>
        </div>
      </div>
      <form
        className="search-page-form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setParams({ q: String(f.get("q") || ""), type: "topics" });
        }}
      >
        <label className="sr-only" htmlFor="page-search">
          Поиск
        </label>
        <input
          id="page-search"
          name="q"
          type="search"
          required
          defaultValue={q}
          placeholder="Найти тему, сообщение или игрока…"
          maxLength={200}
        />
        <button className="primary" aria-label="Искать">
          <Icon name="search" />
        </button>
      </form>
      <div className="tabs" role="tablist">
        {[
          ["topics", "Темы"],
          ["messages", "Сообщения"],
          ["users", "Игроки"],
        ].map(([key, name]) => (
          <button
            role="tab"
            aria-selected={type === key}
            className={type === key ? "selected" : ""}
            key={key}
            onClick={() => {
              const p = new URLSearchParams(params);
              p.set("type", key);
              p.delete("page");
              setParams(p);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <section className="panel">
        {type !== "users" && <Filters params={params} setParams={setParams} />}
        <ErrorBox error={error} />
        {loading ? (
          <Loading />
        ) : q && data?.items.length ? (
          data.items.map((item, i) =>
            type === "topics" ? (
              <TopicRow key={i} topic={item as Topic} />
            ) : type === "users" ? (
              <div className="search-item" key={i}>
                <UserLink user={item as User} />
                <p className="muted">{(item as User).bio}</p>
              </div>
            ) : (
              <div className="search-item" key={i}>
                <Link
                  to={`/topics/${(item as { topic_id: number }).topic_id}?message=${(item as { message_id: number }).message_id}`}
                >
                  <h3>
                    {(item as { topic_ref: { title: string } }).topic_ref.title}
                  </h3>
                </Link>
                <p>{(item as { body: string }).body.slice(0, 300)}</p>
              </div>
            ),
          )
        ) : (
          !error && (
            <Empty>
              {q
                ? "Ничего не найдено. Попробуйте другие слова или измените фильтры."
                : "Введите запрос для поиска по темам, сообщениям и игрокам."}
            </Empty>
          )
        )}
        {q.trim() && data && (
          <Pages
            {...data}
            onChange={(page) => {
              const p = new URLSearchParams(params);
              p.set("page", String(page));
              setParams(p);
            }}
          />
        )}
      </section>
    </>
  );
}
function Modal({
  title,
  children,
  onClose,
  className,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={className}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <h2>{title}</h2>
        <button
          className="icon"
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Report({
  type,
  id,
  onClose,
}: {
  type: "topic" | "message" | "user";
  id: number;
  onClose: () => void;
}) {
  const toast = useContext(Toast),
    [reason, setReason] = useState("Спам"),
    [explanation, setExplanation] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        "/complaints",
        json("POST", { target_type: type, target_id: id, reason, explanation }),
      );
      toast("Жалоба сохранена. Панель её рассмотрения не входит в эту версию.");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Отправить жалобу" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="muted">Укажите причину и поясните, что произошло.</p>
        <ErrorBox error={error} />
        <label>
          Причина
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {["Спам", "Оскорбления", "Неподходящий контент", "Другое"].map(
              (x) => (
                <option key={x}>{x}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Пояснение
          <textarea
            maxLength={3000}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            rows={4}
          />
        </label>
        <button disabled={busy} className="primary">
          {busy ? "Отправляем…" : "Отправить жалобу"}
        </button>
      </form>
    </Modal>
  );
}
function Editor({
  initial = "",
  initialUploads = [],
  onDraftChange,
  onValidate,
  submitLabel = "Отправить",
  onSubmit,
  onCancel,
}: {
  initial?: string;
  initialUploads?: Upload[];
  onDraftChange?: (body: string, uploads: Upload[]) => void;
  onValidate?: () => boolean;
  submitLabel?: string;
  onSubmit: (body: string, ids: string[]) => Promise<void>;
  onCancel?: () => void;
}) {
  const forumSettings = useContext(ForumSettingsContext);
  const [body, setBody] = useState(initial),
    [uploads, setUploads] = useState<Upload[]>(initialUploads),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null),
    input = useRef<HTMLInputElement>(null);
  const extensionsByType: Record<string, string[]> = {
    "image/png": [".png"],
    "image/jpeg": [".jpg", ".jpeg"],
    "image/gif": [".gif"],
    "image/webp": [".webp"],
    "application/pdf": [".pdf"],
    "application/zip": [".zip"],
    "text/plain": [".txt"],
  };
  const acceptedExtensions = forumSettings.allowed_file_types.flatMap(
    (type) => extensionsByType[type] || [],
  );
  const accept = acceptedExtensions.join(",");
  useEffect(() => {
    onDraftChange?.(body, uploads);
  }, [body, uploads, onDraftChange]);
  function format(before: string, after: string) {
    const el = area.current;
    if (!el) return;
    const a = el.selectionStart,
      b = el.selectionEnd;
    const insert = before + (body.slice(a, b) || "текст") + after;
    setBody(body.slice(0, a) + insert + body.slice(b));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(a + before.length, a + insert.length - after.length);
    }, 0);
  }
  async function upload(file?: File) {
    if (!file) return;
    if (uploads.length >= forumSettings.max_attachments_per_message) {
      setError(
        `Не более ${forumSettings.max_attachments_per_message} вложений`,
      );
      return;
    }
    if (file.size > forumSettings.max_file_size_mb * 1024 * 1024) {
      setError(`Размер файла — не более ${forumSettings.max_file_size_mb} МБ`);
      return;
    }
    const extension = "." + file.name.split(".").pop()?.toLowerCase();
    if (!acceptedExtensions.includes(extension)) {
      setError("Этот тип файла не разрешён администратором");
      return;
    }
    setUploading(true);
    setError("");
    try {
      const f = new FormData();
      f.append("file", file);
      const up = await api<Upload>("/uploads", { method: "POST", body: f });
      setUploads((v) => [...v, { ...up, uploadedAt: Date.now() }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (onValidate && !onValidate()) return;
    if (!body.trim()) {
      setError("Введите сообщение");
      setPreview(false);
      setTimeout(() => area.current?.focus(), 0);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit(
        body,
        uploads.map((x) => x.upload_id),
      );
      setBody("");
      setUploads([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="editor" onSubmit={submit} noValidate>
      <ErrorBox error={error} />
      <div className="toolbar">
        <button
          className="icon"
          type="button"
          aria-label="Жирный текст"
          onClick={() => format("**", "**")}
        >
          <b>B</b>
        </button>
        <button
          className="icon"
          type="button"
          aria-label="Курсив"
          onClick={() => format("*", "*")}
        >
          <i>I</i>
        </button>
        <button
          className="icon"
          type="button"
          aria-label="Ссылка"
          onClick={() => format("[", "](https://example.com)")}
        >
          ↗
        </button>
        <button
          className="icon"
          type="button"
          aria-label="Список"
          onClick={() => format("\n- ", "")}
        >
          <Icon name="list" />
        </button>
        <button
          className="icon"
          type="button"
          aria-label="Код"
          onClick={() => format("\n```\n", "\n```\n")}
        >
          ‹/›
        </button>
        <button
          className="text-button preview-toggle"
          type="button"
          onClick={() => setPreview(!preview)}
        >
          {preview ? "Редактор" : "Предпросмотр"}
        </button>
      </div>
      {preview ? (
        <div className="markdown editor-preview">
          <SafeMarkdown body={body || "Предпросмотр сообщения"} />
        </div>
      ) : (
        <label>
          <span className="sr-only">Текст сообщения</span>
          <textarea
            ref={area}
            aria-label="Текст сообщения"
            required
            maxLength={20000}
            rows={7}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Расскажите подробнее… Поддерживается Markdown."
          />
        </label>
      )}
      <div className="upload-list">
        {uploads.map((up) => (
          <div className="upload-chip" key={up.upload_id}>
            <span>{up.file_name}</span>
            <button
              className="icon"
              type="button"
              aria-label={`Убрать ${up.file_name}`}
              onClick={() =>
                setUploads((v) => v.filter((x) => x.upload_id !== up.upload_id))
              }
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="editor-actions">
        <div>
          <input
            ref={input}
            type="file"
            aria-label="Прикрепить файл к сообщению"
            accept={accept}
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => upload(e.target.files?.[0])}
          />
          <button
            disabled={
              uploading ||
              busy ||
              uploads.length >= forumSettings.max_attachments_per_message ||
              acceptedExtensions.length === 0
            }
            className="secondary"
            type="button"
            onClick={() => input.current?.click()}
          >
            {uploading ? "Загружаем…" : "＋ Прикрепить файл"}
          </button>
          <small className="muted">
            До {forumSettings.max_attachments_per_message} файлов, по{" "}
            {forumSettings.max_file_size_mb} МБ
          </small>
        </div>
        <div className="button-row">
          {onCancel && (
            <button type="button" className="secondary" onClick={onCancel}>
              Отмена
            </button>
          )}
          <button disabled={busy || uploading} className="primary">
            {busy ? "Отправляем…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
function SafeMarkdown({ body }: { body: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        img: () => null,
        a: ({ children, href }) => (
          <a href={href} rel="noopener noreferrer nofollow" target="_blank">
            {children}
          </a>
        ),
      }}
    >
      {body}
    </Markdown>
  );
}
function AttachmentLink({
  file,
}: {
  file: Message["attachment_message_id_links"][number];
}) {
  const toast = useContext(Toast),
    [busy, setBusy] = useState(false),
    [imageFailed, setImageFailed] = useState(false);
  async function download(e: React.MouseEvent<HTMLAnchorElement>) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(file.file_url, {
        credentials: "same-origin",
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(
          detail?.error || "Не удалось скачать файл. Попробуйте позже.",
        );
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = file.file_name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <a
      className="attachment"
      href={file.file_url}
      onClick={download}
      aria-busy={busy}
    >
      {file.file_type?.startsWith("image/") && !imageFailed && (
        <img
          src={file.file_url}
          loading="lazy"
          alt={file.file_name}
          onError={() => setImageFailed(true)}
        />
      )}
      <span>{busy ? "Скачиваем…" : `↓ ${file.file_name}`}</span>
    </a>
  );
}
function NewTopic() {
  const { categories, tags, gameVersions } = useContext(Catalog),
    { user } = useContext(Auth),
    [params] = useSearchParams(),
    nav = useNavigate();
  const key = `minecraft-forum:new-topic:v1:${user!.user_id}`;
  const [draft, setDraft] = useState<TopicDraft>(() =>
      readDraft(key, params.get("category") || ""),
    ),
    [attempted, setAttempted] = useState(false),
    [storageError, setStorageError] = useState(""),
    [editorRevision, setEditorRevision] = useState(0);
  const completed = useRef(false),
    titleInput = useRef<HTMLInputElement>(null),
    categoryInput = useRef<HTMLSelectElement>(null),
    versionInput = useRef<HTMLSelectElement>(null);
  const { title, category, edition, version, selected } = draft;
  const versions = versionList(gameVersions, edition);
  const invalidVersion = !!version && !!gameVersions.updatedAt && !versions.some(v => v.id === version);
  const update = (value: Partial<TopicDraft>) =>
    setDraft((old) => ({ ...old, ...value }));
  const saveEditor = useCallback((body: string, uploads: Upload[]) => {
    if (!completed.current)
      setDraft((old) =>
        old.body === body && old.uploads === uploads
          ? old
          : { ...old, body, uploads },
      );
  }, []);
  useEffect(() => {
    if (completed.current) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(draft));
      setStorageError("");
    } catch {
      setStorageError(
        "Черновик не удалось сохранить в браузере. Не закрывайте страницу до публикации.",
      );
    }
  }, [draft, key]);
  function validate() {
    setAttempted(true);
    if (title.trim().length < 3) {
      titleInput.current?.focus();
      return false;
    }
    if (!category) {
      categoryInput.current?.focus();
      return false;
    }
    if (invalidVersion || (!!version && !gameVersions.updatedAt)) {
      versionInput.current?.focus();
      return false;
    }
    return true;
  }
  function discard() {
    if (!window.confirm("Удалить черновик темы?")) return;
    setDraft(emptyDraft(params.get("category") || ""));
    setAttempted(false);
    setEditorRevision((v) => v + 1);
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* in-memory reset still works */
    }
  }
  async function submit(body: string, upload_ids: string[]) {
    const topic = await api<{ topic_id: number }>(
      "/topics",
      json("POST", {
        title,
        body,
        category_id: Number(category),
        edition,
        game_version: version,
        tag_ids: selected,
        upload_ids,
      }),
    );
    completed.current = true;
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* publication succeeded */
    }
    nav(`/topics/${topic.topic_id}`);
  }
  return (
    <>
      <div className="breadcrumbs">
        <Link to="/forum">Форум</Link> / Новая тема
      </div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ЕСТЬ ЧТО ОБСУДИТЬ?</p>
          <h1>Создать тему</h1>
          <p className="muted">
            Понятный заголовок поможет другим игрокам найти ваше обсуждение.
          </p>
        </div>
      </div>
      <section className="panel padded">
        {storageError && (
          <p className="field-error" role="alert">
            {storageError}
          </p>
        )}
        <label>
          Заголовок темы
          <input
            ref={titleInput}
            aria-invalid={attempted && title.trim().length < 3}
            aria-describedby={
              attempted && title.trim().length < 3
                ? "topic-title-error"
                : undefined
            }
            maxLength={255}
            required
            minLength={3}
            value={title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="О чём хотите поговорить?"
          />
        </label>
        {attempted && title.trim().length < 3 && (
          <p id="topic-title-error" className="field-error" role="alert">
            Заголовок: минимум 3 символа
          </p>
        )}
        <div className="form-grid">
          <div>
            <label>
              Категория
              <select
                ref={categoryInput}
                aria-label="Категория"
                aria-invalid={attempted && !category}
                aria-describedby={
                  attempted && !category ? "topic-category-error" : undefined
                }
                required
                value={category}
                onChange={(e) => update({ category: e.target.value })}
              >
                <option value="">Выберите категорию</option>
                {categories.map((c) => (
                  <option value={c.category_id} key={c.category_id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {attempted && !category && (
              <p id="topic-category-error" className="field-error" role="alert">
                Выберите категорию
              </p>
            )}
          </div>
          <label>
            Издание
            <select
              value={edition}
              onChange={(e) => update({ edition: e.target.value, version: "" })}
            >
              <option>Java</option>
              <option>Bedrock</option>
            </select>
          </label>
          <div className="topic-version-field">
            <label>
              Версия Minecraft
              <select
                ref={versionInput}
                aria-label="Версия Minecraft"
                value={version}
                onChange={(e) => update({ version: e.target.value })}
                disabled={!gameVersions.updatedAt}
                aria-invalid={invalidVersion || undefined}
                aria-describedby={invalidVersion ? "topic-version-error" : "topic-version-hint"}
              >
                <option value="">Не указана</option>
                {invalidVersion && <option value={version} disabled>Недопустимая версия: {version}</option>}
                <VersionOptions versions={versions} />
              </select>
            </label>
            <p id="topic-version-hint" className="version-hint muted">
              {gameVersions.updatedAt ? `Только версии ${edition}. При смене издания выберите версию заново.` : "Загрузка списка версий…"}
            </p>
            {invalidVersion && <p id="topic-version-error" className="field-error" role="alert">
              Такой версии нет в списке {edition}. Выберите другую или «Не указана».
            </p>}
          </div>
        </div>
        <fieldset>
          <legend>
            Теги <small className="muted">до 5</small>
          </legend>
          <div className="tag-options">
            {tags.map((t) => (
              <label key={t.tag_id} className="check-tag">
                <input
                  type="checkbox"
                  checked={selected.includes(t.tag_id)}
                  disabled={
                    !selected.includes(t.tag_id) && selected.length >= 5
                  }
                  onChange={(e) =>
                    update({
                      selected: e.target.checked
                        ? [...selected, t.tag_id]
                        : selected.filter((x) => x !== t.tag_id),
                    })
                  }
                />
                {t.name}
              </label>
            ))}
          </div>
        </fieldset>
        <h2 className="editor-title">Первое сообщение</h2>
        <Editor
          key={editorRevision}
          initial={draft.body}
          initialUploads={draft.uploads}
          onDraftChange={saveEditor}
          onValidate={validate}
          submitLabel="Опубликовать тему"
          onSubmit={submit}
        />
        <div className="draft-note">
          <small className="muted">Черновик сохраняется в этой вкладке.</small>
          <button type="button" className="text-button" onClick={discard}>
            Удалить черновик
          </button>
        </div>
      </section>
    </>
  );
}
function MessageCard({
  message,
  depth,
  initialId,
  closed,
  onReply,
  onChange,
  replyCount,
  expanded,
  onToggleReplies,
}: {
  message: Message;
  depth: number;
  initialId: number;
  closed: boolean;
  onReply: (m: Message) => void;
  onChange: () => void;
  replyCount: number;
  expanded: boolean;
  onToggleReplies: () => void;
}) {
  const { user } = useContext(Auth),
    toast = useContext(Toast),
    [editing, setEditing] = useState(false),
    [report, setReport] = useState(false),
    [busy, setBusy] = useState(false),
    [showEmoji, setShowEmoji] = useState(false);
  const own = message.author_id === user?.user_id,
    participant = Boolean(user && !user.admin_id),
    visible = message.status === "visible",
    isMod = ["moderator", "admin"].includes(user?.role_ref?.name || "");
  async function action(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      onChange();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reactions = [
    ...new Set(message.reaction_message_id_links.map((x) => x.emoji)),
  ];
  return (
    <>
      <article
        id={"message-" + message.message_id}
        className={"message-card" + (!visible ? " tombstone" : "")}
        style={{ marginLeft: `${Math.min(depth, 4) * 16}px` }}
      >
        {visible ? (
          <>
            <div className="message-heading">
              <UserLink user={message.author_ref!} />
              <time dateTime={message.created_at}>
                {date(message.created_at)}
              </time>
              <a
                className="message-anchor"
                href={"#message-" + message.message_id}
              >
                #{message.message_id}
              </a>
            </div>
            {message.parent_message_id && (
              <p className="reply-context">
                <Link to={`?message=${message.parent_message_id}`}>
                  <Icon name="reply" /> Ответ на сообщение #
                  {message.parent_message_id}
                </Link>
              </p>
            )}
            {editing ? (
              <>
                <Editor
                  initial={message.body}
                  submitLabel="Сохранить"
                  onCancel={() => setEditing(false)}
                  onSubmit={async (body, upload_ids) => {
                    await api(
                      "/messages/" + message.message_id,
                      json("PATCH", { body, upload_ids }),
                    );
                    setEditing(false);
                    onChange();
                  }}
                />
                {message.attachment_message_id_links.map((a) => (
                  <div className="upload-chip" key={a.attachment_id}>
                    <span>{a.file_name}</span>
                    <button
                      className="icon"
                      aria-label={`Удалить вложение ${a.file_name}`}
                      onClick={() => {
                        if (confirm("Удалить это вложение?"))
                          action(() =>
                            api(
                              "/attachments/" + a.attachment_id,
                              json("DELETE"),
                            ),
                          );
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </>
            ) : (
              <>
                <div className="markdown">
                  <SafeMarkdown body={message.body} />
                </div>
                <div className="attachments">
                  {message.attachment_message_id_links.map((a) => (
                    <AttachmentLink key={a.attachment_id} file={a} />
                  ))}
                </div>
              </>
            )}
            {message.updated_at && (
              <small className="muted">
                Изменено {date(message.updated_at)}
              </small>
            )}
            <div className="message-actions">
              <div className="reactions">
                {reactions.map((emoji) => {
                  const entries = message.reaction_message_id_links.filter(
                    (x) => x.emoji === emoji,
                  );
                  return user && participant ? (
                    <button
                      disabled={busy}
                      className={
                        "reaction" +
                        (entries.some((x) => x.user_id === user.user_id)
                          ? " reacted"
                          : "")
                      }
                      key={emoji}
                      aria-pressed={entries.some(
                        (x) => x.user_id === user.user_id,
                      )}
                      onClick={() =>
                        action(() =>
                          api(
                            "/messages/" + message.message_id + "/reactions",
                            json("POST", { emoji }),
                          ),
                        )
                      }
                    >
                      {emoji} {entries.length}
                    </button>
                  ) : (
                    <span className="reaction" key={emoji}>
                      {emoji} {entries.length}
                    </span>
                  );
                })}
                {participant && (
                  <button
                    className="icon"
                    aria-label="Добавить реакцию"
                    aria-expanded={showEmoji}
                    onClick={() => setShowEmoji(!showEmoji)}
                  >
                    ☺＋
                  </button>
                )}
                {participant && showEmoji && (
                  <Modal title="Добавить реакцию" className="emoji-dialog" onClose={() => setShowEmoji(false)}>
                    <Suspense fallback={<p role="status">Загрузка эмодзи…</p>}>
                      <EmojiPicker busy={busy} onSelect={(emoji) => {
                        setShowEmoji(false);
                        action(() => api(
                          "/messages/" + message.message_id + "/reactions",
                          json("POST", { emoji }),
                        ));
                      }} />
                    </Suspense>
                  </Modal>
                )}
              </div>
              <div className="button-row">
                {!closed && participant && (
                  <button
                    className="text-button"
                    onClick={() => onReply(message)}
                  >
                    <Icon name="reply" /> Ответить
                  </button>
                )}
                <details
                  className="message-menu"
                  onClick={(e) => {
                    if ((e.target as Element).closest("button"))
                      e.currentTarget.open = false;
                  }}
                >
                  <summary aria-label="Действия с сообщением">⋯</summary>
                  <div>
                    {own && !closed && (
                      <button onClick={() => setEditing(true)}>
                        Редактировать
                      </button>
                    )}
                    {own && !closed && message.message_id !== initialId && (
                      <button
                        className="danger-text"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Удалить ваше сообщение? Ответы других игроков сохранятся.",
                            )
                          )
                            action(() =>
                              api(
                                "/messages/" + message.message_id,
                                json("DELETE"),
                              ),
                            );
                        }}
                      >
                        Удалить
                      </button>
                    )}
                    {!own && participant && (
                      <button onClick={() => setReport(true)}>
                        Пожаловаться
                      </button>
                    )}
                    {isMod && visible && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() =>
                            action(() =>
                              api(
                                `/mod/messages/${message.message_id}/status`,
                                json("PATCH", {
                                  status: "hidden",
                                  reason: "Проверка модератора",
                                }),
                              ),
                            )
                          }
                        >
                          Скрыть сообщение
                        </button>
                        <button
                          className="danger-text"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                "Удалить сообщение из публичного доступа?",
                              )
                            )
                              action(() =>
                                api(
                                  `/mod/messages/${message.message_id}/status`,
                                  json("PATCH", {
                                    status: "deleted",
                                    reason: "Удалено модератором",
                                  }),
                                ),
                              );
                          }}
                        >
                          Удалить сообщение
                        </button>
                      </>
                    )}
                  </div>
                </details>
              </div>
            </div>
          </>
        ) : (
          <>
            <p>
              {message.status === "hidden"
                ? "Сообщение скрыто модератором."
                : "Сообщение удалено. Ответы сохранены."}
            </p>
            {isMod && message.body && (
              <blockquote className="moderation-preview">{message.body}</blockquote>
            )}
            {isMod && ["hidden", "deleted"].includes(message.status) && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  action(() =>
                    api(
                      `/mod/messages/${message.message_id}/status`,
                      json("PATCH", {
                        status: "visible",
                        reason: "Восстановлено модератором",
                      }),
                    ),
                  )
                }
              >
                Восстановить
              </button>
            )}
          </>
        )}
        {replyCount > 0 && (
          <button
            className="text-button thread-toggle"
            aria-expanded={expanded}
            aria-controls={"replies-" + message.message_id}
            onClick={onToggleReplies}
          >
            <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
            {expanded ? "Свернуть ответы" : "Показать ответы"} ({replyCount})
          </button>
        )}
      </article>
      {report && (
        <Report
          type="message"
          id={message.message_id}
          onClose={() => setReport(false)}
        />
      )}
    </>
  );
}
function TopicPage() {
  const { id } = useParams(),
    { user } = useContext(Auth),
    { categories } = useContext(Catalog),
    toast = useContext(Toast),
    nav = useNavigate(),
    [params, setParams] = useSearchParams(),
    [rev, setRev] = useState(0),
    [report, setReport] = useState(false),
    [moveCategory, setMoveCategory] = useState(""),
    [reply, setReply] = useState<Message | null>(null),
    [expandedMessages, setExpandedMessages] = useState<Set<number>>(new Set()),
    [busy, setBusy] = useState(false);
  const composer = useRef<HTMLDivElement>(null),
    target = params.get("message");
  const { data, error, loading } = useLoad<
    Thread & { initial_message_id: number }
  >(`/topics/${id}?page=${params.get("page") || 1}`, rev);
  const refresh = useCallback(() => setRev((v) => v + 1), []);
  useEffect(() => {
    setExpandedMessages(new Set());
  }, [id]);
  useEffect(() => {
    if (!data || !target) return;
    const messages = new Map(data.messages.map((m) => [m.message_id, m]));
    const ancestors: number[] = [];
    let parent = messages.get(Number(target))?.parent_message_id;
    while (parent && !ancestors.includes(parent)) {
      ancestors.push(parent);
      parent = messages.get(parent)?.parent_message_id;
    }
    if (ancestors.length)
      setExpandedMessages((previous) => new Set([...previous, ...ancestors]));
  }, [data, target]);
  useEffect(() => {
    let current = true;
    if (target)
      api<{ page: number }>(`/topics/${id}/locate/${target}`)
        .then((d) => {
          if (!current) return;
          setParams(
            (p) => {
              const n = new URLSearchParams(p);
              n.set("page", String(d.page));
              return n;
            },
            { replace: true },
          );
        })
        .catch((e) => toast(e.message));
    return () => {
      current = false;
    };
  }, [id, target]);
  useEffect(() => {
    if (data && !loading && target) {
      const t = setTimeout(
        () =>
          document
            .getElementById("message-" + target)
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        100,
      );
      return () => clearTimeout(t);
    }
  }, [data, loading, target]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      refresh();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const topic = data.topic,
    closed = topic.status === "closed",
    readOnly = Boolean(user?.admin_id) || ["closed", "hidden", "deleted"].includes(topic.status);
  const byParent = new Map<number | null, Message[]>();
  for (const m of data.messages) {
    const a = byParent.get(m.parent_message_id) || [];
    a.push(m);
    byParent.set(m.parent_message_id, a);
  }
  const replyCounts = new Map<number, number>();
  function countReplies(messageId: number): number {
    if (replyCounts.has(messageId)) return replyCounts.get(messageId)!;
    const count = (byParent.get(messageId) || []).reduce(
      (total, child) => total + 1 + countReplies(child.message_id),
      0,
    );
    replyCounts.set(messageId, count);
    return count;
  }
  function tree(parent: number | null, depth = 0): React.ReactNode {
    return (byParent.get(parent) || []).map((m) => (
      <React.Fragment key={m.message_id}>
        <MessageCard
          message={m}
          depth={depth}
          initialId={data!.initial_message_id}
          closed={readOnly}
          replyCount={countReplies(m.message_id)}
          expanded={expandedMessages.has(m.message_id)}
          onToggleReplies={() =>
            setExpandedMessages((previous) => {
              const next = new Set(previous);
              if (next.has(m.message_id)) next.delete(m.message_id);
              else next.add(m.message_id);
              return next;
            })
          }
          onChange={refresh}
          onReply={(m) => {
            setReply(m);
            setTimeout(
              () =>
                composer.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "center",
                }),
              30,
            );
          }}
        />
        {countReplies(m.message_id) > 0 && (
          <div
            id={"replies-" + m.message_id}
            hidden={!expandedMessages.has(m.message_id)}
          >
            {expandedMessages.has(m.message_id) &&
              tree(m.message_id, depth + 1)}
          </div>
        )}
      </React.Fragment>
    ));
  }
  return (
    <>
      <div className="sr-only">
        <Link to="/forum">Форум</Link> /{" "}
        <Link to={`/category/${topic.category_ref.category_id}`}>
          {topic.category_ref.name}
        </Link>{" "}
        / Тема
      </div>
      <section className="topic-header">
        <h1>{topic.title}</h1>
        <div className="topic-controls">
          {user && !user.admin_id && (
            <>
              <button
                disabled={busy}
                className={data.bookmarked ? "primary" : "secondary"}
                aria-pressed={data.bookmarked}
                onClick={() =>
                  action(() =>
                    api(
                      `/topics/${id}/bookmark`,
                      json("PUT", { active: !data.bookmarked }),
                    ),
                  )
                }
              >
                <Icon name="bookmark" />{" "}
                <span className="sr-only">
                  {data.bookmarked ? "В закладках" : "В закладки"}
                </span>
              </button>
              <button
                disabled={busy}
                className={data.subscribed ? "primary" : "secondary"}
                aria-pressed={data.subscribed}
                onClick={() =>
                  action(() =>
                    api(
                      `/topics/${id}/subscription`,
                      json("PUT", { active: !data.subscribed }),
                    ),
                  )
                }
              >
                <Icon name="bell" />{" "}
                <span className="sr-only">
                  {data.subscribed ? "Вы следите за темой" : "Следить за темой"}
                </span>
              </button>
              <details
                className="message-menu"
                onClick={(e) => {
                  if ((e.target as Element).closest("button"))
                    e.currentTarget.open = false;
                }}
              >
                <summary>
                  ⋯ <span className="sr-only">Действия с темой</span>
                </summary>
                <div>
                  {topic.author_id === user?.user_id && (
                    <>
                      <button
                        onClick={() => {
                          const title = prompt(
                            "Новое название темы",
                            topic.title,
                          );
                          if (title)
                            action(() =>
                              api(`/topics/${id}`, json("PATCH", { title })),
                            );
                        }}
                      >
                        Изменить заголовок
                      </button>
                      <button
                        className="danger-text"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Удалить тему вместе со всеми сообщениями из публичного доступа?",
                            )
                          )
                            action(async () => {
                              await api(`/topics/${id}`, json("DELETE"));
                              nav("/");
                            });
                        }}
                      >
                        Удалить тему
                      </button>
                    </>
                  )}
                  {user && topic.author_id !== user.user_id && (
                    <button onClick={() => setReport(true)}>
                      Пожаловаться
                    </button>
                  )}
                </div>
              </details>
            </>
          )}
          {["moderator", "admin"].includes(user?.role_ref?.name || "") && (
            <details className="message-menu staff-topic-menu">
              <summary>Управление</summary>
              <div>
                <button
                  disabled={busy}
                  onClick={() =>
                    action(() =>
                      api(
                        `/mod/topics/${id}/pin`,
                        json("PATCH", { pinned: !topic.is_pinned }),
                      ),
                    )
                  }
                >
                  {topic.is_pinned ? "Открепить" : "Закрепить"}
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    action(() =>
                      api(
                        `/mod/topics/${id}/status`,
                        json("PATCH", { status: closed ? "open" : "closed" }),
                      ),
                    )
                  }
                >
                  {closed ? "Открыть тему" : "Закрыть тему"}
                </button>
                <label>
                  Переместить в категорию
                  <select value={moveCategory} onChange={(e) => setMoveCategory(e.target.value)}>
                    <option value="">Выберите категорию</option>
                    {categories.filter((c) => c.category_id !== topic.category_ref.category_id).map((c) => (
                      <option key={c.category_id} value={c.category_id}>{c.name}</option>
                    ))}
                  </select>
                </label>
                <button disabled={busy || !moveCategory} onClick={() => action(async () => {
                  await api(`/mod/topics/${id}/category`, json("PATCH", { category_id: Number(moveCategory) }));
                  setMoveCategory("");
                })}>Переместить тему</button>
                <button
                  disabled={busy}
                  onClick={() =>
                    action(() =>
                      api(
                        `/mod/topics/${id}/status`,
                        json("PATCH", {
                          status: topic.status === "hidden" ? "open" : "hidden",
                          reason: "Изменено модератором",
                        }),
                      ),
                    )
                  }
                >
                  {topic.status === "hidden"
                    ? "Восстановить тему"
                    : "Скрыть тему"}
                </button>
                <button
                  className="danger-text"
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Удалить тему из публичного доступа?"))
                      action(async () => {
                        await api(
                          `/mod/topics/${id}/status`,
                          json("PATCH", {
                            status: "deleted",
                            reason: "Удалено модератором",
                          }),
                        );
                        nav("/forum");
                      });
                  }}
                >
                  Удалить тему
                </button>
              </div>
            </details>
          )}
        </div>
      </section>
      <div className="topic-layout">
        <div>
          <div className="thread-label">
            <h2>Обсуждение</h2>
            <span className="muted">
              Сообщений: {topic._count.message_topic_id_links}
            </span>
          </div>
          <section className="message-list" aria-label="Сообщения темы">
            {tree(null)}
          </section>
          <Pages
            {...data}
            label="Страницы ответов"
            onChange={(page) => {
              const p = new URLSearchParams();
              p.set("page", String(page));
              setParams(p);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
          {readOnly ? (
            <div className="panel padded muted">
              {user?.admin_id ? "Аккаунт администратора используется только для управления форумом." : "Тема закрыта для новых сообщений."}
            </div>
          ) : user ? (
            <section ref={composer} className="panel padded composer">
              <h2>
                {reply
                  ? "Ответ игроку " + reply.author_ref?.username
                  : "Присоединиться к обсуждению"}
              </h2>
              {reply && (
                <div className="reply-banner">
                  <span>
                    <Icon name="reply" /> Сообщение #{reply.message_id}:{" "}
                    {reply.body.slice(0, 120)}
                  </span>
                  <button
                    className="icon"
                    aria-label="Отменить ответ"
                    onClick={() => setReply(null)}
                  >
                    ×
                  </button>
                </div>
              )}
              <Editor
                submitLabel="Отправить ответ"
                onSubmit={async (body, upload_ids) => {
                  const m = await api<{ message_id: number }>(
                    `/topics/${id}/messages`,
                    json("POST", {
                      body,
                      upload_ids,
                      parent_message_id: reply?.message_id ?? null,
                    }),
                  );
                  setReply(null);
                  const located = await api<{ page: number }>(
                    `/topics/${id}/locate/${m.message_id}`,
                  );
                  setParams({
                    page: String(located.page),
                    message: String(m.message_id),
                  });
                  refresh();
                }}
              />
            </section>
          ) : (
            <section className="panel padded composer">
              <p>Чтобы ответить или пожаловаться, войдите в аккаунт.</p>
              <Link className="primary" to="/auth">
                Войти
              </Link>
            </section>
          )}
        </div>
        <aside className="topic-aside">
          <h2>Об обсуждении</h2>
          <p>
            <Icon name="cube" />
            <Link to={"/category/" + topic.category_ref.category_id}>
              {topic.category_ref.name}
            </Link>
          </p>
          <p>
            <Icon name="user" />
            <Link to={"/users/" + topic.author_id}>
              {topic.author_ref.username}
            </Link>
          </p>
          <p>
            <Icon name="chat" />
            {topic._count.message_topic_id_links}{" "}
            {noun(
              topic._count.message_topic_id_links,
              "сообщение",
              "сообщения",
              "сообщений",
            )}
          </p>
          <p className="muted">
            {topic.edition}
            {topic.game_version ? " · " + topic.game_version : ""}
          </p>
          {!user?.admin_id && <Link className="text-button" to={user ? "/new" : "/auth"}>
            {user ? "Создать тему" : "Войти, чтобы создать тему"}
          </Link>}
        </aside>
      </div>
      {report && (
        <Report
          type="topic"
          id={topic.topic_id}
          onClose={() => setReport(false)}
        />
      )}
    </>
  );
}
function Profile({ self = false }: { self?: boolean }) {
  const { user, setUser } = useContext(Auth),
    nav = useNavigate(),
    { id } = useParams(),
    toast = useContext(Toast),
    [rev, setRev] = useState(0),
    [profileParams, setProfileParams] = useSearchParams(),
    { data, error, loading } = useLoad<User>(
      self ? "/me" : "/users/" + id,
      rev,
    ),
    [signingOut, setSigningOut] = useState(false),
    [editing, setEditing] = useState(false),
    [report, setReport] = useState(false),
    authored = useLoad<List<Topic>>(
      data
        ? "/topics?author=" +
            data.user_id +
            "&page=" +
            (profileParams.get("page") || "1")
        : "/topics?",
    );
  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api("/auth/logout", json("POST"));
      setUser(null);
      nav("/", { replace: true });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSigningOut(false);
    }
  }
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const mine = data.user_id === user?.user_id;
  return (
    <>
      <div className="page-heading">
        <h1>{mine ? "Мой профиль" : "Профиль игрока"}</h1>
        {mine && (
          <button type="button" className="secondary" onClick={logout} disabled={signingOut} aria-label="Выйти из аккаунта">
            <Icon name="logout" />
            {signingOut ? "Выходим…" : "Выйти из аккаунта"}
          </button>
        )}
      </div>
      <section className="panel profile-card">
        <Avatar user={data} size="large" />
        <div>
          <p className="eyebrow">ИГРОК СООБЩЕСТВА</p>
          <h1>{data.username}</h1>
          <p className="muted">
            На форуме с {data.registered_at ? date(data.registered_at) : "—"}
          </p>
        </div>
        {mine ? (
          <button className="secondary" onClick={() => setEditing(true)}>
            Редактировать профиль
          </button>
        ) : !user?.admin_id ? (
          <button className="secondary" onClick={() => setReport(true)}>
            Пожаловаться
          </button>
        ) : null}
      </section>
      <p className="profile-bio">
        {data.bio || "Игрок пока ничего не рассказал о себе."}
      </p>
      <div className="tabs profile-tabs">
        <button className="selected">
          <Icon name="chat" /> Темы игрока
        </button>
        {mine && (
          <>
            <Link to="/bookmarks">
              <Icon name="bookmark" /> Закладки
            </Link>
            <Link to="/notifications">
              <Icon name="bell" /> Уведомления
            </Link>
          </>
        )}
      </div>
      <section className="profile-topics">
        <ErrorBox error={authored.error} />
        {authored.loading ? (
          <Loading />
        ) : authored.data?.items.length ? (
          authored.data.items.map((t) => (
            <TopicRow key={t.topic_id} topic={t} />
          ))
        ) : (
          <Empty>Игрок ещё не создал ни одной темы.</Empty>
        )}
      </section>
      {authored.data && (
        <Pages
          {...authored.data}
          onChange={(page) => setProfileParams({ page: String(page) })}
        />
      )}
      {editing && (
        <EditProfile
          user={data}
          onClose={() => setEditing(false)}
          onSave={(updated) => {
            setUser(updated);
            setEditing(false);
            setRev((v) => v + 1);
            toast("Профиль обновлён");
          }}
        />
      )}
      {report && (
        <Report
          type="user"
          id={data.user_id}
          onClose={() => setReport(false)}
        />
      )}
    </>
  );
}
function EditProfile({
  inline = false,
  user,
  onClose,
  onSave,
}: {
  inline?: boolean;
  user: User;
  onClose: () => void;
  onSave: (u: User) => void;
}) {
  const [username, setUsername] = useState(user.username),
    [bio, setBio] = useState(user.bio || ""),
    [avatar, setAvatar] = useState<string | null | undefined>(),
    [preview, setPreview] = useState(user.avatar_url),
    [cropFile, setCropFile] = useState<File | null>(null),
    [cropUrl, setCropUrl] = useState<string | null>(null),
    [cropZoom, setCropZoom] = useState(1),
    [cropX, setCropX] = useState(50),
    [cropY, setCropY] = useState(50),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false);
  const cropPreview = useRef<HTMLImageElement>(null);
  useEffect(
    () => () => {
      if (cropUrl) URL.revokeObjectURL(cropUrl);
    },
    [cropUrl],
  );
  function chooseAvatar(file?: File) {
    if (!file) return;
    setError("");
    if (file.size > 10 * 1024 * 1024) return setError("Максимум 10 МБ");
    if (!file.type.startsWith("image/"))
      return setError("Выберите изображение");
    if (cropUrl) URL.revokeObjectURL(cropUrl);
    const url = URL.createObjectURL(file);
    setCropFile(file);
    setCropUrl(url);
    setPreview(url);
    setCropZoom(1);
    setCropX(50);
    setCropY(50);
  }
  async function croppedAvatar() {
    const source = cropPreview.current;
    if (!source) throw new Error("Выберите изображение");
    if (!source.complete || !source.naturalWidth) {
      try {
        await source.decode();
      } catch {
        throw new Error("Не удалось прочитать изображение");
      }
    }
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Не удалось подготовить миниатюру");
    const base = Math.max(
      size / source.naturalWidth,
      size / source.naturalHeight,
    );
    const scale = base * cropZoom;
    const width = source.naturalWidth * scale;
    const height = source.naturalHeight * scale;
    const left = -(width - size) * (cropX / 100);
    const top = -(height - size) * (cropY / 100);
    ctx.drawImage(source, left, top, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) =>
          value
            ? resolve(value)
            : reject(new Error("Не удалось создать миниатюру")),
        "image/webp",
        0.9,
      ),
    );
    return new File([blob], "avatar.webp", { type: "image/webp" });
  }
  async function uploadAvatar() {
    const f = new FormData();
    f.append("file", await croppedAvatar());
    const result = await api<Upload>("/uploads", { method: "POST", body: f });
    return result;
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setUploading(!!cropFile);
    setError("");
    try {
      let avatarId = avatar;
      if (cropFile) {
        const result = await uploadAvatar();
        avatarId = result.upload_id;
        setAvatar(result.upload_id);
        setPreview(result.url);
      }
      onSave(
        await api<User>(
          "/me",
          json("PATCH", { username, bio, avatar_upload_id: avatarId }),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setUploading(false);
    }
  }
  const form = (
    <form onSubmit={save}>
      <ErrorBox error={error} />
      <div className="avatar-editor">
        {cropUrl ? (
          <div
            className="avatar-crop-preview"
            aria-label="Предпросмотр миниатюры"
          >
            <img
              ref={cropPreview}
              src={cropUrl}
              alt=""
              style={{
                objectPosition: `${cropX}% ${cropY}%`,
                transform: `scale(${cropZoom})`,
              }}
            />
          </div>
        ) : (
          <Avatar user={{ ...user, avatar_url: preview }} size="large" />
        )}
        <label>
          Изображение профиля
          <input
            type="file"
            accept=".png,.jpg,.jpeg,.webp"
            disabled={uploading || busy}
            onChange={(e) => chooseAvatar(e.target.files?.[0])}
          />
        </label>
        <button
          className="text-button"
          type="button"
          disabled={!preview && !cropUrl}
          onClick={() => {
            setAvatar(null);
            setPreview(null);
            setCropFile(null);
            if (cropUrl) URL.revokeObjectURL(cropUrl);
            setCropUrl(null);
          }}
        >
          Удалить аватар
        </button>
      </div>
      {cropUrl && (
        <fieldset className="avatar-crop-controls">
          <legend>Настройка миниатюры</legend>
          <label>
            Масштаб
            <input
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={cropZoom}
              onChange={(e) => setCropZoom(Number(e.target.value))}
            />
          </label>
          <label>
            По горизонтали
            <input
              type="range"
              min="0"
              max="100"
              value={cropX}
              onChange={(e) => setCropX(Number(e.target.value))}
            />
          </label>
          <label>
            По вертикали
            <input
              type="range"
              min="0"
              max="100"
              value={cropY}
              onChange={(e) => setCropY(Number(e.target.value))}
            />
          </label>
          <p className="muted">
            Кадрирование применится при сохранении профиля.
          </p>
        </fieldset>
      )}
      <label>
        Ник
        <input
          required
          minLength={3}
          maxLength={50}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </label>
      <label>
        О себе
        <textarea
          aria-label="О себе"
          rows={5}
          maxLength={2000}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
        />
      </label>
      <button disabled={busy || uploading} className="primary">
        {busy || uploading ? "Подождите…" : "Сохранить изменения"}
      </button>
    </form>
  );
  return inline ? (
    <section className="inline-profile-form">{form}</section>
  ) : (
    <Modal title="Редактировать профиль" onClose={onClose}>
      {form}
    </Modal>
  );
}
function Help() {
  const { categories } = useContext(Catalog),
    settings = useContext(ForumSettingsContext);
  const help = categories.find((c) => c.name === "Помощь игрокам");
  const typeLabels: Record<string, string> = {
    "image/png": "PNG",
    "image/jpeg": "JPEG",
    "image/gif": "GIF",
    "image/webp": "WebP",
    "application/pdf": "PDF",
    "application/zip": "ZIP",
    "text/plain": "TXT в UTF-8",
  };
  const allowedTypes = settings.allowed_file_types
    .map((type) => typeLabels[type])
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ПОЛЕЗНО ЗНАТЬ</p>
          <h1>Правила и помощь</h1>
        </div>
      </div>
      <section className="panel padded help-page">
        <h2>Как пользоваться форумом</h2>
        <p>
          Выберите категорию и создайте тему с понятным заголовком. Укажите
          издание и версию Minecraft — так другим игрокам будет проще вам
          помочь.
        </p>
        <p>
          Кнопка «Ответить» создаёт ответ на конкретное сообщение. Вложенность
          ограничена 20 уровнями. В редакторе доступны Markdown, списки, ссылки
          и блоки кода.
        </p>
        <h2>Ваши материалы</h2>
        <p>
          Вы можете изменять и удалять собственные сообщения в открытой теме.
          Ответы других игроков сохраняются: вместо удалённого сообщения
          показывается отметка. Первое сообщение можно удалить только вместе со
          всей темой. Собственную тему можно удалить независимо от наличия
          ответов; она станет недоступной для остальных игроков.
        </p>
        <h2>Файлы и изображения</h2>
        <p>
          До {settings.max_attachments_per_message} вложений к сообщению, размер
          каждого — не более {settings.max_file_size_mb} МБ. Разрешены:{" "}
          {allowedTypes || "загрузка файлов временно отключена"}. SVG, HTML и
          исполняемые файлы не принимаются. Архивы и документы скачиваются, а не
          выполняются на сайте.
        </p>
        <h2>Уведомления и жалобы</h2>
        <p>
          Подпишитесь на тему, чтобы получать уведомления о новых сообщениях.
          Ответы на ваши сообщения также создают уведомления. Закладки позволяют
          сохранить тему без подписки.
        </p>
        <p>
          Пожаловаться можно на тему, сообщение или игрока. Модераторы
          рассматривают жалобы, скрывают и восстанавливают материалы, а
          администраторы управляют ролями и словарём автопроверки.
        </p>
        <h2>Нужна помощь с игрой?</h2>
        <p>
          Опишите проблему, версию игры и шаги, после которых она возникает.
        </p>
        {help && (
          <Link className="secondary" to={"/category/" + help.category_id}>
            Открыть раздел помощи
          </Link>
        )}
        <h2>Служба поддержки</h2>
        <p>Для технических вопросов отправьте личное обращение сотрудникам. Ответы доступны в истории обращений; пароли и коды входа прикладывать нельзя.</p>
        <Link className="secondary" to="/support">Обратиться в поддержку</Link>
        <p className="muted">Автоматическое восстановление пароля и email-рассылка не предусмотрены.</p>
      </section>
    </>
  );
}
function Notifications() {
  const [params, setParams] = useSearchParams(),
    [rev, setRev] = useState(0),
    toast = useContext(Toast),
    nav = useNavigate(),
    { data, error, loading } = useLoad<List<Notice> & { unread: number }>(
      "/notifications?" + params,
      rev,
    ),
    [busy, setBusy] = useState(false);
  async function read(n: Notice) {
    try {
      await api(`/notifications/${n.notification_id}/read`, json("PATCH"));
      setRev((v) => v + 1);
      window.dispatchEvent(new Event("notifications-updated"));
      if (n.topic_id)
        nav(
          `/topics/${n.topic_id}` +
            (n.message_id ? "?message=" + n.message_id : ""),
        );
    } catch (e) {
      toast((e as Error).message);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ОСТАВАЙТЕСЬ НА СВЯЗИ</p>
          <h1>Уведомления</h1>
          <p className="muted">Новые ответы в ваших обсуждениях и подписках.</p>
        </div>
        <button
          disabled={busy || !data?.unread}
          className="secondary"
          onClick={async () => {
            setBusy(true);
            try {
              await api("/notifications/read-all", json("POST"));
              setRev((v) => v + 1);
              window.dispatchEvent(new Event("notifications-updated"));
            } catch (e) {
              toast((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Прочитать все
        </button>
      </div>
      <section className="panel">
        <ErrorBox error={error} />
        {loading ? (
          <Loading />
        ) : data?.items.length ? (
          data.items.map((n) => (
            <button
              className={"notice" + (!n.read_at ? " unread" : "")}
              key={n.notification_id}
              onClick={() => read(n)}
            >
              <span className="notice-symbol">
                <Icon name="reply" />
              </span>
              <span>
                <b>
                  {n.topic_ref
                    ? n.type === "reply"
                      ? "Вам ответили"
                      : "Новое сообщение в подписке"
                    : "Тема больше недоступна"}
                </b>
                <span>
                  {n.topic_ref?.title || "Уведомление о недоступном обсуждении"}
                </span>
                <time>{date(n.created_at)}</time>
              </span>
              {!n.read_at && (
                <span className="unread-dot" aria-label="Не прочитано" />
              )}
            </button>
          ))
        ) : (
          !error && (
            <Empty>
              Новых событий пока нет. Подпишитесь на интересные темы.
            </Empty>
          )
        )}
        {data && (
          <Pages
            {...data}
            onChange={(page) => setParams({ page: String(page) })}
          />
        )}
      </section>
    </>
  );
}
initializeTheme();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

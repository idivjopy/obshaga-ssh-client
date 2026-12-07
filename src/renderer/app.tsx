import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Plus,
  Folder,
  FolderPlus,
  Server,
  Search,
  Star,
  MoreHorizontal,
  Play,
  Pencil,
  Copy,
  Trash2,
  ShieldCheck,
  Settings as SettingsIcon,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Upload,
  Download,
  Terminal,
  Zap,
  ArrowDownUp,
  ChevronDown,
  KeyRound,
} from "lucide-react";
import { ProfileDialog, ChallengeDialog, TextDialog, Modal } from "./dialogs";
import { Workspace, statusText, sizeText } from "./workspace";
import { outputHandlers } from "./terminal";
import type {
  Challenge,
  Folder as FolderType,
  Library,
  Profile,
  ProfileInput,
  SessionInfo,
  Transfer,
} from "../shared/contracts";

const defaultLibrary: Library = {
  version: 1,
  profiles: [],
  folders: [],
  settings: {
    theme: "system",
    appearance: "graphite",
    fontSize: 14,
    commandHints: true,
  },
};
export function App() {
  const [library, setLibrary] = useState<Library>(defaultLibrary);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const colorScheme =
    library.settings.theme === "system"
      ? systemDark
        ? "dark"
        : "light"
      : library.settings.theme;
  const [loaded, setLoaded] = useState(false);
  const [fatal, setFatal] = useState("");
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null);
  const [profileDialog, setProfileDialog] = useState<{
    profile?: Profile;
    quick: boolean;
  } | null>(null);
  const [folderDialog, setFolderDialog] = useState<{
    folder?: FolderType;
  } | null>(null);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [notification, setNotification] = useState("");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const [leftVisible, setLeftVisible] = useState(true);
  const [rightVisible, setRightVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [transfersOpen, setTransfersOpen] = useState(false);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [sidebarWidth, setSidebarWidth] = useState(240);
  const [fileWidth, setFileWidth] = useState(320);
  const dirty = useRef(new Map<string, boolean>());
  const [dirtyRevision, setDirtyRevision] = useState(0);
  const notificationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const notify = useCallback((message: string) => {
    setNotification(
      message.replace(/^Error invoking remote method '[^']+': Error: /, ""),
    );
    clearTimeout(notificationTimer.current);
    notificationTimer.current = setTimeout(() => setNotification(""), 10000);
  }, []);
  const settingsRef = useRef(library.settings);
  settingsRef.current = library.settings;
  useEffect(() => {
    if (!loaded || fatal) return;
    const timer = setTimeout(() => {
      void window.ssh
        .settings({
          ...settingsRef.current,
          layout: {
            sidebarWidth: Math.round(sidebarWidth),
            fileWidth: Math.round(fileWidth),
            showConnections: leftVisible,
            showFiles: rightVisible,
          },
        })
        .then((data) =>
          setLibrary((current) => ({ ...current, settings: data.settings })),
        )
        .catch((e) => notify(e.message));
    }, 500);
    return () => clearTimeout(timer);
  }, [
    loaded,
    fatal,
    sidebarWidth,
    fileWidth,
    leftVisible,
    rightVisible,
    notify,
  ]);
  const upsert = (session: SessionInfo) =>
    setSessions((current) =>
      current.some((s) => s.id === session.id)
        ? current.map((s) => (s.id === session.id ? session : s))
        : [...current, session],
    );
  useEffect(() => {
    const off = window.ssh.onEvent((event) => {
      if (event.kind === "data")
        outputHandlers.get(event.sessionId)?.(new Uint8Array(event.data));
      else if (event.kind === "session") upsert(event.session);
      else if (event.kind === "challenge")
        setChallenges((current) => [...current, event.challenge]);
      else if (event.kind === "challengeClosed")
        setChallenges((current) => current.filter((c) => c.id !== event.id));
      else if (event.kind === "transfer") {
        setTransfers((current) =>
          [
            ...current.filter((t) => t.id !== event.transfer.id),
            event.transfer,
          ].slice(-100),
        );
        if (event.transfer.state === "done")
          notify(`Передача завершена: ${event.transfer.name}`);
        if (event.transfer.state === "failed")
          notify(event.transfer.error || "Ошибка передачи");
      }
    });
    void window.ssh
      .library()
      .then((data) => {
        setLibrary(data);
        const layout = data.settings.layout;
        if (layout) {
          setSidebarWidth(layout.sidebarWidth);
          setFileWidth(layout.fileWidth);
          setLeftVisible(layout.showConnections);
          setRightVisible(layout.showFiles);
        }
        setLoaded(true);
      })
      .catch((e) => {
        setFatal(e.message);
        setLoaded(true);
      });
    return () => {
      off();
      clearTimeout(notificationTimer.current);
    };
  }, [notify]);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(preference.matches);
    preference.addEventListener("change", update);
    update();
    return () => preference.removeEventListener("change", update);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = colorScheme;
    document.documentElement.dataset.appearance = library.settings.appearance;
  }, [colorScheme, library.settings.appearance]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if ([...dirty.current.values()].some(Boolean)) {
        event.preventDefault();
        event.returnValue = false;
      }
    };
    window.addEventListener("beforeunload", guard);
    void window.ssh
      .dirtyEditors([...dirty.current.values()].some(Boolean))
      .catch(() => {});
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirtyRevision]);
  const onDirty = useCallback((id: string, value: boolean) => {
    if (dirty.current.get(id) !== value) {
      dirty.current.set(id, value);
      setDirtyRevision((v) => v + 1);
    }
  }, []);
  const connect = async (profile: Profile, secret?: string) => {
    try {
      const saved = library.profiles.some((p) => p.id === profile.id);
      const session = await window.ssh.connect(
        saved
          ? { profileId: profile.id, secret }
          : { draft: { ...profile, secret, remember: false } },
      );
      upsert(session);
      setActiveId(session.id);
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const closeSession = async (id: string) => {
    if (
      dirty.current.get(id) &&
      !window.confirm(
        "В этой вкладке есть несохранённые файлы. Закрыть её и потерять изменения?",
      )
    )
      return;
    try {
      await window.ssh.closeSession(id);
      dirty.current.delete(id);
      setSessions((current) => current.filter((s) => s.id !== id));
      if (activeId === id) {
        const index = sessions.findIndex((s) => s.id === id);
        setActiveId(sessions[index + 1]?.id || sessions[index - 1]?.id || null);
      }
    } catch (e) {
      notify((e as Error).message);
    }
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || !event.ctrlKey) return;
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        const index = sessions.findIndex((s) => s.id === activeId);
        if (sessions.length)
          setActiveId(
            sessions[
              (index + (event.shiftKey ? -1 : 1) + sessions.length) %
                sessions.length
            ].id,
          );
      } else if (event.code === "KeyT") {
        event.preventDefault();
        event.stopPropagation();
        setProfileDialog({ quick: true });
      } else if (event.code === "KeyW" && activeId) {
        event.preventDefault();
        event.stopPropagation();
        void closeSession(activeId);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [sessions, activeId]);
  const active = sessions.find((s) => s.id === activeId);
  const selected = library.profiles.find((p) => p.id === selectedProfile);
  const running = transfers.filter((t) =>
    ["running", "queued"].includes(t.state),
  );
  const execute = (promise: Promise<unknown>) => {
    void promise.catch((e) => notify(e.message));
  };
  const profileRow = (profile: Profile) => (
    <div
      className={`profile-row ${selectedProfile === profile.id ? "selected" : ""}`}
      key={profile.id}
    >
      <button
        className="profile-open"
        onClick={() => setSelectedProfile(profile.id)}
        onDoubleClick={() => void connect(profile)}
        title={`${profile.username}@${profile.host}:${profile.port}`}
      >
        <Server size={17} />
        <span>
          <strong>{profile.name}</strong>
          <small>
            {profile.host}
            {profile.port !== 22 ? `:${profile.port}` : ""}
          </small>
        </span>
        {profile.favorite && <Star size={12} className="favorite" />}
      </button>
      <button
        aria-label={`Подключиться к ${profile.name}`}
        title="Открыть новую терминальную вкладку"
        onClick={() => void connect(profile)}
      >
        <Play size={13} />
      </button>
      <button
        aria-label={`Меню ${profile.name}`}
        onClick={() => {
          setSelectedProfile(profile.id);
          setMenu(menu === profile.id ? null : profile.id);
        }}
      >
        <MoreHorizontal size={15} />
      </button>
      {menu === profile.id && (
        <div className="profile-menu">
          <button
            onClick={() => {
              void connect(profile);
              setMenu(null);
            }}
          >
            <Plus size={14} />
            Новая вкладка
          </button>
          <button
            onClick={() => {
              setProfileDialog({ profile, quick: false });
              setMenu(null);
            }}
          >
            <Pencil size={14} />
            Изменить
          </button>
          <button
            onClick={() => {
              const { secretRef, ...copy } = profile;
              setProfileDialog({
                profile: {
                  ...copy,
                  id: crypto.randomUUID(),
                  name: profile.name + " — копия",
                },
                quick: false,
              });
              setMenu(null);
            }}
          >
            <Copy size={14} />
            Дублировать
          </button>
          <button
            onClick={() => {
              const { secretRef, ...input } = profile;
              execute(
                window.ssh
                  .saveProfile({
                    ...input,
                    favorite: !profile.favorite,
                    remember: !!secretRef,
                  })
                  .then(setLibrary),
              );
              setMenu(null);
            }}
          >
            <Star size={14} />
            {profile.favorite ? "Убрать из избранного" : "В избранное"}
          </button>
          <button
            onClick={() => {
              setMenu(null);
              if (
                window.confirm(
                  `Сбросить сохранённый ключ сервера ${profile.host}:${profile.port}? Сначала сверьте отпечаток с администратором.`,
                )
              )
                execute(
                  window.ssh
                    .forgetHost(profile.id)
                    .then(() =>
                      notify(
                        "Доверие сброшено. Следующее подключение запросит отпечаток.",
                      ),
                    ),
                );
            }}
          >
            <ShieldCheck size={14} />
            Сбросить доверие
          </button>
          <button
            className="danger"
            onClick={() => {
              setMenu(null);
              if (
                window.confirm(
                  `Удалить профиль «${profile.name}»? Файл SSH-ключа останется на диске.`,
                )
              )
                execute(window.ssh.deleteProfile(profile.id).then(setLibrary));
            }}
          >
            <Trash2 size={14} />
            Удалить профиль
          </button>
        </div>
      )}
    </div>
  );
  const matches = (p: Profile) =>
    `${p.name} ${p.host} ${p.username}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase());
  const renderFolder = (folder: FolderType): React.ReactNode => (
    <details className="connection-folder" key={folder.id} open>
      <summary>
        <Folder size={16} />
        <span>{folder.name}</span>
        <span className="folder-controls">
          <button
            title="Изменить папку"
            aria-label={`Изменить папку ${folder.name}`}
            onClick={(e) => {
              e.preventDefault();
              setFolderDialog({ folder });
            }}
          >
            <Pencil size={12} />
          </button>
          <button
            title="Удалить пустую папку"
            aria-label={`Удалить папку ${folder.name}`}
            onClick={(e) => {
              e.preventDefault();
              if (window.confirm(`Удалить пустую папку «${folder.name}»?`))
                execute(window.ssh.deleteFolder(folder.id).then(setLibrary));
            }}
          >
            <X size={12} />
          </button>
        </span>
      </summary>
      <div className="folder-contents">
        {library.folders
          .filter((f) => f.parentId === folder.id)
          .map(renderFolder)}
        {library.profiles
          .filter((p) => p.folderId === folder.id && matches(p))
          .sort(
            (a, b) =>
              Number(b.favorite) - Number(a.favorite) ||
              a.name.localeCompare(b.name),
          )
          .map(profileRow)}
      </div>
    </details>
  );
  const resizeSidebar = (event: React.PointerEvent) => {
    const start = event.clientX,
      width = sidebarWidth;
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) =>
      setSidebarWidth(Math.max(180, Math.min(420, width + e.clientX - start)));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
  };
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span>›_</span>
          <strong>SSH Client</strong>
        </div>
        <div className="header-actions">
          <button
            className="primary"
            disabled={!!fatal || !loaded}
            onClick={() => setProfileDialog({ quick: false })}
          >
            <Plus size={17} />
            Подключение
          </button>
          <button
            disabled={!!fatal || !loaded}
            onClick={() => setProfileDialog({ quick: true })}
          >
            <Zap size={16} />
            Быстро
          </button>
        </div>
        <div className="header-right">
          <button
            aria-label="Показать подключения"
            aria-pressed={leftVisible}
            onClick={() => setLeftVisible(!leftVisible)}
          >
            {leftVisible ? (
              <PanelLeftClose size={18} />
            ) : (
              <PanelLeftOpen size={18} />
            )}
          </button>
          <button
            aria-label="Показать файлы"
            aria-pressed={rightVisible}
            onClick={() => setRightVisible(!rightVisible)}
          >
            {rightVisible ? (
              <PanelRightClose size={18} />
            ) : (
              <PanelRightOpen size={18} />
            )}
          </button>
          <button aria-label="Настройки" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon size={18} />
          </button>
        </div>
      </header>
      <div className="app-body">
        {leftVisible && (
          <aside
            className="sidebar"
            style={{ width: sidebarWidth }}
            aria-label="Сохранённые подключения"
          >
            <div
              className="resize-grip right"
              role="separator"
              tabIndex={0}
              aria-label="Ширина подключений"
              aria-orientation="vertical"
              onPointerDown={resizeSidebar}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight")
                  setSidebarWidth((w) => Math.min(420, w + 20));
                if (e.key === "ArrowLeft")
                  setSidebarWidth((w) => Math.max(180, w - 20));
              }}
            />
            <div className="pane-title">
              <strong>Подключения</strong>
              <span>{library.profiles.length}</span>
              <button
                aria-label="Создать папку подключений"
                onClick={() => setFolderDialog({})}
              >
                <FolderPlus size={17} />
              </button>
            </div>
            <label className="connection-search">
              <Search size={15} />
              <input
                aria-label="Поиск подключений"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Имя, адрес или логин"
              />
            </label>
            <div className="connection-tree">
              {query ? (
                library.profiles.filter(matches).map(profileRow)
              ) : (
                <>
                  {library.folders.filter((f) => !f.parentId).map(renderFolder)}
                  {library.profiles
                    .filter((p) => !p.folderId)
                    .sort(
                      (a, b) =>
                        Number(b.favorite) - Number(a.favorite) ||
                        a.name.localeCompare(b.name),
                    )
                    .map(profileRow)}
                </>
              )}
              {loaded && !fatal && !library.profiles.length && (
                <div className="sidebar-empty">
                  Сохраните первое подключение или создайте папку для серверов.
                </div>
              )}
            </div>
            {selected && (
              <div className="profile-details">
                <strong>{selected.name}</strong>
                <span>
                  {selected.username}@{selected.host}:{selected.port}
                </span>
                <small>
                  <KeyRound size={12} />
                  {selected.auth === "password" ? "Пароль" : "SSH-ключ"}
                  {selected.secretRef ? " · секрет сохранён" : ""}
                </small>
                <button onClick={() => void connect(selected)}>
                  <Plus size={14} />
                  Открыть ещё одну вкладку
                </button>
              </div>
            )}
            <div className="sidebar-footer">
              <button
                title="Импорт подключений"
                onClick={() =>
                  execute(
                    window.ssh.importProfiles().then((data) => {
                      setLibrary(data);
                      notify("Подключения импортированы");
                    }),
                  )
                }
              >
                <Download size={15} />
                Импорт
              </button>
              <button
                title="Экспорт без паролей"
                onClick={() => execute(window.ssh.exportProfiles())}
              >
                <Upload size={15} />
                Экспорт
              </button>
            </div>
          </aside>
        )}
        <main className="main-area">
          <nav
            className="session-tabs"
            role="tablist"
            aria-label="Терминальные вкладки"
          >
            {sessions.map((session, index) => (
              <div
                key={session.id}
                className={`session-tab ${activeId === session.id ? "active" : ""}`}
              >
                <button
                  role="tab"
                  aria-selected={activeId === session.id}
                  title={`${session.profile.username}@${session.profile.host}:${session.profile.port}\n${statusText[session.state]}`}
                  onClick={() => setActiveId(session.id)}
                >
                  <span className={`connection-dot ${session.state}`} />
                  <span>{session.profile.name}</span>
                  <small>{index + 1}</small>
                  {dirty.current.get(session.id) && (
                    <span className="dirty-dot">●</span>
                  )}
                </button>
                <button
                  aria-label={`Закрыть вкладку ${index + 1}`}
                  onClick={() => void closeSession(session.id)}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              className="new-tab"
              aria-label="Новая терминальная вкладка"
              title="Новая вкладка (Ctrl+T)"
              onClick={() => setProfileDialog({ quick: true })}
            >
              <Plus size={19} />
            </button>
          </nav>
          {fatal ? (
            <div className="welcome">
              <ShieldCheck size={34} />
              <h1>Не удалось открыть каталог</h1>
              <p className="error">{fatal}</p>
              <p>
                Исходные данные не перезаписаны. Проверьте profiles.json и
                profiles.json.bak в папке данных приложения.
              </p>
            </div>
          ) : !sessions.length ? (
            <div className="welcome">
              <div className="welcome-symbol">›_</div>
              <h1>Терминал и файлы вашего сервера</h1>
              <p>
                Откройте подключение. Каждый терминал работает в своей вкладке —
                можно подключиться к нескольким серверам или открыть несколько
                сессий одного сервера.
              </p>
              <div>
                <button
                  className="primary"
                  onClick={() => setProfileDialog({ quick: false })}
                >
                  <Plus size={17} />
                  Добавить подключение
                </button>
                <button onClick={() => setProfileDialog({ quick: true })}>
                  Подключиться без сохранения
                </button>
              </div>
              <div className="welcome-shortcuts">
                <span>
                  <kbd>Ctrl</kbd> + <kbd>T</kbd> новая вкладка
                </span>
                <span>
                  <kbd>Ctrl</kbd> + <kbd>Tab</kbd> переключение
                </span>
              </div>
            </div>
          ) : (
            sessions.map((session) => (
              <Workspace
                key={session.id}
                session={session}
                active={activeId === session.id}
                settings={library.settings}
                colorScheme={colorScheme}
                filesVisible={rightVisible}
                fileWidth={fileWidth}
                setFileWidth={setFileWidth}
                onDirty={onDirty}
                notify={notify}
                onReconnect={() => execute(window.ssh.reconnect(session.id))}
              />
            ))
          )}
        </main>
      </div>
      <div className="transfer-toggle">
        <button
          onClick={() => setTransfersOpen(!transfersOpen)}
          aria-expanded={transfersOpen}
        >
          <ArrowDownUp size={15} />
          Передачи
          {running.length > 0 && (
            <span className="transfer-count">{running.length}</span>
          )}
          <ChevronDown size={14} />
        </button>
        <span>
          {running.length
            ? `Выполняется: ${running.length}`
            : transfers.length
              ? "Все передачи завершены"
              : "Очередь пуста"}
        </span>
        {active && (
          <button
            className="disconnect"
            onClick={() => execute(window.ssh.disconnect(active.id))}
            disabled={["disconnected", "failed"].includes(active.state)}
          >
            Отключить активную сессию
          </button>
        )}
      </div>
      {transfersOpen && (
        <div className="transfers-panel">
          {!transfers.length ? (
            <p>Передачи файлов появятся здесь.</p>
          ) : (
            transfers
              .slice()
              .reverse()
              .map((transfer) => (
                <div className="transfer-row" key={transfer.id}>
                  <span>
                    {transfer.direction === "upload" ? (
                      <Upload size={15} />
                    ) : (
                      <Download size={15} />
                    )}
                  </span>
                  <div>
                    <strong>{transfer.name}</strong>
                    <small>
                      {sessions.find((s) => s.id === transfer.sessionId)
                        ?.profile.name || "Закрытая сессия"}{" "}
                      · {sizeText(transfer.bytes)} / {sizeText(transfer.total)}
                      {transfer.error ? ` · ${transfer.error}` : ""}
                    </small>
                  </div>
                  <progress value={transfer.bytes} max={transfer.total || 1} />
                  <span>
                    {
                      {
                        queued: "В очереди",
                        running: "Передача…",
                        done: "Готово",
                        failed: "Ошибка",
                        cancelled: "Отменено",
                      }[transfer.state]
                    }
                  </span>
                  {["queued", "running"].includes(transfer.state) && (
                    <button
                      aria-label={`Отменить ${transfer.name}`}
                      onClick={() =>
                        execute(window.ssh.cancelTransfer(transfer.id))
                      }
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))
          )}
        </div>
      )}
      <footer className="status-bar">
        <span className={`connection-dot ${active?.state || "disconnected"}`} />
        <span>
          {active
            ? `${statusText[active.state]} · ${active.profile.username}@${active.profile.host}:${active.profile.port}`
            : "Готов к подключению"}
        </span>
        <span className="status-right">
          {sessions.filter((s) => s.state === "connected").length} активных ·{" "}
          {sessions.length} вкладок
        </span>
        <span>Локальные профили</span>
      </footer>
      {notification && (
        <div className="toast" role="status">
          <span>{notification}</span>
          <button
            aria-label="Закрыть уведомление"
            onClick={() => setNotification("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {profileDialog && (
        <ProfileDialog
          profile={profileDialog.profile}
          quick={profileDialog.quick}
          folders={library.folders}
          onClose={() => setProfileDialog(null)}
          onSave={async (input) => {
            const result = await window.ssh.saveProfile(input);
            setLibrary(result);
            setSelectedProfile(input.id);
          }}
          onConnect={async (input, quick) => {
            if (quick) {
              const session = await window.ssh.connect({
                draft: { ...input, remember: false },
                secret: input.secret || undefined,
              });
              upsert(session);
              setActiveId(session.id);
            } else {
              const result = await window.ssh.saveProfile(input);
              setLibrary(result);
              setSelectedProfile(input.id);
              const session = await window.ssh.connect({
                profileId: input.id,
                secret: input.secret || undefined,
              });
              upsert(session);
              setActiveId(session.id);
            }
          }}
        />
      )}
      {folderDialog && (
        <FolderDialog
          folders={library.folders}
          folder={folderDialog.folder}
          onClose={() => setFolderDialog(null)}
          onSave={async (folder) => {
            setLibrary(await window.ssh.saveFolder(folder));
          }}
        />
      )}
      {challenges[0] && (
        <ChallengeDialog
          key={challenges[0].id}
          challenge={challenges[0]}
          onAnswer={(values) =>
            execute(window.ssh.answer(challenges[0].id, values))
          }
        />
      )}
      {settingsOpen && (
        <Modal title="Настройки" onClose={() => setSettingsOpen(false)}>
          <div className="dialog-content settings-content">
            <label>
              Стиль оформления
              <select
                value={library.settings.appearance}
                onChange={(event) => {
                  const appearance = event.currentTarget
                    .value as Library["settings"]["appearance"];
                  execute(
                    window.ssh
                      .settings({ ...settingsRef.current, appearance })
                      .then(setLibrary),
                  );
                }}
              >
                <option value="graphite">Системный графит</option>
                <option value="midnight">Полночный синий</option>
                <option value="oled">OLED фокус</option>
              </select>
            </label>
            <label>
              Цветовая тема
              <select
                value={library.settings.theme}
                onChange={(event) => {
                  const theme = event.currentTarget
                    .value as Library["settings"]["theme"];
                  execute(
                    window.ssh
                      .settings({ ...settingsRef.current, theme })
                      .then(setLibrary),
                  );
                }}
              >
                <option value="system">Как в Windows</option>
                <option value="dark">Тёмная</option>
                <option value="light">Светлая</option>
              </select>
            </label>
            <label>
              Размер шрифта терминала
              <select
                value={library.settings.fontSize}
                onChange={(e) =>
                  execute(
                    window.ssh
                      .settings({
                        ...library.settings,
                        fontSize: Number(e.target.value),
                      })
                      .then(setLibrary),
                  )
                }
              >
                {[10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28].map((size) => (
                  <option key={size} value={size}>
                    {size} px
                  </option>
                ))}
              </select>
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={library.settings.commandHints}
                onChange={(e) => {
                  const commandHints = e.currentTarget.checked;
                  const previous = library.settings.commandHints;
                  const settings = { ...library.settings, commandHints };
                  setLibrary((current) => ({ ...current, settings }));
                  void window.ssh
                    .settings(settings)
                    .then(setLibrary)
                    .catch((error) => {
                      setLibrary((current) => ({
                        ...current,
                        settings: {
                          ...current.settings,
                          commandHints: previous,
                        },
                      }));
                      notify(error.message);
                    });
                }}
              />
              Автономные подсказки по командам
            </label>
            <p className="hint">
              Справочник работает только на этом компьютере: введённые команды
              не отправляются во внешние сервисы и не сохраняются помощником.
              SSH-сервер может вести собственную историю. Ctrl+Space — открыть
              подробную подсказку.
            </p>
            <p className="hint">
              Ctrl+Shift+C — копировать выделение терминала
              <br />
              Ctrl+Shift+V — вставить
              <br />
              Ctrl+Shift+F — поиск в терминале
              <br />
              Ctrl+S — сохранить открытый файл
              <br />
              Ctrl+W — закрыть активную вкладку
            </p>
            <p className="hint">
              Редактор: UTF-8, файлы до 2 МиБ. ACL и жёсткие ссылки не
              сохраняются при замене файла. Такие файлы редактируйте отдельными
              средствами.
            </p>
          </div>
          <footer>
            <button onClick={() => execute(window.ssh.checkForUpdates())}>
              Проверить обновления
            </button>
            <button className="primary" onClick={() => setSettingsOpen(false)}>
              Готово
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
function FolderDialog({
  folder,
  folders,
  onClose,
  onSave,
}: {
  folder?: FolderType;
  folders: FolderType[];
  onClose(): void;
  onSave(folder: FolderType): Promise<void>;
}) {
  const [name, setName] = useState(folder?.name || "");
  const [parent, setParent] = useState(folder?.parentId || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={folder ? "Изменить папку" : "Новая папка"} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          void onSave({
            id: folder?.id || crypto.randomUUID(),
            name,
            parentId: parent || null,
          })
            .then(onClose)
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false));
        }}
      >
        <div className="dialog-content">
          <label>
            Название
            <input
              autoFocus
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            В папке
            <select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">На верхнем уровне</option>
              {folders
                .filter((f) => f.id !== folder?.id)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            Отмена
          </button>
          <button className="primary" disabled={busy}>
            Сохранить
          </button>
        </footer>
      </form>
    </Modal>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  ChevronRight,
  Copy,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Terminal as TerminalIcon,
  X,
  Pencil,
  Trash2,
  Search,
  Link,
  RotateCw,
} from "lucide-react";
import { TerminalView } from "./terminal";
import { CodeEditor } from "./editor";
import { Modal, TextDialog } from "./dialogs";
import type {
  RemoteDocument,
  RemoteEntry,
  SessionInfo,
  Settings,
  ColorScheme,
} from "../shared/contracts";
interface OpenDoc {
  document: RemoteDocument;
  text: string;
  dirty: boolean;
  saving: boolean;
}
export const statusText = {
  connecting: "Подключение…",
  awaitingTrust: "Проверка сервера",
  authenticating: "Вход…",
  connected: "Подключено",
  disconnected: "Отключено",
  failed: "Ошибка подключения",
};
function parentPath(path: string) {
  return path.replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/";
}
function joinPath(base: string, name: string) {
  if (!name.trim() || [".", ".."].includes(name) || /[/\0]/.test(name))
    throw new Error("Укажите имя без / и нулевых символов");
  return `${base.replace(/\/$/, "")}/${name}`;
}
export function sizeText(size: number) {
  return size < 1024
    ? `${size} Б`
    : size < 1048576
      ? `${(size / 1024).toFixed(1)} КБ`
      : size < 1073741824
        ? `${(size / 1048576).toFixed(1)} МБ`
        : `${(size / 1073741824).toFixed(1)} ГБ`;
}
export function Workspace({
  session,
  active,
  settings,
  colorScheme,
  filesVisible,
  fileWidth,
  setFileWidth,
  onDirty,
  notify,
  onReconnect,
}: {
  session: SessionInfo;
  active: boolean;
  settings: Settings;
  colorScheme: ColorScheme;
  filesVisible: boolean;
  fileWidth: number;
  setFileWidth: React.Dispatch<React.SetStateAction<number>>;
  onDirty(id: string, dirty: boolean): void;
  notify(message: string): void;
  onReconnect(): void;
}) {
  const [directory, setDirectory] = useState(
    session.profile.initialPath || ".",
  );
  const [pathInput, setPathInput] = useState(directory);
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [fileError, setFileError] = useState("");
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [selected, setSelected] = useState<RemoteEntry | null>(null);
  const [filter, setFilter] = useState("");
  const [dropping, setDropping] = useState(false);
  const [dragFile, setDragFile] = useState<{
    path: string;
    token?: string;
  } | null>(null);
  const preparingDrag = useRef(false);
  const prepareDrag = async (entry: RemoteEntry) => {
    if (preparingDrag.current || entry.kind !== "file") return;
    preparingDrag.current = true;
    setDragFile({ path: entry.path });
    try {
      const token = await window.ssh.prepareDrag(session.id, entry.path);
      if (alive.current) setDragFile({ path: entry.path, token });
    } catch (error) {
      if (alive.current) {
        setDragFile(null);
        notify((error as Error).message);
      }
    } finally {
      preparingDrag.current = false;
    }
  };
  const [sort, setSort] = useState<"name" | "size" | "mtime">("name");
  const [docs, setDocs] = useState<OpenDoc[]>([]);
  const [view, setView] = useState("terminal");
  const [conflict, setConflict] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{
    kind: "mkdir" | "rename" | "create";
    initial?: string;
  } | null>(null);
  const requestNumber = useRef(0);
  const alive = useRef(true);
  const directoryRef = useRef(directory);
  directoryRef.current = directory;
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const load = useCallback(
    async (target: string) => {
      const request = ++requestNumber.current;
      setLoading(true);
      setFileError("");
      try {
        const result = await window.ssh.list(session.id, target);
        if (alive.current && request === requestNumber.current) {
          setDirectory(result.path);
          setPathInput(result.path);
          setEntries(result.entries);
          setSelected(null);
        }
      } catch (e) {
        if (alive.current && request === requestNumber.current)
          setFileError((e as Error).message);
      } finally {
        if (alive.current && request === requestNumber.current)
          setLoading(false);
      }
    },
    [session.id],
  );
  useEffect(() => {
    if (session.state === "connected") void load(directoryRef.current);
  }, [session.state, load]);
  useEffect(
    () =>
      window.ssh.onEvent((event) => {
        if (
          event.kind === "transfer" &&
          event.transfer.sessionId === session.id &&
          event.transfer.state === "done" &&
          event.transfer.direction === "upload"
        )
          void load(directoryRef.current);
      }),
    [session.id, load],
  );
  useEffect(() => {
    onDirty(
      session.id,
      docs.some((d) => d.dirty),
    );
  }, [docs, onDirty, session.id]);
  const open = async (entry: RemoteEntry) => {
    if (entry.kind === "directory" || entry.kind === "symlink") {
      if (entry.kind === "symlink") {
        notify(
          "Ссылка: скачайте файл или укажите целевой путь явно. Редактор ссылок отключён.",
        );
        return;
      }
      await load(entry.path);
      return;
    }
    try {
      const doc = await window.ssh.openDocument(session.id, entry.path);
      setDocs((current) =>
        current.some((d) => d.document.id === doc.id)
          ? current
          : [
              ...current,
              { document: doc, text: doc.text, dirty: false, saving: false },
            ],
      );
      setView(doc.id);
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const save = async (id: string) => {
    const doc = docs.find((d) => d.document.id === id);
    if (!doc || doc.saving) return;
    setDocs((current) =>
      current.map((d) => (d.document.id === id ? { ...d, saving: true } : d)),
    );
    try {
      const reply = await window.ssh.saveDocument(
        id,
        doc.text,
        doc.document.revision,
      );
      if (reply.kind === "conflict") setConflict(id);
      else {
        setDocs((current) =>
          current.map((d) =>
            d.document.id === id
              ? { ...d, document: reply.document, dirty: d.text !== doc.text }
              : d,
          ),
        );
        notify("Файл сохранён на сервере");
        void load(directoryRef.current);
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setDocs((current) =>
        current.map((d) =>
          d.document.id === id ? { ...d, saving: false } : d,
        ),
      );
    }
  };
  const closeDoc = async (id: string) => {
    const doc = docs.find((d) => d.document.id === id);
    if (
      !doc ||
      doc.saving ||
      (doc.dirty &&
        !window.confirm("Закрыть файл и потерять несохранённые изменения?"))
    )
      return;
    try {
      await window.ssh.closeDocument(id);
      setDocs((current) => current.filter((d) => d.document.id !== id));
      if (view === id) setView("terminal");
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const activeDoc = docs.find((d) => d.document.id === view);
  const shown = entries
    .filter(
      (e) =>
        (hidden || !e.name.startsWith(".")) &&
        e.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()),
    )
    .sort(
      (a, b) =>
        (a.kind === "directory" ? 0 : 1) - (b.kind === "directory" ? 0 : 1) ||
        (sort === "name"
          ? a.name.localeCompare(b.name, "ru", { numeric: true })
          : b[sort] - a[sort]),
    );
  const run = (action: Promise<unknown>) => {
    void action.catch((e) => notify(e.message));
  };
  const connected = session.state === "connected";
  const resizeFiles = (event: React.PointerEvent) => {
    const start = event.clientX,
      width = fileWidth;
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) =>
      setFileWidth(Math.min(580, Math.max(240, width + start - e.clientX)));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
  };
  return (
    <section
      className="session-workspace"
      style={{ display: active ? "flex" : "none" }}
      aria-label={`Сессия ${session.profile.name}`}
    >
      <div
        className="working-column"
        onKeyDownCapture={(e) => {
          if (e.ctrlKey && e.code === "KeyS" && activeDoc) {
            e.preventDefault();
            void save(activeDoc.document.id);
          }
        }}
      >
        <nav className="document-tabs" aria-label="Терминал и файлы">
          <button
            className={view === "terminal" ? "selected" : ""}
            onClick={() => setView("terminal")}
          >
            <TerminalIcon size={15} />
            Терминал
          </button>
          {docs.map((d) => (
            <div
              key={d.document.id}
              className={`document-tab ${view === d.document.id ? "selected" : ""}`}
            >
              <button
                onClick={() => setView(d.document.id)}
                title={d.document.path}
              >
                <FileText size={14} />
                {d.document.path.split("/").pop()}
                {d.dirty && <span className="dirty-dot">●</span>}
              </button>
              <button
                aria-label={`Закрыть ${d.document.path.split("/").pop()}`}
                disabled={d.saving}
                onClick={() => void closeDoc(d.document.id)}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </nav>
        {!connected && (
          <div
            className={`connection-status ${session.state === "failed" ? "failure" : ""}`}
          >
            <span className={`connection-dot ${session.state}`} />
            <span>
              {statusText[session.state]}
              {session.error ? `: ${session.error}` : ""}
            </span>
            {["failed", "disconnected"].includes(session.state) ? (
              <button onClick={onReconnect}>
                <RotateCw size={14} />
                Повторить в новой вкладке
              </button>
            ) : (
              <button onClick={() => run(window.ssh.disconnect(session.id))}>
                Отменить
              </button>
            )}
          </div>
        )}
        <div
          className="terminal-container"
          style={{ display: view === "terminal" ? "flex" : "none" }}
        >
          <TerminalView
            id={session.id}
            active={active && view === "terminal"}
            fontSize={settings.fontSize}
            appearance={settings.appearance}
            commandHints={settings.commandHints}
          />
        </div>
        {docs.map((d) => (
          <div
            key={d.document.id}
            className="editor-container"
            style={{ display: view === d.document.id ? "flex" : "none" }}
          >
            <div className="editor-toolbar">
              <span title={d.document.path}>
                {session.profile.name} / {d.document.path}
              </span>
              <button
                onClick={() => run(window.ssh.saveCopy(d.document.id, d.text))}
                title="Сохранить изменения на компьютере"
              >
                <Copy size={15} />
                Копия
              </button>
              <button
                className="primary"
                disabled={d.saving || !connected}
                onClick={() => void save(d.document.id)}
              >
                <Save size={15} />
                {d.saving ? "Сохранение…" : "Сохранить на сервер"}
              </button>
            </div>
            <CodeEditor
              document={d.document}
              theme={colorScheme}
              onChange={(text) =>
                setDocs((current) =>
                  current.map((item) =>
                    item.document.id === d.document.id
                      ? { ...item, text, dirty: text !== item.document.text }
                      : item,
                  ),
                )
              }
            />
            <div className="editor-status">
              <span>UTF-8{d.document.bom ? " BOM" : ""}</span>
              <span>{d.document.eol}</span>
              <span>
                {d.dirty ? "Есть несохранённые изменения" : "Без изменений"}
              </span>
            </div>
          </div>
        ))}
      </div>
      {filesVisible && (
        <aside
          className={`files-pane ${dropping ? "drop-target" : ""}`}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = connected ? "copy" : "none";
            if (connected) setDropping(true);
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setDropping(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDropping(false);
            if (!connected || !event.dataTransfer.files.length) return;
            run(
              window.ssh.uploadDropped(
                session.id,
                directory,
                Array.from(event.dataTransfer.files),
              ),
            );
          }}
          style={{ width: fileWidth }}
          aria-label="Файлы активного сервера"
        >
          <div
            className="resize-grip left"
            role="separator"
            aria-label="Ширина панели файлов"
            aria-orientation="vertical"
            tabIndex={0}
            onPointerDown={resizeFiles}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft")
                setFileWidth((w) => Math.min(580, w + 20));
              if (e.key === "ArrowRight")
                setFileWidth((w) => Math.max(240, w - 20));
            }}
          />
          <div className="pane-title">
            <strong>Файлы</strong>
            <span>{session.profile.name}</span>
            <button
              aria-label="Обновить файлы"
              disabled={!connected || loading}
              onClick={() => void load(directory)}
            >
              <RefreshCw size={15} className={loading ? "spin" : ""} />
            </button>
          </div>
          <form
            className="path-input"
            onSubmit={(e) => {
              e.preventDefault();
              void load(pathInput);
            }}
          >
            <button
              type="button"
              aria-label="Вверх"
              disabled={!connected}
              onClick={() => void load(parentPath(directory))}
            >
              <ArrowUp size={16} />
            </button>
            <input
              aria-label="Удалённый путь"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              disabled={!connected}
            />
            <button aria-label="Перейти" disabled={!connected}>
              <ChevronRight size={15} />
            </button>
          </form>
          <div className="files-toolbar">
            <button
              disabled={!connected}
              onClick={() =>
                run(
                  window.ssh
                    .upload(session.id, directory)
                    .then(() => load(directory)),
                )
              }
            >
              <ArrowUpFromLine size={15} />
              Загрузить
            </button>
            <button
              title="Создать папку"
              aria-label="Создать папку"
              disabled={!connected}
              onClick={() => setPrompt({ kind: "mkdir" })}
            >
              <FolderPlus size={16} />
            </button>
            <button
              title="Новый файл"
              aria-label="Новый файл"
              disabled={!connected}
              onClick={() => setPrompt({ kind: "create" })}
            >
              <FilePlus size={16} />
            </button>
            <button
              title="Скрытые файлы"
              aria-label="Скрытые файлы"
              aria-pressed={hidden}
              onClick={() => setHidden(!hidden)}
            >
              {hidden ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
          </div>
          <label className="file-filter">
            <Search size={13} />
            <input
              aria-label="Фильтр файлов"
              placeholder="Фильтр по имени"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <div className="file-head">
            <button onClick={() => setSort("name")}>Имя</button>
            <button onClick={() => setSort("size")}>Размер</button>
            <button
              title="Сортировать по дате"
              onClick={() => setSort("mtime")}
            >
              Дата
            </button>
          </div>
          <div className="file-rows">
            {fileError && (
              <p className="error file-error" role="alert">
                {fileError}
                <button onClick={() => void load(pathInput)}>Повторить</button>
              </p>
            )}
            {!connected && (
              <div className="file-empty">Файлы появятся после подключения</div>
            )}
            {connected && !loading && !fileError && shown.length === 0 && (
              <div className="file-empty">
                {filter ? "Совпадений нет" : "В этой папке нет видимых файлов"}
              </div>
            )}
            {shown.map((entry) => (
              <button
                className={`file-row ${entry.path === selected?.path ? "selected" : ""}`}
                key={entry.path}
                title={`${entry.name}\nПрава: ${(entry.mode & 0o7777).toString(8)} · ${entry.uid}:${entry.gid}`}
                onClick={() => setSelected(entry)}
                draggable={connected && entry.kind === "file"}
                onDragStart={(event) => {
                  event.preventDefault();
                  if (dragFile?.path === entry.path && dragFile.token) {
                    window.ssh.startDrag(dragFile.token);
                  } else {
                    setSelected(entry);
                    void prepareDrag(entry);
                  }
                }}
                onDoubleClick={() => void open(entry)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void open(entry);
                }}
              >
                <span className="file-name">
                  {entry.kind === "directory" ? (
                    <Folder size={16} className="folder-icon" />
                  ) : entry.kind === "symlink" ? (
                    <Link size={15} />
                  ) : (
                    <FileText size={15} />
                  )}
                  <span>{entry.name}</span>
                </span>
                <span className="file-size">
                  {entry.kind === "directory" ? "" : sizeText(entry.size)}
                </span>
                <time title={new Date(entry.mtime * 1000).toLocaleString("ru")}>
                  {new Date(entry.mtime * 1000).toLocaleDateString("ru", {
                    day: "2-digit",
                    month: "2-digit",
                  })}
                </time>
              </button>
            ))}
          </div>
          <div className="file-drag-help" role="status">
            {dropping
              ? `Отпустите файлы для загрузки в ${directory}`
              : dragFile
                ? dragFile.token
                  ? `«${dragFile.path.split("/").pop()}» готов — перетащите в Проводник. Для свежей копии подготовьте заново.`
                  : "Подготовка файла для Проводника… Дождитесь завершения и перетащите ещё раз."
                : "Перетащите файлы сюда для загрузки. С сервера: начните перетаскивание, дождитесь подготовки и повторите."}
          </div>
          {selected && (
            <div className="file-selection">
              <strong title={selected.name}>{selected.name}</strong>
              <small>
                Права: {(selected.mode & 0o7777).toString(8)} · {selected.uid}:
                {selected.gid}
              </small>
              <div>
                {selected.kind === "file" && (
                  <button
                    disabled={!connected || (!!dragFile && !dragFile.token)}
                    title="Скачать временную копию для перетаскивания в Проводник"
                    onClick={() => void prepareDrag(selected)}
                  >
                    Подготовить к перетаскиванию
                  </button>
                )}
                <button onClick={() => void open(selected)}>
                  {selected.kind === "directory"
                    ? "Открыть папку"
                    : "Редактировать"}
                </button>
                <button
                  disabled={selected.kind !== "file"}
                  title="Скачать"
                  aria-label="Скачать выбранный файл"
                  onClick={() =>
                    run(window.ssh.download(session.id, selected.path))
                  }
                >
                  <ArrowDownToLine size={16} />
                </button>
                <button
                  title="Переименовать"
                  aria-label="Переименовать"
                  onClick={() =>
                    setPrompt({ kind: "rename", initial: selected.name })
                  }
                >
                  <Pencil size={15} />
                </button>
                <button
                  title="Удалить"
                  aria-label="Удалить выбранный файл"
                  onClick={() =>
                    run(
                      window.ssh
                        .remove(session.id, selected.path)
                        .then(() => load(directory)),
                    )
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          )}
          <div className="file-footer">
            {shown.length} из {entries.length} · SFTP
          </div>
        </aside>
      )}
      {prompt && (
        <TextDialog
          title={
            prompt.kind === "mkdir"
              ? "Создать папку"
              : prompt.kind === "create"
                ? "Новый текстовый файл"
                : "Переименовать"
          }
          label="Имя"
          initial={prompt.initial}
          onClose={() => setPrompt(null)}
          onSubmit={async (name) => {
            const target = joinPath(directory, name);
            if (prompt.kind === "mkdir")
              await window.ssh.mkdir(session.id, target);
            else if (prompt.kind === "rename" && selected)
              await window.ssh.rename(session.id, selected.path, target);
            else if (prompt.kind === "create") {
              await window.ssh.createFile(session.id, target);
              await open({
                name,
                path: target,
                kind: "file",
                size: 0,
                mtime: Date.now() / 1000,
                mode: 0o100600,
                uid: 0,
                gid: 0,
              });
            }
            await load(directory);
          }}
        />
      )}
      {conflict && (
        <Modal
          title="Файл изменился на сервере"
          onClose={() => setConflict(null)}
        >
          <div className="dialog-content">
            <p>
              Ваши изменения остаются в редакторе. Можно сохранить локальную
              копию или перечитать серверный файл. Перечитывание заменит текст в
              редакторе.
            </p>
          </div>
          <footer>
            <button onClick={() => setConflict(null)}>
              Продолжить редактирование
            </button>
            <button
              onClick={() => {
                const doc = docs.find((d) => d.document.id === conflict);
                if (doc) run(window.ssh.saveCopy(conflict, doc.text));
              }}
            >
              Сохранить копию
            </button>
            <button
              className="primary"
              onClick={() => {
                const old = conflict;
                void window.ssh
                  .reloadDocument(old)
                  .then((document) => {
                    setDocs((current) =>
                      current.map((d) =>
                        d.document.id === old
                          ? {
                              document,
                              text: document.text,
                              dirty: false,
                              saving: false,
                            }
                          : d,
                      ),
                    );
                    setView(document.id);
                    setConflict(null);
                  })
                  .catch((e) => notify(e.message));
              }}
            >
              Перечитать
            </button>
          </footer>
        </Modal>
      )}
    </section>
  );
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  X,
  FolderOpen,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import type {
  Challenge,
  Folder,
  Profile,
  ProfileInput,
} from "../shared/contracts";
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className={wide ? "modal wide" : "modal"}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть диалог" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function ProfileDialog({
  profile,
  folders,
  quick,
  onClose,
  onSave,
  onConnect,
}: {
  profile?: Profile;
  folders: Folder[];
  quick: boolean;
  onClose(): void;
  onSave(input: ProfileInput): Promise<void>;
  onConnect(input: ProfileInput, quick: boolean): Promise<void>;
}) {
  const [value, setValue] = useState<ProfileInput>(() => ({
    id: crypto.randomUUID(),
    name: "",
    folderId: null,
    host: "",
    port: 22,
    username: "",
    auth: "password",
    keyPath: "",
    initialPath: ".",
    favorite: false,
    ...profile,
    secret: "",
    remember: !!profile?.secretRef,
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const update = <K extends keyof ProfileInput>(
    key: K,
    next: ProfileInput[K],
  ) => setValue((previous) => ({ ...previous, [key]: next }));
  const run = async (connect: boolean) => {
    setBusy(true);
    setError("");
    try {
      const { secretRef: _unused, ...input } = value as ProfileInput & {
        secretRef?: string;
      };
      const clean = {
        ...input,
        forgetSecret: !!profile?.secretRef && !value.remember,
      };
      if (value.auth === "privateKey" && !value.keyPath)
        throw new Error("Выберите закрытый ключ");
      if (connect) await onConnect(clean, quick);
      else await onSave(clean);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={
        quick
          ? "Быстрое подключение"
          : profile
            ? "Настройки подключения"
            : "Новое подключение"
      }
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(true);
        }}
      >
        <div className="form-grid">
          <label>
            Название
            <input
              autoFocus
              required
              value={value.name}
              maxLength={120}
              onChange={(e) => update("name", e.target.value)}
              placeholder="Например, Основной сервер"
            />
          </label>
          <label>
            Папка
            <select
              value={value.folderId || ""}
              onChange={(e) => update("folderId", e.target.value || null)}
            >
              <option value="">Без папки</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Адрес
            <input
              required
              value={value.host}
              onChange={(e) => update("host", e.target.value)}
              placeholder="server.example.com"
            />
          </label>
          <label>
            Порт
            <input
              required
              type="number"
              min={1}
              max={65535}
              step={1}
              value={value.port}
              onChange={(e) => update("port", Number(e.target.value))}
            />
          </label>
          <label className="full">
            Логин
            <input
              required
              value={value.username}
              onChange={(e) => update("username", e.target.value)}
              autoComplete="off"
              placeholder="admin"
            />
          </label>
          <div className="segmented full" aria-label="Метод входа">
            <button
              type="button"
              aria-pressed={value.auth === "password"}
              onClick={() => {
                update("auth", "password");
                update("secret", "");
              }}
            >
              <LockKeyhole size={16} />
              Пароль
            </button>
            <button
              type="button"
              aria-pressed={value.auth === "privateKey"}
              onClick={() => {
                update("auth", "privateKey");
                update("secret", "");
              }}
            >
              <KeyRound size={16} />
              SSH-ключ
            </button>
          </div>
          {value.auth === "privateKey" && (
            <label className="full">
              Закрытый ключ
              <div className="input-action">
                <input
                  value={value.keyPath}
                  onChange={(e) => update("keyPath", e.target.value)}
                  placeholder="OpenSSH: Ed25519 или RSA"
                />
                <button
                  type="button"
                  aria-label="Выбрать файл ключа"
                  onClick={() =>
                    void window.ssh
                      .chooseKey()
                      .then((file) => {
                        if (file) update("keyPath", file);
                      })
                      .catch((e) => setError(e.message))
                  }
                >
                  <FolderOpen size={17} />
                </button>
              </div>
            </label>
          )}
          <label className="full">
            {value.auth === "password" ? "Пароль" : "Парольная фраза ключа"}
            <input
              type="password"
              value={value.secret || ""}
              onChange={(e) => update("secret", e.target.value)}
              autoComplete="off"
              placeholder={
                profile?.secretRef && profile.auth === value.auth
                  ? "Сохранён. Оставьте пустым, чтобы сохранить его."
                  : "Можно ввести при подключении"
              }
            />
          </label>
          {!quick && (
            <label className="checkbox full">
              <input
                type="checkbox"
                checked={value.remember}
                onChange={(e) => update("remember", e.target.checked)}
              />
              Запомнить{" "}
              {value.auth === "password" ? "пароль" : "парольную фразу"} на этом
              компьютере
            </label>
          )}
          <label className="full">
            Начальная папка SFTP
            <input
              value={value.initialPath}
              onChange={(e) => update("initialPath", e.target.value)}
              placeholder=". (домашняя папка)"
            />
          </label>
        </div>
        <p className="hint">
          <ShieldCheck size={15} />
          {quick
            ? "Подключение без сохранения профиля и пароля."
            : "Сохранённые секреты защищены средствами Windows."}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            Отмена
          </button>
          {!quick && (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                if (e.currentTarget.form?.reportValidity()) void run(false);
              }}
            >
              Сохранить
            </button>
          )}
          <button className="primary" disabled={busy} type="submit">
            {busy
              ? "Подождите…"
              : quick
                ? "Подключиться"
                : "Сохранить и подключиться"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
export function ChallengeDialog({
  challenge,
  onAnswer,
}: {
  challenge: Challenge;
  onAnswer(values: string[]): void;
}) {
  const [values, setValues] = useState<string[]>(
    challenge.fields.map(() => ""),
  );
  return (
    <Modal title={challenge.title} onClose={() => onAnswer([])}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAnswer(values.length ? values : [""]);
        }}
      >
        <div className="dialog-content">
          {challenge.kind === "host" ? (
            <>
              <div className="trust-host">
                <ShieldCheck size={24} />
                <strong>{challenge.host}</strong>
              </div>
              <p>
                {challenge.changed
                  ? "Подключение заблокировано. Сверьте новый ключ с администратором сервера. После проверки можно сбросить доверие в меню профиля."
                  : "Сверьте отпечаток с администратором или в консоли сервера перед подключением."}
              </p>
              {challenge.previous && (
                <label className="fingerprint">
                  Сохранённый ключ<code>{challenge.previous}</code>
                </label>
              )}
              <label className="fingerprint">
                {challenge.changed ? "Новый ключ" : "Отпечаток сервера"}
                <code>{challenge.fingerprint}</code>
              </label>
            </>
          ) : (
            challenge.fields.map((field, index) => (
              <label className="auth-field" key={index}>
                {field.label}
                <input
                  autoFocus={index === 0}
                  required
                  type={field.secret ? "password" : "text"}
                  autoComplete="off"
                  value={values[index] || ""}
                  onChange={(e) =>
                    setValues((current) =>
                      current.map((v, i) => (i === index ? e.target.value : v)),
                    )
                  }
                />
              </label>
            ))
          )}
        </div>
        <footer>
          <button type="button" onClick={() => onAnswer([])}>
            Отмена
          </button>
          {challenge.kind === "host" ? (
            !challenge.changed && (
              <>
                <button type="button" onClick={() => onAnswer(["once"])}>
                  Один раз
                </button>
                <button
                  className="primary"
                  type="button"
                  onClick={() => onAnswer(["persist"])}
                >
                  Доверять и сохранить
                </button>
              </>
            )
          ) : (
            <button className="primary" type="submit">
              Продолжить
            </button>
          )}
        </footer>
      </form>
    </Modal>
  );
}
export function TextDialog({
  title,
  label,
  initial = "",
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  initial?: string;
  onClose(): void;
  onSubmit(value: string): Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          void onSubmit(value)
            .then(onClose)
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false));
        }}
      >
        <div className="dialog-content">
          <label>
            {label}
            <input
              autoFocus
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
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
            Применить
          </button>
        </footer>
      </form>
    </Modal>
  );
}

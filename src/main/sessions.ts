import {
  Client,
  utils,
  type ClientChannel,
  type SFTPWrapper,
  type ConnectConfig,
  type NextAuthHandler,
} from "ssh2";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { JsonStore, type SecretStore } from "./storage";
import type {
  AppEvent,
  Challenge,
  Profile,
  SessionInfo,
  SessionState,
} from "../shared/contracts";

interface Pending {
  sessionId: string;
  resolve(value: string[]): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}
export interface LiveSession {
  info: SessionInfo;
  profile: Profile;
  client: Client;
  shell?: ClientChannel;
  sftp?: SFTPWrapper;
  sftpPromise?: Promise<SFTPWrapper>;
  attached: boolean;
  pending: Buffer[];
  pendingBytes: number;
  inFlight: number;
  secret?: string;
  ended: boolean;
  cols: number;
  rows: number;
}
export class Sessions {
  readonly sessions = new Map<string, LiveSession>();
  private challenges = new Map<string, Pending>();
  private known: JsonStore<Record<string, string>>;
  constructor(
    directory: string,
    private secrets: SecretStore,
    readonly emit: (event: AppEvent) => void,
  ) {
    this.known = new JsonStore(
      path.join(directory, "known-hosts.json"),
      z.record(z.string(), z.string()),
      {},
    );
  }
  private hostId(p: Profile) {
    return `${p.host.toLowerCase()}|${p.port}`;
  }
  async forget(p: Profile) {
    await this.known.update((data) => {
      delete data[this.hostId(p)];
      return data;
    });
  }
  create(profile: Profile, secret?: string, previous?: LiveSession) {
    // Profile ids identify saved settings; every connection receives its own session id.
    const {
      id,
      name,
      folderId,
      host,
      port,
      username,
      auth,
      keyPath,
      initialPath,
      favorite,
    } = profile;
    const info: SessionInfo = {
      id: previous?.info.id ?? randomUUID(),
      profile: {
        id,
        name,
        folderId,
        host,
        port,
        username,
        auth,
        keyPath,
        initialPath,
        favorite,
      },
      state: "connecting",
    };
    const s: LiveSession = {
      info,
      profile: { ...info.profile, secretRef: profile.secretRef },
      client: new Client(),
      attached: previous?.attached ?? false,
      pending: [],
      pendingBytes: 0,
      inFlight: 0,
      secret,
      ended: false,
      cols: previous?.cols ?? 100,
      rows: previous?.rows ?? 30,
    };
    this.sessions.set(info.id, s);
    setTimeout(() => {
      void this.start(s, s.profile).catch((error) => this.fail(s, error));
    }, 0);
    return info;
  }
  reconnect(id: string) {
    const previous = this.get(id);
    if (!previous.ended) throw new Error("Сессия ещё активна");
    const info = this.create(previous.profile, undefined, previous);
    this.emit({ kind: "session", session: info });
    return info;
  }
  get(id: string) {
    const s = this.sessions.get(id);
    if (!s) throw new Error("Сессия не найдена");
    return s;
  }
  private state(s: LiveSession, state: SessionState, error?: string) {
    s.info = { ...s.info, state, error };
    this.emit({ kind: "session", session: s.info });
  }
  private fail(s: LiveSession, error: unknown) {
    if (s.ended) return;
    this.state(
      s,
      "failed",
      error instanceof Error
        ? error.message.slice(0, 500)
        : "Ошибка подключения",
    );
    this.finish(s, true);
  }
  private finish(s: LiveSession, failed = false) {
    if (s.ended) return;
    s.ended = true;
    s.secret = undefined;
    for (const [id, pending] of this.challenges)
      if (pending.sessionId === s.info.id) {
        clearTimeout(pending.timer);
        this.challenges.delete(id);
        pending.reject(new Error("Подключение отменено"));
        this.emit({ kind: "challengeClosed", id });
      }
    s.sftp?.end();
    s.shell?.destroy();
    s.client.destroy();
    if (!failed) this.state(s, "disconnected");
  }
  disconnect(id: string) {
    this.finish(this.get(id));
  }
  close(id: string) {
    this.disconnect(id);
    this.sessions.delete(id);
  }
  closeAll() {
    for (const s of this.sessions.values()) this.finish(s);
    this.sessions.clear();
  }
  private ask(
    s: LiveSession,
    challenge: Omit<Challenge, "id" | "sessionId">,
  ): Promise<string[]> {
    if (s.ended) return Promise.reject(new Error("Сессия закрыта"));
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => {
        this.challenges.delete(id);
        this.emit({ kind: "challengeClosed", id });
        reject(new Error("Время ожидания ответа истекло"));
      }, 180000);
      this.challenges.set(id, { sessionId: s.info.id, resolve, reject, timer });
      this.emit({
        kind: "challenge",
        challenge: { ...challenge, id, sessionId: s.info.id },
      });
    });
  }
  answer(id: string, values: string[]) {
    const p = this.challenges.get(id);
    if (!p) throw new Error("Запрос уже закрыт");
    clearTimeout(p.timer);
    this.challenges.delete(id);
    this.emit({ kind: "challengeClosed", id });
    if (!values.length) p.reject(new Error("Действие отменено"));
    else p.resolve(values);
  }
  private async start(s: LiveSession, profile: Profile) {
    if (s.ended) return;
    const used = new Set<string>();
    const config: ConnectConfig = {
      host: profile.host.replace(/^\[|\]$/g, ""),
      port: profile.port,
      username: profile.username,
      readyTimeout: 240000,
      keepaliveInterval: 15000,
      keepaliveCountMax: 3,
      tryKeyboard: true,
      hostVerifier: (raw: Buffer, callback: (valid: boolean) => void) => {
        void (async () => {
          const fingerprint =
            "SHA256:" +
            createHash("sha256")
              .update(raw)
              .digest("base64")
              .replace(/=+$/, "");
          const previous = (await this.known.read())[this.hostId(profile)];
          if (previous === fingerprint) return true;
          this.state(s, "awaitingTrust");
          const answer = await this.ask(s, {
            kind: "host",
            title: previous
              ? "Ключ сервера изменился"
              : "Первое подключение к серверу",
            fields: [],
            host: `${profile.host}:${profile.port}`,
            fingerprint,
            changed: !!previous,
            previous,
          });
          if (previous || !["once", "persist"].includes(answer[0]))
            return false;
          if (answer[0] === "persist")
            await this.known.update((data) => ({
              ...data,
              [this.hostId(profile)]: fingerprint,
            }));
          return !s.ended;
        })()
          .then((ok) => callback(ok))
          .catch((error) => {
            callback(false);
            this.fail(s, error);
          });
      },
      authHandler: (methods, _partial, originalNext) => {
        // ssh2 accepts false to stop authentication; @types/ssh2 omits that documented case.
        const next = originalNext as (
          method: Parameters<NextAuthHandler>[0] | false,
        ) => void;
        void (async () => {
          if (s.ended) return next(false);
          this.state(s, "authenticating");
          if (!methods && !used.has("none")) {
            used.add("none");
            return next("none");
          }
          if (
            profile.auth === "privateKey" &&
            !used.has("publickey") &&
            (!methods || methods.includes("publickey"))
          ) {
            used.add("publickey");
            const stat = await fs.stat(profile.keyPath);
            if (stat.size > 1024 * 1024)
              throw new Error("Файл ключа слишком большой");
            const contents = await fs.readFile(profile.keyPath);
            let passphrase =
              s.secret ?? (await this.secrets.get(profile.secretRef));
            let key = utils.parseKey(contents, passphrase);
            if (
              key instanceof Error &&
              /encrypted|passphrase/i.test(key.message) &&
              !passphrase
            ) {
              passphrase = (
                await this.ask(s, {
                  kind: "auth",
                  title: "Парольная фраза SSH-ключа",
                  fields: [{ label: profile.keyPath, secret: true }],
                })
              )[0];
              key = utils.parseKey(contents, passphrase);
            }
            if (key instanceof Error)
              throw new Error(
                "Не удалось открыть SSH-ключ: проверьте формат и парольную фразу",
              );
            return next({
              type: "publickey",
              username: profile.username,
              key: contents,
              passphrase,
            });
          }
          if (
            profile.auth === "password" &&
            !used.has("password") &&
            (!methods || methods.includes("password"))
          ) {
            used.add("password");
            const password =
              s.secret ??
              (await this.secrets.get(profile.secretRef)) ??
              (
                await this.ask(s, {
                  kind: "auth",
                  title: `Вход: ${profile.username}@${profile.host}`,
                  fields: [{ label: "Пароль", secret: true }],
                })
              )[0];
            s.secret = undefined;
            return next({
              type: "password",
              username: profile.username,
              password,
            });
          }
          if (
            !used.has("keyboard-interactive") &&
            methods?.includes("keyboard-interactive")
          ) {
            used.add("keyboard-interactive");
            return next("keyboard-interactive");
          }
          next(false);
        })().catch((error) => {
          next(false);
          this.fail(s, error);
        });
      },
    };
    s.client.on(
      "keyboard-interactive",
      (name, instruction, _language, prompts, finish) => {
        this.ask(s, {
          kind: "auth",
          title:
            [name, instruction].filter(Boolean).join("\n").slice(0, 1000) ||
            "Дополнительная проверка входа",
          fields: prompts.map((p) => ({ label: p.prompt, secret: !p.echo })),
        })
          .then(finish)
          .catch((error) => this.fail(s, error));
      },
    );
    s.client.on("error", (error) => this.fail(s, error));
    s.client.on("close", () => {
      if (!s.ended) this.finish(s);
    });
    s.client.on("ready", () => {
      if (s.ended) return;
      s.secret = undefined;
      s.client.shell(
        { term: "xterm-256color", cols: s.cols, rows: s.rows },
        (error, channel) => {
          if (error) return this.fail(s, error);
          if (s.ended) return channel.destroy();
          s.shell = channel;
          channel.on("data", (data: Buffer) => this.output(s, data));
          channel.stderr.on("data", (data: Buffer) => this.output(s, data));
          channel.on("close", () => {
            if (!s.ended) this.finish(s);
          });
          channel.on("error", (error: Error) => this.fail(s, error));
          this.state(s, "connected");
        },
      );
    });
    s.client.connect(config);
  }
  private output(s: LiveSession, data: Buffer) {
    for (let offset = 0; offset < data.length; offset += 32768) {
      const part = Buffer.from(data.subarray(offset, offset + 32768));
      if (!s.attached) {
        s.pending.push(part);
        s.pendingBytes += part.length;
      } else {
        s.inFlight += part.length;
        this.emit({ kind: "data", sessionId: s.info.id, data: part });
      }
    }
    if (s.pendingBytes + s.inFlight >= 262144) {
      s.shell?.pause();
      s.shell?.stderr.pause();
    }
  }
  attach(id: string) {
    const s = this.get(id);
    if (s.attached) return;
    s.attached = true;
    const chunks = s.pending;
    s.pending = [];
    s.pendingBytes = 0;
    for (const data of chunks) {
      s.inFlight += data.length;
      this.emit({ kind: "data", sessionId: id, data });
    }
    if (s.inFlight < 131072) s.shell?.resume();
  }
  acknowledge(id: string, bytes: number) {
    const s = this.get(id);
    s.inFlight = Math.max(0, s.inFlight - bytes);
    if (s.attached && s.inFlight < 131072) {
      s.shell?.resume();
      s.shell?.stderr.resume();
    }
  }
  write(id: string, data: string) {
    const s = this.get(id);
    if (s.info.state !== "connected") throw new Error("Терминал не подключён");
    s.shell?.write(data);
  }
  resize(id: string, cols: number, rows: number) {
    const s = this.get(id);
    s.cols = cols;
    s.rows = rows;
    s.shell?.setWindow(rows, cols, 0, 0);
  }
  async sftp(id: string) {
    const s = this.get(id);
    if (s.ended || s.info.state !== "connected")
      throw new Error("Сессия не подключена");
    if (s.sftp) return s.sftp;
    if (!s.sftpPromise)
      s.sftpPromise = new Promise<SFTPWrapper>((resolve, reject) =>
        s.client.sftp((error, sftp) => {
          if (error)
            return reject(new Error("SFTP недоступен: " + error.message));
          s.sftp = sftp;
          sftp.on("error", () => {
            s.sftp = undefined;
            s.sftpPromise = undefined;
          });
          sftp.on("close", () => {
            s.sftp = undefined;
            s.sftpPromise = undefined;
          });
          resolve(sftp);
        }),
      ).catch((error) => {
        s.sftpPromise = undefined;
        throw error;
      });
    return s.sftpPromise;
  }
}

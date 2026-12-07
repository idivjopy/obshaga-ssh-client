import type { SFTPWrapper, Stats, FileEntryWithStats } from "ssh2";
import { promises as fs, createReadStream, createWriteStream } from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Sessions } from "./sessions";
import type {
  RemoteDocument,
  RemoteEntry,
  SaveReply,
  Transfer,
} from "../shared/contracts";

export function sftpCall<T>(
  sftp: SFTPWrapper,
  method: string,
  ...args: unknown[]
): Promise<T> {
  return new Promise((resolve, reject) => {
    const fn = (sftp as unknown as Record<string, unknown>)[method];
    if (typeof fn !== "function")
      return reject(new Error("Операция SFTP не поддерживается"));
    Reflect.apply(fn, sftp, [
      ...args,
      (error: Error | undefined, result: T) =>
        error ? reject(error) : resolve(result),
    ]);
  });
}
const LIMIT = 2 * 1024 * 1024;
function digest(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}
function revision(bytes: Buffer, stat: Stats) {
  return `${digest(bytes)}:${stat.size}:${stat.mtime}:${stat.mode}:${stat.uid}:${stat.gid}`;
}
function regular(stat: Stats) {
  if (!stat.isFile())
    throw new Error(
      "Редактировать можно только обычный файл. Символические ссылки не поддерживаются.",
    );
}
async function readLimited(sftp: SFTPWrapper, target: string, limit = LIMIT) {
  const parts: Buffer[] = [];
  let size = 0;
  const stream = sftp.createReadStream(target);
  // SFTP closes its remote handle after EOF; wait for that acknowledgement too.
  // Keep an error listener for deferred close errors even after the iterator exits.
  const closed = new Promise<Error | undefined>((resolve) => {
    stream.once("close", () => resolve(undefined));
    stream.on("error", (error: Error) => resolve(error));
  });
  for await (const chunk of stream) {
    const b = Buffer.from(chunk);
    size += b.length;
    if (size > limit)
      throw new Error("Для редактора доступны файлы до 2 МиБ. Скачайте файл.");
    parts.push(b);
  }
  const closeError = await closed;
  if (closeError) throw closeError;
  return Buffer.concat(parts);
}
export class Files {
  private documents = new Map<string, RemoteDocument>();
  private saving = new Set<string>();
  private jobs = new Map<
    string,
    { transfer: Transfer; abort: AbortController }
  >();
  private waiting: (() => void)[] = [];
  private running = 0;
  hasPendingTransfers() {
    return this.running > 0 || this.waiting.length > 0;
  }
  constructor(private sessions: Sessions) {}
  async list(id: string, target: string) {
    const sftp = await this.sessions.sftp(id);
    const resolved = await sftpCall<string>(sftp, "realpath", target);
    const files = await sftpCall<FileEntryWithStats[]>(
      sftp,
      "readdir",
      resolved,
    );
    const entries: RemoteEntry[] = files
      .filter((f) => ![".", ".."].includes(f.filename))
      .map((f) => ({
        name: f.filename,
        path: path.posix.join(resolved, f.filename),
        kind: f.attrs.isSymbolicLink()
          ? "symlink"
          : f.attrs.isDirectory()
            ? "directory"
            : "file",
        size: f.attrs.size,
        mtime: f.attrs.mtime,
        mode: f.attrs.mode,
        uid: f.attrs.uid,
        gid: f.attrs.gid,
      }));
    return { path: resolved, entries };
  }
  async mkdir(id: string, target: string) {
    await sftpCall(await this.sessions.sftp(id), "mkdir", target, {
      mode: 0o755,
    });
  }
  async createFile(id: string, target: string) {
    const sftp = await this.sessions.sftp(id);
    const handle = await sftpCall<Buffer>(sftp, "open", target, "wx", {
      mode: 0o600,
    });
    await sftpCall(sftp, "close", handle);
  }
  async rename(id: string, from: string, to: string) {
    const sftp = await this.sessions.sftp(id);
    try {
      await sftpCall(sftp, "lstat", to);
      throw new Error("Файл с таким именем уже существует");
    } catch (error) {
      if ((error as { code: number }).code !== 2) throw error;
    }
    await sftpCall(sftp, "rename", from, to);
  }
  async remove(id: string, target: string) {
    const sftp = await this.sessions.sftp(id);
    const stat = await sftpCall<Stats>(sftp, "lstat", target);
    await sftpCall(sftp, stat.isDirectory() ? "rmdir" : "unlink", target);
  }
  async open(id: string, target: string): Promise<RemoteDocument> {
    const existing = [...this.documents.values()].find(
      (d) => d.sessionId === id && d.path === target,
    );
    if (existing) return existing;
    const sftp = await this.sessions.sftp(id);
    const stat = await sftpCall<Stats>(sftp, "lstat", target);
    regular(stat);
    if (stat.size > LIMIT)
      throw new Error("Для редактора доступны файлы до 2 МиБ. Скачайте файл.");
    const bytes = await readLimited(sftp, target);
    if (bytes.includes(0))
      throw new Error("Бинарный файл нельзя открыть в текстовом редакторе");
    const bom = bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191]));
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bom ? bytes.subarray(3) : bytes,
      );
    } catch {
      throw new Error(
        "Файл не является корректным UTF-8. Скачайте его для выбора другой кодировки.",
      );
    }
    if (/\r(?!\n)/.test(text) || (/\r\n/.test(text) && /(?<!\r)\n/.test(text)))
      throw new Error(
        "Смешанные переводы строк: скачайте файл для редактирования",
      );
    const document: RemoteDocument = {
      id: randomUUID(),
      sessionId: id,
      path: target,
      text,
      revision: revision(bytes, stat),
      bom,
      eol: text.includes("\r\n") ? "CRLF" : "LF",
    };
    this.documents.set(document.id, document);
    return document;
  }
  async save(id: string, text: string, expected: string): Promise<SaveReply> {
    const document = this.documents.get(id);
    if (!document) throw new Error("Документ закрыт");
    if (this.saving.has(id)) throw new Error("Сохранение уже выполняется");
    this.saving.add(id);
    let temp: string | undefined;
    let sftp: SFTPWrapper | undefined;
    try {
      sftp = await this.sessions.sftp(document.sessionId);
      const current = await sftpCall<Stats>(sftp, "lstat", document.path);
      regular(current);
      const oldBytes = await readLimited(sftp, document.path);
      if (revision(oldBytes, current) !== expected) return { kind: "conflict" };
      const normalized = text.replace(
        /\r\n|\r|\n/g,
        document.eol === "CRLF" ? "\r\n" : "\n",
      );
      const bytes = Buffer.from(
        (document.bom ? "\uFEFF" : "") + normalized,
        "utf8",
      );
      if (bytes.length > LIMIT)
        throw new Error("Размер файла превышает предел редактора 2 МиБ");
      temp = path.posix.join(
        path.posix.dirname(document.path),
        `.${path.posix.basename(document.path)}.${randomUUID()}.tmp`,
      );
      await new Promise<void>((resolve, reject) => {
        const stream = sftp!.createWriteStream(temp!, {
          flags: "wx",
          mode: 0o600,
        });
        stream.on("error", reject);
        stream.on("close", resolve);
        stream.end(bytes);
      });
      await this.preserve(sftp, temp, current);
      if (digest(await readLimited(sftp, temp)) !== digest(bytes))
        throw new Error("Проверка записанного файла не пройдена");
      const beforeReplace = await sftpCall<Stats>(sftp, "lstat", document.path);
      regular(beforeReplace);
      if (
        revision(await readLimited(sftp, document.path), beforeReplace) !==
        expected
      )
        return { kind: "conflict" };
      await this.replace(sftp, temp, document.path);
      temp = undefined;
      const stat = await sftpCall<Stats>(sftp, "lstat", document.path);
      const verified = await readLimited(sftp, document.path);
      if (!verified.equals(bytes))
        throw new Error(
          "Содержимое после сохранения изменилось. Перечитайте файл.",
        );
      const next = {
        ...document,
        text: normalized,
        revision: revision(verified, stat),
      };
      this.documents.set(id, next);
      return { kind: "saved", document: next };
    } finally {
      if (temp && sftp) await sftpCall(sftp, "unlink", temp).catch(() => {});
      this.saving.delete(id);
    }
  }
  private async preserve(sftp: SFTPWrapper, target: string, source: Stats) {
    const created = await sftpCall<Stats>(sftp, "lstat", target);
    if (created.uid !== source.uid || created.gid !== source.gid)
      await sftpCall(sftp, "chown", target, source.uid, source.gid);
    await sftpCall(sftp, "chmod", target, source.mode & 0o7777);
    const checked = await sftpCall<Stats>(sftp, "lstat", target);
    if (
      checked.uid !== source.uid ||
      checked.gid !== source.gid ||
      (checked.mode & 0o7777) !== (source.mode & 0o7777)
    )
      throw new Error(
        "Не удалось сохранить владельца и права. Исходный файл не заменён.",
      );
  }
  private async replace(sftp: SFTPWrapper, from: string, to: string) {
    try {
      await sftpCall(sftp, "ext_openssh_rename", from, to);
    } catch (error) {
      throw new Error(
        "Сервер не выполнил атомарную замену. Исходник не удалялся; можно скачать изменения и сохранить другим способом.",
        { cause: error },
      );
    }
  }
  closeDocument(id: string) {
    if (this.saving.has(id)) throw new Error("Дождитесь сохранения");
    this.documents.delete(id);
  }
  async reloadDocument(id: string) {
    const doc = this.documents.get(id);
    if (!doc) throw new Error("Документ закрыт");
    this.documents.delete(id);
    return this.open(doc.sessionId, doc.path);
  }
  closeSession(id: string) {
    this.cancelSession(id);
    for (const [key, document] of this.documents)
      if (document.sessionId === id) this.documents.delete(key);
  }
  cancelSession(id: string) {
    for (const job of this.jobs.values())
      if (
        job.transfer.sessionId === id &&
        ["queued", "running"].includes(job.transfer.state)
      )
        this.cancel(job.transfer.id);
  }
  cancel(id: string) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.abort.abort();
    if (job.transfer.state === "queued") {
      job.transfer.state = "cancelled";
      this.sessions.emit({ kind: "transfer", transfer: { ...job.transfer } });
    }
  }
  private drain() {
    while (this.running < 2 && this.waiting.length) {
      this.running++;
      this.waiting.shift()!();
    }
  }
  async transfer(
    sessionId: string,
    direction: "upload" | "download",
    local: string,
    remote: string,
    replace: boolean,
    waitForCompletion = false,
  ) {
    const sftp = await this.sessions.sftp(sessionId);
    const total =
      direction === "upload"
        ? (await fs.stat(local)).size
        : (await sftpCall<Stats>(sftp, "stat", remote)).size;
    const transfer: Transfer = {
      id: randomUUID(),
      sessionId,
      name: path.posix.basename(remote),
      direction,
      bytes: 0,
      total,
      state: "queued",
    };
    const abort = new AbortController();
    let finish!: () => void;
    const completed = new Promise<void>((resolve) => { finish = resolve; });
    this.jobs.set(transfer.id, { transfer, abort });
    this.sessions.emit({ kind: "transfer", transfer: { ...transfer } });
    // Start without holding the IPC request open; cancellation/progress remains available.
    this.waiting.push(() => {
      void (async () => {
        let temp: string | undefined;
        try {
          if (abort.signal.aborted) throw new Error("Отменено");
          transfer.state = "running";
          this.sessions.emit({ kind: "transfer", transfer: { ...transfer } });
          let last = 0;
          const meter = new Transform({
            transform: (chunk: Buffer, _encoding, callback) => {
              transfer.bytes += chunk.length;
              const now = Date.now();
              if (now - last > 150) {
                this.sessions.emit({
                  kind: "transfer",
                  transfer: { ...transfer },
                });
                last = now;
              }
              callback(null, chunk);
            },
          });
          if (direction === "upload") {
            let previous: Stats | undefined;
            try {
              previous = await sftpCall<Stats>(sftp, "lstat", remote);
            } catch (e) {
              if ((e as { code: number }).code !== 2) throw e;
            }
            if (previous) {
              regular(previous);
              if (!replace) throw new Error("Файл уже существует");
            }
            temp = path.posix.join(
              path.posix.dirname(remote),
              `.${path.posix.basename(remote)}.${transfer.id}.tmp`,
            );
            await pipeline(
              createReadStream(local),
              meter,
              sftp.createWriteStream(temp, { flags: "wx", mode: 0o600 }),
              { signal: abort.signal },
            );
            abort.signal.throwIfAborted();
            if (previous) {
              await this.preserve(sftp, temp, previous);
              abort.signal.throwIfAborted();
              await this.replace(sftp, temp, remote);
            } else await sftpCall(sftp, "rename", temp, remote);
            temp = undefined;
          } else {
            temp = `${local}.${transfer.id}.part`;
            await pipeline(
              sftp.createReadStream(remote),
              meter,
              createWriteStream(temp, { flags: "wx", mode: 0o600 }),
              { signal: abort.signal },
            );
            abort.signal.throwIfAborted();
            await fs.rename(temp, local);
            temp = undefined;
          }
          transfer.state = "done";
        } catch (error) {
          transfer.state = abort.signal.aborted ? "cancelled" : "failed";
          transfer.error = abort.signal.aborted
            ? undefined
            : (error as Error).message;
        } finally {
          if (temp) {
            if (direction === "upload")
              await sftpCall(sftp, "unlink", temp).catch(() => {});
            else await fs.unlink(temp).catch(() => {});
          }
          this.sessions.emit({ kind: "transfer", transfer: { ...transfer } });
          if (this.jobs.size > 100)
            for (const [key, job] of this.jobs) {
              if (!["running", "queued"].includes(job.transfer.state))
                this.jobs.delete(key);
              if (this.jobs.size <= 100) break;
            }
          this.running--;
          this.drain();
          finish();
        }
      })();
    });
    this.drain();
    if (waitForCompletion) {
      await completed;
      if (transfer.state !== "done")
        throw new Error(transfer.error || "Передача отменена");
    }
  }
}

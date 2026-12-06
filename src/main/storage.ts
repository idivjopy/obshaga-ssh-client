import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  librarySchema,
  profileInputSchema,
  folderSchema,
  settingsSchema,
  validateTree,
} from "../shared/validation";
import type {
  Folder,
  Library,
  ProfileInput,
  Settings,
} from "../shared/contracts";

export class JsonStore<T> {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    readonly file: string,
    private schema: z.ZodType<T>,
    private initial: T,
  ) {}
  async read(): Promise<T> {
    await this.queue;
    try {
      return this.schema.parse(
        JSON.parse(await fs.readFile(this.file, "utf8")),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return structuredClone(this.initial);
      throw new Error(
        `Не удалось прочитать ${path.basename(this.file)}. Исходные данные сохранены; проверьте файл и резервную копию.`,
        { cause: error },
      );
    }
  }
  async update(change: (current: T) => T | Promise<T>): Promise<T> {
    const operation = this.queue.then(async () => {
      let current: T;
      try {
        current = this.schema.parse(
          JSON.parse(await fs.readFile(this.file, "utf8")),
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT")
          throw new Error("Хранилище повреждено. Данные не перезаписаны.");
        current = structuredClone(this.initial);
      }
      const next = this.schema.parse(await change(current));
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const temp = `${this.file}.${randomUUID()}.tmp`;
      try {
        const handle = await fs.open(temp, "wx", 0o600);
        try {
          await handle.writeFile(JSON.stringify(next, null, 2), "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        try {
          await fs.copyFile(this.file, `${this.file}.bak`);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        }
        await fs.rename(temp, this.file);
      } finally {
        await fs.unlink(temp).catch(() => {});
      }
      return next;
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
}
export interface Encryptor {
  encrypt(value: string): Promise<Buffer>;
  decrypt(value: Buffer): Promise<string>;
}
export class SecretStore {
  private disk: JsonStore<Record<string, string>>;
  constructor(
    directory: string,
    private crypto: Encryptor,
  ) {
    this.disk = new JsonStore(
      path.join(directory, "secrets.json"),
      z.record(z.string(), z.string()),
      {},
    );
  }
  async put(value: string) {
    const encrypted = await this.crypto.encrypt(value);
    const id = randomUUID();
    await this.disk.update((data) => ({
      ...data,
      [id]: encrypted.toString("base64"),
    }));
    return id;
  }
  async get(id?: string) {
    if (!id) return undefined;
    const encoded = (await this.disk.read())[id];
    return encoded
      ? this.crypto.decrypt(Buffer.from(encoded, "base64"))
      : undefined;
  }
  async delete(id?: string) {
    if (id)
      await this.disk.update((data) => {
        delete data[id];
        return data;
      });
  }
}
export class ProfileStore {
  readonly disk: JsonStore<Library>;
  constructor(
    directory: string,
    private secrets: SecretStore,
  ) {
    this.disk = new JsonStore(
      path.join(directory, "profiles.json"),
      librarySchema,
      {
        version: 1,
        profiles: [],
        folders: [],
        settings: {
          theme: "system",
          appearance: "graphite",
          fontSize: 14,
          commandHints: true,
        },
      },
    );
  }
  async read() {
    const data = await this.disk.read();
    validateTree(data.folders, data.profiles);
    return data;
  }
  async save(input: ProfileInput) {
    const parsed = profileInputSchema.parse(input);
    const { secret, remember, forgetSecret, ...profile } = parsed;
    const createdRef =
      remember && secret !== undefined && secret !== ""
        ? await this.secrets.put(secret)
        : undefined;
    let secretRef: string | undefined;
    let previousRef: string | undefined;
    let result: Library;
    try {
      result = await this.disk.update((data) => {
        const existing = data.profiles.find((p) => p.id === profile.id);
        previousRef = existing?.secretRef;
        secretRef =
          createdRef ??
          (forgetSecret || existing?.auth !== profile.auth
            ? undefined
            : previousRef);
        const next = { ...profile, ...(secretRef ? { secretRef } : {}) };
        data.profiles = [
          ...data.profiles.filter((p) => p.id !== profile.id),
          next,
        ];
        validateTree(data.folders, data.profiles);
        return data;
      });
    } catch (error) {
      if (createdRef) await this.secrets.delete(createdRef).catch(() => {});
      throw error;
    }
    // Once metadata commits, cleanup must never roll back or delete its new secret.
    if (previousRef !== secretRef)
      await this.secrets.delete(previousRef).catch(() => {});
    return result;
  }
  async remove(id: string) {
    let secretRef: string | undefined;
    const result = await this.disk.update((data) => {
      secretRef = data.profiles.find((p) => p.id === id)?.secretRef;
      data.profiles = data.profiles.filter((p) => p.id !== id);
      return data;
    });
    await this.secrets.delete(secretRef).catch(() => {});
    return result;
  }
  folder(input: Folder) {
    const folder = folderSchema.parse(input);
    return this.disk.update((data) => {
      data.folders = [
        ...data.folders.filter((f) => f.id !== folder.id),
        folder,
      ];
      validateTree(data.folders, data.profiles);
      return data;
    });
  }
  removeFolder(id: string) {
    return this.disk.update((data) => {
      if (
        data.folders.some((f) => f.parentId === id) ||
        data.profiles.some((p) => p.folderId === id)
      )
        throw new Error("Сначала переместите или удалите содержимое папки");
      data.folders = data.folders.filter((f) => f.id !== id);
      return data;
    });
  }
  settings(input: Settings) {
    const settings = settingsSchema.parse(input);
    return this.disk.update((data) => ({ ...data, settings }));
  }
  async export() {
    const data = await this.read();
    return {
      ...data,
      profiles: data.profiles.map(({ secretRef, ...profile }) => profile),
    };
  }
  async import(value: unknown) {
    const parsed = librarySchema.parse(value);
    validateTree(parsed.folders, parsed.profiles);
    const ids = new Map(parsed.folders.map((f) => [f.id, randomUUID()]));
    return this.disk.update((data) => {
      data.folders.push(
        ...parsed.folders.map((f) => ({
          ...f,
          id: ids.get(f.id)!,
          parentId: f.parentId ? ids.get(f.parentId)! : null,
        })),
      );
      data.profiles.push(
        ...parsed.profiles.map(({ secretRef, ...p }) => ({
          ...p,
          id: randomUUID(),
          folderId: p.folderId ? ids.get(p.folderId)! : null,
        })),
      );
      validateTree(data.folders, data.profiles);
      return data;
    });
  }
}

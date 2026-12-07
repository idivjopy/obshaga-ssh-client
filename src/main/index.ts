import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  safeStorage,
  clipboard,
  Menu,
  nativeTheme,
} from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { ProfileStore, SecretStore } from "./storage";
import { Sessions } from "./sessions";
import { Files } from "./files";
import { configureUpdates } from "./updates";
import {
  folderSchema,
  identifier,
  profileInputSchema,
  remotePath,
  settingsSchema,
} from "../shared/validation";
import type { AppEvent } from "../shared/contracts";

app.setName("SSH Client");
if (process.env.SSH_CLIENT_DATA_DIR)
  app.setPath("userData", path.resolve(process.env.SSH_CLIENT_DATA_DIR));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  let window: BrowserWindow | undefined;
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app
    .whenReady()
    .then(async () => {
      Menu.setApplicationMenu(null);
      const directory = app.getPath("userData");
      const secrets = new SecretStore(directory, {
        async encrypt(value) {
          if (!(await safeStorage.isAsyncEncryptionAvailable()))
            throw new Error(
              "Защищённое хранилище Windows недоступно. Пароль не сохранён.",
            );
          return safeStorage.encryptStringAsync(value);
        },
        async decrypt(value) {
          if (!(await safeStorage.isAsyncEncryptionAvailable()))
            throw new Error("Не удалось открыть защищённое хранилище Windows");
          return (await safeStorage.decryptStringAsync(value)).result;
        },
      });
      const profiles = new ProfileStore(directory, secrets);
      const saved = await profiles.read().catch(() => undefined);
      nativeTheme.themeSource = saved?.settings.theme ?? "system";
      const emit = (event: AppEvent) => {
        if (window && !window.isDestroyed())
          window.webContents.send("ssh:event", event);
      };
      const sessions = new Sessions(directory, secrets, emit);
      const files = new Files(sessions);
      const dragFiles = new Map<string, { sessionId: string; local: string }>();
      const rendererFile = path.join(__dirname, "../renderer/index.html");
      const rendererUrl = pathToFileURL(rendererFile).href;
      window = new BrowserWindow({
        width: 1440,
        height: 920,
        minWidth: 920,
        minHeight: 620,
        icon: path.join(__dirname, "../../assets/app.ico"),
        backgroundColor: nativeTheme.shouldUseDarkColors
          ? "#20262d"
          : "#f1f4f7",
        title: "SSH Client",
        show: false,
        webPreferences: {
          preload: path.join(__dirname, "../preload/index.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          spellcheck: false,
        },
      });
      const currentWindow = window;
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      window.webContents.on("will-navigate", (event) => event.preventDefault());
      window.webContents.session.setPermissionRequestHandler(
        (_wc, _permission, callback) => callback(false),
      );
      window.webContents.session.setPermissionCheckHandler(() => false);
      window.webContents.on("will-prevent-unload", (event) => {
        const choice = dialog.showMessageBoxSync(currentWindow, {
          type: "warning",
          title: "Несохранённые изменения",
          message: "Закрыть приложение и потерять несохранённые изменения?",
          buttons: ["Остаться", "Закрыть"],
          defaultId: 0,
          cancelId: 0,
        });
        if (choice === 1) event.preventDefault();
      });
      window.once("ready-to-show", () => window?.show());
      window.on("closed", () => {
        sessions.closeAll();
        window = undefined;
      });
      // Only the local top frame can invoke these individually validated operations.
      function handle<T>(
        name: string,
        schema: z.ZodType<T>,
        action: (input: T) => unknown,
      ) {
        ipcMain.handle(`ssh:${name}`, async (event, input: unknown) => {
          if (
            event.sender !== currentWindow.webContents ||
            event.senderFrame !== currentWindow.webContents.mainFrame ||
            event.senderFrame.url !== rendererUrl
          )
            throw new Error("Недопустимый источник запроса");
          try {
            return await action(schema.parse(input));
          } catch (error) {
            if (error instanceof z.ZodError)
              throw new Error("Некорректные поля запроса");
            throw new Error(
              error instanceof Error ? error.message : "Операция не выполнена",
            );
          }
        });
      }
      const noArgs = z.undefined();
      let dirtyEditors = false;
      handle("dirtyEditors", z.boolean(), (dirty) => {
        dirtyEditors = dirty;
      });
      handle(
        "checkForUpdates",
        noArgs,
        configureUpdates(
          currentWindow,
          () => !dirtyEditors && !files.hasPendingTransfers(),
        ),
      );
      const sessionPath = z.tuple([identifier, remotePath]);
      handle("library", noArgs, () => profiles.read());
      handle("saveProfile", profileInputSchema, (input) =>
        profiles.save(input),
      );
      handle("deleteProfile", identifier, (id) => profiles.remove(id));
      handle("saveFolder", folderSchema, (folder) => profiles.folder(folder));
      handle("deleteFolder", identifier, (id) => profiles.removeFolder(id));
      handle("settings", settingsSchema, async (settings) => {
        const library = await profiles.settings(settings);
        nativeTheme.themeSource = library.settings.theme;
        return library;
      });
      handle("chooseKey", noArgs, async () => {
        const result = await dialog.showOpenDialog(currentWindow, {
          title: "Выберите закрытый SSH-ключ",
          properties: ["openFile"],
        });
        return result.canceled ? null : result.filePaths[0];
      });
      handle("exportProfiles", noArgs, async () => {
        const result = await dialog.showSaveDialog(currentWindow, {
          title: "Экспорт без паролей",
          defaultPath: "ssh-connections.json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (!result.canceled && result.filePath)
          await fs.writeFile(
            result.filePath,
            JSON.stringify(await profiles.export(), null, 2),
            "utf8",
          );
      });
      handle("importProfiles", noArgs, async () => {
        const result = await dialog.showOpenDialog(currentWindow, {
          title: "Импорт подключений",
          filters: [{ name: "JSON", extensions: ["json"] }],
          properties: ["openFile"],
        });
        if (result.canceled) return profiles.read();
        const stat = await fs.stat(result.filePaths[0]);
        if (stat.size > 5 * 1024 * 1024)
          throw new Error("Файл импорта слишком большой");
        return profiles.import(
          JSON.parse(await fs.readFile(result.filePaths[0], "utf8")),
        );
      });
      handle("forgetHost", identifier, async (id) => {
        const profile = (await profiles.read()).profiles.find(
          (p) => p.id === id,
        );
        if (!profile) throw new Error("Профиль не найден");
        await sessions.forget(profile);
      });
      handle(
        "connect",
        z
          .object({
            profileId: identifier.optional(),
            draft: profileInputSchema.optional(),
            secret: z.string().max(16384).optional(),
          })
          .strict()
          .refine((v) => !!v.profileId !== !!v.draft),
        async (input) => {
          const profile = input.profileId
            ? (await profiles.read()).profiles.find(
                (p) => p.id === input.profileId,
              )
            : input.draft;
          if (!profile) throw new Error("Подключение не найдено");
          if (profile.auth === "privateKey" && !profile.keyPath)
            throw new Error("Выберите SSH-ключ");
          return sessions.create(profile, input.secret ?? input.draft?.secret);
        },
      );
      handle("disconnect", identifier, (id) => {
        files.cancelSession(id);
        sessions.disconnect(id);
      });
      handle("reconnect", identifier, (id) => sessions.reconnect(id));
      handle("closeSession", identifier, (id) => {
        files.closeSession(id);
        sessions.close(id);
      });
      handle("attach", identifier, (id) => sessions.attach(id));
      handle(
        "write",
        z.tuple([identifier, z.string().max(1024 * 1024)]),
        ([id, data]) => sessions.write(id, data),
      );
      handle(
        "acknowledge",
        z.tuple([
          identifier,
          z
            .number()
            .int()
            .min(0)
            .max(1024 * 1024),
        ]),
        ([id, bytes]) => sessions.acknowledge(id, bytes),
      );
      handle(
        "resize",
        z.tuple([
          identifier,
          z.number().int().min(2).max(1000),
          z.number().int().min(1).max(1000),
        ]),
        ([id, cols, rows]) => sessions.resize(id, cols, rows),
      );
      handle(
        "answer",
        z.tuple([identifier, z.array(z.string().max(16384)).max(32)]),
        ([id, values]) => sessions.answer(id, values),
      );
      handle("list", sessionPath, ([id, target]) => files.list(id, target));
      handle("mkdir", sessionPath, ([id, target]) => files.mkdir(id, target));
      handle("createFile", sessionPath, ([id, target]) =>
        files.createFile(id, target),
      );
      handle(
        "rename",
        z.tuple([identifier, remotePath, remotePath]),
        ([id, from, to]) => files.rename(id, from, to),
      );
      handle("remove", sessionPath, async ([id, target]) => {
        const choice = await dialog.showMessageBox(currentWindow, {
          type: "warning",
          message: `Удалить с сервера?\n${sessions.get(id).info.profile.host}\n${target}`,
          detail: "Удаление необратимо. Папки удаляются только пустыми.",
          buttons: ["Отмена", "Удалить"],
          defaultId: 0,
          cancelId: 0,
        });
        if (choice.response === 1) await files.remove(id, target);
      });
      async function uploadPaths(id: string, target: string, paths: string[]) {
        sessions.get(id);
        for (const local of paths) {
          if (!path.isAbsolute(local) || !(await fs.stat(local)).isFile())
            throw new Error(
              "Перетаскивайте обычные файлы. Передача папок пока не поддерживается.",
            );
          const remote = path.posix.join(target, path.basename(local));
          const list = await files.list(id, target);
          let replace = false;
          if (list.entries.some((f) => f.path === remote)) {
            const answer = await dialog.showMessageBox(currentWindow, {
              type: "warning",
              message: `Заменить файл на ${sessions.get(id).info.profile.host}?\n${remote}`,
              buttons: ["Пропустить", "Заменить"],
              defaultId: 0,
              cancelId: 0,
            });
            replace = answer.response === 1;
            if (!replace) continue;
          }
          await files.transfer(id, "upload", local, remote, replace);
        }
      }
      handle("upload", sessionPath, async ([id, target]) => {
        sessions.get(id);
        const choice = await dialog.showOpenDialog(currentWindow, {
          title: "Выберите файлы для загрузки",
          properties: ["openFile", "multiSelections"],
        });
        if (!choice.canceled) await uploadPaths(id, target, choice.filePaths);
      });
      handle(
        "uploadDropped",
        z.tuple([
          identifier,
          remotePath,
          z
            .array(
              z
                .string()
                .min(1)
                .max(32768)
                .refine((value) => !value.includes("\0")),
            )
            .min(1)
            .max(1000),
        ]),
        ([id, target, paths]) => uploadPaths(id, target, paths),
      );
      handle("prepareDrag", sessionPath, async ([id, target]) => {
        const listing = await files.list(id, path.posix.dirname(target));
        if (
          !listing.entries.some(
            (entry) => entry.path === target && entry.kind === "file",
          )
        )
          throw new Error(
            "Перетаскивать с сервера можно только обычные файлы.",
          );
        const temp = await fs.mkdtemp(
          path.join(app.getPath("temp"), "ssh-client-drag-"),
        );
        const name =
          path.posix
            .basename(target)
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
            .replace(/[. ]+$/, "") || "download";
        const local = path.join(
          temp,
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)
            ? `_${name}`
            : name,
        );
        await files.transfer(id, "download", local, target, false, true);
        sessions.get(id);
        const token = randomUUID();
        dragFiles.set(token, { sessionId: id, local });
        return token;
      });
      ipcMain.on("ssh:startDrag", (event, token: unknown) => {
        if (
          event.sender !== currentWindow.webContents ||
          event.senderFrame !== currentWindow.webContents.mainFrame ||
          event.senderFrame?.url !== rendererUrl ||
          typeof token !== "string"
        )
          return;
        const prepared = dragFiles.get(token);
        if (!prepared) return;
        try {
          sessions.get(prepared.sessionId);
          event.sender.startDrag({
            file: prepared.local,
            icon: path.join(__dirname, "../../assets/app.png"),
          });
        } catch {
          /* A closed session cannot start a new drag. */
        }
      });
      handle("download", sessionPath, async ([id, target]) => {
        sessions.get(id);
        const choice = await dialog.showSaveDialog(currentWindow, {
          title: "Скачать файл",
          defaultPath: path.posix
            .basename(target)
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_"),
        });
        if (!choice.canceled && choice.filePath)
          await files.transfer(id, "download", choice.filePath, target, true);
      });
      handle("cancelTransfer", identifier, (id) => files.cancel(id));
      handle("openDocument", sessionPath, ([id, target]) =>
        files.open(id, target),
      );
      handle(
        "saveDocument",
        z.tuple([
          identifier,
          z.string().max(2 * 1024 * 1024),
          z.string().max(256),
        ]),
        ([id, text, revision]) => files.save(id, text, revision),
      );
      handle("closeDocument", identifier, (id) => files.closeDocument(id));
      handle("reloadDocument", identifier, (id) => files.reloadDocument(id));
      handle(
        "saveCopy",
        z.tuple([identifier, z.string().max(2 * 1024 * 1024)]),
        async ([_id, text]) => {
          const choice = await dialog.showSaveDialog(currentWindow, {
            title: "Сохранить изменения на компьютере",
            defaultPath: "edited-copy.txt",
          });
          if (!choice.canceled && choice.filePath)
            await fs.writeFile(choice.filePath, text, "utf8");
        },
      );
      handle("readClipboard", noArgs, async () =>
        (await clipboard.readText()).slice(0, 1024 * 1024),
      );
      handle("writeClipboard", z.string().max(1024 * 1024), (text) =>
        clipboard.writeText(text),
      );
      await window.loadFile(rendererFile);
    })
    .catch((error) => {
      dialog.showErrorBox("SSH Client", error.message);
      app.quit();
    });
  app.on("window-all-closed", () => app.quit());
}

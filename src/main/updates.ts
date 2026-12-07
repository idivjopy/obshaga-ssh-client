import { app, dialog, type BrowserWindow } from "electron";
import { autoUpdater } from "electron-updater";

export function configureUpdates(
  window: BrowserWindow,
  canRestart: () => boolean,
) {
  const enabled =
    app.isPackaged &&
    process.platform === "win32" &&
    !process.env.SSH_CLIENT_DATA_DIR;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableWebInstaller = true;
  // Keep the full installer as the single download path.
  autoUpdater.disableDifferentialDownload = true;
  autoUpdater.on("error", (error) =>
    console.warn("Update check:", error.message),
  );

  let busy = false;
  let dismissed: string | undefined;
  let downloaded: string | undefined;
  async function check(manual: boolean) {
    if (busy || window.isDestroyed()) return;
    if (!enabled) {
      if (manual)
        await dialog.showMessageBox(window, {
          message: "Обновления доступны в установленной версии для Windows.",
        });
      return;
    }
    busy = true;
    let updateOffered = false;
    try {
      const result = await autoUpdater.checkForUpdates();
      if (!result?.isUpdateAvailable) {
        if (manual)
          await dialog.showMessageBox(window, {
            message: "У вас установлена актуальная версия.",
          });
        return;
      }
      const version = result.updateInfo.version;
      if (!manual && dismissed === version) return;
      dismissed = version;
      updateOffered = true;
      if (downloaded !== version) {
        const answer = await dialog.showMessageBox(window, {
          title: "Обновление SSH Client",
          message: `Доступна версия ${version}`,
          detail:
            "Установщик будет загружен из GitHub Releases. Текущие подключения продолжат работать во время загрузки.",
          buttons: ["Скачать обновление", "Позже"],
          defaultId: 0,
          cancelId: 1,
        });
        if (answer.response !== 0 || window.isDestroyed()) return;
        const files = await autoUpdater.downloadUpdate();
        if (!files.length) throw new Error("Установщик не загружен");
        downloaded = version;
      }
      if (window.isDestroyed()) return;
      const answer = await dialog.showMessageBox(window, {
        title: "Обновление готово",
        message: `Установить версию ${version} и перезапустить приложение?`,
        detail:
          "При перезапуске активные SSH-сеансы и передачи файлов завершатся. Сначала сохраните изменения и дождитесь завершения передач.",
        buttons: ["Установить и перезапустить", "Позже"],
        defaultId: 1,
        cancelId: 1,
      });
      if (answer.response === 0 && !window.isDestroyed()) {
        if (canRestart()) autoUpdater.quitAndInstall(false, true);
        else
          await dialog.showMessageBox(window, {
            message:
              "Сохраните открытые изменения и дождитесь завершения передач.",
            detail: "Затем снова выберите «Проверить обновления» в настройках.",
          });
      }
    } catch (error) {
      if ((manual || updateOffered) && !window.isDestroyed())
        await dialog.showMessageBox(window, {
          type: "warning",
          message: "Не удалось получить обновление.",
          detail: "Проверьте доступ к GitHub и повторите проверку позже.",
        });
      console.warn("Update:", error instanceof Error ? error.message : error);
    } finally {
      busy = false;
    }
  }

  if (enabled) {
    const startup = setTimeout(() => void check(false), 5000);
    const interval = setInterval(() => void check(false), 15 * 60 * 1000);
    window.once("closed", () => {
      clearTimeout(startup);
      clearInterval(interval);
    });
  }
  return () => check(true);
}

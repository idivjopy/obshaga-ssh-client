import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { _electron as electron } from "playwright";

const release = path.resolve("release");
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const filename = `SSH.Client.Setup.${version}.exe`;
const manifest = await readFile(path.join(release, "latest.yml"), "utf8");
// Simulate an older client while serving the real release installer and hash.
const previous = "0.1.5";
const data = await mkdtemp(path.resolve("release", "update-test-"));
const env = { ...process.env, SSH_CLIENT_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
const server = createServer((request, response) => {
  console.log("Update server:", request.method, request.url);
  if (request.url?.split("?")[0] === "/latest.yml") response.end(manifest);
  else if (request.url?.split("?")[0] === `/${filename}`)
    createReadStream(path.join(release, filename)).pipe(response);
  else response.writeHead(404).end();
});
let desktop;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  desktop = await electron.launch({
    executablePath: path.join(release, "win-unpacked", "SSH Client.exe"),
    args: [],
    cwd: process.cwd(),
    env,
    timeout: 30000,
  });
  await desktop.firstWindow({ timeout: 15000 });
  console.log("Testing update discovery in the packaged app.");
  const result = await Promise.race([desktop.evaluate(async (_electron, settings) => {
    const main = process.mainModule;
    const { NsisUpdater } = main.require("electron-updater");
    const { ElectronHttpExecutor } = main.require("electron-updater/out/electronHttpExecutor");
    const updater = new NsisUpdater(
      undefined,
      {
        version: settings.previous,
        name: "test",
        isPackaged: true,
        appUpdateConfigPath: settings.config,
        userDataPath: settings.data,
        baseCachePath: settings.data,
        whenReady: async () => {},
        quit() { throw new Error("Unexpected quit"); },
        relaunch() { throw new Error("Unexpected relaunch"); },
        onQuit() {},
      },
    );
    updater.httpExecutor = new ElectronHttpExecutor();
    updater.setFeedURL({ provider: "generic", url: settings.url });
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.disableDifferentialDownload = true;
    const check = await updater.checkForUpdates();
    if (!check?.isUpdateAvailable || check.downloadPromise)
      throw new Error("Expected an update without automatic download");
    const downloaded = await updater.downloadUpdate();
    return { version: check.updateInfo.version, downloaded: downloaded.length };
  }, {
    previous,
    data,
    config: path.join(release, "win-unpacked", "resources", "app-update.yml"),
    url: `http://127.0.0.1:${server.address().port}/`,
  }), new Promise((_, reject) => {
    setTimeout(() => reject(new Error("Update verification timed out")), 30000).unref();
  })]);
  assert.equal(result.version, version);
  assert.ok(result.downloaded > 0);
  console.log("The packaged updater detected and verified the installer after explicit download.");
} finally {
  if (desktop) await desktop.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  if (path.dirname(data) === release && path.basename(data).startsWith("update-test-"))
    await rm(data, { recursive: true, force: true });
}

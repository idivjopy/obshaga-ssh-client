import { _electron as electron } from "playwright";
import { createFixture } from "../tests/fixtures/server.ts";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.cwd();
const data = path.join(root, ".test-data", "smoke-" + Date.now());
const results = path.join(root, "test-results");
await mkdir(results, { recursive: true });
const fixture = await createFixture();
let desktop;
const env = { ...process.env, SSH_CLIENT_DATA_DIR: data };
delete env.ELECTRON_RUN_AS_NODE;
const executablePath = process.env.SSH_CLIENT_EXECUTABLE;
const launch = () =>
  electron.launch({
    ...(executablePath ? { executablePath, args: [] } : { args: ["."] }),
    cwd: root,
    env,
    timeout: 30000,
  });
const started = Date.now();
try {
  desktop = await launch();
  const page = await desktop.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForSelector(".welcome");
  assert.deepEqual(
    await page.evaluate(() => ({
      node: typeof globalThis.require,
      process: typeof globalThis.process,
    })),
    { node: "undefined", process: "undefined" },
  );
  const startupMs = Date.now() - started;
  const emptyMetrics = await desktop.evaluate(({ app }) =>
    app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0),
  );
  await page.screenshot({ path: path.join(results, "welcome.png") });
  await page.getByRole("button", { name: "Подключение", exact: true }).click();
  const dialog = page.locator("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill("Local test");
  await dialog.getByLabel("Адрес", { exact: true }).fill("127.0.0.1");
  await dialog.getByLabel("Порт", { exact: true }).fill(String(fixture.port));
  await dialog.getByLabel("Логин", { exact: true }).fill("test");
  await dialog.getByLabel("Пароль", { exact: true }).fill("test-password");
  await dialog.getByLabel("Начальная папка SFTP").fill("/app");
  await dialog.getByRole("checkbox").check();
  await dialog
    .getByRole("button", { name: "Сохранить и подключиться" })
    .click();
  await page.getByRole("button", { name: "Доверять и сохранить" }).click();
  await page.waitForFunction(() =>
    document
      .querySelector(".session-tab .connection-dot")
      ?.classList.contains("connected"),
  );
  await page
    .getByRole("button", { name: "Подключиться к Local test", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".session-tab .connection-dot.connected")
        .length === 2,
  );
  await page
    .getByRole("button", { name: "Подключиться к Local test", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".session-tab .connection-dot.connected")
        .length === 3,
  );
  const threeTabMetrics = await desktop.evaluate(({ app }) =>
    app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0),
  );
  await page.getByRole("tab").nth(0).click();
  await page.waitForFunction(() =>
    document.activeElement?.classList.contains("xterm-helper-textarea"),
  );
  await page.locator(".session-workspace:visible .path-input input").focus();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForFunction(() =>
    document.activeElement?.classList.contains("xterm-helper-textarea"),
  );
  const geometry = await page
    .locator(".session-workspace:visible .terminal-mount")
    .evaluate((mount) => {
      const outer = mount.getBoundingClientRect();
      const screen = mount
        .querySelector(".xterm-screen")
        .getBoundingClientRect();
      const scrollbar = mount
        .querySelector(".scrollbar.vertical")
        ?.getBoundingClientRect();
      return {
        right: screen.right,
        bottom: screen.bottom,
        outerRight: outer.right,
        outerBottom: outer.bottom,
        scrollbarLeft: scrollbar?.left,
      };
    });
  assert.ok(
    geometry.right <= geometry.outerRight &&
      geometry.bottom <= geometry.outerBottom,
    "Terminal text must fit inside its mount",
  );
  if (geometry.scrollbarLeft)
    assert.ok(
      geometry.right <= geometry.scrollbarLeft,
      "Scrollbar must not overlap terminal text",
    );
  const remoteRow = page
    .locator(".session-workspace:visible .file-row")
    .filter({ hasText: "app.yaml" });
  await remoteRow.click();
  await page
    .getByRole("button", { name: "Подготовить к перетаскиванию", exact: true })
    .click();
  await page
    .locator(".session-workspace:visible .file-drag-help")
    .filter({ hasText: "готов" })
    .waitFor();
  await remoteRow.evaluate((row) => {
    // Verify readiness via UI; native Explorer destination is checked manually.
    row.setAttribute("data-drag-ready", String(row.draggable));
  });
  assert.equal(await remoteRow.getAttribute("data-drag-ready"), "true");
  const dropSource = path.join(data, "drop-upload.txt");
  await writeFile(dropSource, "uploaded by drop");
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "smoke-drop-file";
    document.body.append(input);
  });
  await page.locator("#smoke-drop-file").setInputFiles(dropSource);
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(document.querySelector("#smoke-drop-file").files[0]);
    document
      .querySelector(".session-workspace[style*='flex'] .files-pane")
      .dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    document.querySelector("#smoke-drop-file").remove();
  });
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".session-workspace .file-row")].some((row) =>
      row.textContent.includes("drop-upload.txt"),
    ),
  );
  assert.equal(
    fixture.nodes.get("/app/drop-upload.txt").bytes.toString(),
    "uploaded by drop",
  );
  await page
    .locator(".session-workspace:visible .xterm-helper-textarea")
    .focus();
  await page.evaluate(() => window.ssh.writeClipboard("paste-once"));
  await page.keyboard.press("Control+Shift+V");
  await page.waitForFunction(() => {
    const workspace = [...document.querySelectorAll(".session-workspace")].find(
      (element) => element instanceof HTMLElement && element.offsetParent,
    );
    return workspace
      ?.querySelector(".xterm-screen")
      ?.textContent?.includes("paste-once");
  });
  const pastedText =
    (await page
      .locator(".session-workspace:visible .xterm-screen")
      .textContent()) || "";
  assert.equal(
    pastedText.match(/paste-once/g)?.length,
    1,
    "Ctrl+Shift+V must insert clipboard text exactly once",
  );
  await page.keyboard.press("Control+C");
  await page.evaluate(() => window.ssh.writeClipboard("right-click-once"));
  await page
    .locator(".session-workspace:visible .terminal-mount")
    .click({ button: "right" });
  await page.waitForFunction(() => {
    const workspace = [...document.querySelectorAll(".session-workspace")].find(
      (element) => element instanceof HTMLElement && element.offsetParent,
    );
    return workspace
      ?.querySelector(".xterm-screen")
      ?.textContent?.includes("right-click-once");
  });
  const rightClickText =
    (await page
      .locator(".session-workspace:visible .xterm-screen")
      .textContent()) || "";
  assert.equal(
    rightClickText.match(/right-click-once/g)?.length,
    1,
    "Right click must insert clipboard text exactly once",
  );
  await page.keyboard.press("Control+C");
  await page.keyboard.type("ls");
  await page.getByLabel("Подсказка по команде ls").waitFor();
  assert.match(
    (await page.getByLabel("Подсказка по команде ls").textContent()) || "",
    /Показывает содержимое папки/,
  );
  await page.keyboard.press("Control+Space");
  await page
    .getByLabel("Подсказка по команде ls")
    .getByText(/Синтаксис:/)
    .waitFor();
  await page.screenshot({ path: path.join(results, "command-hint.png") });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+C");
  await page.keyboard.type("first-tab");
  await page.keyboard.press("Enter");
  await page.getByRole("tab").nth(1).click();
  await page
    .locator(".session-workspace:visible .xterm-helper-textarea")
    .focus();
  await page.keyboard.type("second-tab");
  await page.keyboard.press("Enter");
  await page.getByRole("tab").nth(2).click();
  await page
    .locator(".session-workspace:visible .file-row")
    .filter({ hasText: "app.yaml" })
    .dblclick();
  await page.waitForSelector(".session-workspace:visible .cm-content");
  await page.locator(".session-workspace:visible .cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n# saved from Windows UI");
  await page
    .getByRole("button", { name: "Сохранить на сервер", exact: true })
    .filter({ visible: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Файл сохранён на сервере" })
    .waitFor();
  assert.match(
    fixture.nodes.get("/app/app.yaml").bytes.toString(),
    /saved from Windows UI/,
  );
  await page.screenshot({ path: path.join(results, "three-tabs-editor.png") });
  await page.getByRole("tab").nth(0).click();
  const terminalTexts = await page
    .locator(".session-workspace")
    .evaluateAll((elements) =>
      elements.map(
        (el) => el.querySelector(".xterm-screen")?.textContent || "",
      ),
    );
  assert.match(terminalTexts[0], /first-tab/);
  assert.doesNotMatch(terminalTexts[0], /second-tab/);
  assert.match(terminalTexts[1], /second-tab/);
  await page
    .getByRole("button", { name: "Отключить активную сессию", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Переподключиться", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".session-tab .connection-dot.connected")
        .length === 3,
  );
  assert.equal(await page.getByRole("tab").count(), 3);
  const reconnected = page.locator(".session-workspace:visible .xterm-screen");
  assert.match((await reconnected.textContent()) || "", /first-tab/);
  await page
    .locator(".session-workspace:visible .xterm-helper-textarea")
    .focus();
  await page.keyboard.type("reconnected-tab");
  await page.keyboard.press("Enter");
  await reconnected.getByText(/session-4: reconnected-tab/).waitFor();
  await page.screenshot({
    path: path.join(results, "three-tabs-terminal.png"),
  });
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.screenshot({ path: path.join(results, "compact-window.png") });
  await page
    .getByRole("button", { name: "Закрыть вкладку 2", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll(".session-tab").length === 2,
  );
  assert.equal(fixture.attempts.filter((m) => m === "password").length, 4);
  const profiles = JSON.parse(
    await readFile(path.join(data, "profiles.json"), "utf8"),
  );
  assert.equal(profiles.profiles.length, 1);
  assert.ok(profiles.profiles[0].secretRef);
  const secrets = await readFile(path.join(data, "secrets.json"), "utf8");
  assert.ok(!secrets.includes("test-password"));
  assert.deepEqual(errors, []);
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const appearance = page.getByLabel("Стиль оформления");
  const theme = page.getByLabel("Цветовая тема");
  await theme.selectOption("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark",
  );
  for (const style of ["graphite", "midnight", "oled"]) {
    await appearance.selectOption(style);
    await page.waitForFunction(
      (value) => document.documentElement.dataset.appearance === value,
      style,
    );
    await page.getByRole("button", { name: "Готово", exact: true }).click();
    await page.screenshot({
      path: path.join(results, `appearance-${style}.png`),
    });
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  assert.equal(
    await desktop.evaluate(({ nativeTheme }) => nativeTheme.themeSource),
    "system",
  );
  await page.emulateMedia({ colorScheme: null });
  await theme.selectOption("light");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await page.getByLabel("Размер шрифта терминала").selectOption("18");
  await page.getByLabel("Автономные подсказки по командам").uncheck();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await page.screenshot({ path: path.join(results, "light-theme.png") });
  await page.getByRole("tab").nth(0).click();
  await page
    .locator(".session-workspace:visible .xterm-helper-textarea")
    .focus();
  await page.keyboard.type("ls");
  assert.equal(await page.locator(".command-hint").count(), 0);
  await page.keyboard.press("Control+C");
  const version = await desktop.evaluate(({ app }) => ({
    electron: process.versions.electron,
    version: app.getVersion(),
  }));
  await desktop.close();
  desktop = await launch();
  const restored = await desktop.firstWindow();
  await restored
    .getByRole("button", { name: "Подключиться к Local test", exact: true })
    .waitFor();
  await restored
    .getByRole("button", { name: "Подключиться к Local test", exact: true })
    .click();
  await restored.waitForFunction(() =>
    document.querySelector(".session-tab .connection-dot.connected"),
  );
  assert.equal(await restored.locator("dialog[open]").count(), 0);
  assert.equal(
    await restored.locator("html").getAttribute("data-appearance"),
    "oled",
  );
  assert.equal(
    await restored.locator("html").getAttribute("data-theme"),
    "light",
  );
  await writeFile(
    path.join(
      results,
      executablePath ? "packaged-measurements.json" : "measurements.json",
    ),
    JSON.stringify(
      {
        ...version,
        packaged: !!executablePath,
        startupMs,
        emptyWorkingSetMiB: Math.round(emptyMetrics / 1024),
        threeTabsWorkingSetMiB: Math.round(threeTabMetrics / 1024),
        platform: process.platform,
        architecture: process.arch,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: Windows UI, DPAPI secret, 3 independent tabs, SFTP editor save, close isolation, restart with saved secret/trust/theme; screenshots saved.",
  );
} finally {
  if (desktop) await desktop.close();
  await fixture.close();
  if (path.dirname(path.resolve(data)) !== path.resolve(root, ".test-data"))
    throw new Error("Unsafe smoke cleanup path");
  await rm(data, { recursive: true, force: true });
}

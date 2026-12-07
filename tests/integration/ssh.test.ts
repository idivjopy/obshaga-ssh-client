import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { createFixture } from "../fixtures/server";
import { Sessions } from "../../src/main/sessions";
import { Files } from "../../src/main/files";
import { SecretStore } from "../../src/main/storage";
import type { AppEvent, Profile } from "../../src/shared/contracts";
import ssh2 from "ssh2";
let directory: string;
let fixture: Awaited<ReturnType<typeof createFixture>>;
let sessions: Sessions;
let events: AppEvent[];
const until = async (check: () => boolean, ms = 10000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("Timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 20));
  }
};
const profile = (): Profile => ({
  id: randomUUID(),
  name: "Test",
  folderId: null,
  host: "127.0.0.1",
  port: fixture.port,
  username: "test",
  auth: "password",
  keyPath: "",
  initialPath: "/app",
  favorite: false,
});
function setup(autoTrust = true, authAnswer = "123456") {
  events = [];
  sessions = new Sessions(
    directory,
    new SecretStore(directory, {
      async encrypt(v) {
        return Buffer.from(v);
      },
      async decrypt(v) {
        return v.toString();
      },
    }),
    (event) => {
      events.push(event);
      if (event.kind === "challenge" && autoTrust) {
        queueMicrotask(() =>
          sessions.answer(
            event.challenge.id,
            event.challenge.kind === "host"
              ? ["once"]
              : event.challenge.fields.map(() => authAnswer),
          ),
        );
      }
      if (event.kind === "session") sessions.attach(event.session.id);
      if (event.kind === "data")
        sessions.acknowledge(event.sessionId, event.data.length);
    },
  );
  return sessions;
}
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-client-wire-"));
  fixture = await createFixture();
  setup();
});
afterEach(async () => {
  sessions?.closeAll();
  await fixture.close();
  if (
    path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) ||
    !path.basename(directory).startsWith("ssh-client-wire-")
  )
    throw new Error("Unsafe test cleanup path");
  await fs.rm(directory, { recursive: true, force: true });
});
describe("Real SSH2/SFTP transport against isolated fixture", () => {
  it("reconnects a disconnected transport under the same id without closing another tab", async () => {
    setup(true, "test-password");
    const first = sessions.create(
      { ...profile(), secret: "test-password" } as Profile,
      "test-password",
    );
    const other = sessions.create(profile(), "test-password");
    await until(() =>
      [first, other].every(
        ({ id }) => sessions.get(id).info.state === "connected",
      ),
    );
    const old = sessions.get(first.id);
    expect(old.profile).not.toHaveProperty("secret");
    const untouched = sessions.get(other.id);
    sessions.disconnect(first.id);
    expect(sessions.reconnect(first.id).id).toBe(first.id);
    await until(() => sessions.get(first.id).info.state === "connected");
    expect(sessions.get(first.id).client).not.toBe(old.client);
    expect(sessions.get(other.id)).toBe(untouched);
    expect(untouched.info.state).toBe("connected");
    expect(sessions.sessions.size).toBe(2);
  });
  it("does not authenticate before the server key is accepted", async () => {
    setup(false);
    const session = sessions.create(profile(), "test-password");
    await until(() => events.some((e) => e.kind === "challenge"));
    expect(fixture.attempts).toEqual([]);
    const event = events.find((e) => e.kind === "challenge");
    if (event?.kind !== "challenge") throw new Error("missing challenge");
    sessions.answer(event.challenge.id, []);
    await until(() => sessions.get(session.id).info.state === "failed");
    expect(fixture.attempts).toEqual([]);
  });
  it("runs three independent simultaneous terminals, including the same profile", async () => {
    const p = profile();
    const tabs = Array.from({ length: 3 }, () =>
      sessions.create(p, "test-password"),
    );
    expect(new Set(tabs.map((t) => t.id)).size).toBe(3);
    await until(() =>
      tabs.every((t) => sessions.get(t.id).info.state === "connected"),
    );
    for (let i = 0; i < tabs.length; i++)
      sessions.write(tabs[i].id, `unique-${i}\r`);
    await until(() =>
      tabs.every((t, i) =>
        events
          .filter((e) => e.kind === "data" && e.sessionId === t.id)
          .some(
            (e) =>
              e.kind === "data" &&
              Buffer.from(e.data).toString().includes(`unique-${i}`),
          ),
      ),
    );
    sessions.close(tabs[1].id);
    expect(sessions.get(tabs[0].id).info.state).toBe("connected");
    expect(sessions.get(tabs[2].id).info.state).toBe("connected");
  });
  it("preserves UTF-8 CRLF and original files on conflict and denied writes", async () => {
    const s = sessions.create(profile(), "test-password");
    await until(() => sessions.get(s.id).info.state === "connected");
    const files = new Files(sessions);
    const target = "/app/Пример ' ;.txt";
    const doc = await files.open(s.id, target);
    expect(doc.eol).toBe("CRLF");
    const saved = await files.save(doc.id, "Новая строка\n", doc.revision);
    expect(saved.kind).toBe("saved");
    expect(fixture.nodes.get(target)!.bytes.toString()).toBe(
      "Новая строка\r\n",
    );
    if (saved.kind !== "saved") throw new Error("not saved");
    fixture.put(target, "remote edit\r\n");
    expect(
      (await files.save(doc.id, "local edit", saved.document.revision)).kind,
    ).toBe("conflict");
    expect(fixture.nodes.get(target)!.bytes.toString()).toBe("remote edit\r\n");
    const reloaded = await files.reloadDocument(doc.id);
    fixture.setRejectWrites(true);
    await expect(
      files.save(reloaded.id, "must not replace", reloaded.revision),
    ).rejects.toThrow();
    expect(fixture.nodes.get(target)!.bytes.toString()).toBe("remote edit\r\n");
    expect([...fixture.nodes.keys()].some((p) => p.endsWith(".tmp"))).toBe(
      false,
    );
  });
  it("lists literal names and rejects binaries, oversized files and symlinks", async () => {
    const s = sessions.create(profile(), "test-password");
    await until(() => sessions.get(s.id).info.state === "connected");
    const files = new Files(sessions);
    expect(
      (await files.list(s.id, "/app")).entries.some(
        (e) => e.name === "Пример ' ;.txt",
      ),
    ).toBe(true);
    await expect(files.open(s.id, "/app/binary.dat")).rejects.toThrow(
      "Бинарный",
    );
    fixture.put("/app/large", Buffer.alloc(2 * 1024 * 1024 + 1, 65));
    await expect(files.open(s.id, "/app/large")).rejects.toThrow("2 МиБ");
    fixture.put("/app/link", "/app/app.yaml", 0o120777);
    await expect(files.open(s.id, "/app/link")).rejects.toThrow("обычный файл");
  });
  it("refuses replacement without atomic extension and keeps original", async () => {
    await fixture.close();
    fixture = await createFixture({ atomic: false });
    setup();
    const s = sessions.create(profile(), "test-password");
    await until(() => sessions.get(s.id).info.state === "connected");
    const files = new Files(sessions);
    const doc = await files.open(s.id, "/app/app.yaml");
    await expect(
      files.save(doc.id, "replacement", doc.revision),
    ).rejects.toThrow("атомарную");
    expect(fixture.nodes.get("/app/app.yaml")!.bytes.toString()).toContain(
      "name: demo",
    );
  });
  it("supports keyboard-interactive without storing the one-time code", async () => {
    await fixture.close();
    fixture = await createFixture({ mfa: true });
    setup();
    const s = sessions.create(profile());
    await until(() =>
      ["connected", "failed"].includes(sessions.get(s.id).info.state),
    );
    expect(sessions.get(s.id).info.state).toBe("connected");
    expect(await fs.readdir(directory)).toEqual([]);
  });
  it("authenticates with encrypted Ed25519 and RSA OpenSSH keys", async () => {
    await fixture.close();
    fixture = await createFixture({ publicKey: true });
    setup(true, "key-passphrase");
    for (const type of ["ed25519", "rsa"] as const) {
      const pair = ssh2.utils.generateKeyPairSync(type, {
        bits: 2048,
        cipher: "aes256-cbc",
        passphrase: "key-passphrase",
      });
      const keyPath = path.join(directory, type + ".key");
      await fs.writeFile(keyPath, pair.private);
      const s = sessions.create({ ...profile(), auth: "privateKey", keyPath });
      await until(() =>
        ["connected", "failed"].includes(sessions.get(s.id).info.state),
      );
      expect(sessions.get(s.id).info.state).toBe("connected");
    }
    expect(fixture.attempts.filter((t) => t === "password")).toEqual([]);
  });
  it("blocks changed host keys before any authentication", async () => {
    const p = profile();
    await fs.writeFile(
      path.join(directory, "known-hosts.json"),
      JSON.stringify({ [`${p.host}|${p.port}`]: "SHA256:old-test-key" }),
    );
    setup(false);
    const s = sessions.create(p, "test-password");
    await until(() => events.some((e) => e.kind === "challenge"));
    const e = events.find((e) => e.kind === "challenge");
    if (e?.kind !== "challenge") throw new Error("No challenge");
    expect(e.challenge.changed).toBe(true);
    sessions.answer(e.challenge.id, ["persist"]);
    await until(() => sessions.get(s.id).info.state === "failed");
    expect(fixture.attempts).toEqual([]);
  });
  it("never publishes a quick-connection secret in session metadata", async () => {
    const draft = { ...profile(), secret: "test-password", remember: true };
    const s = sessions.create(draft, "test-password");
    expect(s.profile).not.toHaveProperty("secret");
    expect(s.profile).not.toHaveProperty("remember");
    await until(() => sessions.get(s.id).info.state === "connected");
    expect(
      events
        .filter((e) => e.kind === "session")
        .some((e) => JSON.stringify(e).includes("test-password")),
    ).toBe(false);
  });
  it("streams files in a bounded queue and cancels a waiting job", async () => {
    const s = sessions.create(profile(), "test-password");
    await until(() => sessions.get(s.id).info.state === "connected");
    const files = new Files(sessions);
    fixture.setWriteDelay(8);
    const source = path.join(directory, "upload.bin");
    const bytes = Buffer.alloc(512 * 1024, 71);
    await fs.writeFile(source, bytes);
    for (let i = 0; i < 5; i++)
      await files.transfer(s.id, "upload", source, `/app/file-${i}.bin`, false);
    const queued = events.filter(
      (e) => e.kind === "transfer" && e.transfer.name === "file-4.bin",
    );
    const last = queued.at(-1);
    if (last?.kind !== "transfer") throw new Error("No transfer");
    files.cancel(last.transfer.id);
    await until(() =>
      ["file-0.bin", "file-1.bin", "file-2.bin", "file-3.bin"].every((name) =>
        events.some(
          (e) =>
            e.kind === "transfer" &&
            e.transfer.name === name &&
            e.transfer.state === "done",
        ),
      ),
    );
    expect(fixture.nodes.get("/app/file-0.bin")!.bytes.equals(bytes)).toBe(
      true,
    );
    expect(fixture.nodes.has("/app/file-4.bin")).toBe(false);
    const states = new Map<string, string>();
    let max = 0;
    for (const e of events)
      if (e.kind === "transfer") {
        states.set(e.transfer.id, e.transfer.state);
        max = Math.max(
          max,
          [...states.values()].filter((v) => v === "running").length,
        );
      }
    expect(max).toBeLessThanOrEqual(2);
    const local = path.join(directory, "download.bin");
    await files.transfer(s.id, "download", local, "/app/file-0.bin", false);
    await until(() =>
      events.some(
        (e) =>
          e.kind === "transfer" &&
          e.transfer.direction === "download" &&
          e.transfer.state === "done",
      ),
    );
    expect((await fs.readFile(local)).equals(bytes)).toBe(true);
  });
  it("waits for a complete drag copy and propagates transfer failures", async () => {
    const s = sessions.create(profile(), "test-password");
    await until(() => sessions.get(s.id).info.state === "connected");
    const files = new Files(sessions);
    const local = path.join(directory, "drag.yaml");
    await files.transfer(s.id, "download", local, "/app/app.yaml", false, true);
    expect(await fs.readFile(local, "utf8")).toBe(
      fixture.nodes.get("/app/app.yaml")!.bytes.toString(),
    );
    const invalid = path.join(directory, "missing-parent", "drag.yaml");
    await expect(
      files.transfer(s.id, "download", invalid, "/app/app.yaml", false, true),
    ).rejects.toThrow();
  });
  it("preserves BOM and a literal leading zero-width no-break character", async () => {
    const s = sessions.create(profile(), "test-password");
    await until(() => sessions.get(s.id).info.state === "connected");
    const files = new Files(sessions);
    const original = Buffer.from("\uFEFF\uFEFFliteral content\r\n");
    fixture.put("/app/bom.txt", original);
    const doc = await files.open(s.id, "/app/bom.txt");
    expect(doc.bom).toBe(true);
    expect(doc.text).toBe("\uFEFFliteral content\r\n");
    expect((await files.save(doc.id, doc.text, doc.revision)).kind).toBe(
      "saved",
    );
    expect(fixture.nodes.get("/app/bom.txt")!.bytes.equals(original)).toBe(
      true,
    );
  });
});

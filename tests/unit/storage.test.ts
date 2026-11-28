import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { JsonStore, ProfileStore, SecretStore } from "../../src/main/storage";
import { profileInputSchema, validateTree } from "../../src/shared/validation";
import type { ProfileInput } from "../../src/shared/contracts";
let directory: string;
const input = (): ProfileInput => ({
  id: randomUUID(),
  name: "Тест",
  folderId: null,
  host: "::1",
  port: 22,
  username: "test",
  auth: "password",
  keyPath: "",
  initialPath: ".",
  favorite: false,
  remember: false,
});
const crypto = {
  async encrypt(value: string) {
    return Buffer.from(value.split("").reverse().join(""));
  },
  async decrypt(value: Buffer) {
    return value.toString().split("").reverse().join("");
  },
};
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "ssh-client-test-"));
});
afterEach(async () => {
  if (
    path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) ||
    !path.basename(directory).startsWith("ssh-client-test-")
  )
    throw new Error("Unsafe test cleanup path");
  await fs.rm(directory, { recursive: true, force: true });
});
describe("Profiles and secrets", () => {
  it("migrates settings created before command hints", async () => {
    await fs.writeFile(
      path.join(directory, "profiles.json"),
      JSON.stringify({
        version: 1,
        profiles: [],
        folders: [],
        settings: { theme: "dark", fontSize: 14 },
      }),
    );
    const store = new ProfileStore(
      directory,
      new SecretStore(directory, crypto),
    );
    expect((await store.read()).settings.commandHints).toBe(true);
  });
  it("rejects invalid ports and cycles", () => {
    for (const port of [0, 65536, 22.5])
      expect(profileInputSchema.safeParse({ ...input(), port }).success).toBe(
        false,
      );
    const id = randomUUID();
    expect(() => validateTree([{ id, parentId: id }], [])).toThrow();
  });
  it("persists profiles, keeps secrets separate and exports no references", async () => {
    const secretStore = new SecretStore(directory, crypto);
    const store = new ProfileStore(directory, secretStore);
    const profile = input();
    await store.save({
      ...profile,
      secret: "artificial-test-password",
      remember: true,
    });
    const read = await new ProfileStore(directory, secretStore).read();
    expect(read.profiles).toHaveLength(1);
    expect(await secretStore.get(read.profiles[0].secretRef)).toBe(
      "artificial-test-password",
    );
    expect(
      await fs.readFile(path.join(directory, "profiles.json"), "utf8"),
    ).not.toContain("artificial-test-password");
    expect(JSON.stringify(await store.export())).not.toContain("secretRef");
  });
  it("leaves old metadata intact when encryption fails", async () => {
    const store = new ProfileStore(
      directory,
      new SecretStore(directory, {
        ...crypto,
        async encrypt() {
          throw new Error("unavailable");
        },
      }),
    );
    const profile = input();
    await store.save(profile);
    await expect(
      store.save({ ...profile, secret: "test-only", remember: true }),
    ).rejects.toThrow("unavailable");
    expect((await store.read()).profiles[0].secretRef).toBeUndefined();
  });
  it("refuses to overwrite corrupt data and rejects invalid import transactionally", async () => {
    const store = new ProfileStore(
      directory,
      new SecretStore(directory, crypto),
    );
    await store.save(input());
    const previous = await store.read();
    await expect(
      store.import({
        ...previous,
        profiles: [{ ...previous.profiles[0], port: 0 }],
      }),
    ).rejects.toThrow();
    expect(await store.read()).toEqual(previous);
    await fs.writeFile(path.join(directory, "profiles.json"), "{broken");
    await expect(store.save(input())).rejects.toThrow();
    expect(
      await fs.readFile(path.join(directory, "profiles.json"), "utf8"),
    ).toBe("{broken");
  });
  it("serializes concurrent mutations without losing profiles", async () => {
    const store = new ProfileStore(
      directory,
      new SecretStore(directory, crypto),
    );
    await Promise.all(Array.from({ length: 12 }, () => store.save(input())));
    expect((await store.read()).profiles).toHaveLength(12);
  });
  it("does not delete the newly committed secret if old-secret cleanup fails", async () => {
    const secrets = new SecretStore(directory, crypto);
    const store = new ProfileStore(directory, secrets);
    const profile = input();
    await store.save({
      ...profile,
      secret: "first-test-value",
      remember: true,
    });
    vi.spyOn(secrets, "delete").mockRejectedValue(
      new Error("cleanup unavailable"),
    );
    await expect(
      store.save({ ...profile, secret: "second-test-value", remember: true }),
    ).resolves.toBeDefined();
    expect(await secrets.get((await store.read()).profiles[0].secretRef)).toBe(
      "second-test-value",
    );
  });
});

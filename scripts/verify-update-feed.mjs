import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const release = path.resolve("release");
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const filename = `SSH.Client.Setup.${version}.exe`;
const installer = path.join(release, filename);
const manifest = await readFile(path.join(release, "latest.yml"), "utf8");
const config = await readFile(
  path.join(release, "win-unpacked", "resources", "app-update.yml"),
  "utf8",
);
const hash = createHash("sha512");
for await (const chunk of createReadStream(installer)) hash.update(chunk);
const sha512 = hash.digest("base64");
const { size } = await stat(installer);
assert.ok(manifest.split(/\r?\n/).includes(`version: ${version}`));
assert.ok(manifest.split(/\r?\n/).includes(`path: ${filename}`));
assert.ok(manifest.split(/\r?\n/).includes(`  - url: ${filename}`));
assert.ok(manifest.split(/\r?\n/).includes(`    sha512: ${sha512}`));
assert.ok(manifest.split(/\r?\n/).includes(`    size: ${size}`));
assert.match(config, /^provider: github$/m);
assert.match(config, /^owner: idivjopy$/m);
assert.match(config, /^repo: obshaga-ssh-client$/m);
console.log(`Update feed verified for ${filename} (${size} bytes).`);

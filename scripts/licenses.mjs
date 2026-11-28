import { readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const root = process.cwd(),
  seen = new Set(),
  sections = [];
async function visit(file) {
  const pkg = JSON.parse(await readFile(file, "utf8"));
  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) return;
  seen.add(key);
  const dir = path.dirname(file);
  const license = typeof pkg.license === "string"
    ? pkg.license
    : Array.isArray(pkg.licenses)
      ? pkg.licenses.map((item) => item.type).join(" OR ")
      : pkg.license && typeof pkg.license === "object"
        ? pkg.license.type
        : undefined;
  if (!license) throw new Error(`Missing license metadata: ${key}`);
  const licenseFiles = (await readdir(dir)).filter((name) =>
    /^(licen[sc]e|copying|copyright)(\..*)?$/i.test(name),
  );
  const texts = await Promise.all(
    licenseFiles.map(
      async (name) =>
        `${name}\n${await readFile(path.join(dir, name), "utf8")}`,
    ),
  );
  sections.push(
    `${key}\nLicense: ${license}\nRepository: ${typeof pkg.repository === "object" ? pkg.repository.url : pkg.repository || ""}\n${texts.join("\n\n") || "License identifier provided by package metadata."}`,
  );
  const require = createRequire(file);
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
    let resolved;
    try {
      resolved = require.resolve(`${dep}/package.json`);
    } catch {
      try {
        let location = path.dirname(require.resolve(dep));
        while (true) {
          const candidate = path.join(location, "package.json");
          try {
            if (JSON.parse(await readFile(candidate, "utf8")).name === dep) {
              resolved = candidate;
              break;
            }
          } catch {}
          const parent = path.dirname(location);
          if (parent === location) break;
          location = parent;
        }
      } catch {}
    }
    if (!resolved && pkg.optionalDependencies?.[dep]) continue;
    if (!resolved) throw new Error(`Cannot locate license metadata: ${dep}`);
    await visit(resolved);
  }
}
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const require = createRequire(path.join(root, "package.json"));
for (const dep of Object.keys(pkg.dependencies)) {
  let file;
  try {
    file = require.resolve(`${dep}/package.json`);
  } catch {
    let dir = path.dirname(require.resolve(dep));
    while (true) {
      const candidate = path.join(dir, "package.json");
      try {
        if (JSON.parse(await readFile(candidate, "utf8")).name === dep) {
          file = candidate;
          break;
        }
      } catch {}
      const parent = path.dirname(dir);
      if (parent === dir) throw new Error(`Cannot locate ${dep}`);
      dir = parent;
    }
  }
  await visit(file);
}
await writeFile(
  path.join(root, "THIRD_PARTY_NOTICES.txt"),
  "SSH Client third-party notices\n\nElectron and Chromium notices are also distributed with the Electron runtime.\n\n" +
    sections.sort().join("\n\n" + "=".repeat(72) + "\n\n"),
  "utf8",
);
console.log(`Notices written for ${seen.size} runtime packages.`);

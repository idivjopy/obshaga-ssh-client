import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";

export async function publicationFiles(root = process.cwd()) {
  const files = [".gitignore", "package.json", "package-lock.json", "README.md", "COPYRIGHT.md", "SECURITY.md", "CHANGELOG.md", "THIRD_PARTY_NOTICES.txt", "electron-builder.yml", "tsconfig.json", "vite.config.ts", "vitest.config.ts"];
  async function walk(directory) {
    for (const item of await readdir(path.join(root, directory), { withFileTypes: true })) {
      const file = `${directory}/${item.name}`;
      if (item.isSymbolicLink()) throw new Error(`Publication symlink refused: ${file}`);
      if (item.isDirectory()) await walk(file);
      else if (item.isFile()) files.push(file);
    }
  }
  for (const directory of ["src", "tests", "scripts", "assets", "docs/public", ".github"]) await walk(directory);
  return files.sort();
}

export async function checkPublication(root = process.cwd()) {
  const files = await publicationFiles(root);
  const findings = [];
  // Reject tracked material outside the reviewed set, including files force-added past .gitignore.
  let tracked = [];
  try { tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean); }
  catch (error) { if (error.status !== 128) throw error; } // A source archive may not contain .git.
  const allowed = new Set(files);
  for (const file of tracked) if (!allowed.has(file)) findings.push(`${file}: tracked file outside publication allowlist`);
  const binary = /\.(png|ico)$/i;
  for (const file of files) {
    if (/(?:^|\/)(?:\.env(?:\..*)?|profiles\.json|secrets\.json|known-hosts\.json)$|\.(?:pem|key|ppk|exe|zip|log)$/i.test(file))
      findings.push(`${file}: excluded file type`);
    if (binary.test(file)) continue;
    const text = await readFile(path.join(root, file), "utf8");
    const patterns = [
      ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
      ["GitHub token", /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
      ["AWS access key", /AKIA[0-9A-Z]{16}/],
      ["personal local path", /[A-Z]:\\(?:Users|Claude)\\/i],
    ];
    for (const [label, pattern] of patterns) if (pattern.test(text)) findings.push(`${file}: ${label}`);
    for (const match of text.matchAll(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g)) {
      const ip = match[0];
      // Documentation/test networks only. No production addresses in publication.
      if (!/^(127\.|0\.0\.0\.0$|1\.1\.1\.1$|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(ip))
        findings.push(`${file}: IPv4 address requires review`);
    }
  }
  if (findings.length) throw new Error(`Publication review needed:\n${[...new Set(findings)].join("\n")}`);
  console.log(`Publication checks passed: ${files.length} allowlisted files. Manual provenance and privacy review still required.`);
  return files;
}

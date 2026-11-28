import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
await mkdir(".test-data", { recursive: true });
await build({
  stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
    import assert from 'node:assert/strict';
    import { promises as fs } from 'node:fs';
    import path from 'node:path';
    import { randomUUID } from 'node:crypto';
    import { createFixture } from './tests/fixtures/server';
    import { Sessions } from './src/main/sessions';
    import { Files } from './src/main/files';
    import { SecretStore } from './src/main/storage';
    async function main() {
      const directory = await fs.mkdtemp(path.resolve('.test-data/transfer-check-'));
      const fixture = await createFixture();
      let sessions;
      const events = [];
      sessions = new Sessions(directory, new SecretStore(directory, {
        async encrypt(value) { return Buffer.from(value); },
        async decrypt(value) { return value.toString(); }
      }), event => {
        events.push(event);
        if (event.kind === 'challenge') queueMicrotask(() => sessions.answer(event.challenge.id, ['once']));
        if (event.kind === 'session') sessions.attach(event.session.id);
        if (event.kind === 'data') sessions.acknowledge(event.sessionId, event.data.length);
      });
      try {
        const session = sessions.create({ id: randomUUID(), name: 'Isolated check', folderId: null,
          host: '127.0.0.1', port: fixture.port, username: 'test', auth: 'password',
          keyPath: '', initialPath: '/app', favorite: false }, 'test-password');
        const deadline = Date.now() + 10000;
        while (sessions.get(session.id).info.state !== 'connected') {
          if (Date.now() > deadline) throw new Error('Connection timed out: ' + JSON.stringify(sessions.get(session.id).info));
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        const files = new Files(sessions);
        const source = path.join(directory, 'source.txt');
        await fs.writeFile(source, 'drop upload test');
        await files.transfer(session.id, 'upload', source, '/app/drop-check.txt', false, true);
        assert.equal(fixture.nodes.get('/app/drop-check.txt').bytes.toString(), 'drop upload test');
        const copy = path.join(directory, 'drag-copy.txt');
        await files.transfer(session.id, 'download', copy, '/app/drop-check.txt', false, true);
        assert.equal(await fs.readFile(copy, 'utf8'), 'drop upload test');
        await assert.rejects(files.transfer(session.id, 'download', path.join(directory, 'missing', 'copy.txt'), '/app/drop-check.txt', false, true));
        console.log('PASS: SSH/SFTP upload, complete drag download, transfer failure propagation');
      } finally { sessions.closeAll(); await fixture.close(); }
    }
    main().catch(error => { console.error(error); process.exitCode = 1; });
  ` },
  bundle: true, platform: "node", format: "cjs", packages: "external",
  outfile: ".test-data/verify-transfers.cjs",
});
await import("../.test-data/verify-transfers.cjs");

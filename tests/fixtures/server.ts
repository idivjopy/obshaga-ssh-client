import ssh2, { type Connection } from "ssh2";
const { Server, utils } = ssh2;
import { randomUUID } from "node:crypto";
import path from "node:path";

interface Node {
  bytes: Buffer;
  mode: number;
  uid: number;
  gid: number;
  mtime: number;
}
export async function createFixture(
  options: { atomic?: boolean; mfa?: boolean; publicKey?: boolean } = {},
) {
  const nodes = new Map<string, Node>();
  const connections = new Set<Connection>();
  const attempts: string[] = [];
  let rejectWrites = false;
  let sessionCounter = 0;
  let writeDelay = 0;
  const put = (target: string, text: string | Buffer, mode = 0o100644) =>
    nodes.set(target, {
      bytes: Buffer.isBuffer(text) ? text : Buffer.from(text),
      mode,
      uid: 1000,
      gid: 1000,
      mtime: Math.floor(Date.now() / 1000),
    });
  put("/", "", 0o40755);
  put("/app", "", 0o40755);
  put("/app/config", "", 0o40755);
  put("/app/app.yaml", "app:\n  name: demo\n  port: 8080\n");
  put("/app/Пример ' ;.txt", "Привет\r\n");
  put("/app/.hidden", "hidden");
  put("/app/binary.dat", Buffer.from([0, 1, 2]));
  const hostKey = utils.generateKeyPairSync("ed25519", {}).private;
  const server = new Server({ hostKeys: [hostKey] }, (client) => {
    connections.add(client);
    client.on("error", () => {});
    client.on("close", () => connections.delete(client));
    // Test-only extension advertisement: ssh2's server otherwise advertises no extensions.
    if (options.atomic !== false) {
      const protocol = (
        client as unknown as {
          _protocol: { channelData: (id: number, data: Buffer) => unknown };
        }
      )._protocol;
      const original = protocol.channelData.bind(protocol);
      protocol.channelData = (id, data) => {
        if (data.length === 9 && data[4] === 2) {
          const string = (v: string) => {
            const b = Buffer.from(v);
            const size = Buffer.alloc(4);
            size.writeUInt32BE(b.length);
            return Buffer.concat([size, b]);
          };
          const packet = Buffer.concat([
            data,
            string("posix-rename@openssh.com"),
            string("1"),
          ]);
          packet.writeUInt32BE(packet.length - 4);
          return original(id, packet);
        }
        return original(id, data);
      };
    }
    client.on("authentication", (context) => {
      attempts.push(context.method);
      if (context.username !== "test")
        return context.reject([
          "password",
          "publickey",
          "keyboard-interactive",
        ]);
      if (options.mfa) {
        if (context.method === "keyboard-interactive")
          return context.prompt(
            [{ prompt: "Одноразовый код", echo: false }],
            (answers) =>
              answers[0] === "123456" ? context.accept() : context.reject(),
          );
        return context.reject(["keyboard-interactive"]);
      }
      if (context.method === "password" && context.password === "test-password")
        return context.accept();
      if (options.publicKey && context.method === "publickey") {
        if (context.signature) {
          const key = utils.parseKey(context.key.data);
          if (
            key instanceof Error ||
            key.verify(context.blob!, context.signature, context.hashAlgo) !==
              true
          )
            return context.reject();
        }
        return context.accept();
      }
      context.reject(["password", "publickey"]);
    });
    client.on("ready", () =>
      client.on("session", (accept) => {
        const session = accept();
        let cols = 80,
          rows = 24;
        session.on("pty", (accept, _reject, info) => {
          cols = info.cols;
          rows = info.rows;
          accept?.();
        });
        session.on("window-change", (accept, _reject, info) => {
          cols = info.cols;
          rows = info.rows;
          accept?.();
        });
        session.on("shell", (accept) => {
          const stream = accept();
          const number = ++sessionCounter;
          stream.write(`\x1b[36mТестовая SSH-сессия ${number}\x1b[0m\r\n$ `);
          let pending = "";
          stream.on("data", (data: Buffer) => {
            for (const c of data.toString()) {
              if (c === "\r" || c === "\n") {
                const line = pending;
                pending = "";
                if (line === "exit") {
                  stream.end("Bye\r\n");
                  return;
                }
                stream.write(
                  `\r\nsession-${number}: ${line === "size" ? `${cols}x${rows}` : line}\r\n$ `,
                );
              } else if (c === "\u0003") {
                pending = "";
                stream.write("^C\r\n$ ");
              } else {
                pending += c;
                stream.write(c);
              }
            }
          });
          stream.on("error", () => {});
        });
        session.on("sftp", (accept) => {
          const sftp = accept();
          const handles = new Map<string, { path: string; listed?: boolean }>();
          const normalize = (p: string) => path.posix.resolve("/app", p);
          const attrs = (node: Node) => ({
            size: node.bytes.length,
            mode: node.mode,
            uid: node.uid,
            gid: node.gid,
            atime: node.mtime,
            mtime: node.mtime,
          });
          const status = (id: number, code = 0) => sftp.status(id, code);
          const handle = (id: number, target: string) => {
            const key = randomUUID();
            handles.set(key, { path: target });
            sftp.handle(id, Buffer.from(key));
          };
          const stat = (id: number, p: string) => {
            const n = nodes.get(normalize(p));
            if (!n) return status(id, 2);
            sftp.attrs(id, attrs(n));
          };
          sftp.on("error", () => {});
          sftp.on("REALPATH", (id, p) => {
            const n = nodes.get(normalize(p));
            if (!n) return status(id, 2);
            sftp.name(id, [
              {
                filename: normalize(p),
                longname: normalize(p),
                attrs: attrs(n),
              },
            ]);
          });
          sftp.on("STAT", stat).on("LSTAT", stat);
          sftp.on("OPENDIR", (id, p) => {
            const n = nodes.get(normalize(p));
            if (!n) return status(id, 2);
            handle(id, normalize(p));
          });
          sftp.on("READDIR", (id, h) => {
            const current = handles.get(h.toString());
            if (!current) return status(id, 4);
            if (current.listed) return status(id, 1);
            current.listed = true;
            const list = [...nodes]
              .filter(
                ([p]) =>
                  p !== current.path && path.posix.dirname(p) === current.path,
              )
              .map(([p, n]) => ({
                filename: path.posix.basename(p),
                longname: path.posix.basename(p),
                attrs: attrs(n),
              }));
            if (!list.length) return status(id, 1);
            sftp.name(id, list);
          });
          sftp.on("OPEN", (id, p, flags, attributes) => {
            const target = normalize(p);
            let n = nodes.get(target);
            if (n && flags & 32) return status(id, 4);
            if (!n && !(flags & 8)) return status(id, 2);
            if (!n) {
              put(target, "", 0o100000 | (attributes.mode ?? 0o600));
              n = nodes.get(target)!;
            }
            if (flags & 16) n.bytes = Buffer.alloc(0);
            handle(id, target);
          });
          sftp.on("READ", (id, h, offset, length) => {
            const current = handles.get(h.toString());
            const n = current && nodes.get(current.path);
            if (!n) return status(id, 4);
            if (offset >= n.bytes.length) return status(id, 1);
            sftp.data(id, n.bytes.subarray(offset, offset + length));
          });
          sftp.on("WRITE", (id, h, offset, data) => {
            if (rejectWrites) return status(id, 3);
            const current = handles.get(h.toString());
            const n = current && nodes.get(current.path);
            if (!n) return status(id, 4);
            const bytes = Buffer.alloc(
              Math.max(n.bytes.length, offset + data.length),
            );
            n.bytes.copy(bytes);
            data.copy(bytes, offset);
            n.bytes = bytes;
            n.mtime = Math.floor(Date.now() / 1000);
            if (writeDelay) setTimeout(() => status(id), writeDelay);
            else status(id);
          });
          sftp.on("CLOSE", (id, h) => {
            handles.delete(h.toString());
            status(id);
          });
          sftp.on("FSTAT", (id, h) => {
            const current = handles.get(h.toString());
            if (!current) return status(id, 4);
            stat(id, current.path);
          });
          sftp.on("SETSTAT", (id, p, attributes) => {
            const n = nodes.get(normalize(p));
            if (!n) return status(id, 2);
            if (attributes.mode !== undefined)
              n.mode = 0o100000 | (attributes.mode & 0o7777);
            if (attributes.uid !== undefined) n.uid = attributes.uid;
            if (attributes.gid !== undefined) n.gid = attributes.gid;
            status(id);
          });
          sftp.on("MKDIR", (id, p, attributes) => {
            if (nodes.has(normalize(p))) return status(id, 4);
            put(normalize(p), "", 0o40000 | (attributes.mode ?? 0o755));
            status(id);
          });
          const remove = (id: number, p: string) => {
            const target = normalize(p);
            if (!nodes.has(target)) return status(id, 2);
            if (
              [...nodes.keys()].some(
                (v) => v !== target && path.posix.dirname(v) === target,
              )
            )
              return status(id, 4);
            nodes.delete(target);
            status(id);
          };
          sftp.on("REMOVE", remove).on("RMDIR", remove);
          const rename = (
            id: number,
            from: string,
            to: string,
            replace = false,
          ) => {
            const target = normalize(to),
              source = normalize(from);
            const n = nodes.get(source);
            if (!n) return status(id, 2);
            if (nodes.has(target) && !replace) return status(id, 4);
            nodes.set(target, n);
            nodes.delete(source);
            status(id);
          };
          sftp.on("RENAME", (id, from, to) => rename(id, from, to));
          sftp.on("EXTENDED", (id, name, data: Buffer) => {
            if (name !== "posix-rename@openssh.com" || options.atomic === false)
              return status(id, 8);
            let p = 0;
            const string = () => {
              const size = data.readUInt32BE(p);
              p += 4;
              const value = data.subarray(p, p + size).toString();
              p += size;
              return value;
            };
            rename(id, string(), string(), true);
          });
        });
      }),
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No listening port");
  return {
    port: address.port,
    nodes,
    attempts,
    put,
    setWriteDelay(ms: number) {
      writeDelay = ms;
    },
    setRejectWrites(value: boolean) {
      rejectWrites = value;
    },
    async close() {
      for (const client of connections) client.end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

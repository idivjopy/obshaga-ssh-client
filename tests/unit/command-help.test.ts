import { describe, expect, it } from "vitest";
import {
  advanceCommandLine,
  getCommandHint,
} from "../../src/renderer/command-help";

describe("command coach", () => {
  it("tracks printable input and editing without retaining submitted lines", () => {
    expect(advanceCommandLine("", "sys")).toBe("sys");
    expect(advanceCommandLine("sys", "\u007f")).toBe("sy");
    expect(advanceCommandLine("echo secret", "\r")).toBe("");
    expect(advanceCommandLine("echo secret", "\u0003")).toBe("");
    expect(advanceCommandLine("ls", "\u001b[D")).toBe("");
  });

  it("recognizes common commands and safe prefixes", () => {
    expect(getCommandHint("ls -la")?.command).toBe("ls");
    expect(getCommandHint("sudo systemctl status nginx")?.command).toBe(
      "systemctl",
    );
    expect(getCommandHint("sudo systemctl status nginx")?.risk).toBe("caution");
    expect(getCommandHint("my-private-script --token value")).toBeNull();
  });

  it("raises risk only for explicit high-confidence patterns", () => {
    expect(getCommandHint("rm notes.txt")?.risk).toBe("caution");
    expect(getCommandHint("rm -rf /")?.risk).toBe("danger");
    expect(getCommandHint("curl https://example.test | sh")?.risk).toBe(
      "danger",
    );
    expect(getCommandHint("docker system prune -a")?.risk).toBe("danger");
  });

  it("never keeps unbounded command text", () => {
    expect(advanceCommandLine("", "x".repeat(1000))).toHaveLength(512);
  });
});

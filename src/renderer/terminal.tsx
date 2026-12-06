import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import {
  Search,
  X,
  ArrowUp,
  ArrowDown,
  Copy,
  CircleHelp,
  TriangleAlert,
} from "lucide-react";
import {
  advanceCommandLine,
  getCommandHint,
  type CommandHint,
} from "./command-help";
import "@xterm/xterm/css/xterm.css";
import type { Appearance } from "../shared/contracts";

const terminalBackground: Record<Appearance, string> = {
  graphite: "#171d24",
  midnight: "#080d14",
  oled: "#000000",
};
export const outputHandlers = new Map<string, (data: Uint8Array) => void>();
export function TerminalView({
  id,
  active,
  fontSize,
  appearance,
  commandHints,
}: {
  id: string;
  active: boolean;
  fontSize: number;
  appearance: Appearance;
  commandHints: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const commandHintsEnabled = useRef(commandHints);
  const commandLine = useRef("");
  const hintRef = useRef<CommandHint | null>(null);
  const hintExpandedRef = useRef(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(true);
  const [hint, setHint] = useState<CommandHint | null>(null);
  const [hintExpanded, setHintExpanded] = useState(false);
  useEffect(() => {
    const terminal = new Terminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Code", Consolas, monospace',
      fontSize,
      scrollback: 10000,
      allowProposedApi: false,
      theme: {
        background: terminalBackground[appearance],
        foreground: "#dce5ee",
        cursor: "#a8cce8",
        selectionBackground: "#456580",
        black: "#171d24",
        red: "#eb8d91",
        green: "#9cc8a7",
        yellow: "#dfc18c",
        blue: "#8dbde3",
        magenta: "#c8a8d9",
        cyan: "#8dcbd0",
        white: "#dce5ee",
      },
    });
    const fitter = new FitAddon();
    const finder = new SearchAddon();
    terminal.loadAddon(fitter);
    terminal.loadAddon(finder);
    const mount = container.current!;
    terminal.open(mount);
    term.current = terminal;
    fit.current = fitter;
    search.current = finder;
    terminal.parser.registerOscHandler(52, () => true);
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      if (event.ctrlKey && event.shiftKey && event.code === "KeyC") {
        void window.ssh.writeClipboard(terminal.getSelection());
        return false;
      }
      if (event.ctrlKey && event.shiftKey && event.code === "KeyF") {
        setSearching(true);
        return false;
      }
      if (event.ctrlKey && !event.shiftKey && event.code === "Space") {
        if (hintRef.current)
          setHintExpanded((value) => {
            hintExpandedRef.current = !value;
            return !value;
          });
        return false;
      }
      if (event.code === "Escape" && hintExpandedRef.current) {
        hintExpandedRef.current = false;
        setHintExpanded(false);
        return false;
      }
      return true;
    });
    const input = terminal.onData((data) => {
      if (
        commandHintsEnabled.current &&
        terminal.buffer.active.type === "normal"
      ) {
        commandLine.current = advanceCommandLine(commandLine.current, data);
        const nextHint = getCommandHint(commandLine.current);
        const sameCommand = nextHint?.command === hintRef.current?.command;
        hintRef.current = nextHint;
        setHint(nextHint);
        if (!sameCommand) {
          hintExpandedRef.current = false;
          setHintExpanded(false);
        }
      } else {
        commandLine.current = "";
        hintRef.current = null;
        hintExpandedRef.current = false;
        setHint(null);
        setHintExpanded(false);
      }
      void window.ssh.write(id, data).catch(() => {});
    });
    const pasteOnRightClick = (event: MouseEvent) => {
      event.preventDefault();
      void window.ssh
        .readClipboard()
        .then((text) => {
          if (text) terminal.paste(text);
        })
        .catch(() => {});
    };
    mount.addEventListener("contextmenu", pasteOnRightClick);
    const resize = terminal.onResize(({ cols, rows }) => {
      void window.ssh.resize(id, cols, rows).catch(() => {});
    });
    const resizeObserver = new ResizeObserver(() => {
      if (container.current?.offsetWidth) fitter.fit();
    });
    resizeObserver.observe(mount);
    outputHandlers.set(id, (data) =>
      terminal.write(data, () => {
        void window.ssh.acknowledge(id, data.length).catch(() => {});
      }),
    );
    void window.ssh.attach(id).catch(() => {});
    return () => {
      outputHandlers.delete(id);
      resizeObserver.disconnect();
      mount.removeEventListener("contextmenu", pasteOnRightClick);
      input.dispose();
      resize.dispose();
      terminal.dispose();
      term.current = null;
    };
  }, [id]);
  useEffect(() => {
    const terminal = term.current;
    if (terminal) {
      terminal.options.theme = {
        ...terminal.options.theme,
        background: terminalBackground[appearance],
      };
    }
  }, [appearance]);
  useEffect(() => {
    commandHintsEnabled.current = commandHints;
    if (!commandHints) {
      commandLine.current = "";
      hintRef.current = null;
      hintExpandedRef.current = false;
      setHint(null);
      setHintExpanded(false);
    }
  }, [commandHints]);
  useEffect(() => {
    if (term.current) {
      term.current.options.fontSize = fontSize;
      if (active && container.current?.offsetWidth) fit.current?.fit();
    }
  }, [fontSize]);
  useEffect(() => {
    if (active) {
      const restoreFocus = () => {
        if (
          container.current?.offsetWidth &&
          !document.querySelector("dialog[open]") &&
          !container.current.parentElement?.querySelector(".terminal-search")
        )
          term.current?.focus();
      };
      window.addEventListener("focus", restoreFocus);
      const returnFromControls = (event: PointerEvent) => {
        const target = event.target;
        if (
          !(target instanceof Element) ||
          target.closest(
            "input, textarea, select, [contenteditable=true], dialog, .terminal-mount",
          )
        )
          return;
        requestAnimationFrame(restoreFocus);
      };
      document.addEventListener("pointerup", returnFromControls);
      const frame = requestAnimationFrame(() => {
        if (container.current?.offsetWidth) fit.current?.fit();
        restoreFocus();
      });
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("focus", restoreFocus);
        document.removeEventListener("pointerup", returnFromControls);
      };
    }
  }, [active, searching]);
  const find = (previous = false) =>
    setFound(
      !query ||
        !!(previous
          ? search.current?.findPrevious(query)
          : search.current?.findNext(query)),
    );
  return (
    <div className="terminal-wrap">
      <div className="terminal-tools">
        <span>UTF-8 · xterm-256color</span>
        <button
          title="Скопировать выделение (Ctrl+Shift+C)"
          onClick={() =>
            void window.ssh.writeClipboard(term.current?.getSelection() || "")
          }
        >
          <Copy size={14} />
        </button>
        <button
          title="Поиск (Ctrl+Shift+F)"
          aria-label="Поиск в терминале"
          onClick={() => setSearching(!searching)}
        >
          <Search size={14} />
        </button>
      </div>
      {searching && (
        <div className="terminal-search">
          <input
            autoFocus
            value={query}
            placeholder="Поиск по выводу"
            aria-label="Текст поиска в терминале"
            onChange={(e) => {
              setQuery(e.target.value);
              setFound(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") find(e.shiftKey);
              if (e.key === "Escape") {
                setSearching(false);
                term.current?.focus();
              }
            }}
          />
          <button onClick={() => find(true)} aria-label="Предыдущее совпадение">
            <ArrowUp size={15} />
          </button>
          <button onClick={() => find()} aria-label="Следующее совпадение">
            <ArrowDown size={15} />
          </button>
          <button
            onClick={() => {
              setSearching(false);
              search.current?.clearDecorations();
            }}
            aria-label="Закрыть поиск"
          >
            <X size={15} />
          </button>
          {!found && <span>Не найдено</span>}
        </div>
      )}
      <div className="terminal-mount" ref={container} />
      {commandHints && hint && (
        <aside
          className={`command-hint ${hint.risk}`}
          aria-live="polite"
          aria-label={`Подсказка по команде ${hint.command}`}
        >
          <div className="command-hint-summary">
            {hint.risk === "known" ? (
              <CircleHelp size={15} />
            ) : (
              <TriangleAlert size={15} />
            )}
            <code>{hint.command}</code>
            <span>{hint.summary}</span>
            <button
              onClick={() => {
                setHintExpanded((value) => {
                  hintExpandedRef.current = !value;
                  return !value;
                });
                term.current?.focus();
              }}
              aria-expanded={hintExpanded}
            >
              {hintExpanded ? "Скрыть" : "Подробнее"}
              <kbd>Ctrl+Space</kbd>
            </button>
          </div>
          {hintExpanded && (
            <div className="command-hint-details">
              {hint.warning && <strong>{hint.warning}</strong>}
              <span>
                Синтаксис: <code>{hint.usage}</code>
              </span>
              <span>
                Пример: <code>{hint.example}</code>
              </span>
              <span>{hint.details}</span>
              <small>
                Это справочная подсказка, а не полная проверка безопасности
                команды.
              </small>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

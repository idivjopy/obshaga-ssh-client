import { useEffect, useRef } from "react";
import { EditorView, basicSetup } from "codemirror";
import { EditorState, Compartment } from "@codemirror/state";
import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import { StreamLanguage } from "@codemirror/language";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import type { RemoteDocument } from "../shared/contracts";
export function CodeEditor({
  document,
  onChange,
  theme,
}: {
  document: RemoteDocument;
  onChange: (text: string) => void;
  theme: "dark" | "light";
}) {
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  const compartment = useRef(new Compartment());
  useEffect(() => {
    const language = /\.json$/i.test(document.path)
      ? json()
      : /\.ya?ml$/i.test(document.path)
        ? yaml()
        : /\.[cm]?[jt]sx?$/i.test(document.path)
          ? javascript({ typescript: /\.tsx?$/.test(document.path) })
          : /\.(sh|bash)$|\/(\.bashrc|\.profile)$/i.test(document.path)
            ? StreamLanguage.define(shell)
            : [];
    const editor = new EditorView({
      parent: mount.current!,
      state: EditorState.create({
        doc: document.text,
        extensions: [
          basicSetup,
          language,
          EditorState.lineSeparator.of(document.eol === "CRLF" ? "\r\n" : "\n"),
          compartment.current.of(theme === "dark" ? oneDark : []),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) callback.current(update.state.sliceDoc());
          }),
          EditorView.theme({
            "&": { height: "100%", fontSize: "13px" },
            ".cm-scroller": {
              overflow: "auto",
              fontFamily: '"Cascadia Code", Consolas, monospace',
            },
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [document.id]);
  useEffect(() => {
    view.current?.dispatch({
      effects: compartment.current.reconfigure(theme === "dark" ? oneDark : []),
    });
  }, [theme]);
  return <div className="code-editor" ref={mount} />;
}

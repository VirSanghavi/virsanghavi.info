"use client";

import { useId, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { renderMarkdown } from "@/lib/markdown";
import { adminSrc, prepareImageFile, type PendingImage } from "./images";

/**
 * Markdown with a formatting bar, image paste and drop, and a preview drawn
 * by the site's own renderer inside the site's own article styles, so what
 * the preview shows is what readers get.
 */

type Props = {
  label: string;
  value: string;
  onChange: (next: string) => void;
  pending: Map<string, PendingImage>;
  onImages: (images: PendingImage[]) => void;
  onError: (message: string) => void;
  /** Applied before previewing, e.g. filling {{site.x}} tokens on prose pages. */
  transformPreview?: (markdown: string) => string;
  minRows?: number;
};

type Format = { label: string; title: string; key?: string; run: (t: HTMLTextAreaElement) => void };

function replaceSelection(t: HTMLTextAreaElement, text: string, selectFrom?: number, selectTo?: number) {
  t.focus();
  const start = t.selectionStart;
  // execCommand keeps the browser's undo history; setRangeText is the fallback.
  const ok = typeof document.execCommand === "function" && document.execCommand("insertText", false, text);
  if (!ok) {
    t.setRangeText(text, t.selectionStart, t.selectionEnd, "end");
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (selectFrom !== undefined) t.setSelectionRange(start + selectFrom, start + (selectTo ?? selectFrom));
}

function wrap(t: HTMLTextAreaElement, before: string, after: string, placeholder: string) {
  const sel = t.value.slice(t.selectionStart, t.selectionEnd) || placeholder;
  replaceSelection(t, `${before}${sel}${after}`, before.length, before.length + sel.length);
}

/** Prefix every selected line (or the current line). */
function prefixLines(t: HTMLTextAreaElement, prefix: (i: number) => string) {
  const v = t.value;
  const lineStart = v.lastIndexOf("\n", t.selectionStart - 1) + 1;
  let lineEnd = v.indexOf("\n", t.selectionEnd);
  if (lineEnd === -1) lineEnd = v.length;
  t.setSelectionRange(lineStart, lineEnd);
  const lines = v.slice(lineStart, lineEnd).split("\n");
  replaceSelection(t, lines.map((l, i) => `${prefix(i)}${l.replace(/^(#{1,6} |> |- |\d+\. )/, "")}`).join("\n"));
}

const FORMATS: Format[] = [
  { label: "H2", title: "Section heading", run: (t) => prefixLines(t, () => "## ") },
  { label: "H3", title: "Subheading", run: (t) => prefixLines(t, () => "### ") },
  { label: "Bold", title: "Bold (⌘B)", key: "b", run: (t) => wrap(t, "**", "**", "bold text") },
  { label: "Italic", title: "Italic (⌘I)", key: "i", run: (t) => wrap(t, "*", "*", "italic text") },
  {
    label: "Link",
    title: "Link (⌘K)",
    key: "k",
    run: (t) => {
      const sel = t.value.slice(t.selectionStart, t.selectionEnd) || "link text";
      const text = `[${sel}](https://)`;
      replaceSelection(t, text, sel.length + 3, sel.length + 11);
    },
  },
  { label: "Quote", title: "Quote", run: (t) => prefixLines(t, () => "> ") },
  { label: "List", title: "Bulleted list", run: (t) => prefixLines(t, () => "- ") },
  { label: "1. List", title: "Numbered list", run: (t) => prefixLines(t, (i) => `${i + 1}. `) },
  {
    label: "Code",
    title: "Code",
    run: (t) => {
      const sel = t.value.slice(t.selectionStart, t.selectionEnd);
      if (sel.includes("\n")) replaceSelection(t, `\`\`\`\n${sel}\n\`\`\``);
      else wrap(t, "`", "`", "code");
    },
  },
  { label: "Divider", title: "Divider", run: (t) => replaceSelection(t, "\n\n---\n\n") },
];

export function MarkdownEditor({ label, value, onChange, pending, onImages, onError, transformPreview, minRows = 18 }: Props) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const id = useId();

  const words = useMemo(() => value.split(/\s+/).filter(Boolean).length, [value]);

  const previewHtml = useMemo(() => {
    if (tab !== "preview") return "";
    let html: string;
    try {
      html = renderMarkdown(transformPreview ? transformPreview(value) : value);
    } catch (err) {
      return `<p><em>${err instanceof Error ? err.message : "This cannot be previewed."}</em></p>`;
    }
    return html.replace(/src="(\/uploads\/[^"]+)"/g, (_m, path: string) => `src="${adminSrc(path, pending)}"`);
  }, [tab, value, pending, transformPreview]);

  async function addFiles(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    setBusy(true);
    const ready: PendingImage[] = [];
    try {
      for (const f of images) ready.push(await prepareImageFile(f));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
    if (!ready.length) return;
    onImages(ready);
    const t = area.current;
    if (!t) return;
    const md = ready.map((r) => `![${r.name.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "")}](${r.path})`).join("\n\n");
    const before = t.value.slice(0, t.selectionStart);
    const pad = before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : "";
    setTab("write");
    requestAnimationFrame(() => replaceSelection(t, `${pad}${md}\n\n`));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const f = FORMATS.find((x) => x.key === e.key.toLowerCase());
    if (f) {
      e.preventDefault();
      f.run(e.currentTarget);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...e.clipboardData.files];
    if (files.some((f) => f.type.startsWith("image/"))) {
      e.preventDefault();
      void addFiles(files);
    }
  }

  function onDrop(e: DragEvent<HTMLTextAreaElement>) {
    const files = [...e.dataTransfer.files];
    if (files.length) {
      e.preventDefault();
      void addFiles(files);
    }
  }

  return (
    <div className="md-editor">
      <div className="md-head">
        <span className="md-label" id={`${id}-label`}>
          {label}
        </span>
        <div className="md-tabs" role="tablist" aria-labelledby={`${id}-label`}>
          <button type="button" role="tab" aria-selected={tab === "write"} aria-controls={`${id}-write`} className={tab === "write" ? "active" : undefined} onClick={() => setTab("write")}>
            Write
          </button>
          <button type="button" role="tab" aria-selected={tab === "preview"} aria-controls={`${id}-preview`} className={tab === "preview" ? "active" : undefined} onClick={() => setTab("preview")}>
            Preview
          </button>
        </div>
      </div>

      {tab === "write" ? (
        <div id={`${id}-write`} role="tabpanel">
          <div className="md-toolbar" role="toolbar" aria-label="Formatting">
            {FORMATS.map((f) => (
              <button key={f.label} type="button" title={f.title} aria-label={f.title} onClick={() => area.current && f.run(area.current)}>
                {f.label}
              </button>
            ))}
            <button type="button" title="Add images (or paste or drop them into the text)" onClick={() => fileInput.current?.click()} disabled={busy}>
              {busy ? "Preparing…" : "Image"}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void addFiles([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </div>
          <textarea
            ref={area}
            className="md-input"
            aria-labelledby={`${id}-label`}
            value={value}
            rows={minRows}
            spellCheck
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onDrop={onDrop}
            onDragOver={(e) => e.preventDefault()}
          />
          <p className="md-foot">
            {words.toLocaleString()} words. Markdown: ## heading, **bold**, *italic*, [link](https://…). Paste or drop images straight into the text.
          </p>
        </div>
      ) : (
        <div id={`${id}-preview`} role="tabpanel" className="md-preview">
          {value.trim() ? <div className="article-body" dangerouslySetInnerHTML={{ __html: previewHtml }} /> : <p className="admin-empty">Nothing written yet.</p>}
        </div>
      )}
    </div>
  );
}

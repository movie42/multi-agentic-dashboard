"use client";

import { defaultKeymap, history, historyKeymap, insertNewline } from "@codemirror/commands";
import { Annotation, Compartment, EditorState, Facet, Prec, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, placeholder as placeholderText, WidgetType } from "@codemirror/view";
import { useEffect, useRef, type RefObject } from "react";
import { markdownPreview } from "../lib/markdownPreview";
import { clipboardMarkdown } from "../lib/pasteMarkdown";
import { ATTACHMENT_TOKEN, type Attachment, type DraftCursor } from "../lib/useAttachments";

interface PromptEditorProps {
  value: string;
  /** Files whose placeholders are drawn as previews; a placeholder with no file stays text. */
  attachments?: Attachment[];
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onRemove?: (id: string) => void;
  /** Left out where the box takes no files. */
  onFiles?: (files: File[]) => void;
  /** Esc handler; return true when it took the key. */
  onEscape?: () => boolean;
  autoFocus?: boolean;
  /** The box takes the focus each time this changes. */
  focusKey?: number;
  disabled?: boolean;
  cursorRef?: RefObject<DraftCursor | null>;
  /** Attributes for the editable element, such as `data-quick-reply` that a shortcut focuses. */
  contentAttributes?: Record<string, string>;
  className?: string;
}

const NO_ATTACHMENTS: Attachment[] = [];

const removeFacet = Facet.define<(id: string) => void, (id: string) => void>({
  combine: (values) => values[0] ?? (() => undefined),
});

const setAttachments = StateEffect.define<Attachment[]>();
/** Marks a change that came from the `value` prop, so it is not reported back through `onChange`. */
const fromProps = Annotation.define<boolean>();

class AttachmentWidget extends WidgetType {
  constructor(
    readonly attachment: Attachment,
    readonly remove: (id: string) => void,
  ) {
    super();
  }

  eq(other: AttachmentWidget): boolean {
    const a = this.attachment;
    const b = other.attachment;
    const message = (attachment: Attachment) => (attachment.kind === "error" ? attachment.message : "");
    return a.id === b.id && a.kind === b.kind && a.previewUrl === b.previewUrl && a.token === b.token && a.name === b.name && message(a) === message(b);
  }

  toDOM(): HTMLElement {
    const { attachment } = this;
    const failed = attachment.kind === "error";
    const root = document.createElement("span");
    root.className = `group relative mx-0.5 inline-flex h-20 max-w-56 overflow-hidden rounded-md bg-tint-2 align-bottom ${
      failed ? "shadow-[inset_0_0_0_1.5px_var(--accent)]" : ""
    }`;
    root.title = `${attachment.token} ${attachment.name}${failed ? `\n${attachment.message}` : ""}`;
    const dimmed = attachment.kind === "ready" ? "" : "opacity-40";

    if (attachment.previewUrl) {
      const image = document.createElement("img");
      image.src = attachment.previewUrl;
      image.alt = attachment.name;
      image.className = `h-full w-auto max-w-56 object-cover ${dimmed}`;
      root.append(image);
      const label = document.createElement("span");
      label.className = "absolute inset-x-0 bottom-0 truncate bg-fg/70 px-1 text-center text-[10px] leading-4 font-semibold text-bg";
      label.textContent = attachment.token.slice(1, -1);
      root.append(label);
    } else {
      const chip = document.createElement("span");
      chip.className = `flex w-36 flex-col justify-center gap-0.5 px-2.5 ${dimmed}`;
      const kind = document.createElement("span");
      kind.className = "truncate text-[11px] font-semibold text-muted";
      kind.textContent = attachment.token.slice(1, -1);
      const name = document.createElement("span");
      name.className = "truncate text-[12px] text-fg";
      name.textContent = attachment.name;
      chip.append(kind, name);
      root.append(chip);
    }

    if (attachment.kind !== "ready") {
      const state = document.createElement("span");
      state.className = `absolute inset-0 grid place-items-center text-[11px] font-semibold ${failed ? "text-accent" : "text-fg"}`;
      state.textContent = failed ? "실패" : "올리는 중";
      root.append(state);
    }

    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", `${attachment.name} 빼기`);
    button.className =
      "absolute top-0.5 right-0.5 grid size-5 place-items-center rounded-full bg-fg text-[12px] leading-none text-bg opacity-0 group-hover:opacity-100 focus-visible:opacity-100";
    button.textContent = "×";
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => this.remove(attachment.id));
    root.append(button);
    return root;
  }
}

function buildDecorations(state: EditorState, attachments: Attachment[]): DecorationSet {
  const byToken = new Map(attachments.map((attachment) => [attachment.token, attachment]));
  const remove = state.facet(removeFacet);
  const builder = new RangeSetBuilder<Decoration>();
  for (const match of state.doc.toString().matchAll(ATTACHMENT_TOKEN)) {
    const attachment = byToken.get(match[0]);
    if (!attachment) continue;
    builder.add(match.index, match.index + match[0].length, Decoration.replace({ widget: new AttachmentWidget(attachment, remove) }));
  }
  return builder.finish();
}

const attachmentField = StateField.define<{ attachments: Attachment[]; decorations: DecorationSet }>({
  create: () => ({ attachments: [], decorations: Decoration.none }),
  update(value, transaction) {
    const effect = transaction.effects.find((item) => item.is(setAttachments));
    const attachments = effect ? effect.value : value.attachments;
    if (!effect && !transaction.docChanged) return value;
    return { attachments, decorations: buildDecorations(transaction.state, attachments) };
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.from(field, (value) => () => value.decorations),
  ],
});

const baseTheme = EditorView.theme({
  "&": { maxHeight: "10rem", fontSize: "14px", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.625", overflow: "auto" },
  ".cm-content": { padding: "0", caretColor: "var(--fg)" },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "var(--muted)" },
});

/** A prompt box that keeps the draft as plain text and draws each attachment placeholder as its preview. */
export function PromptEditor(props: PromptEditorProps) {
  const { value, attachments = NO_ATTACHMENTS, placeholder, cursorRef, focusKey, disabled = false, className = "" } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const propsRef = useRef(props);
  const placeholderRef = useRef(new Compartment());
  const editableRef = useRef(new Compartment());
  /** A caret asked for before the text it points into has reached the editor. */
  const pendingCaretRef = useRef<number | null>(null);
  const composingKeyRef = useRef(false);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const current = propsRef.current;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: current.value,
        selection: { anchor: current.value.length },
        extensions: [
          removeFacet.of((id) => propsRef.current.onRemove?.(id)),
          // An Enter or Esc that ends a Korean composition belongs to the composition, not to sending.
          // `view.composing` turns on only after the first composed change, so the key event itself is read.
          Prec.highest(
            EditorView.domEventHandlers({
              keydown(event) {
                composingKeyRef.current = event.isComposing || event.keyCode === 229;
                return false;
              },
            }),
          ),
          attachmentField,
          history(),
          Prec.high(
            keymap.of([
              { key: "Enter", run: () => !composingKeyRef.current && (propsRef.current.onSubmit(), true) },
              { key: "Escape", run: () => !composingKeyRef.current && (propsRef.current.onEscape?.() ?? false) },
            ]),
          ),
          markdownPreview(),
          keymap.of([{ key: "Shift-Enter", run: insertNewline }, ...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of(current.contentAttributes ?? {}),
          EditorView.domEventHandlers({
            paste(event, view) {
              const files = Array.from(event.clipboardData?.files ?? []);
              if (files.length > 0 && propsRef.current.onFiles) {
                event.preventDefault();
                propsRef.current.onFiles(files);
                return true;
              }
              if (!event.clipboardData) return false;
              const converted = clipboardMarkdown(event.clipboardData);
              const markdown = converted ?? event.clipboardData.getData("text/plain");
              // A table is drawn once the caret has left it.
              const endsInTable = /\n\s*\|.*\|\s*$/.test(markdown);
              if (converted === null && !endsInTable) return false;
              event.preventDefault();
              view.dispatch(view.state.replaceSelection(endsInTable ? `${markdown.trimEnd()}\n` : markdown), { userEvent: "input.paste", scrollIntoView: true });
              return true;
            },
            // Dropped files go to the box around the editor; CodeMirror would otherwise paste their bytes as text.
            drop: (event) => event.dataTransfer?.types.includes("Files") ?? false,
          }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged || update.transactions.some((transaction) => transaction.annotation(fromProps))) return;
            propsRef.current.onChange(update.state.doc.toString());
          }),
          editableRef.current.of(EditorView.editable.of(!current.disabled)),
          placeholderRef.current.of(placeholderText(current.placeholder)),
          baseTheme,
        ],
      }),
    });
    view.dispatch({ effects: setAttachments.of(current.attachments ?? NO_ATTACHMENTS) });
    viewRef.current = view;
    if (cursorRef) {
      cursorRef.current = {
        selection: () => [view.state.selection.main.from, view.state.selection.main.to],
        place: (caret) => {
          pendingCaretRef.current = caret;
        },
      };
    }
    if (current.autoFocus) view.focus();
    return () => {
      view.destroy();
      viewRef.current = null;
      if (cursorRef) cursorRef.current = null;
    };
  }, [cursorRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === value) return;
    const caret = pendingCaretRef.current;
    pendingCaretRef.current = null;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      selection: { anchor: Math.min(caret ?? value.length, value.length) },
      scrollIntoView: caret !== null,
      annotations: fromProps.of(true),
    });
    if (caret !== null) view.focus();
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setAttachments.of(attachments) });
  }, [attachments]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: placeholderRef.current.reconfigure(placeholderText(placeholder)) });
  }, [placeholder]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: editableRef.current.reconfigure(EditorView.editable.of(!disabled)) });
  }, [disabled]);

  useEffect(() => {
    if (focusKey !== undefined) viewRef.current?.focus();
  }, [focusKey]);

  return <div ref={hostRef} className={`min-w-0 flex-1 ${className}`} />;
}

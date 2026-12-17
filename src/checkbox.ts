// Checkbox cycle: clicking a task box goes [ ] → [x] → [-] → [ ] instead of
// just toggling. Pure part + the Live Preview / Reading view hooks.
import { EditorView } from "@codemirror/view";
import { App, MarkdownPostProcessorContext, Plugin, TFile } from "obsidian";

// "- [ ] ", "1. [x] ", "> - [-] " (quotes/callouts), any indent.
const TASK_RE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)(.)(\])/;

/** The next state in the cycle, or null for custom marks ([/], [>]...) that are left to Obsidian. */
export function nextTaskMark(mark: string): string | null {
  if (mark === " ") return "x";
  if (mark === "x" || mark === "X") return "-";
  if (mark === "-") return " ";
  return null;
}

/** `line` with its task box moved one step along the cycle, or null if it isn't a (cyclable) task. */
export function cycleTaskLine(line: string): string | null {
  const m = TASK_RE.exec(line);
  if (!m) return null;
  const next = nextTaskMark(m[2]);
  if (next === null) return null;
  return m[1] + next + m[3] + line.slice(m[0].length);
}

/** Column of the mark inside `line` (where to write the new state), or -1. */
export function taskMarkCol(line: string): number {
  const m = TASK_RE.exec(line);
  return m ? m[1].length : -1;
}

const isTaskBox = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && t.classList.contains("task-list-item-checkbox");

/**
 * Live Preview / Source: catch the click before Obsidian's toggle and write the
 * next mark into the line. Returns true when it handled the click.
 */
function cycleInEditor(box: HTMLInputElement): boolean {
  const host = box.closest(".cm-editor");
  const view = host ? EditorView.findFromDOM(host as HTMLElement) : null;
  if (!view) return false;
  let pos: number;
  try {
    pos = view.posAtDOM(box);
  } catch {
    return false;
  }
  const line = view.state.doc.lineAt(pos);
  const next = cycleTaskLine(line.text);
  if (next === null) return false;
  const col = taskMarkCol(line.text);
  const mark = next[col];
  view.dispatch({ changes: { from: line.from + col, to: line.from + col + 1, insert: mark } });
  // The click isn't cancelled (that would make the browser undo the tick), so the box
  // has flipped natively; Obsidian keeps the same <input> when only the mark changes,
  // so make sure it matches the new mark ([x] → [-] must stay checked).
  const lineFrom = line.from;
  requestAnimationFrame(() => {
    let el: Node | null = null;
    try {
      el = view.domAtPos(lineFrom + col).node;
    } catch {
      /* line scrolled away / editor closed */
    }
    const lineEl = (el instanceof HTMLElement ? el : el?.parentElement)?.closest(".cm-line");
    const input = lineEl?.querySelector("input.task-list-item-checkbox") as HTMLInputElement | null;
    const target = input ?? (box.isConnected ? box : null);
    if (target) target.checked = mark !== " ";
  });
  return true;
}

/** Reading view: the box's source line, from the section it was rendered in. */
function cycleInPreview(app: App, box: HTMLInputElement, section: HTMLElement, ctx: MarkdownPostProcessorContext): boolean {
  const info = ctx.getSectionInfo(section);
  const li = box.closest("li[data-line]");
  const file = app.vault.getAbstractFileByPath(ctx.sourcePath);
  if (!info || !li || !(file instanceof TFile)) return false; // embeds etc.: leave it to Obsidian
  const lineNo = info.lineStart + Number(li.getAttribute("data-line"));
  const lines = info.text.split("\n");
  if (cycleTaskLine(lines[lineNo] ?? "") === null) return false;
  void app.vault.process(file, (text) => {
    const all = text.split("\n");
    const next = cycleTaskLine(all[lineNo] ?? "");
    if (next !== null) all[lineNo] = next;
    return all.join("\n");
  });
  return true;
}

/** Wire both hooks. `enabled()` is read on every click so the setting applies at once. */
export function registerCheckboxCycle(plugin: Plugin, enabled: () => boolean): void {
  // Editor: capture phase on the document runs before CodeMirror/Obsidian see the click.
  // We don't cancel the click (that makes the browser undo the box's tick), so Obsidian
  // would also see the box's input/change events and toggle the mark back: swallow those
  // for the box we just handled.
  let handled: HTMLInputElement | null = null;
  const onEditorClick = (e: MouseEvent) => {
    if (!enabled() || !isTaskBox(e.target) || !e.target.closest(".cm-editor")) return;
    if (cycleInEditor(e.target)) {
      e.stopPropagation();
      handled = e.target;
      window.setTimeout(() => (handled = null), 0);
    }
  };
  const swallow = (e: Event) => {
    if (handled && e.target === handled) e.stopPropagation();
  };
  plugin.registerDomEvent(document, "click", onEditorClick, { capture: true });
  plugin.registerDomEvent(document, "input", swallow, { capture: true });
  plugin.registerDomEvent(document, "change", swallow, { capture: true });

  // Reading view: a capture listener on each rendered section beats the box's own handler.
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (!el.querySelector("input.task-list-item-checkbox")) return;
    el.addEventListener(
      "click",
      (e) => {
        if (!enabled() || !isTaskBox(e.target) || e.target.closest(".cm-editor")) return;
        if (cycleInPreview(plugin.app, e.target, el, ctx)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true }
    );
  });
}

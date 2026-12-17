// Copy code without its markdown: the ``` fences of a code block, or the
// backticks around a single inline code span. Pure part + the editor hook.
import { EditorView } from "@codemirror/view";
import { findFences, isClosed } from "./codelang";

export interface Pos { line: number; ch: number }

/**
 * What to put on the clipboard for a selection from `from` to `to` (0-based
 * lines), or null to keep the normal copy.
 *
 * - Selection inside one fenced block that touches a fence line → just the
 *   selected code (fence lines dropped, blockquote/callout prefix taken off).
 * - Selection that is exactly one inline code span → the code without backticks.
 * - Anything bigger (prose around the block, several blocks) is left alone so
 *   copying markdown elsewhere still works.
 */
export function cleanCopy(lines: readonly string[], from: Pos, to: Pos): string | null {
  if (from.line > to.line || (from.line === to.line && from.ch >= to.ch)) return null;
  const selected = sliceText(lines, from, to);

  const block = findFences(lines, to.line + 1).find((f) => from.line >= f.line && to.line <= f.end);
  if (block) {
    const closed = isClosed(lines, block);
    // A selection ending at the very start of the line after the block counts as ending on the fence.
    const touchesOpen = from.line === block.line;
    const touchesClose = closed && to.line === block.end;
    if (!touchesOpen && !touchesClose) return null; // only code selected: normal copy is already clean
    const out = selected.split("\n");
    if (touchesOpen) out.shift();
    if (touchesClose) out.pop();
    const strip = block.prefix.replace(/\s+$/, "");
    return out.map((l) => (strip && l.startsWith(strip) ? l.slice(strip.length).replace(/^ /, "") : l)).join("\n");
  }

  // A selection that runs from a block's opening fence to just past its closing line
  // (e.g. drag-select to the start of the next line) — same as above.
  if (to.ch === 0 && to.line > 0) {
    const prev = { line: to.line - 1, ch: lines[to.line - 1].length };
    const inner = findFences(lines, prev.line + 1).find((f) => from.line === f.line && prev.line === f.end);
    if (inner) return cleanCopy(lines, from, prev);
  }

  // Exactly one inline code span (on one line).
  if (from.line === to.line) {
    const m = /^(`+)([^`]|[^`][\s\S]*?[^`])\1$/.exec(selected);
    if (m) {
      const body = m[2];
      // CommonMark: one space of padding on both sides is stripped.
      return /^ .* $/.test(body) && body.trim() ? body.slice(1, -1) : body;
    }
  }
  return null;
}

function sliceText(lines: readonly string[], from: Pos, to: Pos): string {
  if (from.line === to.line) return lines[from.line].slice(from.ch, to.ch);
  return [lines[from.line].slice(from.ch), ...lines.slice(from.line + 1, to.line), lines[to.line].slice(0, to.ch)].join("\n");
}

/** Editor hook: rewrites the clipboard on copy when `cleanCopy` has something cleaner. */
export function copyCodeExtension(enabled: () => boolean) {
  return EditorView.domEventHandlers({
    copy(e, view) {
      if (!enabled() || !e.clipboardData) return false;
      const sel = view.state.selection;
      if (sel.ranges.length !== 1 || sel.main.empty) return false;
      const doc = view.state.doc;
      const pos = (off: number): Pos => {
        const l = doc.lineAt(off);
        return { line: l.number - 1, ch: off - l.from };
      };
      const text = cleanCopy(doc.toString().split("\n"), pos(sel.main.from), pos(sel.main.to));
      if (text === null) return false;
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
      return true;
    },
  });
}

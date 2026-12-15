// %% comments %% — finding them in a note, and toggling them like VS Code's
// Ctrl+/ (press once: commented, press again: plain text). Pure text logic;
// the editor side lives in comments-view.ts.

import { findFences } from "./codelang";

/** One closed comment: `open` and `close` are the offsets of its two `%%` markers. */
export interface Comment {
  open: number;
  close: number;
}

/** Offset just past the comment's closing marker. */
export const commentEnd = (c: Comment) => c.close + 2;

/**
 * Every closed `%%…%%` comment in `text`, in order. Comments can span lines.
 * `%%` inside code blocks or inline code doesn't count, and an unclosed `%%`
 * is left out (its marker stays visible, so you can see it's open).
 */
export function findComments(text: string): Comment[] {
  const lines = text.split("\n");
  const code = new Set<number>();
  for (const f of findFences(lines)) for (let i = f.line; i <= f.end; i++) code.add(i);

  const out: Comment[] = [];
  let open = -1; // offset of an unmatched opening marker
  let base = 0; // offset of the current line
  lines.forEach((line, n) => {
    let i = 0;
    // Inside a comment everything is comment text, code fences included.
    if (open < 0 && code.has(n)) {
      base += line.length + 1;
      return;
    }
    while (i < line.length) {
      if (open < 0 && line[i] === "`") {
        // Skip an inline code span: a run of backticks up to the same run.
        let run = 1;
        while (line[i + run] === "`") run++;
        const tick = "`".repeat(run);
        const end = line.indexOf(tick, i + run);
        if (end < 0) {
          i += run;
          continue;
        }
        i = end + run;
        continue;
      }
      if (line[i] === "%" && line[i + 1] === "%") {
        if (open < 0) open = base + i;
        else {
          out.push({ open, close: base + i });
          open = -1;
        }
        i += 2;
        continue;
      }
      i++;
    }
    base += line.length + 1;
  });
  return out;
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface ToggleResult {
  changes: TextChange[];
  anchor: number;
  head: number;
}

/** Where `pos` ends up after `changes` (sorted, non-overlapping). `assoc` < 0 sticks left at an insert. */
export function mapPos(changes: TextChange[], pos: number, assoc = 1): number {
  let delta = 0;
  for (const c of changes) {
    if (c.to < pos || (c.to === pos && c.from < pos)) {
      delta += c.insert.length - (c.to - c.from);
    } else if (c.from === pos && c.to === pos) {
      if (assoc > 0) delta += c.insert.length;
    } else if (c.from < pos) {
      // pos sits inside a replaced range: snap to its start.
      return c.from + delta;
    }
  }
  return pos + delta;
}

/**
 * Toggle a comment for the selection `anchor`…`head`:
 * - touching comments (cursor inside one, or a selection overlapping them) → unwrap them;
 * - a selection on one line → wrap exactly that text;
 * - a selection over several lines → wrap those whole lines;
 * - just a cursor → wrap its line (an empty line gets `%%%%` with the cursor in the middle).
 */
export function toggleComment(text: string, anchor: number, head: number): ToggleResult {
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  const comments = findComments(text);

  const touching = comments.filter((c) =>
    from === to ? c.open <= from && from <= commentEnd(c) : c.open < to && from < commentEnd(c)
  );
  if (touching.length) {
    const changes: TextChange[] = [];
    for (const c of touching) {
      changes.push({ from: c.open, to: c.open + 2, insert: "" });
      changes.push({ from: c.close, to: c.close + 2, insert: "" });
    }
    return { changes, anchor: mapPos(changes, anchor), head: mapPos(changes, head) };
  }

  const lineStart = (p: number) => text.lastIndexOf("\n", p - 1) + 1;
  const lineEnd = (p: number) => {
    const e = text.indexOf("\n", p);
    return e < 0 ? text.length : e;
  };

  let wf = from;
  let wt = to;
  if (from === to || text.slice(from, to).includes("\n")) {
    // Whole lines, leaving indentation, list / quote / task markers outside.
    wf = lineStart(from);
    wt = lineEnd(to === from ? to : to - (text[to - 1] === "\n" ? 1 : 0));
    const lead = /^(\s*(?:>\s*)*(?:[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+(?:\[.\]\s+)?)?)/.exec(text.slice(wf, wt));
    wf += lead ? lead[1].length : 0;
    while (wt > wf && /\s/.test(text[wt - 1])) wt--;
  }

  if (wf === wt) {
    const changes = [{ from: wf, to: wf, insert: "%%%%" }];
    return { changes, anchor: wf + 2, head: wf + 2 };
  }
  const changes = [
    { from: wf, to: wf, insert: "%%" },
    { from: wt, to: wt, insert: "%%" },
  ];
  // Cursor / selection stay on the same text; ends at the wrapped text's
  // edges land inside the markers.
  const map = (p: number) => (p < wf ? p : p <= wt ? p + 2 : p + 4);
  return { changes, anchor: map(anchor), head: map(head) };
}

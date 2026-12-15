// %% comments %% in the editor: hide the markers in Live Preview (as atomic
// ranges, so the cursor jumps over them and Backspace takes a whole %%), and
// main.ts points Obsidian's own "Toggle comment" (Ctrl/Cmd+/) at
// toggleCommentIn, so it toggles both ways like VS Code.

import {
  EditorSelection,
  EditorState,
  Extension,
  findClusterBreak,
  Prec,
  RangeSetBuilder,
} from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { commentEnd, findComments, toggleComment } from "./comments";

const hiddenMarker = Decoration.replace({});

function isLivePreview(view: EditorView): boolean {
  return view.state.field(editorLivePreviewField, false) === true;
}

function build(view: EditorView, on: boolean): DecorationSet {
  if (!on || !isLivePreview(view)) return Decoration.none;
  const b = new RangeSetBuilder<Decoration>();
  for (const c of findComments(view.state.doc.toString())) {
    b.add(c.open, c.open + 2, hiddenMarker);
    b.add(c.close, c.close + 2, hiddenMarker);
  }
  return b.finish();
}

/** Toggle a comment on the main selection. */
export function toggleCommentIn(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const r = toggleComment(state.doc.toString(), sel.anchor, sel.head);
  view.dispatch({
    changes: r.changes,
    selection: EditorSelection.single(r.anchor, r.head),
    userEvent: "input.sc-comment",
    scrollIntoView: true,
  });
  return true;
}

/** Start of the character (grapheme) before `p`. */
function charBefore(state: EditorState, p: number): number {
  const line = state.doc.lineAt(p);
  return p === line.from ? p - 1 : line.from + findClusterBreak(line.text, p - line.from, false);
}

/** End of the character (grapheme) after `p`. */
function charAfter(state: EditorState, p: number): number {
  const line = state.doc.lineAt(p);
  return p === line.to ? p + 1 : line.from + findClusterBreak(line.text, p - line.from, true);
}

/**
 * Backspace / Delete next to a hidden marker: the markers are atomic, so by
 * default the whole %% would go and the comment would silently swallow the
 * rest of the note. Step over the marker and delete the character beyond it
 * instead; an empty comment (%%%%) goes as a whole.
 */
function deleteAroundMarker(view: EditorView, forward: boolean): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const p = sel.head;
  const len = state.doc.length;
  for (const c of findComments(state.doc.toString())) {
    const empty = c.close === c.open + 2;
    let from = -1;
    let to = -1;
    if (!forward && p === commentEnd(c)) {
      [from, to] = empty ? [c.open, commentEnd(c)] : [charBefore(state, c.close), c.close];
    } else if (!forward && p === c.open + 2) {
      if (empty) [from, to] = [c.open, commentEnd(c)];
      else if (c.open > 0) [from, to] = [charBefore(state, c.open), c.open];
      else return true; // start of the note: nothing to delete
    } else if (forward && p === c.open) {
      [from, to] = empty ? [c.open, commentEnd(c)] : [c.open + 2, charAfter(state, c.open + 2)];
    } else if (forward && p === c.close) {
      if (empty) [from, to] = [c.open, commentEnd(c)];
      else if (commentEnd(c) < len) [from, to] = [commentEnd(c), charAfter(state, commentEnd(c))];
      else return true; // end of the note
    } else {
      continue;
    }
    view.dispatch({ changes: { from, to }, userEvent: forward ? "delete.forward" : "delete.backward" });
    return true;
  }
  return false;
}

/**
 * Arrow keys next to a hidden marker: both sides of a %% look like the same
 * spot, so a plain move would seem to do nothing. Hop the marker and move one
 * character further, so every press moves visibly.
 */
function arrowAroundMarker(view: EditorView, forward: boolean): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const p = sel.head;
  const comments = findComments(state.doc.toString());
  const markers = comments.flatMap((c) => [c.open, c.close]);
  // Never leave the cursor in the middle of a marker.
  const snap = (t: number) => {
    const m = markers.find((m) => m < t && t < m + 2);
    return m === undefined ? t : forward ? m + 2 : m;
  };
  for (const c of comments) {
    const empty = c.close === c.open + 2;
    let t = -1;
    if (!forward && p === commentEnd(c)) t = empty ? c.open : charBefore(state, c.close);
    else if (!forward && p === c.open + 2 && c.open > 0) t = charBefore(state, c.open);
    else if (forward && p === c.open) t = empty ? commentEnd(c) : charAfter(state, c.open + 2);
    else if (forward && p === c.close && commentEnd(c) < state.doc.length) t = charAfter(state, commentEnd(c));
    else continue;
    t = snap(Math.max(0, Math.min(state.doc.length, t)));
    view.dispatch({ selection: EditorSelection.cursor(t), scrollIntoView: true, userEvent: "select" });
    return true;
  }
  return false;
}

export function commentExtension(hideOn: () => boolean): Extension {
  const hider = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view, hideOn());
      }
      update(u: ViewUpdate) {
        const modeChanged =
          u.startState.field(editorLivePreviewField, false) !== u.state.field(editorLivePreviewField, false);
        const reconfigured = u.transactions.some((tr) => tr.reconfigured);
        if (u.docChanged || modeChanged || reconfigured) this.decorations = build(u.view, hideOn());
      }
    },
    { decorations: (v) => v.decorations }
  );

  return [
    hider,
    EditorView.atomicRanges.of((view) => view.plugin(hider)?.decorations ?? Decoration.none),
    Prec.high(
      keymap.of([
        { key: "Backspace", run: (v) => hideOn() && isLivePreview(v) && deleteAroundMarker(v, false) },
        { key: "Delete", run: (v) => hideOn() && isLivePreview(v) && deleteAroundMarker(v, true) },
        { key: "ArrowLeft", run: (v) => hideOn() && isLivePreview(v) && arrowAroundMarker(v, false) },
        { key: "ArrowRight", run: (v) => hideOn() && isLivePreview(v) && arrowAroundMarker(v, true) },
      ])
    ),
  ];
}

const assert = require("assert");
const { findComments, toggleComment } = require("./.build/entry.cjs");
let n = 0; const ok = (m) => console.log(`  ✓ ${m}`, ++n && "");
console.log("comments");

// "|" marks the cursor, "«" "»" a selection (anchor at "«", head at "»").
function run(src) {
  let a, h, text = "";
  for (const ch of src) {
    if (ch === "|") a = h = text.length;
    else if (ch === "«") a = text.length;
    else if (ch === "»") h = text.length;
    else text += ch;
  }
  const r = toggleComment(text, a, h);
  let out = text;
  for (const c of [...r.changes].sort((x, y) => y.from - x.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  const marks = [[r.anchor, r.anchor === r.head ? "|" : "«"], ...(r.anchor === r.head ? [] : [[r.head, "»"]])].sort((x, y) => y[0] - x[0]);
  for (const [p, m] of marks) out = out.slice(0, p) + m + out.slice(p);
  return out;
}
const C = (s) => findComments(s).map((c) => s.slice(c.open, c.close + 2));

assert.deepStrictEqual(C("a %%b%% c %%d\ne%% f"), ["%%b%%", "%%d\ne%%"]);
ok("finds inline and multi-line comments");
assert.deepStrictEqual(C("`%%x%%` and ``a%%`` %%y%%"), ["%%y%%"]);
ok("skips inline code");
assert.deepStrictEqual(C("```\n%%x%%\n```\n%%y%%"), ["%%y%%"]);
ok("skips code blocks");
assert.deepStrictEqual(C("%%open\nno close"), []);
ok("an unclosed %% isn't a comment");
assert.deepStrictEqual(C("%%\n```\n%%\nz"), ["%%\n```\n%%"]);
ok("a fence inside a comment is comment text");

assert.strictEqual(run("hel|lo world"), "%%hel|lo world%%");
ok("cursor: comments the whole line, cursor stays on its character");
assert.strictEqual(run("%%hel|lo world%%"), "hel|lo world");
ok("…and pressing again uncomments it");
assert.strictEqual(run("- [ ] buy |milk"), "- [ ] %%buy |milk%%");
ok("list / task markers stay outside the comment");
assert.strictEqual(run("  > quo|te  "), "  > %%quo|te%%  ");
ok("indent, quote marker and trailing spaces stay outside");
assert.strictEqual(run("a\n|\nb"), "a\n%%|%%\nb");
ok("empty line: %%%% with the cursor inside");
assert.strictEqual(run("say «hello» there"), "say %%«hello»%% there");
ok("selection on one line: wraps exactly that text, keeps it selected");
assert.strictEqual(run("say %%«hello»%% there"), "say «hello» there");
ok("selecting a comment's text uncomments it");
assert.strictEqual(run("x %%a|b%% y %%c%%"), "x a|b y %%c%%");
ok("cursor inside one comment unwraps only that one");
assert.strictEqual(run("«one\ntwo»\nthree"), "%%«one\ntwo»%%\nthree");
ok("multi-line selection wraps those lines");
assert.strictEqual(run("«%%one\ntwo%%\n»three"), "«one\ntwo\n»three");
ok("selection over a multi-line comment unwraps it");
assert.strictEqual(run("a %%b%% c %%d%% «e»"), "a %%b%% c %%d%% %%«e»%%");
ok("selection outside comments wraps, others untouched");
assert.strictEqual(run("«a %%b%% c %%d%%»"), "«a b c d»");
ok("selection over several comments unwraps them all");

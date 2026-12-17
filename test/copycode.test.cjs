const assert = require("assert");
const { cleanCopy } = require("./.build/entry.cjs");
let n = 0; const ok = (m) => console.log(`  ✓ ${m}`, ++n && "");
console.log("copycode");
const L = (s) => s.split("\n");
const P = (line, ch) => ({ line, ch });

let doc = L("intro\n```js\nconst a = 1;\nconst b = 2;\n```\noutro");
assert.strictEqual(cleanCopy(doc, P(1, 0), P(4, 3)), "const a = 1;\nconst b = 2;");
ok("whole block with fences → code only");
assert.strictEqual(cleanCopy(doc, P(1, 0), P(5, 0)), "const a = 1;\nconst b = 2;");
ok("block selected through to the start of the next line → code only");
assert.strictEqual(cleanCopy(doc, P(1, 2), P(3, 5)), "const a = 1;\nconst");
ok("from the opening fence into the code → fence dropped");
assert.strictEqual(cleanCopy(doc, P(2, 0), P(3, 12)), null);
ok("code only → normal copy (already clean)");
assert.strictEqual(cleanCopy(doc, P(0, 0), P(5, 5)), null);
ok("prose around the block → normal copy, markdown kept");

doc = L("> [!note]\n> ```sh\n> echo hi\n> ls\n> ```");
assert.strictEqual(cleanCopy(doc, P(1, 0), P(4, 5)), "echo hi\nls");
ok("block in a callout → code without > prefix");

doc = L("```\nunclosed\nstill");
assert.strictEqual(cleanCopy(doc, P(0, 0), P(2, 5)), "unclosed\nstill");
ok("unclosed block → only the opening fence dropped");

doc = L("run `npm test` now and ``a ` b`` too");
assert.strictEqual(cleanCopy(doc, P(0, 4), P(0, 14)), "npm test");
ok("one inline code span → backticks dropped");
assert.strictEqual(cleanCopy(doc, P(0, 23), P(0, 32)), "a ` b");
ok("double-backtick span (code containing a backtick) → inner code");
assert.strictEqual(cleanCopy(doc, P(0, 0), P(0, 18)), null);
ok("inline code plus prose → normal copy");
assert.strictEqual(cleanCopy(doc, P(0, 5), P(0, 13)), null);
ok("text inside the span (no backticks) → normal copy");
assert.strictEqual(cleanCopy(L("x `` ` `` y"), P(0, 2), P(0, 9)), "`");
ok("one space of padding on both sides is stripped, CommonMark-style");

// Exercise the real board handler with a small DOM substitute, using Node alone.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function board() {
  const nodes = {};
  const context = vm.createContext({
    $: id => nodes[id] ??= {appendChild() {}},
    document: {createElement: () => ({})},
    setInterval() {}, addEventListener() {}, cap: String, esc: String,
    S: {}, learned: null, answerState: null
  });
  const source = ["check", "work"].map(name =>
    fs.readFileSync(path.join(__dirname, "../../frontend/assets/" + name + ".js"), "utf8")
  ).join("\n");
  vm.runInContext(source, context);
  for (const fn of ["lit", "wire", "tell"]) context[fn] = () => {};
  return (data) => {
    const event = {agent:"code", kind:"backtest", t:0.1, ...data};
    context.apply(event);
    context.apply({agent:"questioner", kind:"question", t:0.2, text:"Approve?", plain:"Approve?"});
    return nodes.storyAsk.innerHTML;
  };
}

test("approval uses numeric fields even if the wording changes", () => {
  const html = board()({text:"New wording", stopped:3, flagged:4, wrongly_blocked:1, normal:1620});
  assert.match(html, /3 of 4/);
  assert.match(html, /of 1,620 normal/);
  assert.match(html, /class="bad">1</);
});
test("older backtest events still render", () => {
  const html = board()({text:"Hold: stopped 4 of 4 (900), missed 0, wrongly blocked 0 of 96 normal"});
  assert.match(html, /4 of 4/);
  assert.match(html, /class="good">0</);
});

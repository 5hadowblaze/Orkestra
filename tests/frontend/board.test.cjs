// Exercise the real board handler with a small DOM substitute, using Node alone.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function page(preview = false) {
  const nodes = {};
  const story = [];
  const context = vm.createContext({
    $: id => nodes[id] ??= {appendChild() {}, children: [], querySelector: () => ({})},
    document: {createElement: () => ({})},
    setInterval() {}, addEventListener() {}, cap: String, esc: s => String(s).replaceAll("<","&lt;"),
    preview, run: 1, learned: null, answerState: null
  });
  const source = ["check", "work"].map(name =>
    fs.readFileSync(path.join(__dirname, "../../frontend/assets/" + name + ".js"), "utf8")
  ).join("\n");
  vm.runInContext(source, context);
  for (const fn of ["lit", "wire", "appear", "build", "offerCall"]) context[fn] = () => {};
  context.tell = (...args) => {
    story.push(...args);
    return {querySelector: () => ({})};
  };
  context.resetRun();
  function emit(agent, kind, text, data) {context.apply({agent, kind, text, t:0.1, ...data})}
  function ask() {
    emit("questioner","question","Approve?",{plain:"Approve?"});
    return nodes.storyAsk.innerHTML;
  }
  return {emit, ask, story, nodes};
}

function board() {
  const {emit, ask} = page();
  return data => {
    emit("code","backtest",data.text,data);
    return ask();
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

test("partial coverage and a skipped duel do not imply every payment matched or false holds", () => {
  const {emit, ask, story} = page();
  emit("explorer","history","History",{flagged:4,total:100,amount:1200});
  emit("fixer","rule","Hold the payment when an investigation is open.",{code:"hold"});
  emit("conductor","decision","No duel: the rule is not clean, so it goes to a person.");
  emit("code","backtest","New wording",{stopped:3,flagged:4,wrongly_blocked:0,normal:96});
  const html = ask();
  assert.match(html,/caught 3 of 4 flagged payments and missed 1/);
  assert.match(html,/No stress test completed/);
  assert.doesNotMatch(html + story.join(" "),/every one|also holds normal records|would repeat them/i);
  assert.match(board()({text:"No totals"}),/Backtest totals unavailable/);
});

test("the decision distinguishes unresolved attacks, a repair and a new test", () => {
  const {emit, ask} = page();
  emit("conductor","decision","Duel round 1: 5 attackers design cases to beat the rule.");
  emit("attacker 1","attack","Failure",{won:true,cases:3,story:"Missing <end> date"});
  emit("attacker 2","attack","Failure",{won:true,cases:2});
  emit("conductor","decision","Duel round 1: 2 of 5 attackers beat the rule.");
  emit("code","backtest","Perfect history",{stopped:4,flagged:4,wrongly_blocked:0,normal:96});
  assert.match(ask(),/Unresolved failures.*2 attackers.*Missing &lt;end> date/);
  emit("fixer","rule","Repaired the rule: handle blank dates.",{repaired:true,code:"updated"});
  assert.doesNotMatch(ask(),/Unresolved failures|Missing/);
  assert.match(ask(),/has not been stress-tested again/);
  emit("conductor","decision","Duel round 2: 5 attackers design cases to beat the rule.");
  emit("attacker 1","attack","Passed",{won:false,cases:3});
  assert.match(ask(),/passed 3 cases in the last round/);
});

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = ["mode", "check"].map(name =>
  fs.readFileSync(path.join(__dirname, "../../frontend/assets/" + name + ".js"), "utf8")
).join("\n");

function page(preview = false) {
  const nodes = {};
  const status = {};
  status.promise = new Promise((resolve, reject) => Object.assign(status, {resolve, reject}));
  const context = vm.createContext({
    preview, run: null, seen: 0, document: {}, ResizeObserver: class { observe() {} },
    $: id => nodes[id] ??= {dataset: {}},
    getJSON: () => status.promise,
    setInterval() {}, addEventListener() {}, go() {}, status() {}
  });
  vm.runInContext(source, context);
  for (const fn of ["resetRun", "appear", "lit", "tell"]) context[fn] = () => {};
  return {
    nodes, status,
    async feed(entries, running = true, run = context.run) {
      context.getJSON = async () => ({entries, running, run});
      await context.poll();
    },
    async start(model) {
      context.post = async () => ({ok: true, run: context.run + 1, model});
      await context.startRun();
    }
  };
}

test("server defaults give way to the actual mode of each run", async () => {
  const {nodes, status, start} = page();
  status.resolve({model: "scripted"});
  await status.promise;
  assert.equal(nodes.modeTitle.textContent, "Scripted mode");
  await start("live");
  assert.equal(nodes.modeBar.dataset.mode, "waiting");
  await start("scripted");
  assert.equal(nodes.modeBar.dataset.mode, "scripted");
});

test("late status cannot hide a scripted run", async () => {
  const {nodes, status, start} = page();
  await start("scripted");
  status.resolve({model: "live"});
  await status.promise;
  assert.equal(nodes.modeBar.dataset.mode, "scripted");
});

test("a missing status is distinct from scripted and live", async () => {
  const {nodes, status, start} = page();
  status.reject(new Error("offline"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(nodes.modeBar.dataset.mode, "unknown");
  await start("scripted");
  assert.equal(nodes.modeBar.dataset.mode, "scripted");
});

test("the local preview keeps its simulation label", async () => {
  const {nodes, start} = page(true);
  await start("scripted");
  assert.equal(nodes.modeBar.dataset.mode, "preview");
  assert.equal(nodes.modeTitle.textContent, "Local preview");
});

const liveGuess = {kind: "guess", live_reply: true};

test("green requires a scored live proposal from this run", async () => {
  const {nodes, status, start, feed} = page();
  status.resolve({model: "live"});
  await status.promise;
  assert.equal(nodes.modeBar.dataset.mode, "configured");
  await start("live");
  await feed([{kind: "seats"}, {kind: "rejected"}, {kind: "guess"}]);
  assert.equal(nodes.modeBar.dataset.mode, "waiting");
  await feed([liveGuess]);
  assert.equal(nodes.modeTitle.textContent, "Live AI confirmed");
  await feed([], false);
  assert.equal(nodes.modeBar.dataset.mode, "live");
  await start("live");
  await feed([liveGuess], true, 1);
  assert.equal(nodes.modeBar.dataset.mode, "waiting");
  await feed([], false);
  assert.equal(nodes.modeBar.dataset.mode, "unconfirmed");
});

test("errors and scripted proposals remove live confirmation", async () => {
  const {nodes, start, feed} = page();
  await start("live");
  await feed([liveGuess]);
  await feed([{kind: "error"}], false);
  assert.equal(nodes.modeBar.dataset.mode, "stopped");
  await start("live");
  await feed([liveGuess, {kind: "guess", live_reply: false}]);
  assert.equal(nodes.modeBar.dataset.mode, "scripted");
});

test("a scripted or preview run cannot turn green", async () => {
  for (const preview of [true, false]) {
    const {nodes, start, feed} = page(preview);
    await start("scripted");
    await feed([liveGuess]);
    assert.equal(nodes.modeBar.dataset.mode, preview ? "preview" : "scripted");
  }
});

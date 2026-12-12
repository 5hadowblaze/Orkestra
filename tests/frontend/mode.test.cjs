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
    preview, run: null, document: {}, ResizeObserver: class { observe() {} },
    $: id => nodes[id] ??= {dataset: {}},
    getJSON: () => status.promise,
    setInterval() {}, addEventListener() {}, go() {}, status() {}
  });
  vm.runInContext(source, context);
  for (const fn of ["resetRun", "appear", "lit", "tell"]) context[fn] = () => {};
  return {
    nodes, status,
    async start(model) {
      context.post = async () => ({ok: true, run: 1, model});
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
  assert.equal(nodes.modeBar.dataset.mode, undefined);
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

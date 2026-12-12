const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = ["mode", "check"].map(name =>
  fs.readFileSync(path.join(__dirname, "../../frontend/assets/" + name + ".js"), "utf8")
).join("\n");

function page(preview = false) {
  const nodes = {}, timers = {};
  const status = {};
  status.promise = new Promise((resolve, reject) => Object.assign(status, {resolve, reject}));
  const context = vm.createContext({
    preview, run: null, seen: 0, S: {}, learned: null, esc: String, cap: String,
    document: {createElement: () => ({}), querySelectorAll: () => []}, ResizeObserver: class { observe() {} },
    $: id => nodes[id] ??= {dataset: {}, appendChild() {}},
    getJSON: () => status.promise,
    setInterval(fn, ms) { timers[ms] = fn; }, addEventListener() {}, go() {}, status() {}
  });
  vm.runInContext(source, context);
  for (const fn of ["resetRun", "appear", "lit", "tell"]) context[fn] = () => {};
  return {
    nodes, status, context, tick: timers[900],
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

test("a check without a decision can retry explicitly with scripted replies", async () => {
  const {nodes, start, feed, tick, context} = page();
  await start("live");
  await feed([], true);
  tick();
  assert.equal(nodes.runBtn.disabled, true);
  await feed([{agent:"conductor", kind:"decision", text:"No usable guess.", t:1}], false);
  tick();
  tick();
  assert.equal(nodes.runBtn.disabled, false);
  assert.match(nodes.storyAsk.innerHTML, /No usable guess/);
  assert.equal(nodes.modeBar.dataset.mode, "unconfirmed");
  let request;
  context.post = async (_, body) => {
    request = body;
    return {ok:true, run:2, model:"scripted"};
  };
  await nodes.scriptedCheck.onclick();
  assert.equal(request.scripted, true);
  assert.equal(nodes.modeBar.dataset.mode, "scripted");
  assert.equal(nodes.runBtn.disabled, true);
  await feed([{agent:"conductor", kind:"error", text:"Graph unavailable.", t:1}], false);
  tick();
  tick();
  assert.match(nodes.storyAsk.innerHTML, /Graph unavailable/);
  request = null;
  await nodes.retryCheck.onclick();
  assert.equal(request.scripted, true);
});

test("a failed start or an empty final feed leaves a retry available", async () => {
  const {nodes, start, feed, tick, context} = page();
  context.post = async () => { throw Error("offline"); };
  await context.startRun();
  assert.equal(nodes.runBtn.disabled, false);
  assert.match(nodes.runNote.innerHTML, /connection/);
  await start("scripted");
  await feed([], false);
  tick();
  assert.match(nodes.storyAsk.innerHTML, /Retry check/);
  assert.doesNotMatch(nodes.storyAsk.innerHTML, /scriptedCheck/);
});

test("only an explicit demo selection follows retries of the same walkthrough", async () => {
  const {context, nodes, feed, tick} = page();
  const adapter = "harbourline_claims", requests = [];
  context.learned = {walkthrough_id:"stock", origin:"upload", job:"Count stock"};
  nodes.useClaimsDemo = {checked:true};
  context.post = async (path, body) => {
    assert.equal(path, "/api/run");
    requests.push(JSON.parse(JSON.stringify(body)));
    return {ok:true, run:requests.length, model:body.scripted ? "scripted" : "live"};
  };
  await context.startRun({adapter});
  await feed([], false);
  tick();
  nodes.useClaimsDemo.checked = false;
  await nodes.retryCheck.onclick();
  await nodes.scriptedCheck.onclick();
  assert.equal(requests.length, 1);
  nodes.useClaimsDemo.checked = true;
  await nodes.retryCheck.onclick();
  await feed([], false);
  tick();
  await nodes.scriptedCheck.onclick();
  assert.deepEqual(requests.map(r=>[r.walkthrough_id,r.adapter,r.scripted]),
    [["stock",adapter,false], ["stock",adapter,false], ["stock",adapter,true]]);

  await feed([], false);
  tick();
  context.learned = {walkthrough_id:"report", origin:"recording", job:"Export a report"};
  await nodes.retryCheck.onclick();
  assert.equal(requests.length, 3);
  await context.startRun();
  assert.equal("adapter" in requests[3], false);
  context.learned = {walkthrough_id:"sample", origin:"sample"};
  await context.startRun({type:"click", adapter, scripted:true});
  assert.equal("adapter" in requests[4], false);
  assert.equal(requests[4].scripted, false);
});

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../frontend/assets/teach.js"), "utf8");

function teach(post) {
  const elements = {};
  const $ = id => elements[id] ??= {style:{}};
  const rows = [{textContent:"  "}, {textContent:""}];
  const context = vm.createContext({
    $, post, window:{}, preview:false, configuredMode:"scripted",
    document:{querySelectorAll:() => rows},
    cap:String, esc:String, renderMode:()=>{}, startRun:()=>{},
    go:page => { elements.page = page; }
  });
  vm.runInContext(source, context);
  return {context, $, rows, elements};
}

for (const failure of ["constructor", "start", "error event", "stop", "normal finish"]) {
  test(`microphone cleanup on ${failure}`, async () => {
    const {context} = teach();
    const stopped = [];
    const tracks = [0, 1].map(id => ({stop: () => stopped.push(id)}));
    context.navigator = {mediaDevices:{getUserMedia:async () => ({getTracks:() => tracks})}};
    context.setTimeout = () => {};
    let recorder;
    context.MediaRecorder = class {
      constructor() {
        if (failure === "constructor") throw Error("unsupported");
        recorder = this;
      }
      start() { if (failure === "start") throw Error("cannot start"); }
      stop() {
        if (failure === "stop") throw Error("cannot stop");
        this.onstop();
      }
    };
    vm.runInContext("stream = {}", context);
    await context.record();
    if (failure === "error event") recorder.onerror();
    // A failed recorder must release the mic immediately, before the user clicks Done.
    assert.deepEqual(stopped, ["stop", "normal finish"].includes(failure) ? [] : [0, 1]);
    assert.equal(await context.spoken(), "");
    assert.deepEqual(stopped, [0, 1]);
  });
}

test("late microphone permission cannot attach to a new screen recording", async () => {
  const {context} = teach();
  let stopped = false, started = false;
  const track = {stop() { stopped = true; }};
  context.navigator = {mediaDevices:{getUserMedia:async () => ({getTracks:() => [track]})}};
  context.MediaRecorder = class { start() { started = true; } };
  vm.runInContext("stream = {}", context);
  const pending = context.record();
  vm.runInContext("stream = {}", context);
  await pending;
  assert.equal(stopped, true);
  assert.equal(started, false);
});

test("failed and empty walkthroughs leave the sample available for retry", async () => {
  const {context, $, elements} = teach(async (path, body) => {
    if (!body) throw Error("connection lost");
    return {ok:true, learned:{steps:[" "]}};
  });
  await context.window.sample();
  assert.match($("teachNote").innerHTML, /try again/);
  assert.equal($("teachActions").style.display, "flex");
  await context.loadWalkthrough({frames:["sample"]});
  assert.match($("teachNote").innerHTML, /No steps/);
  assert.equal($("teachActions").style.display, "flex");
  assert.equal(elements.page, undefined);
});

test("a failed approval preserves edits and retry shows only confirmed steps", async () => {
  let attempts = 0;
  const {context, $, rows} = teach(async (path, body) => {
    if (path === "/api/saved-recording") return {ok:true, learned:{steps:["Original","Other"]}};
    assert.equal(path, "/api/confirm-steps");
    if (++attempts === 1) throw Error("connection lost");
    return {ok:true, steps:body.steps};
  });
  await context.window.sample();
  await $("okBtn").onclick();
  assert.equal(attempts, 0);
  assert.match($("runNote").innerHTML, /at least one step/);
  rows[0].textContent = " Check approval. ";
  await $("okBtn").onclick();
  assert.match($("runNote").innerHTML, /try again/);
  assert.equal($("okBtn").disabled, false);
  assert.equal(rows[0].contentEditable, "true");
  await $("okBtn").onclick();
  assert.equal($("runNote").innerHTML, "");
  assert.equal($("stepList").innerHTML, "<li>Check approval.</li>");
  assert.deepEqual([...context.learned.steps], ["Check approval."]);
  assert.match($("learnedActions").innerHTML, /Steps approved/);
});

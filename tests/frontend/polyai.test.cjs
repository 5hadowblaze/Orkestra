const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../../frontend/assets/work.js"), "utf8");

test("call requires confirmation, cannot repeat and never submits an answer", async () => {
  const requests = [];
  const box = {isConnected: true, appendChild(button) {this.button = button}};
  let confirmed = false;
  const ctx = vm.createContext({
    setInterval() {}, $: () => box, document: {createElement: () => ({})}, run: 1, answerState: null,
    getJSON: async () => ({run: 1, waiting: true, call_token: "current"}),
    post: async (path, body) => {requests.push([path, body]); return {message: "Queued"}},
    window: {confirm: () => confirmed}
  });
  vm.runInContext(source, ctx);
  await ctx.offerCall(1);
  await box.button.onclick();
  assert.equal(requests.length, 0);
  confirmed = true;
  await Promise.all([box.button.onclick(), box.button.onclick()]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0][0], "/api/question/call");
  assert.equal(requests[0][1].consent, true);
  assert.equal(box.textContent, "Queued");
  assert.equal(ctx.answerState, null);
});

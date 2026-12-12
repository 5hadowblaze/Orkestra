const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("navigation leaves edits alone and reduced motion cancels pending entrances", () => {
  let change;
  const media = {matches:false, addEventListener(type, fn){change=fn}};
  const context = vm.createContext({matchMedia:()=>media, window:{}});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../../frontend/assets/transitions.js"), "utf8"), context);
  const {deskMotion} = context;
  const started = [], cancelled = [];
  function element() {
    return {classList:{contains:()=>false}, animate(frames, options) {
      started.push(options.delay);
      return {cancel:()=>cancelled.push(options.delay)};
    }};
  }
  const steps = {children:[element(),element()]};
  const section = {children:[element()], querySelector:()=>steps};
  deskMotion.page(section);
  assert.equal(started.length,3);
  assert.ok(started[1] < started[2]);
  deskMotion.page(section);
  assert.equal(started.length,4); // Only the panel returns.
  media.matches=true;
  change();
  assert.deepEqual(cancelled,started);
  deskMotion.page(section);
  assert.equal(started.length,4);
});

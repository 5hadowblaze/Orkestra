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

function lookup(post, preview=false) {
  const {context,$}=teach(post);
  context.preview=preview;
  context.URL=URL;
  const node=()=>({children:[],append(...items){this.children.push(...items)}});
  context.document.createElement=node;
  const region=$("jurisdiction"), button=$("findRegulations"), results=Object.assign($("regulationResults"),node());
  button.disabled=true;
  context.setupRegulations();
  return {region,button,results};
}

test("lookup is explicit, UK only and sends no walkthrough or handbook", async()=>{
  const requests=[];
  const {region,button,results}=lookup(async (url,body)=>{
    requests.push([url,JSON.stringify(body)]);
    return {status:"found",sources:[
      {title:"<img>",quote:"<script>",url:"https://source.invalid/rule",date:""},
      {title:"Unsafe",quote:"Skip",url:"javascript:alert(1)",date:""},
      {title:"Unsafe",quote:"Skip",url:"https://user@source.invalid",date:""}
    ]};
  });
  for(const value of ["","US"]){
    region.value=value;region.onchange();await button.onclick();
  }
  region.value="GB";region.onchange();
  assert.equal(requests.length,0);
  await Promise.all([button.onclick(),button.onclick()]);
  assert.deepEqual(requests,[["/api/regulations",'{"jurisdiction":"GB"}']]);
  assert.equal(results.children.length,1);
  const [link,metadata,,quote]=results.children[0].children;
  assert.equal(link.textContent,"<img>");
  assert.equal(link.rel,"noopener noreferrer");
  assert.equal(link.href,"https://source.invalid/rule");
  assert.match(metadata,/Date unknown/);
  assert.equal(quote,"“<script>”");
});

test("preview never sends requests and missing providers or offline results allow retry", async()=>{
  let calls=0;
  const demo=lookup(()=>calls++,true);
  assert.equal(demo.button.disabled,true);
  assert.equal(demo.button.onclick,undefined);
  assert.match(demo.results.textContent,/offline in preview/);
  assert.equal(calls,0);
  for(const [status,expected] of [["none",/may still apply/],["unavailable",/unavailable/],
    ["needs_jurisdiction",/Choose/],["unsupported",/Only/],["preview",/preview/],
    ["found",/may still apply/],["offline",/unavailable/],[undefined,/unavailable/]]){
    const {region,button,results}=lookup(async()=>{
      if(status==="offline")throw Error("offline");
      return {status,sources:[]};
    });
    region.value="GB";region.onchange();await button.onclick();
    assert.match(results.textContent,expected);
    assert.equal(button.disabled,false);
    assert.equal(region.disabled,false);
  }
});

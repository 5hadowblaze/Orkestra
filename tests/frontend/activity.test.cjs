const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function model(){
  const src=fs.readFileSync(path.join(__dirname,"../../frontend/assets/activity.js"),"utf8");
  return vm.runInNewContext(src+"\nactivityView");
}

test("stable IDs update in place, retries and fallback attempts stay distinct",()=>{
  const {project}=model();
  const op={id:1,agent:"reader",action:"handbook",provider:"Firecrawl",status:"running",attempt:1};
  const entries=[op,{...op,status:"failed",duration_ms:0},
    {...op,id:2,attempt:2,status:"fallback"},
    {...op,id:3,provider:"Direct",fallback:true,status:"succeeded",duration_ms:13}];
  const result=project({entries});
  assert.deepEqual(Array.from(result,row=>row.state),["failed","fallback","succeeded"]);
  assert.match(result[0].details,/0 ms/);
  assert.match(result[1].details,/Attempt 2/);
  assert.match(result[2].details,/Fallback · 13 ms/);
  assert.match(result[2].context,/Direct/);
  assert.equal(project({entries:[]}).length,0);
});

test("unknown fields and unreported durations cannot become visible evidence",()=>{
  const {project}=model();
  const unsafe="untrusted";
  const rows=project({entries:[{id:4,agent:unsafe,action:unsafe,provider:unsafe,status:unsafe,
    attempt:unsafe,duration_ms:unsafe,detail:unsafe},null,{id:5,agent:"detective 2",action:"propose",
    provider:"Gemini",status:"running",duration_ms:21}]});
  assert.doesNotMatch(JSON.stringify(rows),/untrusted|ms/);
  assert.equal(rows[0].state,"unknown");
  assert.match(rows[1].context,/Detective 2/);
});

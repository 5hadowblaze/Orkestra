const $=id=>document.getElementById(id), esc=s=>String(s??"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])), cap=s=>s?s[0].toUpperCase()+s.slice(1):s;
const NODES={
  expert:[12,11,"You","The person who knows the job","outside"],
  watcher:[36,11,"Watcher",preview?"Loads the sample walkthrough":"Uses the confirmed walkthrough"],
  conductor:[60,11,"Conductor","Decides who works next","lead"],
  explorer:[85,11,"Explorer","Finds past records"],
  records:[85,37,preview?"Simulated records":"Harbourline data","Payment history","outside"],
  questioner:[12,40,"Questioner","Asks you to decide"],
  reader:[12,63,"Reader","Reads the written rules"],
  detectives:[50,45,preview?"Detective":"Detectives",preview?"One simulated proposal":"Guess what went wrong before","",preview?1:5],
  scoring:[85,63,"Scoring code",preview?"Shows simulated scores":"Checks guesses against history"],
  worker:[12,86,"Worker","Works the demo queue"],
  fixer:[40,86,"Fixer","Turns the best guess into a rule"],
  attackers:[66,86,"Attackers","Try to beat the rule","",5],
};
const WIRES=[["conductor","reader"],["expert","watcher"],["watcher","conductor"],["conductor","explorer"],["explorer","records"],["conductor","detectives"],["detectives","scoring"],["scoring","records"],["conductor","fixer"],["fixer","attackers"],["attackers","scoring"],["conductor","questioner"],["questioner","expert"],["questioner","worker"]];
let S,seen=0,run=null,watching=false,answerState=null,learned=null,reached=new Set();

/* ---------- navigation ---------- */
function go(p){
  const page=$("p-"+p), changing=!page.classList.contains("on");
  reached.add(p);$("welcome").style.display="none";$("app").classList.add("on");
  document.querySelectorAll(".page").forEach(x=>x.classList.toggle("on",x.id==="p-"+p));
  document.querySelectorAll(".side a.nav").forEach(a=>{a.classList.toggle("on",a.dataset.page===p);a.classList.toggle("reached",reached.has(a.dataset.page));if(a.dataset.page===p&&!window.jobName)$("crumb").textContent=a.querySelector("span").firstChild.textContent});
  globalThis.activityView?.navigate(p);
  if(changing) globalThis.deskMotion?.page(page);
  if(p==="check")requestAnimationFrame(wires)}
document.querySelectorAll(".side a.nav").forEach(a=>a.onclick=()=>{if(reached.has(a.dataset.page))go(a.dataset.page)});
/* small loops inside the six cards: a timer, typed speech and numbers that count up, every 7 seconds */
(function(){if(matchMedia("(prefers-reduced-motion:reduce)").matches){document.querySelectorAll("[data-type]").forEach(e=>e.textContent=e.dataset.type);return}
  const t0=performance.now(),fmt=n=>Math.round(n).toLocaleString("en-US");
  setInterval(()=>{if($("welcome").style.display==="none"||globalThis.deskMotion?.reduced.matches)return;const t=((performance.now()-t0)/1000)%7;
    document.querySelectorAll("[data-timer]").forEach(e=>{const s=Math.floor(t*6);e.textContent="00:"+String(s).padStart(2,"0")});
    document.querySelectorAll("[data-type]").forEach(e=>{const full=e.dataset.type;e.textContent=full.slice(0,Math.floor(Math.max(0,t-.4)/3.6*full.length))});
    document.querySelectorAll("[data-count]").forEach(e=>{const k=Math.min(1,Math.max(0,(t-.6)/2.2)),v=(1-Math.pow(1-k,3))*+e.dataset.count;e.textContent=(e.dataset.pre||"")+fmt(v)+(e.dataset.post||"")})},80)})();
/* the landing page's moving picture: one made-up job going through the agents, on a loop */
(function(){const box=$("heroStage"),wires=$("heroWires"),seats={};
  const S1={Watcher:[26,11,"#7A5AF8","#F1EDFF"],Explorer:[50,11,"#0E9384","#E3F6F3"],Reader:[74,11,"#0B7FAB","#E2F3FA"],Questioner:[26,89,"#B4399A","#FBEAF6"],Worker:[50,89,"#0B8A4D","#E6F6EC"],Fixer:[74,89,"#C77A0A","#FDF1E0"]};
  const put=(id,x,y,html,cls,c,cb)=>{wires.insertAdjacentHTML("beforeend",`<line x1="50" y1="50" x2="${x}" y2="${y}" id="hw-${id}" style="--c:${c}" vector-effect="non-scaling-stroke"/>`);
    box.insertAdjacentHTML("beforeend",`<div class="${cls}" id="hn-${id}" style="left:${x}%;top:${y}%;--c:${c};--cb:${cb}">${html}</div>`);seats[id]=cls};
  for(const [n,[x,y,c,cb]] of Object.entries(S1))put(n,x,y,`<b>${n}</b>`,"onode",c,cb);
  for(let i=0;i<5;i++){const a=(-40+20*i)*Math.PI/180,dx=36*Math.cos(a),y=50+34*Math.sin(a);put("D"+i,50-dx,y,i+1,"oseat","#2456E6","#EEF3FF");put("A"+i,50+dx,y,i+1,"oseat","#D03A2F","#FCEEEC")}
  const D=[0,1,2,3,4].map(i=>"D"+i),A=[0,1,2,3,4].map(i=>"A"+i),still=matchMedia("(prefers-reduced-motion:reduce)").matches;
  const STEPS=[[["Watcher"],"<b>Watcher</b> learns the task from a recording"],[["Explorer","Reader"],"<b>Explorer and Reader</b> read the records and the rules"],
    [D,"<b>Five detectives</b> guess at the same time"],[[...A,"Fixer"],"<b>Attackers and Fixer</b> test difficult cases"],
    [["Questioner"],"<b>Questioner</b> asks before anything changes"],[["Worker"],"<b>Worker</b> processes demo claims"]];
  function draw(k){const on=new Set(k<STEPS.length?STEPS[k][0]:[]),done=new Set(STEPS.slice(0,k).flatMap(x=>x[0]));
    for(const id in seats){$("hn-"+id).className=seats[id]+(on.has(id)?" on":done.has(id)?" done":"");$("hw-"+id).setAttribute("class",on.has(id)?"hot":done.has(id)?"did":"")}
    $("heroCap").innerHTML=k<STEPS.length?STEPS[k][1]:"<b>Example complete</b> Demo queue processed";
    $("heroChip").textContent=k>=STEPS.length?"Done":k===4?"Waiting for you":"Running"}
  let k=still?2:0;draw(k);if(still)return;
  setInterval(()=>{if($("welcome").style.display==="none"||globalThis.deskMotion?.reduced.matches)return;k=k>=STEPS.length+1?0:k+1;draw(Math.min(k,STEPS.length))},2100)})();
$("tryBtn").onclick=()=>{go("teach");scrollTo(0,0)};
function status(on,text){$("status").className="status"+(on?" on":"");$("statusText").textContent=text}

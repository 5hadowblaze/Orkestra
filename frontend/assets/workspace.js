// Two pages beside the four steps: the agent tracker and the company's claims system.
// Both only read. The tracker reads the orchestra's board, and the claims page reads the payment desk through
// Orkestra's own work routes, so nothing here can start a run, answer the question or move a payment.
(function(){
  // Which company's technology each seat runs on in the live demo. Marks are simplified: see assets/logos.
  const P={gemini:["Gemini","gemini"],turingdb:["TuringDB","turingdb"],firecrawl:["Firecrawl","firecrawl"],polyai:["PolyAI","polyai"],modal:["Modal","modal"]};
  const seat=(key,name,role,partners,uses)=>({key,name,role,partners,uses});
  const five=(word,role,partners,uses)=>[1,2,3,4,5].map(i=>seat(`${word} ${i}`,`${cap(word)} ${i}`,role,partners,uses));
  const AGENTS=[
    seat("watcher","Watcher","Uses the confirmed walkthrough",["gemini"],"Can analyse a video"),
    seat("conductor","Conductor","Decides who works next",["gemini"],"Plans each round"),
    seat("explorer","Explorer","Checks Harbourline payments",["turingdb"],"Queries the claims graph"),
    seat("reader","Reader","Reads the written rules",["firecrawl"],"Fetches the handbook"),
    ...five("detective","Guesses what went wrong before",["gemini"],"Proposes a rule"),
    seat("code","Scoring code","Scores proposals on fictional claims",["turingdb"],"Runs the rule on history"),
    seat("fixer","Fixer","Turns the best guess into a rule",["gemini"],"Repairs the rule"),
    ...five("attacker","Tries to beat the rule",["gemini","turingdb"],"Plants cases on a draft copy"),
    seat("questioner","Questioner","Asks you to decide",["polyai"],"Can ask by phone"),
    seat("worker","Worker","Works the demo claims queue",["gemini"],"Works the claims screens"),
  ];
  const logo=k=>`<span class="ws-logo" title="${P[k][0]}"><img src="/assets/logos/${P[k][1]}.svg" alt="" width="22" height="22"><b>${P[k][0]}</b></span>`;
  const on=id=>{const p=$(id);return p&&p.classList.contains("on")&&$("app").classList.contains("on")};
  const money=n=>"$"+Number(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
  // Rewrite a block only when its content changed, so the page does not flicker on every refresh.
  const html=new Map(),put=(id,v)=>{if(html.get(id)!==v){html.set(id,v);$(id).innerHTML=v}};
  const stat=(n,label,cls)=>`<div><strong class="${cls||""}">${n}</strong><span>${label}</span></div>`;

  async function agents(){
    let feed={entries:[],running:false},log=[];
    try{feed=await getJSON("/api/board?since=0")}catch{}
    try{const l=await getJSON("/api/work/log");if(Array.isArray(l))log=l}catch{}
    const by={};
    for(const e of feed.entries||[]){const k=String(e.agent||"").toLowerCase();(by[k]=by[k]||{n:0}).n++;by[k].text=eventSummary(e,feed.run===run?undefined:"Confirmed walkthrough");by[k].t=e.t}
    const worked=log.filter(e=>/orkestra/i.test(e.by||""));
    if(worked.length)by.worker={n:worked.length,text:`Recorded ${worked.length} action${worked.length===1?"":"s"} on the demo desk.`};
    const last=(feed.entries||[]).at(-1),active=feed.running&&last?String(last.agent).toLowerCase():"";
    let busy=0,done=0,total=0;
    put("agentRows",AGENTS.map(a=>{const s=by[a.key],state=a.key===active?"working":s?"done":"idle";
      if(state==="working")busy++;if(state==="done")done++;total+=s?s.n:0;
      return `<tr class="${state}"><td><b>${a.name}</b><small>${a.role}</small></td>
        <td><div class="ws-logos">${a.partners.map(logo).join("")}</div><small>${a.uses}</small></td>
        <td><span class="ws-state ${state}"><i></i>${state==="working"?"Latest event":state==="done"?"Reported":"No events"}</span></td>
        <td class="ws-last">${s&&s.text?esc(s.text):"<span>Nothing yet</span>"}</td><td class="num">${s?s.n:0}</td></tr>`}).join(""));
    put("agentStats",stat(AGENTS.length,"demo roles")+stat(Number(!!feed.running),"active checks",feed.running?"good":"")+stat(busy+done,"roles with activity")+stat(total,"recorded events")
      +`<div class="ws-host"><span>Hosting option</span>${logo("modal")}</div>`);
    const note=$("agentNote");note.hidden=!preview;
    if(preview)note.textContent="Local preview. Events are simulated. No partner services are called.";
  }

  let tab="queue";
  async function claims(){
    const note=$("claimNote");
    try{
      const [queue,log,sum]=await Promise.all([getJSON("/api/work/queue"),getJSON("/api/work/log"),getJSON("/api/work/summary")]);
      if(!Array.isArray(queue)||!Array.isArray(log))throw new Error("bad reply");
      note.hidden=true;
      const cls=s=>s==="paid"?"paid":s==="held"?"held":s==="sent back"?"sent":"queue";
      const waiting=queue.filter(c=>c.status==="in queue").length;
      put("claimStats",stat(queue.length,"fictional claims")+stat(waiting,"still in the queue")+stat(sum.paid??0,"paid","good")
        +stat(sum.sent_back??0,"sent back")+stat(sum.held??0,"held for a person",sum.held?"hold":"")
        +`<div class="ws-host"><span>Hold rule</span><b class="ws-rule ${sum.gate?"on":""}">${sum.gate?"On":"Off"}</b></div>`);
      put("claimRows",queue.map(c=>`<tr><td><a href="${deskURL}/claim/${encodeURIComponent(c.claim)}" target="_blank" rel="noopener">${esc(c.claim)}</a></td><td>${esc(c.payee)}</td><td class="num">${money(c.amount)}</td><td><span class="ws-tag ${cls(c.status)}">${esc(cap(c.status))}</span></td></tr>`).join(""));
      put("claimLogRows",log.length?log.slice().reverse().map(e=>`<tr><td>${esc(e.at)}</td><td>${esc(e.claim)}</td><td>${esc(e.payee)}</td><td class="num">${money(e.amount)}</td><td>${esc(e.by)}</td><td><span class="ws-tag ${cls(e.result)}">${esc(cap(e.result))}</span></td><td>${esc(e.reason||"")}</td></tr>`).join("")
        :'<tr><td colspan="7" class="ws-empty">Nothing recorded yet. Payments, returns and holds appear here as the claims system records them.</td></tr>');
    }catch{note.hidden=false;note.textContent="The claims system did not answer. It runs separately from Orkestra, so check that it is up and try again."}
  }
  document.querySelectorAll(".ws-tabs button").forEach(b=>b.onclick=()=>{tab=b.dataset.tab;
    document.querySelectorAll(".ws-tabs button").forEach(x=>x.classList.toggle("on",x===b));
    $("claimQueue").hidden=tab!=="queue";$("claimLog").hidden=tab!=="log"});
  $("claimsOpen").href=deskURL+"/";

  // Always reachable, unlike the four steps, which open in order.
  for(const p of ["agents","claims"])reached.add(p);
  document.querySelectorAll('.side a.nav[data-page="agents"],.side a.nav[data-page="claims"]').forEach(a=>a.classList.add("reached"));
  document.querySelectorAll("[data-open]").forEach(a=>a.onclick=e=>{e.preventDefault();go(a.dataset.open);scrollTo(0,0)});
  let was="";
  const tick=()=>{const now=on("p-agents")?"agents":on("p-claims")?"claims":"";
    if(now==="agents")agents();if(now==="claims")claims();was=now};
  new MutationObserver(()=>{const now=on("p-agents")?"agents":on("p-claims")?"claims":"";if(now&&now!==was)tick()})
    .observe(document.querySelector("main"),{subtree:true,attributes:true,attributeFilter:["class"]});
  setInterval(tick,1500);
  // /agents and /claims open the same app on that page, so each can sit in its own browser tab.
  const direct=location.pathname.replace(/^\/|\/$/g,"");
  if(direct==="agents"||direct==="claims")go(direct);
})();

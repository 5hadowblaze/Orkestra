// The activity ledger is independent of the paced agent story. Never copy
// server text, identifiers, request bodies or arbitrary metadata into the DOM.
const activityView = (() => {
  const states = {running:"Running",succeeded:"Succeeded",failed:"Failed",skipped:"Skipped",fallback:"Fallback"};
  const agents = {
    watcher:"Watcher", transcriber:"Transcription", reader:"Reader", regulations:"Regulations",
    explorer:"Explorer", conductor:"Conductor", detective:"Detective", attacker:"Attacker",
    fixer:"Fixer", worker:"Worker", questioner:"Questioner", code:"Scoring", reviewer:"Reviewer", browser:"Browser"
  };
  for(const role of ["detective","attacker"]){
    for(let i=1;i<=5;i++)agents[role+" "+i]=agents[role]+" "+i;
  }
  const actions = {
    model:"Model request", propose:"Propose rule", query:"Query records", review:"Review result",
    work:"Process queue", browser:"Browser task", decide:"Decide", submit:"Submit", check:"Check",
    recording:"Read recording", transcription:"Transcribe audio", transcribe:"Transcribe audio",
    watch:"Read walkthrough", vision:"Read screens", sample:"Load sample", handbook:"Read handbook",
    regulations:"Regulation lookup", lookup:"Look up rules", search:"Search sources",
    scrape:"Read source", verify:"Verify passage", history:"Read history", score:"Score proposal",
    backtest:"Test on history", draft:"Test draft", guess:"Propose rule", attack:"Test edge case",
    repair:"Repair rule", question:"Prepare question", call:"Request call", payment:"Process claim"
  };
  const providers = {
    direct:"Direct", bundled:"Bundled", custom:"Custom", playwright:"Playwright", desk:"Desk",
    firecrawl:"Firecrawl", gemini:"Gemini", fal:"fal", whisper:"Whisper", local:"Local",
    turingdb:"TuringDB", polyai:"PolyAI", browser:"Browser", scripted:"Scripted", preview:"Preview"
  };
  function label(labels, value) {
    const key=typeof value==="string" ? value.toLowerCase() : "";
    return Object.hasOwn(labels,key) ? labels[key] : "";
  }

  function project(snapshot) {
    const entries=new Map();
    for(const item of snapshot.entries){
      if(!item || !(Number.isSafeInteger(item.id) || typeof item.id==="string" && item.id))continue;
      const state=label(states,item.status) ? item.status.toLowerCase() : "unknown";
      const actor=label(agents,item.agent);
      const action=label(actions,item.action);
      const provider=label(providers,item.provider);
      const operation=action || actor || "Background step";
      const context=[action && actor,provider].filter(Boolean).join(" · ");
      const details=[];
      if(Number.isSafeInteger(item.attempt) && item.attempt>0)details.push("Attempt "+item.attempt);
      if(item.fallback===true && state!=="fallback")details.push("Fallback");
      if(state!=="running" && Number.isFinite(item.duration_ms) && item.duration_ms>=0)details.push(item.duration_ms+" ms");
      entries.set(item.id,{id:item.id,operation,context,state,details:details.join(" · ")});
    }
    return [...entries.values()];
  }

  function listView(list) {
    const nodes=new Map();
    return entries=>{
      const keep=new Set(entries.map(entry=>entry.id));
      for(const [id,node] of nodes){
        if(!keep.has(id)){node.remove();nodes.delete(id)}
      }
      entries.forEach(({id,operation,context,state,details},index)=>{
        let row=nodes.get(id);
        const fresh=!row;
        if(fresh){
          row=document.createElement("li");
          row.innerHTML='<strong></strong><span class="state"></span><small></small>';
          nodes.set(id,row);
        }
        const parts=[operation,states[state]||"Unknown",[context,details].filter(Boolean).join(" · ")];
        parts.forEach((value,i)=>{
          if(row.children[i].textContent!==value)row.children[i].textContent=value;
        });
        if(row.dataset.state!==state)row.dataset.state=state;
        if(list.children[index]!==row)list.insertBefore(row,list.children[index]||null);
        if(fresh && list.classList.contains("history"))globalThis.deskMotion?.enter(row,0,4,160);
      });
      list.hidden=!entries.length;
    };
  }

  function create() {
    const root=document.createElement("section");
    root.className="activity";
    root.setAttribute("aria-label","Background activity");
    root.innerHTML=`<header><h2>Background activity</h2><span role="status"></span></header>
      <ol class="branches" tabindex="0" aria-label="Current operations"></ol>
      <details><summary></summary><ol class="history" tabindex="0" aria-label="Reported attempts"></ol></details>`;
    const graph=listView(root.querySelector(".branches"));
    const history=listView(root.querySelector(".history"));
    const summary=root.querySelector("summary"), status=root.querySelector('[role="status"]');
    function render(entries, message){
      const running=entries.filter(e=>e.state==="running");
      const failures=entries.filter(e=>e.state==="failed").length;
      const latest=entries.filter(e=>e.state!=="running").reverse();
      const text=message || (entries.length ?
        [running.length ? running.length+" running" : "No steps running", failures && failures+" failed"].filter(Boolean).join(" · ")
        : "No operations reported");
      if(status.textContent!==text)status.textContent=text;
      // Keep every active attempt plus the latest results on the graph.
      graph([...running,...latest.slice(0,Math.max(1,4-running.length))]);
      history(entries);
      summary.parentElement.hidden=!entries.length;
      const title="All attempts ("+entries.length+")";
      if(summary.textContent!==title)summary.textContent=title;
    }
    return {root,render};
  }

  return {project,create};
})();

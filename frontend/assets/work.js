function decision(){const b=S.bt||{};
  const {label:source,sample}=walkthroughSource();
  const never=((learned&&learned.visible_but_never_opened)||[]).filter(x=>/investig|fraud|siu/i.test(x));
  const missed=S.bt?Number(b.flagged)-Number(b.stopped):null;
  const coverage=missed===null?"Backtest totals unavailable.":
    `The rule would have caught ${b.stopped} of ${b.flagged} flagged payments and missed ${missed}.`;
  const unresolved=S.unresolved??S.roundWon;
  let stress="No stress test completed.";
  if(unresolved){
    stress=`<strong class="bad">Unresolved failures</strong> · ${unresolved} ${unresolved===1?"attacker":"attackers"} found errors.`;
    if(S.roundWon&&S.failedExample)stress+="<br>"+esc(S.failedExample);
  }else if(S.duelVerified){
    stress="Stress test verified. No unresolved failures.";
  }else if(S.repaired){
    stress="The repair remains unverified. Earlier failures may still apply.";
  }else if(S.roundCases){
    stress=`The last round tested ${S.roundCases} ${S.roundCases===1?"case":"cases"}. Full stress test unverified.`;
  }
  const passage=q=>`“${esc(q.quote)}”${q.heading?" <i>"+esc(q.heading)+"</i>":""}`;
  const why=`<div class="why"><b>Why I am asking</b>
    <p><span>${source}</span>${sample?esc(learned?.rules_said?.[0]||"Harbourline payment example."):"The confirmed steps provide context. This check only covers fictional Harbourline payments."}${sample&&never.length?` The walkthrough skipped ${esc(never.join(" or "))}.`:""}</p>
    <p><span>${preview?"Simulated payment history":"Harbourline claims dataset"}</span>${S.amount?`Flagged payments totalled $${Math.round(S.amount).toLocaleString()}. `:""}${coverage}</p>
    <p><span>Stress tests</span>${stress}</p>
    ${S.written?`<p><span>Handbook evidence · ${esc(S.written.via)}</span>${S.written.same?.length?S.written.same.map(passage).join("<br>"):"No matching passage was verified."}
      ${S.written.limits?.length?"<br>Limits to consider<br>"+S.written.limits.map(passage).join("<br>"):""}</p>`
      :S.written===null?"<p><span>Handbook unavailable</span>The Reader could not verify the handbook.</p>":""}
    </div>`;
  const ask=why+`<h2 style="margin-top:14px">${esc(sample&&S.plain||"Hold demo payments with an open investigation?")}</h2>
   <p class="sublabel">Approval enables Harbourline’s fixed investigation hold. Declining leaves it off. You start the queue separately.</p>
   <div class="pair"><div><strong class="${b.stopped!==undefined&&b.stopped===b.flagged?"good":""}">${b.stopped??"?"} of ${b.flagged??"?"}</strong><span>flagged records it would have held</span></div>
   <div><strong class="${b.wrong==="0"?"good":"bad"}">${b.wrong??"?"}</strong><span>of ${b.normal??"?"} normal ones wrongly held</span></div></div>`;
  const state=answerState?`<div class="banner ${answerState==="yes"?"yes":"no"}">${answerState==="yes"?"Approved. The demo hold is on.":"Declined. The demo hold is off."}</div>`:"";
  $("storyAsk").innerHTML=`<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:16px">${ask}${state}
    <div class="actions" style="margin-top:8px">${answerState?'<button class="primary" onclick="toWork()">Put it to work</button>':`<button class="primary" onclick="answer('yes')">Approve the rule</button><button onclick="answer('no')">${sample?"Keep the job as taught":"Leave the hold off"}</button><button class="text" id="voiceBtn" onclick="askAloud()">Ask me out loud</button>`}</div><div id="phoneOption" role="status"></div></div>`;
  // Answering redraws the question. Only the receipt is new.
  if(answerState) globalThis.deskMotion?.enter($("storyAsk").querySelector(".banner"));
  else globalThis.deskMotion?.enter($("storyAsk"),0,12,280);
  if (!answerState && typeof preview !== "undefined" && !preview) offerCall(run);
}

async function offerCall(currentRun) {
  const box = $("phoneOption");
  const fallback = "PolyAI calling is unavailable. You can still decide on screen.";
  try {
    const q = await getJSON("/api/question");
    if (run !== currentRun || answerState || !box.isConnected) return;
    if (q.run === currentRun && q.waiting && q.audio_token) {
      offerPolyAudio(box, currentRun, q.audio_token);
      return;
    }
    if (q.run !== currentRun || !q.waiting || !q.call_token) {
      box.textContent = fallback;
      return;
    }
    const button = document.createElement("button");
    button.textContent = "Call the team phone with PolyAI";
    button.onclick = async () => {
      if (button.disabled || run !== currentRun || answerState || !box.isConnected) return;
      if (!window.confirm("Place one real call to the configured team phone? Confirm the recipient has agreed. This sends the question to PolyAI and may use credits. You will still decide on screen.")) return;
      button.disabled = true;
      button.textContent = "Requesting call…";
      try {
        const result = await post("/api/question/call", {run: currentRun, consent: true, call_token: q.call_token});
        box.textContent = result.message || fallback;
      } catch {
        box.textContent = "Call status unknown. Decide on screen. No automatic retry.";
      }
    };
    box.appendChild(button);
  } catch {
    box.textContent = fallback;
  }
}
function offerPolyAudio(box, currentRun, token) {
  const button = document.createElement("button");
  const active = () => box.isConnected && currentRun === run && !answerState && !S.answering;
  button.textContent = "Hear the check with PolyAI";
  button.onclick = async () => {
    if (button.disabled || !active()) return;
    if (!window.confirm("Send the fictional hold rule and backtest counts to PolyAI for one spoken explanation? This uses credits. No microphone or phone call.")) return;
    button.disabled = true;
    box.textContent = "PolyAI is preparing the explanation…";
    try {
      const response = await fetch("/api/question/audio", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({run: currentRun, audio_token: token, consent: true}),
        signal: AbortSignal.timeout(45000)
      });
      if (!response.ok || response.headers.get("content-type") !== "audio/wav") throw Error();
      const clip = await response.blob();
      if (!active()) return;
      const player = document.createElement("audio");
      player.controls = true;
      player.setAttribute("aria-label", "PolyAI explanation of the investigation hold");
      const url = URL.createObjectURL(clip);
      player.onloadeddata = () => URL.revokeObjectURL(url);
      player.onerror = () => {
        URL.revokeObjectURL(url);
        box.textContent = "Could not play the explanation. Decide on screen.";
      };
      box.textContent = "PolyAI · Decide on screen";
      box.appendChild(player);
      player.src = url;
      // If autoplay is blocked, the native play button is still available.
      await player.play().catch(() => {});
    } catch {
      if (active()) box.textContent = "PolyAI audio unavailable. You can still decide on screen.";
    }
  };
  box.appendChild(button);
}

function askAloud(){const b=$("voiceBtn"),SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!window.speechSynthesis||!SR){b.textContent="This browser cannot talk";return}
  const h=document.querySelector("#storyAsk h2"),bt=S.bt||{};
  const u=new SpeechSynthesisUtterance(`${h?h.textContent:"Should I change how I do this job?"} On ${preview?"simulated":"fictional Harbourline"} records it would have held ${bt.stopped} of the ${bt.flagged} flagged ones, and ${bt.wrong} good ones. Say yes to approve, or no to leave the demo hold off.`);
  u.lang="en-GB";b.textContent="Speaking";b.disabled=true;
  u.onend=()=>{const r=new SR();r.lang="en-GB";r.interimResults=false;b.textContent="Listening for yes or no";
    r.onresult=e=>{
      const t=e.results[0][0].transcript.trim().toLowerCase().replace(/[.!?]$/, "");
      if (["yes", "approve"].includes(t)) answer("yes");
      else if (["no", "keep"].includes(t)) answer("no");
      else {b.disabled=false;b.textContent="Please choose on screen or say yes or no."}
    };
    r.onerror=()=>{b.disabled=false;b.textContent="Did not hear you. Ask again"};r.onend=()=>{if(b.textContent==="Listening for yes or no"){b.disabled=false;b.textContent="Did not hear you. Ask again"}};
    try{r.start()}catch(x){b.disabled=false}};
  speechSynthesis.cancel();speechSynthesis.speak(u)}

async function answer(d){
  if(answerState || S.answering) return;
  const current = run;
  S.answering = true;
  $("phoneOption")?.querySelector?.("audio")?.pause();
  const buttons = $("storyAsk").querySelectorAll("button");
  buttons.forEach(button => button.disabled = true);
  try {
    const r = await post("/api/answer", {run:current, decision:d, by:"expert, in the app"});
    if(current !== run) return;
    if(!r.ok || r.rule_on !== (d === "yes")) throw new Error(r.error || "Check the rule at the payment desk.");
  } catch(err) {
    if(current !== run) return;
    // A lost reply may follow a successful write. Only resume the recorded decision.
    const board = await getJSON("/api/board").catch(() => null);
    if(current !== run) return;
    if(board?.run !== current || board.answer?.decision !== d) {
      S.answering = false;
      buttons.forEach(button => button.disabled = false);
      tell("<strong>Could not confirm your decision.</strong>",esc(err.message));
      return;
    }
  }
  S.answered=true;watching=false;status(false,"Agents finished");answerState=d;
  tell(`<strong>You</strong> ${d==="yes"?"enabled the demo investigation hold.":"left the demo investigation hold off."}`);decision();
  if(d==="yes"){lit("questioner","You said yes",true);wire("questioner","worker");$("st-worker").textContent="Ready, with the rule"}else{lit("questioner","You said no");appear("worker");$("st-worker").textContent="Ready, hold off"}}
function toWork(){if($("workBtn"))return go("work");$("workBody").innerHTML=`<div class="banner ${answerState==="yes"?"yes":"no"}" style="margin-top:0">${answerState==="yes"?"Open investigations pause demo payments for review.":"The investigation hold is off. Approved claims may be paid during an investigation."}</div>
  <p class="sublabel">${preview?"Preview uses a fixed approval check. It attempts payment for approved claims and returns the rest.":"The demo worker uses the confirmed steps as context to pay or return claims. It cannot run other workflows."}</p>
  <div class="actions" style="margin-top:14px"><button class="primary" id="screenBtn" onclick="watchScreen()">Watch Orkestra do the next claim on screen</button><button id="workBtn" onclick="work()">Let Orkestra work the rest of the queue</button><button onclick="copyAgent()">Compare with a click-copier</button><a class="btn" href="${deskURL}/log" target="_blank" rel="noopener">Open the payment system's list</a></div>
  <div id="screenBox"></div><div id="workNote" role="alert"></div><div id="workTotals"></div><div id="copyResult"></div><div id="heldBox"></div><div id="workResult"></div>
  <details id="auditBox" ontoggle="if(this.open)audit()"><summary>Audit trail: every decision, who made it and on what evidence</summary><div style="margin:10px 0"><a class="btn" href="/api/audit?fmt=csv" style="padding:6px 14px;font-size:14px">Download as a spreadsheet file</a></div><div class="auditScroll" role="region" aria-label="Audit entries" tabindex="0"><table class="fit"><thead><tr><th>When</th><th>Stage</th><th>Who</th><th>What</th></tr></thead><tbody id="auditRows"></tbody></table></div></details>`;go("work")}
async function audit(){
  const rows=$("auditRows");
  try {
    const r=await getJSON("/api/audit");
    const html=r.map(x=>`<tr><td>${esc(x.when)}</td><td>${esc(x.stage)}</td><td>${esc(x.who)}</td><td style="white-space:normal">${esc(x.what)}</td></tr>`).join("");
    if(rows.rendered===html)return;
    const start=rows.rendered ? rows.childElementCount : 0;
    rows.innerHTML=rows.rendered=html;
    for(let i=start;i<Math.min(start+5,rows.childElementCount);i++){
      globalThis.deskMotion?.enter(rows.children[i],(i-start)*24,5,190);
    }
  } catch {
    rows.rendered=null;
    rows.innerHTML='<tr><td colspan="4">Audit unavailable. Reopen to retry.</td></tr>';
  }
}
async function watchScreen(){
  const b=$("screenBtn"), queue=$("workBtn"), current=run;
  if(b.disabled || queue.disabled) return;
  const active=()=>run===current && b.isConnected;
  b.disabled=queue.disabled=true;
  $("workNote").textContent="";
  try {
    await playScreen(b, active);
  } catch {
    if(active()) {
      lit("worker","Check the payment log");
      status(false,"Browser status unknown");
      b.textContent=b.pendingScreen ? "Reconnect to browser" : "Watch the next claim";
      $("screenBox").textContent=b.pendingScreen
        ? "Connection lost. Reconnect to check this claim without starting another one."
        : "Could not confirm the browser result. Check the payment log before retrying.";
    }
  } finally {
    b.disabled=queue.disabled=false;
  }
}
async function playScreen(b, active){
  // A lost poll does not stop the server thread. Resume its frames on retry.
  const r=b.pendingScreen ?? await post("/api/work/screen",{run});
  if(!active()) return;
  if(!r.ok){
    $("screenBox").innerHTML=`<div class="note warn">${esc(r.error)}</div>`;
    status(false,"Browser did not start");
    return;
  }
  b.pendingScreen=r;
  appear("worker");lit("worker","Working in the browser");status(true,"Browser agent working");
  $("screenBox").innerHTML=`<div class="bwin"><div class="bbar"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i><span>Harbourline payment system, operated by Orkestra</span><span class="chip" id="scChip">Working on ${r.claim}</span></div>
    <div class="bbody"><div class="bshot"><img id="scImg" alt="The payment system as the agent sees it"></div><div class="bside"><div class="sidelabel" style="padding:0 0 8px">What the agent is doing</div><ol class="story" id="scLog" style="max-height:340px"></ol></div></div></div><div id="scResult"></div>`;
  let n=0,i=0;
  while(active()){
    const f=await getJSON(`/api/work/screen/${r.run}?since=${n}`);
    if(!active()) return;
    if(!f.ok || f.claim!==r.claim){
      delete b.pendingScreen;
      throw new Error("Browser status unknown");
    }
    for(const x of f.frames){n++;if(x.img)$("scImg").src=x.img;
      if(x.kind==="act"||x.kind==="look"){const li=document.createElement("li");li.className="new";$("scLog").querySelectorAll("li.new").forEach(l=>l.classList.remove("new"));li.innerHTML=`<span class="n">${++i}</span><div><p>${esc(x.caption)}</p><div class="sub"></div></div>`;$("scLog").appendChild(li);$("scLog").scrollTop=1e6;globalThis.deskMotion?.enter(li,0,-5,200)}
      if(x.kind==="why"){const l=$("scLog").lastElementChild;if(l)l.querySelector(".sub").textContent=x.caption}
      await new Promise(z=>setTimeout(z,x.img?650:150));
      if(!active()) return;
    }
    if(f.done&&!f.frames.length){const res=f.result,st=res&&res.status;
      delete b.pendingScreen;
      $("scChip").textContent=f.error?"Stopped":st==="paid"?"Paid":st==="held"?"Held for you":st==="sent back"?"Sent back":"Left in the queue";$("scChip").className="chip"+(st==="held"?" hold":"");
      $("scResult").innerHTML=f.error?`<div class="note warn">The browser agent stopped: ${esc(f.error)}</div>`:
        `<div class="banner ${st==="paid"?"yes":"no"}">${r.claim}: ${st==="paid"?"paid through the demo desk.":st==="held"?"the agent pressed Issue payment, and the rule you approved held it. "+esc(res.reason)+".":st==="sent back"?"sent back to the claims team. "+esc(res.reason)+".":"the agent stopped without finishing, so the claim is still in the queue."} ${res?res.actions.length+" actions in "+res.seconds+" seconds.":""}</div>`;
      if(f.sight&&!f.sight.error)$("scResult").insertAdjacentHTML("beforeend",`<p style="color:var(--soft);font-size:14.5px;margin:6px 2px 0">A second agent looked at the final screen and read: “${esc(f.sight.read)}”. ${f.sight.agrees?"That matches what the payment system recorded.":"That does not match the payment system's record ("+esc(st||"in queue")+"), so a person should check this claim."}</p>`);
      const handled = !f.error && ["paid","held","sent back"].includes(st);
      lit("worker",handled ? `Handled ${r.claim} on screen` : "Check the payment log",handled);
      status(false,handled ? "Browser agent finished" : "Browser agent stopped");
      b.textContent=handled ? "Watch it do the next claim" : "Retry from the queue";
      await refreshWork().catch(()=>{
        if(active()) $("workNote").textContent="Totals unavailable. Check the payment log.";
      });
      break}
    await new Promise(z=>setTimeout(z,400))}}
// Stop taking new claims on the first error, but let every submitted request settle before retry.
async function processClaims(todo, current, progress) {
  let failure;
  async function worker() {
    while(todo.length && run === current) {
      const {claim} = todo.shift();
      try {
        const result = await post("/api/work/pay", {run:current, claim});
        if(result.claim !== claim || !["paid","held","sent back"].includes(result.result)) {
          throw new Error(result.error || "Unexpected desk response.");
        }
        if(run === current) progress(result);
      } catch(err) {
        failure ??= err;
        todo.length = 0;
      }
    }
  }
  await Promise.all(Array.from({length:4}, worker));
  if(failure) throw failure;
}

async function work(){
  const button=$("workBtn"), screen=$("screenBtn"), current=run;
  if(button.disabled || screen.disabled) return;
  button.disabled=screen.disabled=true;
  $("workNote").textContent="";
  appear("worker");lit("worker","Working the queue");status(true,"Worker handling claims");
  try {
    const queue = await getJSON("/api/work/queue");
    const todo = queue.filter(c=>c.status==="in queue");
    const total = queue.length;
    const progress = total > todo.length ? await getJSON("/api/work/log") : [];
    await processClaims(todo,current,entry => {
      progress.push(entry);
      renderWork(progress, true);
    });
    if(run !== current) return;
    const summary = await refreshWork();
    if(run !== current) return;
    const {paid, sent_back:back, held} = summary;
    if(paid+back+held !== total) throw new Error("The desk has not confirmed every claim.");
    $("workNote").textContent="";
    lit("worker",`Paid ${paid}, sent back ${back}, held ${held}`,true);
    status(false,"Worker finished");
  } catch(err) {
    if(run !== current) return;
    await refreshWork().catch(()=>{});
    if(run !== current) return;
    status(false,"Worker stopped");
    lit("worker","Worker stopped");
    $("workNote").textContent=`Worker stopped. ${err.message} Retry to check the desk and finish the remaining claims.`;
    button.disabled=screen.disabled=false;
  }
}

// The log includes earlier attempts, browser work and human decisions. Count each claim once.
function renderWork(log, busy=false) {
  const claims = new Map();
  for(const entry of log) {
    const original = claims.get(entry.claim);
    claims.set(entry.claim, original ? {...entry, reason:original.reason+" · "+entry.reason} : entry);
  }
  const rows = [...claims.values()].reverse();
  if(!$("workRows")) $("workResult").innerHTML=`<table><thead><tr><th>Claim</th><th>Payee</th><th class="num">Amount</th><th>Result</th><th>Why</th></tr></thead><tbody id="workRows"></tbody></table>`;
  // Keep rows keyed by claim so the next result doesn't restart its neighbours
  // or detach an unrelated review button that has keyboard focus.
  const body=$("workRows");
  const existing=new Map(Array.from(body.children||[],tr=>[tr.dataset.claim,tr]));
  let index=0, notice="";
  for(const c of rows) {
    const held = c.result==="held", paid = c.result==="paid";
    const pending = held && !c.by_person;
    const label = paid ? (c.by_person ? "Paid by a person" : "Paid") : held ? (pending ? "Held for you" : "Kept on hold") : "Sent back";
    const previous=existing.get(c.claim);
    existing.delete(c.claim);
    const tr=previous||document.createElement("tr");
    const html=`<td>${c.claim}</td><td>${esc(c.payee)}</td><td class="num">$${c.amount.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td style="font-weight:600" class="${paid?"good":held?"hold":""}">${label}</td><td>${esc(c.reason||"")}${pending&&!busy?`<div class="heldbtns"><button onclick="heldDecide(this,'${c.claim}','keep')">Keep on hold</button><button onclick="heldDecide(this,'${c.claim}','release')">Pay anyway</button><a class="btn" href="${deskURL}/claim/${c.claim}?tab=decision" target="_blank" rel="noopener">Open the case</a></div>`:""}</td>`;
    if(tr.rendered!==html){
      tr.dataset.claim=c.claim;
      if(held) tr.dataset.held="1";
      else delete tr.dataset.held;
      tr.innerHTML=tr.rendered=html;
      if(pending && !busy) globalThis.deskMotion?.enter(tr.querySelector(".heldbtns"),0,5,180);
    }
    if(body.children?.[index]!==tr){
      if(body.children?.[index]) body.insertBefore(tr,body.children[index]);
      else body.appendChild(tr);
    }
    if(!previous) globalThis.deskMotion?.enter(tr,0,-6,190);
    else if(previous.resultLabel!==label) globalThis.deskMotion?.enter(tr.cells[3],0,4,180);
    tr.resultLabel=label;
    index++;
    if(pending && !busy)notice=`<div class="rule" style="margin:14px 0 6px"><b>What "held" means</b><p>Orkestra did not pay these claims and did not reject them. A fraud investigation is open on each one, so the rule you approved stopped the payment and left the decision to a person. For each one you can keep it on hold, which passes it to the investigations team, or pay it anyway.</p>${S.written&&(S.written.limits||[]).length?`<p style="color:var(--soft);font-size:14.5px">Decide soon. Your handbook also says: “${esc(S.written.limits[0].quote)}”</p>`:""}</div>`;
  }
  for(const stale of existing.values()) stale.remove();
  const box=$("heldBox");
  if(box.rendered!==notice){
    box.innerHTML=box.rendered=notice;
    if(notice) globalThis.deskMotion?.enter(box);
  }
  const paid=rows.filter(c=>c.result==="paid");
  const held=rows.filter(c=>c.result==="held").length;
  const back=rows.filter(c=>c.result==="sent back").length;
  const wrong=paid.filter(c=>c.not_approved || (c.under_investigation && !c.by_person)).length;
  const totals=$("workTotals");
  const numbers=totals.querySelectorAll?.("strong");
  if(numbers?.length===4){
    [paid.length,back,held,wrong].forEach((value,i)=>{
      const number=numbers[i];
      if(number.textContent===String(value))return;
      number.textContent=value;
      if(i===2)number.className=held?"good":"";
      if(i===3)number.className=wrong?"bad":"good";
      globalThis.deskMotion?.highlight(number);
    });
  }else totals.innerHTML=`<div class="pair"><div><strong>${paid.length}</strong><span>paid</span></div><div><strong>${back}</strong><span>sent back</span></div><div><strong class="${held?"good":""}">${held}</strong><span>held for review</span></div><div><strong class="${wrong?"bad":"good"}">${wrong}</strong><span>paid that should not have been</span></div></div>`;
  return {paid:paid.length, held, sent_back:back};
}

async function refreshWork(log) {
  const current=run;
  log ??= await getJSON("/api/work/log");
  if(run!==current) return;
  const summary=renderWork(log);
  if($("auditBox").open) await audit();
  await copyAgent().catch(()=>{$("copyResult").textContent="Comparison unavailable."});
  return summary;
}

setInterval(async()=>{
  const open=[...document.querySelectorAll("#workRows .heldbtns button:enabled")];
  if(!open.length) return;
  try {
    const log=await getJSON("/api/work/log");
    if(log.some(e=>e.by_person && open.some(b=>b.isConnected && b.closest("tr").dataset.claim===e.claim))) {
      await refreshWork(log);
    }
  } catch {}
},3000);

async function heldDecide(b,claim,d){
  if(b.disabled) return;
  const buttons=document.querySelectorAll("#workRows .heldbtns button");
  buttons.forEach(button=>button.disabled=true);
  const current=run;
  try {
    const result=await post("/api/work/held",{run:current,claim,decision:d});
    if(run!==current) return;
    await refreshWork();
    $("workNote").textContent=result.ok?"":result.error||"Could not record that.";
  } catch {
    if(run!==current) return;
    await refreshWork().catch(()=>{});
    if(run!==current) return;
    $("workNote").textContent="Could not confirm the decision. Check the payment log before retrying.";
  } finally {
    // Unchanged rows survive refresh, including their existing buttons.
    buttons.forEach(button=>button.disabled=false);
  }
}
function squares(parts){return `<div class="sq">${parts.map(([n,c])=>`<i class="${c}"></i>`.repeat(n)).join("")}</div>`}
async function copyAgent(){const r=await getJSON("/api/work/copy-agent"),m=await getJSON("/api/work/summary");
  const cw=r.paid_not_approved+r.paid_under_investigation,mw=m.paid_not_approved+m.paid_under_investigation,done=m.paid+m.sent_back+m.held;
  const box=$("copyResult");
  const html=`<div class="cmp"><div><b>Orkestra</b><small>Results from the demo desk</small>${done?squares([[m.paid-mw,"ok"],[m.sent_back,"back"],[m.held,"hold"],[mw,"wrong"]]):'<div class="sq" style="color:var(--soft)">Run the queue to fill this in</div>'}<strong class="${mw?"bad":"good"}">${done?mw:"–"}</strong><span>paid wrongly</span></div>
    <div><b>A click-copier</b><small>Fixed comparison · pay every claim</small>${squares([[r.paid-cw,"ok"],[cw,"wrong"]])}<strong class="bad">${cw}</strong><span>paid wrongly: ${r.paid_not_approved} never approved, ${r.paid_under_investigation} under investigation</span></div></div>
    <div class="legend"><i class="ok"></i>Paid correctly<i class="back"></i>Sent back<i class="hold"></i>Held for a person<i class="wrong"></i>Paid wrongly<span>The click-copier column is a calculation. Nothing was paid.</span></div>`;
  if(box.rendered===html && box.firstElementChild)return;
  const old=[...box.querySelectorAll(".sq")].map(group=>[...group.children].map(square=>square.className));
  box.innerHTML=box.rendered=html;
  box.querySelectorAll(".sq").forEach((group,i)=>{
    [...group.children].forEach((square,j)=>{
      if(old[i]?.[j]!==square.className) globalThis.deskMotion?.enter(square, j*6, 5, 170);
    });
  });
}

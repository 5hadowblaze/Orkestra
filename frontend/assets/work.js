function decision(){const b=S.bt||{};
  const never=((learned&&learned.visible_but_never_opened)||[]).filter(x=>/investig|fraud|siu/i.test(x));
  const missed=S.bt?Number(b.flagged)-Number(b.stopped):null;
  const coverage=missed===null?"Backtest totals unavailable.":
    `The rule would have caught ${b.stopped} of ${b.flagged} flagged payments and missed ${missed}.`;
  const stress=S.roundWon
    ? `<strong class="bad">Unresolved failures</strong> — ${S.roundWon} ${S.roundWon===1?"attacker found":"attackers found"} a case the rule got wrong.${S.failedExample?" Example — "+esc(S.failedExample):""}`
    : S.roundCases ? `The rule passed ${S.roundCases} ${S.roundCases===1?"case":"cases"} in the last round.`
    : S.repaired ? "The revised rule has not been stress-tested again." : "No stress test completed.";
  const why=`<div class="why"><b>Why I am asking</b>
    <p><span>What you taught me</span>${esc(((learned&&learned.rules_said)||[])[0]||"Pay the claim once the steps are done.")}${never.length?` You never opened ${esc(never.join(" or "))}.`:""}</p>
    <p><span>Payment history</span>${S.amount?`Flagged payments totalled $${Math.round(S.amount).toLocaleString()}. `:""}${coverage}</p>
    <p><span>Stress tests</span>${stress}</p>
    ${S.written?`<p><span>What your written rules say${S.written.via?" (read with "+esc(S.written.via)+")":""}</span>${(S.written.same||[]).length?S.written.same.map(q=>`“${esc(q.quote)}”${q.heading?" <i>"+esc(q.heading)+"</i>":""}`).join("<br>"):"No matching passage was verified."}
      ${(S.written.limits||[]).length?"<br>Keep in mind: "+S.written.limits.map(q=>`“${esc(q.quote)}”${q.why?" "+esc(q.why):""}`).join("<br>"):""}</p>`:""}
    <p><span>What I suggest</span>One extra check before paying. Everything else stays as you taught it.</p></div>`;
  const ask=why+`<h2 style="margin-top:14px">${esc(S.plain||(S.rule&&/^Hold /.test(S.rule)?"Should I h"+S.rule.slice(1).replace(/\.$/,"")+"?":"Should I change how I do this job?"))}</h2>
   ${S.ifYes||S.ifNo?`<p style="margin:8px 0 0;font-size:14.5px;color:var(--soft)">${S.ifYes?"<b style='color:var(--ink);font-weight:500'>If you say yes:</b> "+esc(S.ifYes)+"<br>":""}${S.ifNo?"<b style='color:var(--ink);font-weight:500'>If you say no:</b> "+esc(S.ifNo):""}</p>`:""}
   <div class="pair"><div><strong class="${b.stopped!==undefined&&b.stopped===b.flagged?"good":""}">${b.stopped??"?"} of ${b.flagged??"?"}</strong><span>flagged records it would have held</span></div>
   <div><strong class="${b.wrong==="0"?"good":"bad"}">${b.wrong??"?"}</strong><span>of ${b.normal??"?"} normal ones wrongly held</span></div></div>`;
  const state=answerState?`<div class="banner ${answerState==="yes"?"yes":"no"}">${answerState==="yes"?"Approved. The rule is on.":"Rejected. The job stays as you taught it."}</div>`:"";
  $("storyAsk").innerHTML=`<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:16px">${ask}${state}
    <div class="actions" style="margin-top:8px">${answerState?'<button class="primary" onclick="toWork()">Put it to work</button>':`<button class="primary" onclick="answer('yes')">Approve the rule</button><button onclick="answer('no')">Keep the job as taught</button><button class="text" id="voiceBtn" onclick="askAloud()">Ask me out loud</button>`}</div><div id="phoneOption" role="status"></div></div>`;
  if (!answerState && typeof preview !== "undefined" && !preview) offerCall(run);
}

async function offerCall(currentRun) {
  const box = $("phoneOption");
  const fallback = "PolyAI calling is unavailable. You can still decide on screen.";
  try {
    const q = await getJSON("/api/question");
    if (run !== currentRun || answerState || !box.isConnected) return;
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
function askAloud(){const b=$("voiceBtn"),SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!window.speechSynthesis||!SR){b.textContent="This browser cannot talk";return}
  const h=document.querySelector("#storyAsk h2"),bt=S.bt||{};
  const u=new SpeechSynthesisUtterance(`${h?h.textContent:"Should I change how I do this job?"} On your past records it would have held ${bt.stopped} of the ${bt.flagged} flagged ones, and ${bt.wrong} good ones. Say yes to approve, or no to keep the job as you taught it.`);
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

async function answer(d){const r=await post("/api/answer",{run,decision:d,by:"expert, in the app"});
  if(!r.ok){tell(`<strong>Nothing was changed.</strong>`,esc(r.error));return}S.answered=true;status(false,"Agents finished");answerState=d;
  tell(`<strong>You</strong> ${d==="yes"?"approved the rule. Orkestra will hold these records and ask a person each time.":"rejected the rule. Orkestra keeps doing the job as you taught it."}`);decision();
  if(d==="yes"){lit("questioner","You said yes",true);wire("questioner","worker");$("st-worker").textContent="Ready, with the rule"}else{lit("questioner","You said no");appear("worker");$("st-worker").textContent="Ready, as taught"}}
function toWork(){$("workBody").innerHTML=`<div class="banner ${answerState==="yes"?"yes":"no"}" style="margin-top:0">${answerState==="yes"?"The rule you approved is on in the payment system.":"No rule is on. Orkestra will do the job exactly as you taught it."}</div>
  <div class="actions" style="margin-top:14px"><button class="primary" id="screenBtn" onclick="watchScreen()">Watch Orkestra do the next claim on screen</button><button id="workBtn" onclick="work()">Let Orkestra work the rest of the queue</button><button onclick="copyAgent()">Compare with a click-copier</button><a class="btn" href="${deskURL}/log" target="_blank" rel="noopener">Open the payment system's list</a></div>
  <div id="screenBox"></div><div id="workTotals"></div><div id="copyResult"></div><div id="heldBox"></div><div id="workResult"></div>
  <details id="auditBox" ontoggle="if(this.open)audit()"><summary>Audit trail: every decision, who made it and on what evidence</summary><div style="margin:10px 0"><a class="btn" href="/api/audit?fmt=csv" style="padding:6px 14px;font-size:14px">Download as a spreadsheet file</a></div><table class="fit"><thead><tr><th>When</th><th>Stage</th><th>Who</th><th>What</th></tr></thead><tbody id="auditRows"></tbody></table></details>`;go("work")}
async function audit(){const r=await getJSON("/api/audit");$("auditRows").innerHTML=r.map(x=>`<tr><td>${esc(x.when)}</td><td>${esc(x.stage)}</td><td>${esc(x.who)}</td><td style="white-space:normal">${esc(x.what)}</td></tr>`).join("")}
async function watchScreen(){const b=$("screenBtn");b.disabled=true;
  const r=await post("/api/work/screen",{run,learned});if(!r.ok){$("screenBox").innerHTML=`<div class="note warn">${esc(r.error)}</div>`;b.disabled=false;return}
  appear("worker");lit("worker","Working in the browser");status(true,"Browser agent working");
  $("screenBox").innerHTML=`<div class="bwin"><div class="bbar"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i><span>Harbourline payment system, operated by Orkestra</span><span class="chip" id="scChip">Working on ${r.claim}</span></div>
    <div class="bbody"><div class="bshot"><img id="scImg" alt="The payment system as the agent sees it"></div><div class="bside"><div class="sidelabel" style="padding:0 0 8px">What the agent is doing</div><ol class="story" id="scLog" style="max-height:340px"></ol></div></div></div><div id="scResult"></div>`;
  let n=0,i=0;
  while(true){const f=await getJSON(`/api/work/screen/${r.run}?since=${n}`);if(!f.ok)break;
    for(const x of f.frames){n++;if(x.img)$("scImg").src=x.img;
      if(x.kind==="act"||x.kind==="look"){const li=document.createElement("li");li.className="new";$("scLog").querySelectorAll("li.new").forEach(l=>l.classList.remove("new"));li.innerHTML=`<span class="n">${++i}</span><div><p>${esc(x.caption)}</p><div class="sub"></div></div>`;$("scLog").appendChild(li);$("scLog").scrollTop=1e6}
      if(x.kind==="why"){const l=$("scLog").lastElementChild;if(l)l.querySelector(".sub").textContent=x.caption}
      await new Promise(z=>setTimeout(z,x.img?650:150))}
    if(f.done&&!f.frames.length){const res=f.result,st=res&&res.status;
      $("scChip").textContent=f.error?"Stopped":st==="paid"?"Paid":st==="held"?"Held for you":st==="sent back"?"Sent back":"Left in the queue";$("scChip").className="chip"+(st==="held"?" hold":"");
      $("scResult").innerHTML=f.error?`<div class="note warn">The browser agent stopped: ${esc(f.error)}</div>`:
        `<div class="banner ${st==="paid"?"yes":"no"}">${r.claim}: ${st==="paid"?"paid by the agent, clicking through the same screens you used.":st==="held"?"the agent pressed Issue payment, and the rule you approved held it. "+esc(res.reason)+".":st==="sent back"?"sent back to the claims team. "+esc(res.reason)+".":"the agent stopped without finishing, so the claim is still in the queue."} ${res?res.actions.length+" actions in "+res.seconds+" seconds.":""}</div>`;
      if(f.sight&&!f.sight.error)$("scResult").insertAdjacentHTML("beforeend",`<p style="color:var(--soft);font-size:14.5px;margin:6px 2px 0">A second agent looked at the final screen and read: “${esc(f.sight.read)}”. ${f.sight.agrees?"That matches what the payment system recorded.":"That does not match the payment system's record ("+esc(st||"in queue")+"), so a person should check this claim."}</p>`);
      lit("worker",`Handled ${r.claim} on screen`,true);status(false,"Browser agent finished");b.disabled=false;b.textContent="Watch it do the next claim";break}
    await new Promise(z=>setTimeout(z,400))}}
async function work(){$("workBtn").disabled=true;appear("worker");lit("worker","Working the queue");status(true,"Worker handling claims");
  const q=(await getJSON("/api/work/queue")).filter(c=>c.status==="in queue"||c.status==="approved");let paid=0,held=0,back=0;
  $("workResult").innerHTML=`<table><thead><tr><th>Claim</th><th>Payee</th><th class="num">Amount</th><th>Result</th><th>Why</th></tr></thead><tbody id="workRows"></tbody></table>`;
  const totals=x=>$("workTotals").innerHTML=`<div class="pair"><div><strong>${paid}</strong><span>paid</span></div><div><strong>${back}</strong><span>sent back, as you taught it</span></div><div><strong class="${held?"good":""}">${held}</strong><span>held by the rule you approved</span></div>${x||""}</div>`;
  const one=async c=>{const r=await post("/api/work/pay",{run,claim:c.claim});
    if (!["paid","held","sent back"].includes(r.result)) throw new Error(r.error || "Unexpected desk response.");
    const res=r.result==="held"?"Held":r.result==="sent back"?"Sent back":"Paid";
    if(res==="Held")held++;else if(res==="Sent back")back++;else paid++;
    const tr=document.createElement("tr");tr.dataset.claim=c.claim;if(res==="Held")tr.dataset.held="1";tr.innerHTML=`<td>${c.claim}</td><td>${esc(c.payee)}</td><td class="num">$${c.amount.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td style="font-weight:600" class="${res==="Paid"?"good":res==="Held"?"hold":""}">${res==="Held"?"Held for you":res}</td><td>${esc(r.reason||"")}${res==="Held"?`<div class="heldbtns"><button onclick="heldDecide(this,'${c.claim}','keep')">Keep on hold</button><button onclick="heldDecide(this,'${c.claim}','release')">Pay anyway</button><a class="btn" href="${deskURL}/claim/${c.claim}?tab=decision" target="_blank" rel="noopener">Open the case</a></div>`:""}</td>`;
    if(res==="Held")$("heldBox").innerHTML=`<div class="rule" style="margin:14px 0 6px"><b>What "held" means</b><p>Orkestra did not pay these claims and did not reject them. A fraud investigation is open on each one, so the rule you approved stopped the payment and left the decision to a person. For each one you can keep it on hold, which passes it to the investigations team, or pay it anyway.</p>${S.written&&(S.written.limits||[]).length?`<p style="color:var(--soft);font-size:14.5px">Decide soon. Your handbook also says: “${esc(S.written.limits[0].quote)}”</p>`:""}</div>`;
    $("workRows").prepend(tr);totals()};
  const todo=[...q];
  try {
    await Promise.all(Array.from({length:4},async()=>{while(todo.length)await one(todo.shift())}));
  } catch (err) {
    todo.length = 0;
    status(false,"Worker stopped");
    $("heldBox").textContent = err.message;
    $("workBtn").disabled=false;
    return;
  }
  const s=await getJSON("/api/work/summary"),wrong=s.paid_not_approved+s.paid_under_investigation;
  totals(`<div><strong class="${wrong?"bad":"good"}">${wrong}</strong><span>paid that should not have been</span></div>`);
  lit("worker",`Paid ${paid}, sent back ${back}, held ${held}`,true);status(false,"Worker finished");copyAgent()}
setInterval(async()=>{const open=[...document.querySelectorAll("#workRows tr[data-held]")].filter(t=>t.querySelector(".heldbtns button"));if(!open.length)return;
  try{const log=await getJSON("/api/work/log");for(const tr of open){const e=[...log].reverse().find(x=>x.claim===tr.dataset.claim&&x.by_person);if(!e)continue;
    const paid=e.result==="paid";tr.querySelector(".heldbtns").innerHTML=`<span style="color:var(--soft)">${paid?"Released":"Kept on hold"} by ${esc(e.by==="You, in Orkestra"?"you":"a person in the payment system")}.</span>`;
    if(paid){const r=tr.children[3];r.textContent="Paid by a person";r.className="good"}}}catch(x){}},3000);
async function heldDecide(b,claim,d){const cell=b.closest("td"),r=await post("/api/work/held",{run,claim,decision:d});
  if(!r.ok){cell.querySelector(".heldbtns").innerHTML=esc(r.error||"Could not record that.");return}
  cell.querySelector(".heldbtns").innerHTML=`<span style="color:var(--soft)">${d==="release"?"You released this payment.":"You kept it on hold. Passed to Special investigations."}</span>`;
  if(d==="release"){const res=cell.previousElementSibling;res.textContent="Paid by you";res.className="good"}}
function squares(parts){return `<div class="sq">${parts.map(([n,c])=>`<i class="${c}"></i>`.repeat(n)).join("")}</div>`}
async function copyAgent(){const r=await getJSON("/api/work/copy-agent"),m=await getJSON("/api/work/summary");
  const cw=r.paid_not_approved+r.paid_under_investigation,mw=m.paid_not_approved+m.paid_under_investigation,done=m.paid+m.sent_back+m.held;
  $("copyResult").innerHTML=`<div class="cmp"><div><b>Orkestra</b><small>Learned why you pay, and checked it</small>${done?squares([[m.paid-mw,"ok"],[m.sent_back,"back"],[m.held,"hold"],[mw,"wrong"]]):'<div class="sq" style="color:var(--soft)">Run the queue to fill this in</div>'}<strong class="${mw?"bad":"good"}">${done?mw:"–"}</strong><span>paid wrongly</span></div>
    <div><b>A click-copier</b><small>Repeats your clicks: it saw you pay, so it pays every claim</small>${squares([[r.paid-cw,"ok"],[cw,"wrong"]])}<strong class="bad">${cw}</strong><span>paid wrongly: ${r.paid_not_approved} never approved, ${r.paid_under_investigation} under investigation</span></div></div>
    <div class="legend"><i class="ok"></i>Paid correctly<i class="back"></i>Sent back<i class="hold"></i>Held for a person<i class="wrong"></i>Paid wrongly<span>The click-copier column is a calculation. Nothing was paid.</span></div>`}

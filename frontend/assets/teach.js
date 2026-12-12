/* ---------- 1. record the screen ---------- */
let stream=null,frames=[],grab=null,t0=0,lastSig="",ear=null,said=[],listening=false,mic=null,tape=null,sound=[];
function note(html,warn){$("teachNote").innerHTML=html?`<div class="note${warn?" warn":""}">${html}</div>`:""}
$("recBtn").onclick=async()=>{
  if(!navigator.mediaDevices||!navigator.mediaDevices.getDisplayMedia){note("This browser cannot record the screen. Open Orkestra in Chrome on a laptop, or use a saved recording.",true);return}
  const asked=Date.now();
  try{stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:5},audio:false})}catch(e){
    const quick=Date.now()-asked<400, why=e&&e.name||"unknown";
    note(quick?`This browser window will not allow screen recording (${why}). Open Orkestra in Google Chrome itself, not inside another app, and try again. On a Mac, Chrome may also need Screen Recording switched on in System Settings, under Privacy and Security.`
      :`Recording was not started (${why}). Press Record screen again, choose the Chrome Tab option, pick the tab you work in and press Share.`,quick);return}
  note("");frames=[];lastSig="";t0=Date.now();
  const v=document.createElement("video");v.srcObject=stream;v.muted=true;await v.play();
  const c=document.createElement("canvas"),small=document.createElement("canvas");small.width=32;small.height=18;
  const shoot=()=>{if(!v.videoWidth)return;const w=Math.min(1100,v.videoWidth),h=Math.round(v.videoHeight*w/v.videoWidth);c.width=w;c.height=h;c.getContext("2d").drawImage(v,0,0,w,h);
    const sx=small.getContext("2d");sx.drawImage(v,0,0,32,18);const d=sx.getImageData(0,0,32,18).data;let sig="";for(let i=0;i<d.length;i+=16)sig+=(d[i]>>4).toString(16);
    if(sig!==lastSig){lastSig=sig;frames.push(c.toDataURL("image/jpeg",.6))}   // keep a frame only when the screen changed
    $("recText").textContent=`Recording · ${Math.round((Date.now()-t0)/1000)}s · ${frames.length} screens seen`};
  grab=setInterval(shoot,700);hear();record();
  stream.getVideoTracks()[0].onended=finish;
  $("teachActions").style.display="none";$("recbar").classList.add("on");
};
function hear(){   // Chrome's built-in speech recognition: what you say while you work, as text
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;said=[];$("heard").textContent="";
  if(!SR){$("heard").textContent="This browser cannot listen, so only the screen is used.";return}
  ear=new SR();ear.continuous=true;ear.interimResults=true;ear.lang="en-GB";listening=true;
  ear.onresult=e=>{let live="";for(let i=e.resultIndex;i<e.results.length;i++){const t=e.results[i][0].transcript.trim();if(e.results[i].isFinal){if(t)said.push(t)}else live=t}
    $("heard").textContent="Heard: "+(live||said[said.length-1]||"")};
  ear.onerror=e=>{if(e.error==="not-allowed"||e.error==="service-not-allowed"){listening=false;$("heard").textContent="Microphone not allowed, so only the screen is used."}};
  ear.onend=()=>{if(listening&&stream){try{ear.start()}catch(x){}}};
  try{ear.start();$("heard").textContent="Listening. Say what you are doing as you go."}catch(x){}}
async function record(){   // keep the sound of your voice, so the server can turn it into text
  sound=[];tape=null;
  try{mic=await navigator.mediaDevices.getUserMedia({audio:true});if(!stream){mic.getTracks().forEach(t=>t.stop());mic=null;return}
    tape=new MediaRecorder(mic);tape.ondataavailable=e=>{if(e.data.size)sound.push(e.data)};tape.start(1000)}catch(x){mic=null;tape=null}}
async function spoken(){   // stop the microphone and return what it recorded, or "" when there is nothing usable
  if(!tape)return "";
  try{if(tape.state!=="inactive")await new Promise(ok=>{tape.onstop=ok;tape.stop();setTimeout(ok,2000)});
    mic.getTracks().forEach(t=>t.stop());
    return sound.length?await wavFrom(await new Blob(sound,{type:tape.mimeType}).arrayBuffer()):""}catch(x){return ""}finally{mic=null;tape=null;sound=[]}}
async function wavFrom(bytes){   // any sound the browser can read, as 16 kHz mono WAV in base64 (ten minutes at most)
  const AC=window.AudioContext||window.webkitAudioContext,ctx=new AC(),buf=await ctx.decodeAudioData(bytes);ctx.close();
  const n=Math.min(Math.floor(buf.duration*16000),16000*600);if(n<8000)return "";
  const off=new OfflineAudioContext(1,n,16000),src=off.createBufferSource();src.buffer=buf;src.connect(off.destination);src.start();
  const pcm=(await off.startRendering()).getChannelData(0),wav=new DataView(new ArrayBuffer(44+pcm.length*2)),w=(o,t)=>{for(let i=0;i<t.length;i++)wav.setUint8(o+i,t.charCodeAt(i))};
  w(0,"RIFF");wav.setUint32(4,36+pcm.length*2,true);w(8,"WAVEfmt ");wav.setUint32(16,16,true);wav.setUint16(20,1,true);wav.setUint16(22,1,true);wav.setUint32(24,16000,true);wav.setUint32(28,32000,true);wav.setUint16(32,2,true);wav.setUint16(34,16,true);w(36,"data");wav.setUint32(40,pcm.length*2,true);
  for(let i=0;i<pcm.length;i++)wav.setInt16(44+i*2,Math.max(-1,Math.min(1,pcm[i]))*32767,true);
  const u8=new Uint8Array(wav.buffer);let bin="";for(let i=0;i<u8.length;i+=32768)bin+=String.fromCharCode.apply(null,u8.subarray(i,i+32768));return btoa(bin)}
$("doneBtn").onclick=finish;
async function finish(){
  if(!stream)return;listening=false;try{ear&&ear.stop()}catch(x){}clearInterval(grab);stream.getTracks().forEach(t=>t.stop());stream=null;$("recbar").classList.remove("on");
  const audio=await spoken();
  if(!frames.length){$("teachActions").style.display="flex";note("Nothing was recorded. Try again and choose the payments desk tab.",true);return}
  let pick=frames;if(pick.length>12){const k=(pick.length-1)/11;pick=Array.from({length:12},(_,i)=>frames[Math.round(i*k)])}
  note(`Watching your recording (${pick.length} screens${audio?" and your voice":""}). This takes about twenty seconds.`);
  await new Promise(z=>setTimeout(z,600));   // let the last words arrive
  const heard=said.join(". ");
  await loadWalkthrough(audio?{frames:pick,narration:"",audio,heard}:{frames:pick,narration:heard});
}
/* ---------- 1b. upload a screen video recorded earlier ---------- */
$("savedBtn").onclick=()=>$("upFile").click();
$("upFile").onchange=async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;
  $("teachActions").style.display="none";note("Reading your video: "+esc(f.name));
  const fail=m=>{$("teachActions").style.display="flex";note(m,true)};
  const v=document.createElement("video");v.muted=true;v.preload="auto";v.src=URL.createObjectURL(f);
  try{await new Promise((ok,no)=>{v.onloadedmetadata=ok;v.onerror=no;setTimeout(no,15000)})}catch(x){return fail("This browser could not open that video. Record it with Cmd + Shift + 5 on a Mac (a .mov file) or save it as .mp4, then try again.")}
  const dur=Math.min(v.duration||0,600);if(!dur)return fail("That video has no length. Try another file.");
  const c=document.createElement("canvas"),small=document.createElement("canvas");small.width=32;small.height=18;let got=[],last="";
  const step=Math.max(1,dur/150);
  for(let t=.3;t<dur;t+=step){v.currentTime=t;await new Promise(z=>{v.onseeked=z;setTimeout(z,3000)});if(!v.videoWidth)continue;
    const w=Math.min(1100,v.videoWidth),h=Math.round(v.videoHeight*w/v.videoWidth);c.width=w;c.height=h;c.getContext("2d").drawImage(v,0,0,w,h);
    const sx=small.getContext("2d");sx.drawImage(v,0,0,32,18);const d=sx.getImageData(0,0,32,18).data;let sig="";for(let i=0;i<d.length;i+=16)sig+=(d[i]>>4).toString(16);
    if(sig!==last){last=sig;got.push(c.toDataURL("image/jpeg",.6))}
    note(`Reading your video: ${Math.round(t/dur*100)}% · ${got.length} screens seen`)}
  URL.revokeObjectURL(v.src);
  if(!got.length)return fail("No picture could be read from that video.");
  let pick=got;if(pick.length>12){const k=(pick.length-1)/11;pick=Array.from({length:12},(_,i)=>got[Math.round(i*k)])}
  let audio="";note("Reading your voice from the video.");
  try{audio=await wavFrom(await f.arrayBuffer())}catch(x){audio=""}
  note(`Watching your video (${pick.length} screens${audio?" and your voice":", no voice found"}). This takes up to a minute.`);
  await loadWalkthrough({frames:pick,narration:"",audio});
};
window.sample=()=>loadWalkthrough();

async function loadWalkthrough(recording){
  $("teachActions").style.display="none";
  if(!recording)note("Loading the sample walkthrough…");
  const retry=recording ? "The recording could not be sent." : "The sample could not be loaded.";
  const r=await post(recording ? "/api/recording" : "/api/saved-recording",recording)
    .catch(()=>null);
  $("teachActions").style.display="flex";
  if(!r?.ok)return note(esc(r?.error||retry+" Check the connection and try again."),true);
  const steps=r.learned?.steps;
  if(!Array.isArray(steps)||!steps.some(step=>typeof step==="string"&&step.trim())){
    return note(recording ? "No steps were found. Try another recording or use the sample walkthrough."
                          : "The sample has no steps. Try loading it again.",true);
  }
  show(r.learned,Boolean(recording));
}

function show(l,fromVision=false){learned=l;note("");
  renderMode(fromVision && l.watched_by ? "recording" : configuredMode);
  const never=(l.visible_but_never_opened||[]).filter(x=>!/payments? desk|claims payments|payment queue/i.test(x));
  window.jobName=cap(l.job||"");if(window.jobName)$("crumb").textContent=window.jobName;$("learnedBody").innerHTML=`<h2>${esc(cap(l.job||"The job"))}</h2><ol class="steps" id="stepList">${(l.steps||[]).map(s=>`<li contenteditable="true" spellcheck="false">${esc(s)}</li>`).join("")}</ol>`
    +(l.transcribed_by && l.narration ? `<details class="transcript"><summary>Transcript · ${esc(l.transcribed_by)}</summary><p>${esc(l.narration)}</p></details>` : "")
    +((l.rules_said||[]).length?`<div class="rule"><b>Rules from what you said</b>${l.rules_said.map(x=>`<p>${esc(x)}</p>`).join("")}</div>`:"")
    +(never.length?`<p class="sublabel">On screen, but you never opened</p><div class="chips">${never.map(x=>`<span>${esc(x)}</span>`).join("")}</div>`:"")
    +`<p style="color:var(--soft);font-size:13px;margin:16px 0 0">Learned from ${esc(l.source||"a recording")}.</p>
     <div class="rulelink"><label for="rulesUrl">Written rules for this job, if you have any</label><input id="rulesUrl" type="url" placeholder="Paste a link to the handbook or procedure document (optional)"><small>Orkestra reads it and checks it against what it finds in your history. Leave it empty if nothing is written down.</small></div>
     <details class="regulations"><summary>Regulations for claims payments · optional</summary>
       <p>Search public sources for UK claims rules. Only the jurisdiction is sent. Review dates, scope and exceptions before relying on a passage. Results do not change this workflow.</p>
       <div class="actions"><label for="jurisdiction">Jurisdiction</label>
         <select id="jurisdiction"><option value="">Choose a jurisdiction</option><option value="GB">United Kingdom</option></select>
         <button type="button" id="findRegulations" disabled>Find regulations</button>
       </div>
       <div id="regulationResults" role="status"></div>
     </details>
     <div class="actions" id="learnedActions"><button class="primary" id="okBtn">Yes, these steps are right</button><button id="againBtn">${preview?"Back to sample":"Record again"}</button></div><div id="runNote" role="alert"></div>`;
  setupRegulations();
  $("againBtn").onclick=()=>go("teach");
  $("okBtn").onclick=async()=>{
    const rows=[...document.querySelectorAll("#stepList li")];
    const steps=rows.map(li=>li.textContent.trim()).filter(Boolean);
    const warn=message=>{$("runNote").innerHTML=`<div class="note warn">${esc(message)}</div>`};
    $("runNote").innerHTML="";
    if(!steps.length)return warn("Enter at least one step before approving.");
    $("okBtn").disabled=$("againBtn").disabled=true;
    rows.forEach(li=>li.contentEditable="false");
    const r=await post("/api/confirm-steps",{steps,learned}).catch(()=>null);
    if(!r?.ok||!Array.isArray(r.steps)||!r.steps.length){
      $("okBtn").disabled=$("againBtn").disabled=false;
      rows.forEach(li=>li.contentEditable="true");
      return warn(r?.error||"Could not confirm the steps. Check your connection and try again.");
    }
    learned.steps=r.steps;
    $("stepList").innerHTML=r.steps.map(step=>`<li>${esc(step)}</li>`).join("");
    $("learnedActions").innerHTML=`<div class="banner yes" style="margin:0;width:100%">Steps approved.</div><button class="primary big" id="runBtn">Run Orkestra</button><span style="color:var(--soft)">Its agents now test this job on the company's past records before doing it.</span>`;
    $("runBtn").onclick=startRun};
  go("learned")}

// The API checks the complete provision against the official page. A second
// site can only be linked as a copy of that exact passage, never as authority.
function publicCopyURL(source,official){
  const value=source?.url;
  if(source?.provenance!=="secondary" || source.title!=="Copy of "+official.title || source.quote!==official.quote ||
     typeof value!=="string" || value.length>2048 || /[\\\s\x00-\x1f\x7f]/.test(value))return null;
  const authority=value.match(/^https:\/\/([a-zA-Z0-9.-]+)(?::443)?(?:[/?]|$)/);
  if(!authority)return null;
  const host=authority[1].toLowerCase(),labels=host.split("."),suffix=labels.at(-1);
  if(host.length>253 || labels.length<2 || !/^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(suffix) ||
     labels.some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
     /^(localhost|local|internal|invalid|test|onion|home|lan|arpa|example|corp|intranet)$/.test(suffix))return null;
  // Never turn alternate paths, subdomains or imitations of the two official hosts into copies.
  if(/(?:fcaorguk|legislationgovuk)/.test(host.replace(/[.-]/g,"")))return null;
  try{
    const url=new URL(value);
    return url.hostname===host && !url.hash ? url : null;
  }catch{return null}
}

function setupRegulations(){
  const region=$("jurisdiction"),button=$("findRegulations"),results=$("regulationResults");
  const officialPages=new Set([
    "https://handbook.fca.org.uk/handbook/icobs8/icobs8s1",
    "https://www.legislation.gov.uk/ukpga/2015/4/section/13A"
  ]);
  const messages={
    preview:"Regulation lookup is offline in preview.",
    needs_jurisdiction:"Choose a jurisdiction first.",
    unsupported:"Only the United Kingdom is supported.",
    unavailable:"Lookup unavailable. Try again later or continue without it.",
    none:"No verified passages were found. Relevant rules may still apply."
  };
  if(preview){
    region.disabled=button.disabled=true;
    results.textContent=messages.preview;
    return;
  }
  let revision=0;
  region.onchange=()=>{
    revision++;
    results.textContent="";
    button.disabled=region.value!=="GB";
  };
  button.onclick=async()=>{
    if(button.disabled||region.value!=="GB")return;
    const request=++revision;
    const current=()=>request===revision && $("regulationResults")===results && region.value==="GB";
    region.disabled=button.disabled=true;
    results.textContent="Looking for public sources…";
    try{
      const data=await post("/api/regulations",{jurisdiction:"GB"});
      if(!current())return;
      if(data?.status!=="found"){
        results.textContent=Object.hasOwn(messages,data?.status)?messages[data.status]:messages.unavailable;
        return;
      }
      const [first,second]=Array.isArray(data.sources)?data.sources:[];
      const official=source=>source?.provenance==="official" && officialPages.has(source.url) &&
        [source.title,source.quote].every(s=>typeof s==="string"&&s.trim());
      if(!official(first)){
        results.textContent=messages.none;
        return;
      }
      results.textContent="Sources for human review";
      function addSource(source,url,copy=false){
        const item=document.createElement("p"),link=document.createElement("a");
        link.href=url.href;
        link.target="_blank";
        link.rel="noopener noreferrer";
        if(copy){
          item.className="regulationCopy";
          link.textContent="Unofficial copy · "+url.hostname;
          item.append(link," · Contains the same passage as the official source above.");
        }else{
          link.textContent=source.title;
          const date=typeof source.date==="string"&&source.date.trim()||"Date unknown";
          item.append(link," · "+url.hostname+" · "+date,document.createElement("br"),"“"+source.quote+"”");
        }
        results.append(item);
      }
      addSource(first,new URL(first.url));
      if(official(second)&&second.url!==first.url)addSource(second,new URL(second.url));
      else{
        const copy=publicCopyURL(second,first);
        if(copy)addSource(second,copy,true);
      }
    }catch{
      if(current())results.textContent=messages.unavailable;
    }finally{
      region.disabled=false;
      button.disabled=region.value!=="GB";
    }
  };
}

if (preview) {
  document.querySelector("#p-teach .lede").textContent = "Follow a fictional claims clerk through the payment queue. You can edit the steps before you approve them.";
  document.querySelector("#p-teach .steps").hidden = true;
  $("upHint").textContent = "This preview uses saved steps and simulated events. Recording and browser control need the live service.";
}

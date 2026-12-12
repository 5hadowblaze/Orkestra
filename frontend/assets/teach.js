/* A capture or upload stays local until Analyse. Only the sample button loads saved steps. */
let clip=null;
function note(html,warn){
  $("teachNote").innerHTML=html?`<div class="note${warn?" warn":""}">${html}</div>`:"";
}

function beginClip(){
  // Don't let navigation revive the last walkthrough while this one is being reviewed.
  reached.delete("learned");
  learned=null;
  window.jobName="";
  $("crumb").textContent="Show the job";
  $("learnedBody").replaceChildren();
  $("captureSetup").hidden=true;
  renderMode(configuredMode);
  note("");
  clip={tracks:[],chunks:[]};
  return clip;
}

function stopCapture(c){
  clearInterval(c.timer);
  if(c.recorder?.state==="recording")c.recorder.stop();
  for(const track of c.tracks)track.stop();
  $("recbar").classList.remove("on");
}

function discardClip(){
  const old=clip;
  clip=null;
  if(!old)return;
  stopCapture(old);
  if(old.url){
    const player=$("clipPlayer");
    player.pause();
    player.removeAttribute("src");
    player.load();
    URL.revokeObjectURL(old.url);
  }
  $("clipReview").hidden=true;
  $("captureSetup").hidden=false;
  $("teachActions").style.display="flex";
  note("");
}

function captureFailed(c,message){
  if(clip!==c)return;
  discardClip();
  note(message,true);
}

async function recordScreen(){
  if(clip||preview)return;
  if(!navigator.mediaDevices?.getDisplayMedia||!window.MediaRecorder){
    note("This browser cannot record the screen. Use a desktop browser with screen sharing or upload a video.",true);
    return;
  }
  const c=beginClip();
  note("Choose a screen or tab to share.");
  try{
    const display=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:15},audio:false});
    if(clip!==c){display.getTracks().forEach(t=>t.stop());return}
    c.tracks=display.getTracks();
    const screen=display.getVideoTracks()[0];
    if(screen?.readyState!=="live")throw Error();
    screen.onended=()=>{
      if(clip!==c)return;
      if(c.recorder)stopCapture(c);
      else captureFailed(c,"Screen sharing ended before recording started. Try again.");
    };
    if($("recordMic").checked){
      note("Allow microphone access to include your narration.");
      try{
        const mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        if(clip!==c){mic.getTracks().forEach(t=>t.stop());return}
        c.tracks.push(...mic.getTracks());
        c.mic=mic.getAudioTracks()[0];
      }catch{
        // Permission is optional. The recording bar and review identify silent clips.
      }
    }
    if(screen.readyState!=="live")throw Error();
    const recorder=new MediaRecorder(new MediaStream(c.tracks));
    c.recorder=recorder;
    recorder.ondataavailable=e=>{if(clip===c&&e.data.size)c.chunks.push(e.data)};
    recorder.onerror=()=>captureFailed(c,"The recording failed. Record again or upload a video.");
    recorder.onstop=()=>{
      if(clip!==c)return;
      stopCapture(c);
      const video=new Blob(c.chunks,{type:recorder.mimeType||c.chunks[0]?.type});
      c.chunks=[];
      reviewClip(c,video);
    };
    recorder.start();
    const start=Date.now();
    const tick=()=>{
      const seconds=Math.floor((Date.now()-start)/1000);
      $("recText").textContent=`Recording · ${seconds}s · ${c.mic?.readyState==="live"?"Microphone on":"Screen only"}`;
      if(seconds>=600)stopCapture(c);
    };
    tick();
    c.timer=setInterval(tick,500);
    $("recbar").classList.add("on");
    note($("recordMic").checked&&!c.mic?"Microphone unavailable. Recording the screen only.":"",true);
  }catch{
    captureFailed(c,"Recording could not start. Check screen sharing permission and try again, or upload a video.");
  }
}

function mediaReady(video,event){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(fail,15000);
    function done(){
      clearTimeout(timer);
      video.removeEventListener(event,ok);
      video.removeEventListener("error",fail);
      video.removeEventListener("emptied",fail);
    }
    function ok(){done();resolve()}
    function fail(){done();reject(Error("Video unavailable"))}
    video.addEventListener(event,ok);
    video.addEventListener("error",fail);
    video.addEventListener("emptied",fail);
  });
}

async function seek(video,time){
  if(video.currentTime===time&&video.readyState>=2)return;
  const ready=mediaReady(video,"seeked");
  video.currentTime=time;
  await ready;
}

async function reviewClip(c,video){
  if(!video.size)return captureFailed(c,"Nothing was recorded. Try a longer recording or choose another video.");
  const player=$("clipPlayer");
  note("Preparing your local preview…");
  try{
    c.video=video;
    c.url=URL.createObjectURL(video);
    player.src=c.url;
    await mediaReady(player,"loadeddata");
    if(clip!==c)return;
    // Browser-recorded WebM can omit the duration. Seek to the end to build a timeline.
    if(!Number.isFinite(player.duration)){
      await seek(player,1e7);
      if(clip!==c)return;
      await seek(player,0);
    }
    if(!player.videoWidth||!Number.isFinite(player.duration)||player.duration<=0)throw Error();
    if(clip!==c)return;
    const sound=c.recorder?(c.mic?"Microphone included.":"Screen only."):"";
    const limit=player.duration>600?" Only the first 10 minutes will be analysed.":"";
    $("clipInfo").textContent=`${sound} Review locally before sending selected frames and any audio for analysis.${limit}`.trim();
    $("clipReview").hidden=false;
    $("analyseClip").disabled=false;
    $("analyseClip").textContent="Analyse recording";
    note("");
  }catch{
    captureFailed(c,"This clip could not be played. Record again or upload a playable MP4 or WebM video.");
  }
}

$("recBtn").onclick=recordScreen;
$("doneBtn").onclick=()=>{if(clip?.recorder)stopCapture(clip)};
$("discardClip").onclick=discardClip;
$("retakeClip").onclick=()=>{discardClip();recordScreen()};
$("savedBtn").onclick=()=>$("upFile").click();
$("upFile").onchange=e=>{
  const file=e.target.files[0];
  e.target.value="";
  if(file&&!clip&&!preview)reviewClip(beginClip(),file);
};
window.addEventListener?.("pagehide",discardClip);

async function readFrames(video,c){
  const canvas=document.createElement("canvas"),small=document.createElement("canvas");
  canvas.width=Math.min(1100,video.videoWidth);
  canvas.height=Math.max(1,Math.round(video.videoHeight*canvas.width/video.videoWidth));
  small.width=32;small.height=18;
  const ctx=canvas.getContext("2d"),thumb=small.getContext("2d",{willReadFrequently:true});
  const duration=Math.min(video.duration,600),count=Math.min(150,Math.ceil(duration*1.5));
  let last="",frames=[];
  for(let i=0;i<count;i++){
    await seek(video,(i+.5)*duration/count);
    if(clip!==c)throw Error();
    thumb.drawImage(video,0,0,32,18);
    const pixels=thumb.getImageData(0,0,32,18).data;
    let signature="";
    for(let j=0;j<pixels.length;j+=4){
      signature+=String.fromCharCode((pixels[j]>>4)*256+(pixels[j+1]>>4)*16+(pixels[j+2]>>4));
    }
    if(signature!==last){
      last=signature;
      ctx.drawImage(video,0,0,canvas.width,canvas.height);
      frames.push(canvas.toDataURL("image/jpeg",.7));
    }
  }
  if(!frames.length)throw Error();
  return frames.length<=12?frames:Array.from({length:12},(_,i)=>frames[Math.round(i*(frames.length-1)/11)]);
}

// The existing recording API expects mono 16 kHz PCM wrapped in a WAV file.
async function readAudio(file){
  const AC=window.AudioContext||window.webkitAudioContext;
  const ctx=new AC();
  let buf;
  try{buf=await ctx.decodeAudioData(await file.arrayBuffer())}
  finally{await ctx.close()}
  const n=Math.min(Math.floor(buf.duration*16000),16000*600);
  const off=new OfflineAudioContext(1,n,16000),src=off.createBufferSource();
  src.buffer=buf;src.connect(off.destination);src.start();
  const pcm=(await off.startRendering()).getChannelData(0);
  const wav=new DataView(new ArrayBuffer(44+pcm.length*2));
  const w=(o,t)=>{for(let i=0;i<t.length;i++)wav.setUint8(o+i,t.charCodeAt(i))};
  w(0,"RIFF");wav.setUint32(4,36+pcm.length*2,true);w(8,"WAVEfmt ");
  wav.setUint32(16,16,true);wav.setUint16(20,1,true);wav.setUint16(22,1,true);
  wav.setUint32(24,16000,true);wav.setUint32(28,32000,true);
  wav.setUint16(32,2,true);wav.setUint16(34,16,true);w(36,"data");wav.setUint32(40,pcm.length*2,true);
  for(let i=0;i<pcm.length;i++)wav.setInt16(44+i*2,Math.max(-1,Math.min(1,pcm[i]))*32767,true);
  const bytes=new Uint8Array(wav.buffer);
  let bin="";
  for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(bin);
}

$("analyseClip").onclick=async()=>{
  const c=clip,button=$("analyseClip");
  if(!c?.video||button.disabled)return;
  button.disabled=true;
  const player=$("clipPlayer");
  player.pause();
  note("Reading your clip…");
  try{
    const frames=await readFrames(player,c);
    if(clip!==c)return;
    await seek(player,0);
    let audio="";
    if(c.mic||!c.recorder)audio=await readAudio(c.video).catch(()=>"");
    if(clip!==c)return;
    note(`Analysing ${frames.length} screens${audio?" with audio":" without audio"}…`);
    await loadWalkthrough({frames,audio,narration:"",origin:c.recorder?"recording":"upload"},c);
  }catch{
    if(clip===c)note("Could not read this clip. Try again or record a new walkthrough.",true);
  }finally{
    if(clip===c){button.disabled=false;button.textContent="Retry analysis"}
  }
};

window.sample=()=>{if(!clip)return loadWalkthrough()};

async function loadWalkthrough(recording,owner){
  $("teachActions").style.display="none";
  if(!recording)note("Loading the sample walkthrough…");
  const retry=recording?"The recording could not be sent.":"The sample could not be loaded.";
  const r=await post(recording?"/api/recording":"/api/saved-recording",recording).catch(()=>null);
  if(owner&&owner!==clip)return;
  $("teachActions").style.display="flex";
  if(!r?.ok)return note(esc(r?.error||retry+" Check the connection and try again."),true);
  const steps=r.learned?.steps;
  if(!Array.isArray(steps)||!steps.some(step=>typeof step==="string"&&step.trim())){
    return note(recording?"No steps were found. Retry analysis or record again.":"The sample has no steps. Try loading it again.",true);
  }
  if(owner)discardClip();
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
     <div class="actions" id="learnedActions"><button class="primary" id="okBtn">Yes, these steps are right</button><button id="againBtn">${preview?"Back to sample":"Record again"}</button></div><div id="runNote" role="alert"></div>`;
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


if (preview) {
  document.querySelector("#p-teach .lede").textContent = "Follow a fictional claims clerk through the payment queue. You can edit the steps before you approve them.";
  document.querySelector("#p-teach .steps").hidden = true;
  $("upHint").textContent = "This preview uses saved steps and simulated events. Recording and browser control need the live service.";
}

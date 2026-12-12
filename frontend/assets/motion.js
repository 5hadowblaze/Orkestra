// Motion only: staggered reveals, counting numbers and highlights when something changes.
// It never clicks, posts or changes what a page says, so the flow and its rules are untouched.
(function(){
  if(matchMedia("(prefers-reduced-motion:reduce)").matches)return;
  const main=document.querySelector("main");

  // Landing: reveal the heading and cards as they scroll into view.
  const seen=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("mx-seen");seen.unobserve(e.target)}}),{threshold:.15});
  document.querySelectorAll("#welcome .how h2,.hc").forEach((el,i)=>{el.style.setProperty("--i",i%3);seen.observe(el)});

  // Count a number up from its last value, keeping any text around it ("4 of 4", "$1,200").
  const last=new Map();   // keyed by page and label, so a re-rendered tile keeps counting from its old value
  const keyOf=el=>{const pg=el.closest(".page");return (pg?pg.id:"")+"|"+(el.nextElementSibling?el.nextElementSibling.textContent:"")+"|"+[...el.parentElement.parentElement.children].indexOf(el.parentElement)};
  const busy=new WeakSet();
  function count(el){
    const key=keyOf(el);
    const text=el.textContent,m=text.match(/-?[\d,]*\.?\d+/);if(!m)return;
    const to=parseFloat(m[0].replace(/,/g,"")),from=last.has(key)?last.get(key):0;last.set(key,to);
    if(from===to||!isFinite(to))return;
    const dec=(m[0].split(".")[1]||"").length,pre=text.slice(0,m.index),post=text.slice(m.index+m[0].length),t0=performance.now(),d=700;
    el.classList.remove("mx-pop");void el.offsetWidth;el.classList.add("mx-pop");
    busy.add(el);
    (function step(now){const k=Math.min(1,(now-t0)/d),v=from+(to-from)*(1-Math.pow(1-k,3));
      el.textContent=pre+v.toLocaleString("en-US",{minimumFractionDigits:dec,maximumFractionDigits:dec})+post;
      if(k<1&&el.isConnected)requestAnimationFrame(step);else{el.textContent=text;el.dataset.mxv=text;busy.delete(el)}})(t0);
  }
  const NUMS=".ws-stats strong,.pair strong,.tally strong,.kpi strong,#workBody strong";

  // Rows and cards that appear get a short stagger. Rows whose content changes get a brief highlight.
  function reveal(list){let i=0;list.forEach(el=>{if(el.dataset.mx)return;el.dataset.mx="1";el.style.setProperty("--i",Math.min(i++,14));el.classList.add("mx-in")})}
  const rowsSeen=new WeakMap();
  function sweep(){
    const page=main.querySelector(".page.on");if(!page)return;
    reveal(page.querySelectorAll(".ws-stats>div,.ws-table tbody tr,#learnedBody li,#learnedBody .step,#workBody table tbody tr,#workBody .pair>div"));
    page.querySelectorAll(NUMS).forEach(el=>{if(!busy.has(el)&&el.dataset.mxv!==el.textContent){el.dataset.mxv=el.textContent;count(el)}});
    page.querySelectorAll(".ws-table tbody tr").forEach(tr=>{const key=tr.textContent,prev=rowsSeen.get(tr);
      if(prev!==undefined&&prev!==key){tr.classList.remove("mx-flash");void tr.offsetWidth;tr.classList.add("mx-flash")}rowsSeen.set(tr,key)});
  }
  let queued=false;
  new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sweep()})}})
    .observe(main,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["class"]});
})();

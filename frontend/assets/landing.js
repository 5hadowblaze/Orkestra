// Only the illustration changes here. Recording and work still start inside the app.
(() => {
  const story = document.querySelector("#how .walkthrough");
  const approval = document.getElementById("approval");
  const outcome = story.querySelector(".outcome");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const replay = document.getElementById("replayStory");

  function showAction() {
    const yes = approval.checked;
    approval.nextElementSibling.textContent = yes ? "Approved" : "Pending";
    outcome.classList.toggle("approved", yes);
    outcome.querySelector("strong").textContent = yes ? "Set up access" : "Ask the manager";
    outcome.querySelector("path").setAttribute("d", yes ? "m4 12 5 5L20 6" : "M20 18v-3q0-5-5-5H4m6-6-6 6 6 6");
  }
  approval.addEventListener("change", showAction);
  showAction();

  const tasks = document.getElementById("tasks");
  function estimate() {
    const minutes = Number(tasks.value) * (10 - 4);
    const hours = minutes / 60;
    document.getElementById("taskCount").textContent = tasks.value;
    document.getElementById("hours").value = hours + (hours === 1 ? " hour" : " hours");
    tasks.style.setProperty("--volume", tasks.value + "%");
  }
  tasks.addEventListener("input", estimate);
  estimate();

  // Carry a copy of each example icon through the conductor. The original
  // cards stay readable and the approval switch never moves under the pointer.
  const sources = [".sheet-file span", ".spoken svg", ".message > span"];
  const rows = story.querySelectorAll(".task");
  const hub = story.querySelector(".transfer img");
  function stop() {
    story.classList.remove("playing");
    story.querySelectorAll(".token").forEach(el => el.remove());
    story.getAnimations({subtree:true}).forEach(animation => animation.cancel());
  }
  function play() {
    if (motion.matches || !story.getClientRects().length) return;
    stop();
    const bounds = story.getBoundingClientRect();
    function position(el, scale) {
      const box = el.getBoundingClientRect();
      const x = box.left - bounds.left + box.width / 2;
      const y = box.top - bounds.top + box.height / 2;
      return `translate(${x}px,${y}px) scale(${scale})`;
    }
    const via = position(hub, .4);
    const paths = sources.map((selector, i) => {
      const source = story.querySelector(selector);
      const target = rows[i].querySelector(".symbol");
      return {source, from:position(source, .75), to:position(target.getClientRects().length ? target : rows[i], 1)};
    });
    paths.forEach(({source, from, to}, i) => {
      const token = document.createElement("span");
      token.className = "token";
      token.setAttribute("aria-hidden", "true");
      token.append(source.cloneNode(true));
      story.append(token);
      const delay = 400 + i * 450;
      const flight = token.animate([
        {transform:from, opacity:0},
        {transform:from, opacity:1, offset:.12},
        {transform:via, opacity:1, offset:.52},
        {transform:to, opacity:1, offset:.9},
        {transform:to, opacity:0}
      ], {duration:1300, delay, easing:"ease-in-out"});
      flight.onfinish = () => token.remove();
      rows[i].animate([
        {opacity:.64, transform:"translateY(6px)"},
        {opacity:1, transform:"translateY(-3px)", offset:.7},
        {opacity:1, transform:"none"}
      ], {duration:400, delay:delay+1020, fill:"backwards"});
    });
    story.classList.add("playing");
  }
  replay.addEventListener("click", play);
  motion.addEventListener("change", stop);
  story.addEventListener("focusin", stop);
  story.addEventListener("pointerdown", stop);
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      play();
    }, {threshold:.35});
    observer.observe(story);
  }
})();

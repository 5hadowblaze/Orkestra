// Start motion at the event that changes the UI. Polls and DOM replacements aren't events.
globalThis.deskMotion = (() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const active = new Set();
  reduced.addEventListener("change", () => {
    if (reduced.matches) for (const animation of active) animation.cancel();
  });

  function play(element, frames, duration, delay = 0) {
    if (reduced.matches || !element?.animate) return;
    const animation = element.animate(frames, {duration, delay, fill: "backwards", easing: "cubic-bezier(.2,.8,.2,1)"});
    active.add(animation);
    animation.onfinish = animation.oncancel = () => active.delete(animation);
  }

  function enter(element, delay = 0, distance = 8, duration = 240) {
    play(element, [
      {opacity: 0, translate: `0 ${distance}px`},
      {opacity: 1, translate: "0 0"}
    ], duration, delay);
  }

  // Let bursts share one emphasis. A count is always the actual value.
  function highlight(element) {
    if (element.getAnimations().length) return;
    play(element, [{scale:"1.09", opacity:.72}, {scale:1, opacity:1}], 210);
  }

  const shownSteps = new WeakSet();
  function page(section) {
    // Keep the shell anchored. Move the whole map with its SVG so coordinates stay local.
    let delay = 0;
    for (const part of section.children) {
      if (part.hidden) continue;
      if (part.classList.contains("two")) {
        enter(part.firstElementChild, delay);
        enter(part.lastElementChild, delay + 36);
      } else {
        enter(part, delay, delay ? 10 : 6);
      }
      delay = Math.min(108, delay + 36);
    }
    const steps = section.querySelector("#stepList");
    if (steps && !shownSteps.has(steps)) {
      shownSteps.add(steps);
      [...steps.children].forEach((row, i) => enter(row, 80 + Math.min(i, 5) * 21, 6));
    }
  }

  if (!reduced.matches && "IntersectionObserver" in window) {
    const cards = new IntersectionObserver(entries => {
      let delay = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        cards.unobserve(entry.target);
        enter(entry.target, delay, 18, 360);
        delay = Math.min(delay + 50, 100);
      }
    });
    document.querySelectorAll("#welcome .hc").forEach(card => cards.observe(card));
  }
  return {enter, page, reduced, highlight};
})();

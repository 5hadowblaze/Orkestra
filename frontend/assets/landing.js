// A local illustration of the sample approval rule. Never submit a desk decision here.
(() => {
  const how = document.getElementById("how");
  const result = how.querySelector(".outcome");
  // Let phone visitors reach the example before the cursor moves.
  const walkthrough = how.querySelector(".walkthrough");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      walkthrough.classList.add("playing");
      observer.disconnect();
    }, {threshold: 0.4});
    observer.observe(walkthrough);
  }

  function showOutcome() {
    const approved = how.querySelector("input:checked").value === "approved";
    result.classList.toggle("is-paid", approved);
    result.querySelector("span").textContent = approved ? "✓" : "↩";
    result.querySelector("strong").textContent = approved ? "Payment issued" : "Sent back to the team";
    result.querySelector("small").textContent = approved
      ? "The team approved this payment."
      : "No approval yet, so nothing is paid.";
  }
  how.addEventListener("change", showOutcome);
  showOutcome();
})();

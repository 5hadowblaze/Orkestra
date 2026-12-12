"""In-browser decisions with intercepted requests, local oscillators and a synthetic voice."""
from pathlib import Path
from urllib.parse import urlsplit

import pytest

pw = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parents[2] / "frontend"
QUESTION = "Hold these payments for a human review?"
ORIGIN = "https://offline.invalid"

INSTRUMENT = """
window.notes = [];
window.fades = [];
const ramp = AudioParam.prototype.linearRampToValueAtTime;
AudioParam.prototype.linearRampToValueAtTime = function(value, time) {
  if (value === 0) fades.push(time);
  return ramp.call(this, value, time);
};
const make = AudioContext.prototype.createOscillator;
AudioContext.prototype.createOscillator = function() {
  const osc = make.call(this);
  notes.push(osc);
  osc.addEventListener("ended", () => osc.finished = true);
  return osc;
};
window.spoken = [];
Object.defineProperty(window, "speechSynthesis", {value:{
  getVoices:()=>[{lang:"en-GB", localService:true}],
  speak:line=>spoken.push(line.text), cancel:()=>spoken.push("cancelled")
}});
window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
Object.defineProperty(navigator, "mediaDevices", {value:undefined});
"""


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        try:
            instance = playwright.chromium.launch()
        except pw.Error as error:
            if "Executable doesn't exist" in str(error):
                pytest.skip("Install Chromium to rehearse the clarification")
            raise
        yield instance
        instance.close()


@pytest.fixture
def desk(browser):
    page = browser.new_page(service_workers="block")
    page.add_init_script(INSTRUMENT)
    page.set_default_timeout(10000)
    html = (ROOT / "index.html").read_text().replace("__PREVIEW__", "0")
    for name in ("teach", "check", "work", "workspace"):
        html = html.replace(f"<!-- {name} -->", (ROOT / f"{name}.html").read_text())
    state = dict(run=8, waiting=True, question=QUESTION)
    posts, errors = [], []

    def serve(route):
        req = route.request
        path = urlsplit(req.url).path
        if not req.url.startswith(ORIGIN + "/"):
            return route.abort()
        if req.method == "POST":
            posts.append((path, req.post_data_json))
            return route.fulfill(json={"ok": True, "rule_on": req.post_data_json.get("decision") == "yes"})
        if path == "/app":
            return route.fulfill(content_type="text/html", body=html)
        if path.startswith("/assets/"):
            return route.fulfill(path=ROOT / path[1:])
        if path == "/api/question":
            return route.fulfill(json=state)
        if path == "/api/board":
            return route.fulfill(json=dict(state, entries=[], running=False))
        return route.fulfill(json={})

    page.on("pageerror", lambda error: errors.append(error))
    page.route("**/*", serve)
    page.goto(ORIGIN + "/app")
    page.keyboard.press("Tab")  # Unlock Web Audio without waiting on the hero animation.
    page.evaluate("""question => {
      go("check"); run=8; resetRun();
      window.ask = () => apply({kind:"question", agent:"questioner", text:question, plain:question, t:1});
      learned = {origin:"sample"};
    }""", QUESTION)
    yield page, state, posts
    page.close()
    assert not errors


def incoming(page):
    page.evaluate("ask()")
    pw.expect(page.locator("#clarification")).to_be_visible()
    page.wait_for_function("notes.length === 14")
    assert page.evaluate("notes.slice(0,3).map(n=>n.frequency.value)") == [1175, 1568, 523]


@pytest.mark.parametrize("choice", ["yes", "no"])
def test_pickup_and_explicit_choice(desk, choice):
    page, state, posts = desk
    if choice == "no":
        page.set_viewport_size({"width": 375, "height": 760})
        page.emulate_media(reduced_motion="reduce")
    incoming(page)
    card = page.locator("#clarification")
    assert card.evaluate("el=>el.getAnimations({subtree:true}).length > 0") == (choice == "yes")
    question = page.locator("#storyAsk h2").inner_text()
    pw.expect(page.locator("#clarificationToast")).to_contain_text(question)
    page.get_by_role("button", name="Pick up").press("Enter")
    page.wait_for_function("notes.every(n=>n.finished)")
    assert page.evaluate("fades.length") == 1
    assert page.evaluate("spoken") == [question]
    pw.expect(card.locator("p")).to_have_text(question)
    assert not posts
    card.locator(f'[data-choice="{choice}"]').dblclick(force=True)
    pw.expect(page.locator("#storyAsk .banner")).to_be_visible()
    assert [(p, data["run"], data["decision"]) for p, data in posts] == [("/api/answer", 8, choice)]


@pytest.mark.parametrize("action", ["decline", "mute", "reset", "other_tab", "escape"])
def test_stop_and_no_replay(desk, action):
    page, state, posts = desk
    incoming(page)
    page.evaluate("decision()")
    page.get_by_role("button", name="Dismiss notification").click()
    if action == "other_tab":
        state["run"] = 9
        page.evaluate("watching=true; poll()")
    elif action == "reset":
        page.evaluate("resetRun()")
    elif action == "decline":
        page.get_by_role("button", name="Decline", exact=True).click()
    else:
        if action == "mute":
            page.get_by_role("button", name="Mute sound").click()
            page.wait_for_function("notes.every(n=>n.finished)")
        page.keyboard.press("Escape")
    page.wait_for_function("notes.every(n=>n.finished)")
    pw.expect(page.locator("#clarification")).to_have_count(0)
    page.evaluate("ask(); offerCall(8)")
    assert page.evaluate("notes.length") == 14
    assert not posts


def test_voice_is_opt_in_and_can_only_highlight(desk):
    page, state, posts = desk
    page.evaluate("""window.OrkestraVoice = {
      available:async()=>true,
      async start(opts) {
        window.voice = opts;
        opts.onTranscript("Yes", "user");
        opts.onChoice("yes");
        return {stop:()=>window.stopped=true};
      }
    }""")
    incoming(page)
    page.locator(".pickup").click()
    assert not page.evaluate("!!window.voice")
    page.locator(".call-opt-in button").click()
    pw.expect(page.locator(".call-transcript")).to_have_text("You · Yes")
    pw.expect(page.locator(".proposed")).to_have_text("Yes, approve")
    page.locator(".cancel").click()
    assert page.evaluate("voice.signal.aborted && stopped")
    assert not posts


@pytest.mark.parametrize("unavailable", [{"waiting": False}, {"run": 7}, {"question": "Earlier question"}])
def test_only_the_current_waiting_question_rings(desk, unavailable):
    page, state, posts = desk
    state.update(unavailable)
    page.evaluate("ask(); offerCall(8)")
    pw.expect(page.locator("#phoneOption")).to_contain_text("unavailable")
    pw.expect(page.locator("#clarification")).to_have_count(0)
    assert not page.evaluate("notes.length") and not posts


def test_voice_failure_keeps_manual_choices_and_replay_quiet(desk):
    page, state, posts = desk
    page.evaluate("""window.OrkestraVoice = {
      available:async()=>true, start:async()=>{throw Error("offline")}
    }""")
    incoming(page)
    page.locator(".decline").click()
    page.locator("#voiceBtn").click()
    page.locator(".call-opt-in button").click()
    pw.expect(page.locator("#clarification")).to_contain_text("Choose on screen")
    pw.expect(page.locator(".call-choices")).to_be_visible()
    assert page.evaluate("notes.length") == 14 and not posts


def test_reload_does_not_ring_and_a_fresh_muted_run_stays_silent(desk):
    page, state, posts = desk
    incoming(page)
    page.locator(".call-mute").click()
    page.reload()
    page.keyboard.press("Tab")
    page.evaluate("""question => {
      run=8; go("check"); resetRun(); S.question=question; decision();
    }""", QUESTION)
    pw.expect(page.locator("#phoneOption")).to_contain_text("unavailable")
    page.evaluate("navigator.locks.request('orkestra.clarification', () => {})")
    pw.expect(page.locator("#clarification")).to_have_count(0)
    state["run"] = 9
    page.evaluate("run=9; decision()")
    pw.expect(page.locator(".call-mute")).to_have_attribute("aria-pressed", "true")
    page.locator(".pickup").click()
    assert page.evaluate("!spoken.length && !notes.length") and not posts

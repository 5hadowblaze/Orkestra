"""Offline only. Exercise native browser recording with a canvas and a generated tone."""
import base64
import io
import wave
from pathlib import Path
from urllib.parse import urlsplit

import pytest

pw = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parents[2] / "frontend"

CAPTURE = """
window.tracks = [];
window.revoked = [];
const revoke = URL.revokeObjectURL.bind(URL);
URL.revokeObjectURL = url => { revoked.push(url); revoke(url) };
Object.defineProperty(navigator, "mediaDevices", {value:{
  async getDisplayMedia() {
    if(window.deny) throw new DOMException("Cancelled", "NotAllowedError");
    const canvas = document.createElement("canvas");
    canvas.width=320; canvas.height=180;
    const ctx = canvas.getContext("2d"), stream = canvas.captureStream(12);
    const [track] = stream.getVideoTracks();
    window.displayTrack=track;
    tracks.push(track);
    let x=0;
    const draw=()=>{
      ctx.fillStyle=window.colour; ctx.fillRect(0,0,320,180);
      ctx.fillStyle="white"; ctx.fillRect(x++ % 320,140,12,12);
      if (track.readyState==="live") requestAnimationFrame(draw);
    };
    draw();
    return stream;
  },
  async getUserMedia() {
    if(window.denyMic) throw new DOMException("Blocked", "NotAllowedError");
    const ctx = new AudioContext(), tone=ctx.createOscillator();
    const output=ctx.createMediaStreamDestination();
    tone.connect(output); tone.start();
    tracks.push(...output.stream.getTracks());
    return output.stream;
  }
}});
"""


@pytest.fixture
def browser():
    with pw.sync_playwright() as playwright:
        try:
            instance = playwright.chromium.launch()
        except pw.Error as error:
            if "Executable doesn't exist" in str(error):
                pytest.skip("Install Playwright Chromium to exercise screen recording")
            raise
        yield instance
        instance.close()


def test_recording_review(browser):
    page = browser.new_page(service_workers="block", reduced_motion="reduce")
    page.set_default_timeout(5000)
    page.add_init_script(CAPTURE)
    requests, errors, pending = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    html = (ROOT / "index.html").read_text().replace("__PREVIEW__", "0")
    for feature in ("teach", "check", "work", "workspace"):
        if (ROOT / f"{feature}.html").exists():
            html = html.replace(f"<!-- {feature} -->", (ROOT / f"{feature}.html").read_text())

    def respond(route):
        url = urlsplit(route.request.url)
        if url.hostname != "offline.invalid":
            return route.abort()
        if url.path == "/app":
            return route.fulfill(body=html, content_type="text/html")
        if url.path.startswith("/assets/"):
            return route.fulfill(path=ROOT / url.path.lstrip("/"))
        if url.path == "/api/status":
            return route.fulfill(json={"model": "live"})
        requests.append(url.path)
        if url.path == "/api/recording":
            pending.append(route)
        elif url.path == "/api/confirm-steps":
            route.fulfill(json={"ok": True, "steps": route.request.post_data_json["steps"]})
        else:
            route.abort()

    def analyse():
        page.click("#analyseClip")
        for _ in range(200):
            if pending:
                return pending.pop()
            page.wait_for_timeout(25)
        pytest.fail(page.inner_text("#teachNote"))

    page.route("**/*", respond)
    page.goto("https://offline.invalid/app")
    page.evaluate('go("teach")')
    page.check("#recordMic")
    for index, colour in enumerate(("red", "blue")):
        page.evaluate("colour => { window.colour=colour }", colour)
        if index:
            page.uncheck("#recordMic")
        page.click("#recBtn")
        page.wait_for_selector("#doneBtn")
        page.wait_for_timeout(1350)
        if index:
            page.evaluate("displayTrack.stop(); displayTrack.dispatchEvent(new Event('ended'))")
        else:
            page.click("#doneBtn")
        page.wait_for_selector("#clipPlayer")
        assert not pending
        assert page.evaluate("tracks.every(t=>t.readyState==='ended')")
        assert page.eval_on_selector("#clipPlayer", "v=>v.controls && v.duration>0 && isFinite(v.duration)")
        page.eval_on_selector("#clipPlayer", "v=>v.play()")
        page.wait_for_function("document.querySelector('#clipPlayer').currentTime > 0.1")
        colour_pixel = page.eval_on_selector("#clipPlayer", """async v=>{
            v.pause();
            await new Promise(resolve=>{ v.onseeked=resolve; v.currentTime=v.duration/2 });
            const ctx=document.createElement('canvas').getContext('2d');
            ctx.drawImage(v,0,0); return [...ctx.getImageData(80,80,1,1).data];
        }""")
        assert colour_pixel[2*index] > 200 and colour_pixel[2-2*index] < 50
        assert not pending
        route = analyse()
        body = route.request.post_data_json
        assert body["frames"] and not body["narration"] and body["origin"] == "recording"
        assert page.evaluate("""async ([url,i])=>{
            const image=new Image(); image.src=url; await image.decode();
            const ctx=document.createElement('canvas').getContext('2d');
            ctx.drawImage(image,0,0); return ctx.getImageData(80,80,1,1).data[2*i]>200;
        }""", [body["frames"][0], index])
        if index == 0:
            with wave.open(io.BytesIO(base64.b64decode(body["audio"]))) as audio:
                assert audio.getframerate() == 16000 and audio.getnchannels() == 1
                assert audio.getnframes() > 8000 and any(audio.readframes(audio.getnframes()))
            route.abort()
            page.get_by_role("button", name="Retry analysis").wait_for()
            assert page.locator("#clipPlayer").is_visible()
            route = analyse()
        else:
            assert not body["audio"]
        step = f"Check {colour} inventory"
        route.fulfill(json={"ok": True, "learned": {"steps": [step], "job": "Review inventory"}})
        page.wait_for_selector("#stepList li")
        assert page.inner_text("#stepList li") == step
        assert page.evaluate("revoked.length") == index+1
        if not index:
            page.click("#againBtn")
    page.locator("#stepList li").fill("Check stock levels")
    page.click("#okBtn")
    page.wait_for_selector(".banner.yes")
    assert page.inner_text("#stepList li") == "Check stock levels"
    assert requests == ["/api/recording"]*3 + ["/api/confirm-steps"]
    assert not errors

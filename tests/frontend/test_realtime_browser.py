"""Offline Chromium. Replace media capture, WebRTC, audio playback and HTTP."""
from pathlib import Path
from urllib.parse import urlsplit

import pytest

pw = pytest.importorskip("playwright.sync_api")
ASSET = Path(__file__).resolve().parents[2] / "frontend/assets/realtime.js"

MOCKS = """
const aborter = new AbortController(), choices = [], transcripts = [], errors = [];
let peer, channel, handle, rejected, grant, captures = 0, delay = false;
const track = () => ({enabled:true, stop(){this.ended = true}});
const mic = track(), speaker = track();
Object.defineProperty(navigator, "mediaDevices", {value:{
  async getUserMedia({audio, video}) {
    if (!audio || video !== false) throw Error("Audio only");
    captures++;
    if (delay) await new Promise(resolve => grant = resolve);
    return {getTracks:()=>[mic], getAudioTracks:()=>[mic]};
  }
}});
window.Audio = class { async play() {} pause() {} };
window.RTCPeerConnection = class {
  constructor() { peer = this; }
  addTrack(t) { if (t.enabled || t !== mic) throw Error("Not muted"); }
  createDataChannel(label) {
    return channel = {label, sent:[], send(msg){this.sent.push(JSON.parse(msg))},
                      close(){this.closed=true;this.onclose()}};
  }
  async createOffer() { return {sdp:"synthetic offer"}; }
  async setLocalDescription() {}
  async setRemoteDescription({sdp}) {
    if (sdp !== "synthetic answer") throw Error("wrong SDP");
    this.ontrack({track:speaker, streams:[{}]});
  }
  close(){this.closed=true}
};
const emit = (type, transcript, item_id) => channel.onmessage({data: JSON.stringify({type, transcript, item_id})});
const finalQuestion = () => channel.onmessage({data: JSON.stringify({type:"response.done", response:{
  status:"completed", output:[{type:"message", role:"assistant", content:[{type:"output_audio", transcript:"Hold?"}]}]
}})});
const start = async () => {
  try {
    handle = await OrkestraVoice.start({
      run:7, signal:aborter.signal, question:"do not share",
      onTranscript:(text, role)=>transcripts.push([text,role]),
      onChoice:value=>choices.push(value), onError:message=>errors.push(message)
    });
  } catch(e) { rejected = e.name + ": " + e.message; }
};
"""


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        try:
            instance = playwright.chromium.launch()
        except pw.Error as error:
            if "Executable doesn't exist" in str(error):
                pytest.skip("Install Playwright Chromium for mocked WebRTC")
            raise
        yield instance
        instance.close()


@pytest.fixture
def voice(browser):
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(3000)
    state = dict(available=True, run=7, fail=False)
    posts, unexpected = [], []
    page.on("pageerror", lambda error: unexpected.append(str(error)))

    def route_request(route):
        request = route.request
        url = urlsplit(request.url)
        if url.hostname == "offline.invalid":
            if url.path == "/":
                return route.fulfill(content_type="text/html", headers={"Referrer-Policy": "no-referrer"},
                                     body='<script>' + MOCKS + '</script><button onclick="start()">Use voice</button><script src="/voice.js"></script>')
            if url.path == "/voice.js":
                return route.fulfill(path=ASSET)
            if url.path == "/api/realtime/available" and request.method == "GET":
                return route.fulfill(json=state)
            if url.path == "/api/realtime/session" and request.method == "POST":
                posts.append((request.headers.get("origin"), request.post_data_json))
                if state["fail"]:
                    return route.fulfill(status=502, body="private error")
                return route.fulfill(body="synthetic answer", content_type="application/sdp")
        unexpected.append(url.path)
        route.abort()

    page.route("**/*", route_request)
    page.goto("https://offline.invalid/")
    yield page, posts, state
    page.close()
    assert not unexpected


@pytest.mark.parametrize("text,proposed", [("Yes.", ["yes"]), ("NO!", ["no"]), ("Yes, or maybe no", [])])
def test_suggestion_only(voice, text, proposed):
    page, posts, _ = voice
    page.clock.install()
    assert page.evaluate("OrkestraVoice.available()")
    assert page.evaluate("captures") == 0 and not posts
    page.click("button")
    page.wait_for_function("!!handle")
    assert posts == [("https://offline.invalid", {"run": 7, "consent": True, "sdp": "synthetic offer"})]
    page.evaluate("""emit("session.created"); emit("session.created");
                     emit("response.output_audio_transcript.done", "Hold?")""")
    assert page.evaluate("channel.sent") == [{"type": "response.create"}]
    assert not page.evaluate("mic.enabled") and page.evaluate("choices") == []
    page.evaluate('finalQuestion(); emit("output_audio_buffer.stopped"); emit("output_audio_buffer.stopped")')
    assert page.evaluate("mic.enabled")
    page.evaluate('emit("input_audio_buffer.committed", null, "old"); emit("conversation.item.input_audio_transcription.completed", "yes", "old")')
    assert page.evaluate("choices") == []
    page.clock.fast_forward(5100)
    assert page.evaluate("channel.sent") == [{"type": "response.create"}, {"type": "input_audio_buffer.clear"},
                                             {"type": "input_audio_buffer.commit"}]
    assert not page.evaluate("mic.enabled")
    page.evaluate("""emit("conversation.item.input_audio_transcription.completed", "yes", "old");
                     emit("input_audio_buffer.committed", null, "reply");
                     emit("input_audio_buffer.committed", null, "other");
                     emit("conversation.item.input_audio_transcription.failed", null, "other");
                     emit("conversation.item.input_audio_transcription.completed", "yes", "other");
                     emit("conversation.item.input_audio_transcription.completed", "yes")""")
    assert page.evaluate("!choices.length && !errors.length && !peer.closed")
    page.evaluate('text => emit("conversation.item.input_audio_transcription.completed", text, "reply")', text)
    page.evaluate('emit("conversation.item.input_audio_transcription.completed", "yes", "reply"); handle.stop()')
    assert page.evaluate("transcripts") == [["Hold?", "assistant"], [text, "user"]]
    assert page.evaluate("choices") == proposed and page.evaluate("!!errors.length") == (not proposed)
    assert page.evaluate("mic.ended && speaker.ended && channel.closed && peer.closed")
    assert len(posts) == 1


def test_final_question_only_and_cancel_during_reply(voice):
    page, _, _ = voice
    page.clock.install()
    page.click("button")
    page.wait_for_function("!!handle")
    page.evaluate('emit("session.created"); finalQuestion(); emit("output_audio_buffer.stopped")')
    assert page.evaluate("transcripts") == [["Hold?", "assistant"]]
    assert page.evaluate("mic.enabled")
    page.evaluate("aborter.abort()")
    page.clock.fast_forward(31000)
    assert page.evaluate("channel.sent") == [{"type": "response.create"}, {"type": "input_audio_buffer.clear"}]
    assert page.evaluate("mic.ended && speaker.ended && channel.closed && peer.closed")
    assert page.evaluate("choices") == []


def test_no_transcript_times_out_without_a_choice(voice):
    page, _, _ = voice
    page.clock.install()
    page.click("button")
    page.wait_for_function("!!handle")
    page.evaluate('emit("session.created"); emit("output_audio_buffer.stopped")')
    page.clock.fast_forward(5100)
    page.clock.fast_forward(30000)
    assert page.evaluate("channel.sent.filter(e=>e.type==='input_audio_buffer.commit').length") == 1
    assert page.evaluate("errors.length === 1 && !mic.enabled && mic.ended && speaker.ended && peer.closed")
    assert page.evaluate("choices") == []


def test_no_capture_in_preview_disabled_or_stale(voice):
    page, posts, state = voice
    page.evaluate('document.documentElement.dataset.preview = "1"')
    assert not page.evaluate("OrkestraVoice.available()")
    page.evaluate('document.documentElement.dataset.preview = "0"')
    state["available"] = False
    assert not page.evaluate("OrkestraVoice.available()")
    state.update(available=True, run=8)
    page.click("button")
    page.wait_for_function("!!rejected")
    assert page.evaluate("captures") == 0 and not posts


def test_cancel_pending_permission(voice):
    page, posts, _ = voice
    page.evaluate("delay = true")
    page.click("button")
    page.wait_for_function("!!grant")
    page.evaluate("aborter.abort()")
    page.wait_for_function("rejected?.startsWith('AbortError')")
    page.evaluate("grant()")
    page.wait_for_function("mic.ended")
    assert not posts and page.evaluate("errors") == []


def test_rejected_offer(voice):
    page, posts, state = voice
    state["fail"] = True
    page.click("button")
    page.wait_for_function("!!rejected")
    assert "private" not in page.evaluate("rejected")
    assert page.evaluate("mic.ended && channel.closed && peer.closed")
    assert len(posts) == 1


@pytest.mark.parametrize("end", ["handle.stop()", "aborter.abort()", 'emit("error")', "speaker.onended()",
                                 'window.dispatchEvent(new Event("pagehide"))'])
def test_stop_on_disconnect(voice, end):
    page, _, _ = voice
    page.click("button")
    page.wait_for_function("!!handle")
    page.evaluate(end)
    assert page.evaluate("mic.ended && speaker.ended && channel.closed && peer.closed")
    assert page.evaluate("choices") == []

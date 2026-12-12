"""The onboarding story is illustrative and never starts a run."""
from pathlib import Path

import pytest

pw = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parents[2] / "frontend"


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        try:
            instance = playwright.chromium.launch()
        except pw.Error as error:
            if "Executable doesn't exist" in str(error):
                pytest.skip("Install Chromium to check the landing page")
            raise
        yield instance
        instance.close()


def open_story(browser, motion):
    page = browser.new_page(reduced_motion=motion)
    welcome = (ROOT / "index.html").read_text().split('<div class="app"')[0]
    page.set_content(welcome[welcome.index('<section id="welcome">'):])
    for css in ("styles", "landing"):
        page.add_style_tag(path=ROOT / "assets" / f"{css}.css")
    page.add_script_tag(path=ROOT / "assets" / "landing.js")
    return page


def test_landing_approval_and_estimate(browser):
    page = open_story(browser, "reduce")
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    assert page.locator("#replayStory").is_hidden()
    assert page.locator("#pauseHero").is_hidden()
    assert page.locator("#pauseStory").is_hidden()
    pw.expect(page.locator("#heroWires .hot")).to_have_count(5)
    approval = page.get_by_role("switch", name="Manager approval")
    for width in (1440, 901, 820, 390, 320):
        page.set_viewport_size({"width": width, "height": 800})
        assert page.locator("#welcome").evaluate("el => el.scrollWidth === el.clientWidth")
        assert not approval.is_checked()
        assert "Ask the manager" in page.locator(".outcome").inner_text()
        approval.check()
        assert "Set up access" in page.locator(".outcome").inner_text()
        approval.press("Space")
        assert not approval.is_checked()
    volume = page.get_by_role("slider", name="Tasks per week", exact=False)
    assert page.locator("#hours").inner_text() == "3 hours"
    volume.press("Home")
    assert page.locator("#hours").inner_text() == "0 hours"
    volume.press("End")
    assert page.locator("#hours").inner_text() == "10 hours"
    assert not requests
    page.close()


def test_replay_preserves_decision_and_can_be_interrupted(browser):
    page = open_story(browser, "no-preference")
    assert page.locator("#heroStage .oseat").count() == 10
    assert page.locator("#heroWires line").count() == 16
    page.get_by_role("button", name="Pause sample workflow").click()
    pw.expect(page.locator("#heroRows")).to_have_class("body orch paused")
    page.get_by_role("button", name="Play sample workflow").click()
    page.locator('a[href="#how"]').click()
    page.locator("#approval").check()
    portal = page.locator(".portal")
    for _ in range(2):
        page.locator("#replayStory").click()
        page.wait_for_function("document.querySelector('.portal').getAnimations()[0]?.playState === 'running'")
        assert portal.evaluate("el => el.getAnimations().length") == 1
        page.get_by_role("button", name="Pause onboarding animation").click()
        assert portal.evaluate("el => el.getAnimations()[0].playState") == "paused"
    assert "Set up access" in page.locator(".outcome").inner_text()
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_function("!document.querySelector('.portal').getAnimations().length")
    assert page.locator("#approval").is_checked()
    page.close()

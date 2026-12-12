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
    assert page.locator("#how button").count() == 0
    assert page.locator("#pauseHero").is_hidden()
    assert page.locator(".hc").count() == 7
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


def test_illustrations_follow_visibility_and_preserve_decision(browser):
    page = open_story(browser, "no-preference")
    page.set_default_timeout(4000)
    assert page.locator("#heroStage .oseat").count() == 10
    assert page.locator("#heroWires line").count() == 16
    page.get_by_role("button", name="Pause page animations").click()
    pw.expect(page.locator("#heroRows")).to_have_class("body orch paused")
    page.get_by_role("button", name="Play page animations").click()
    page.locator('a[href="#how"]').click()
    page.locator("#approval").check()
    for _ in range(2):
        page.wait_for_function("document.querySelector('.portal').getAnimations()[0]?.playState === 'running'")
        assert page.locator(".portal").evaluate("el => el.getAnimations().length") == 1
        page.locator(".hc").first.scroll_into_view_if_needed()
        page.wait_for_function("document.querySelector('.portal').getAnimations()[0].playState === 'paused'")
        page.wait_for_function("getComputedStyle(document.querySelector('.mscr .cur')).animationPlayState === 'running'")
        page.locator(".walkthrough").scroll_into_view_if_needed()
    assert "Set up access" in page.locator(".outcome").inner_text()
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_function("!document.querySelector('.portal').getAnimations().length")
    assert page.locator("#approval").is_checked()
    page.close()

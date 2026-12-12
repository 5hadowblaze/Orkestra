"""The welcome illustration is interactive but never starts a run."""
from pathlib import Path

import pytest

pw = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parents[2] / "frontend"


def test_landing_approval_rule():
    with pw.sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch()
        except pw.Error as error:
            if "Executable doesn't exist" in str(error):
                pytest.skip("Install Chromium to check the landing page")
            raise
        page = browser.new_page(reduced_motion="reduce")
        welcome = (ROOT / "index.html").read_text().split('<div class="app"')[0]
        page.set_content(welcome[welcome.index('<section id="welcome">'):])
        for css in ("styles", "landing"):
            page.add_style_tag(path=ROOT / "assets" / f"{css}.css")
        page.add_script_tag(path=ROOT / "assets" / "landing.js")
        requests = []
        page.on("request", lambda request: requests.append(request.url))
        for width in (1440, 820, 390, 320):
            page.set_viewport_size({"width": width, "height": 800})
            assert page.locator("#welcome").evaluate("el => el.scrollWidth === el.clientWidth")
            decision = page.get_by_role("radio", name="Under review")
            assert decision.is_checked()
            assert "Sent back" in page.locator(".outcome").inner_text()
            page.get_by_role("radio", name="Approved").check()
            assert "Payment issued" in page.locator(".outcome").inner_text()
            page.keyboard.press("ArrowRight")
            assert decision.is_checked()
            assert "nothing is paid" in page.locator(".outcome").inner_text()
        assert not requests
        browser.close()

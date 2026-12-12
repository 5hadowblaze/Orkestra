"""Exercise the actual home and Teach scripts without a server or desk."""
from pathlib import Path
from urllib.parse import urlsplit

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
                pytest.skip("Install Chromium to check home gestures")
            raise
        yield instance
        instance.close()


def home(browser, mobile=False, staging=False):
    page = browser.new_page(viewport={"width": 390 if mobile else 1440, "height": 844},
                            is_mobile=mobile, has_touch=mobile, service_workers="block")
    page.set_default_timeout(3500)
    html = (ROOT / "index.html").read_text().replace("__PREVIEW__", str(int(staging)))
    html = html.replace("__STAGING__", str(int(staging))).replace("__DESK_URL__", "")
    for name in ("teach", "check", "work", "workspace"):
        html = html.replace(f"<!-- {name} -->", (ROOT / f"{name}.html").read_text())
    writes = []

    def handle(route):
        request = route.request
        url = urlsplit(request.url)
        if url.hostname != "home.invalid":
            return route.abort()
        path = url.path
        if request.method != "GET":
            writes.append(path)
        if path == "/app":
            return route.fulfill(body=html, content_type="text/html")
        if path.startswith("/assets/"):
            return route.fulfill(path=ROOT / path[1:])
        if path == "/api/status":
            return route.fulfill(json={"model": "scripted"})
        if path == "/api/saved-recording":
            return route.fulfill(json={"ok": True, "learned": {
                "origin": "sample", "job": "Review claims", "steps": ["Read the claim"]}})
        return route.abort()

    page.route("**/*", handle)
    page.goto("https://home.invalid/app")
    button = page.get_by_role("button", name="Try now", exact=True)
    pw.expect(button).to_be_visible()
    pw.expect(page.locator("#welcome #heroTry")).to_have_count(0)
    pw.expect(page.locator("#welcome").get_by_role("button", name="Try the sample job")).to_have_count(0)
    return page, button, writes


def centre(button):
    box = button.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


@pytest.mark.parametrize("method", ["mouse", "touch", "Enter", "Space"])
def test_short_activation_keeps_teach_sample(browser, method):
    page, button, writes = home(browser, mobile=method == "touch", staging=method == "Space")
    if method == "mouse":
        button.click()
    elif method == "touch":
        button.tap()
    else:
        button.press(method)
    pw.expect(page.locator("#p-teach")).to_be_visible()
    assert not writes
    page.locator("#sampleBtn").click()
    pw.expect(page.locator("#p-learned")).to_be_visible()
    assert writes == ["/api/saved-recording"]
    page.close()


@pytest.mark.parametrize("method", ["mouse", "touch", "pen", "Enter", "Space"])
def test_hold_loads_once_before_release(browser, method):
    page, button, writes = home(browser, mobile=method == "touch", staging=method in ("touch", "Enter"))
    x, y = centre(button)
    cdp = page.context.new_cdp_session(page)
    if method == "touch":
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    elif method == "pen":
        cdp.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y,
                 "pointerType": "pen", "button": "left", "buttons": 1, "clickCount": 1})
    elif method == "mouse":
        page.mouse.move(x, y)
        page.mouse.down()
    else:
        button.focus()
        page.keyboard.down(method)
        page.keyboard.down(method)
    page.wait_for_timeout(350)
    assert not writes and button.is_visible()
    pw.expect(page.locator("#p-learned")).to_be_visible(timeout=1800)
    if method == "touch":
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    elif method == "pen":
        cdp.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y,
                 "pointerType": "pen", "button": "left", "buttons": 0, "clickCount": 1})
    elif method == "mouse":
        page.mouse.up()
    else:
        page.keyboard.up(method)
    page.wait_for_timeout(100)
    assert page.locator("#p-learned").is_visible()
    assert writes == ["/api/saved-recording"]
    page.close()

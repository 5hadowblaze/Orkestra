"""Run from the repo root. Only drive the preview process that we started."""
import subprocess
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ORIGIN = "http://127.0.0.1:8765"


def rehearse(browser, decision, totals):
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith(ORIGIN + "/") else route.abort())
    page.goto(ORIGIN + "/app")
    expect(page.locator('[data-preview="1"]')).to_have_count(1)
    page.get_by_role("button", name="Try now").click()
    page.get_by_role("button", name="Use sample walkthrough").click()
    expect(page.locator("#stepList li").first).to_be_editable()
    page.locator("#okBtn").click()
    page.get_by_role("button", name="Run Orkestra").click()
    expect(page.locator("#storyAsk")).to_contain_text("4 of 4", timeout=30000)
    expect(page.locator("#phoneOption")).to_be_empty()
    page.get_by_role("button", name=decision).click()
    page.get_by_role("button", name="Put it to work").click()
    expect(page.locator("#workRows tr")).to_have_count(0)
    page.locator("#workBtn").click()
    expect(page.locator("#workTotals strong")).to_have_text(totals, timeout=20000)
    expect(page.locator("#workRows tr")).to_have_count(24)
    expect(page.locator("#workRows tr[data-held]")).to_have_count(int(totals[2]))
    page.locator("#auditBox summary").click()
    expect(page.locator("#auditRows")).to_contain_text("Doing the job")
    assert not errors, errors
    page.close()
    print(f"{decision} passed")


def main():
    # Preview prints this line only once both loopback sockets belong to it.
    server = subprocess.Popen([sys.executable, "-m", "backend.preview"],
                              stdout=subprocess.PIPE, text=True)
    try:
        if server.stdout.readline().strip() != f"Local preview at {ORIGIN}/app":
            raise SystemExit("Could not start an isolated preview on ports 8765 and 8766.")
        # Drain Uvicorn access logs so the process cannot block on a full pipe.
        Thread(target=server.stdout.read, daemon=True).start()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            rehearse(browser, "Approve the rule", ["17", "5", "2", "0"])
            rehearse(browser, "Keep the job as taught", ["19", "5", "0", "2"])
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    main()

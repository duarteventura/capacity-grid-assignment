"""Browser end-to-end check of the capacity grid, as a manager uses it.

Runs headless Chromium against the running dev server and exits non-zero on the
first failure. Writes to the shared database (Dee's weekly hours) and puts the
seeded value back before exiting. See e2e/README.md for how to run it.
"""

import json
import socket
import sys
from urllib.parse import urlsplit, urlunsplit
from urllib.request import Request, urlopen

from playwright.sync_api import Page, expect, sync_playwright

PLANTED = "/?from=2025-12-29&to=2026-01-16"


def by_ip(url: str) -> str:
    """Vite rejects unknown Host headers, so address the server by IP."""
    parts = urlsplit(url)
    ip = socket.gethostbyname(parts.hostname)
    return urlunsplit(parts._replace(netloc=f"{ip}:{parts.port or 80}")).rstrip("/")


def row(page: Page, name: str):
    return page.locator("tbody tr", has_text=name)


def week_cells(page: Page, name: str):
    return row(page, name).locator("td.cell")


def set_hours(base: str, person_id: int, hours: float) -> None:
    req = Request(
        f"{base}/api/people/{person_id}",
        data=json.dumps({"weekly_hours": hours}).encode(),
        headers={"Content-Type": "application/json"},
        method="PATCH",
    )
    urlopen(req).read()


def step(msg: str) -> None:
    print(f"  ✓ {msg}")


def run(base: str) -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1300, "height": 900})
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        capacity_loads: list[str] = []
        page.on("request", lambda r: capacity_loads.append(r.url) if "/api/capacity" in r.url else None)

        # 1. The planted cases read correctly and over-allocation is flagged.
        page.goto(base + PLANTED, wait_until="networkidle")
        expect(page.locator(".range-note")).to_contain_text("Monday 29 Dec 2025 to Sunday 18 Jan 2026")
        expect(week_cells(page, "Ana Ferreira").nth(0)).to_have_text("56h16h over")
        expect(week_cells(page, "Ana Ferreira").nth(0)).to_have_class("cell cell-over")
        expect(week_cells(page, "Bo Lindqvist").nth(1)).to_have_text("48h8h over")
        expect(week_cells(page, "Dee Okafor").nth(1)).to_have_text("45h5h over")
        expect(week_cells(page, "Dee Okafor").nth(2)).to_have_class("cell cell-full")
        expect(week_cells(page, "Eli Nakamura").nth(1)).to_have_text("20h20h over")
        expect(week_cells(page, "Eli Nakamura").nth(0)).to_have_class("cell cell-none")
        step("planted cases: Ana 56/40, Bo 48/40, Dee 45/40, Eli 20/0 shown as over")

        # 2. Week navigation moves the whole range and the URL.
        page.get_by_role("button", name="Next week →").click()
        expect(page.locator(".range-note")).to_contain_text("Monday 5 Jan 2026 to Sunday 25 Jan 2026")
        assert "from=2026-01-05" in page.url, page.url
        page.get_by_role("button", name="← Previous week").click()
        expect(page.locator(".range-note")).to_contain_text("Monday 29 Dec 2025")
        step("next/previous week shift the range and the URL")

        # 3. Saving new hours recolours the row without refetching.
        page.wait_for_load_state("networkidle")
        loads_before = len(capacity_loads)
        row(page, "Dee Okafor").locator(".capacity-button").click()
        hours = page.get_by_label("Weekly hours for Dee Okafor")
        hours.fill("48")
        hours.press("Enter")
        expect(row(page, "Dee Okafor").locator(".capacity-button")).to_contain_text("48h")
        expect(week_cells(page, "Dee Okafor").nth(1)).to_have_text("45h3h free")
        expect(week_cells(page, "Dee Okafor").nth(1)).to_have_class("cell cell-under")
        assert len(capacity_loads) == loads_before, "save triggered a refetch"
        page.reload(wait_until="networkidle")
        expect(row(page, "Dee Okafor").locator(".capacity-button")).to_contain_text("48h")
        step("save 40→48 turns Dee's 45h green with no refetch, and survives a reload")

        # 4. A failed save keeps the stored value and says so.
        page.route(
            "**/api/people/**",
            lambda r: r.fulfill(status=500, content_type="application/json", body='{"error":"boom"}'),
        )
        row(page, "Dee Okafor").locator(".capacity-button").click()
        hours = page.get_by_label("Weekly hours for Dee Okafor")
        hours.fill("10")
        hours.press("Enter")
        expect(page.get_by_role("alert")).to_have_text(
            "Not saved. The server couldn't save it. Try again. Dee Okafor still has 48h."
        )
        expect(hours).to_have_value("10")
        expect(week_cells(page, "Dee Okafor").nth(1)).to_have_class("cell cell-under")
        page.unroute("**/api/people/**")
        hours.press("Escape")
        step("failed save keeps 48h on screen, keeps the typed 10, explains why")

        # 5. Invalid input is explained before anything is sent.
        row(page, "Dee Okafor").locator(".capacity-button").click()
        hours = page.get_by_label("Weekly hours for Dee Okafor")
        hours.fill("200")
        hours.press("Enter")
        expect(page.get_by_role("alert")).to_have_text("Must be between 0 and 168.")
        hours.press("Escape")
        step("out-of-range hours rejected with a message")

        assert not errors, f"page errors: {errors}"
        browser.close()


def main() -> int:
    base = by_ip(sys.argv[1] if len(sys.argv) > 1 else "http://web:3000")
    print(f"capacity grid e2e against {base}")
    try:
        run(base)
    finally:
        set_hours(base, 4, 40)  # Dee's seeded value
    print("all passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())

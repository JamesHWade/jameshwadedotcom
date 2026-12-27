# /// script
# requires-python = ">=3.12"
# dependencies = ["playwright", "pillow"]
# ///
"""Photograph the homepage map.

Writes the stills shown to browsers without WebGL (images/atlas-day.webp and
images/atlas-night.webp) and the social card (images/og-card.png). Run it after
moving a place or changing the terrain:

    quarto render && uv run scripts/capture-map.py

Uses the installed copy of Google Chrome.
"""

import functools
import http.server
import io
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent

# The stills keep the ground and the landmarks. Labels stay live on the page.
STILL = """
  #quarto-header, .atlas-title, .atlas-trace, .atlas-scan, .place, .water-name,
  .canoe { display: none !important; }
"""

CARD = """
  #quarto-header, .flow, .atlas-title > p, .place-text small, .canoe, .water-name {
    display: none !important; }
  .atlas { height: 630px !important; }
  .atlas-title { top: 56px !important; left: 60px !important; width: 430px !important; }
  .atlas-title h1 { font-size: 51px !important; }
  .atlas-title::after { content: "jameshwade.com"; font: 700 27px var(--sign); color: var(--s-ink); }
  .place-name { font-size: 17px !important; }
  .atlas-trace { height: 104px !important; }
"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def photograph(browser, url, css, scheme, size, scale=1):
    page = browser.new_page(
        viewport={"width": size[0], "height": size[1]},
        color_scheme=scheme,
        reduced_motion="reduce",
        device_scale_factor=scale,
    )
    page.goto(url)
    page.wait_for_selector(".atlas.is-ready")
    if page.query_selector(".atlas.no-ground"):
        raise SystemExit("Chrome could not start WebGL2, so there is no map to photograph.")
    page.add_style_tag(content=css)
    page.wait_for_function("document.fonts.status === 'loaded'")
    # The map lays itself out again when its size changes.
    page.set_viewport_size({"width": size[0] - 2, "height": size[1]})
    page.wait_for_timeout(300)
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.wait_for_timeout(1500)
    shot = page.screenshot(clip={"x": 0, "y": 0, "width": size[0], "height": size[1]})
    page.close()
    return Image.open(io.BytesIO(shot)).convert("RGB")


def main():
    handler = functools.partial(Quiet, directory=ROOT / "_site")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/index.html"

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--use-angle=default"])
        for name, scheme in {"day": "light", "night": "dark"}.items():
            still = photograph(browser, url, STILL, scheme, (1600, 1000))
            still.save(ROOT / f"images/atlas-{name}.webp", quality=80, method=6)
        card = photograph(browser, url, CARD, "light", (1200, 630))
        card.quantize(255, dither=Image.Dither.FLOYDSTEINBERG).save(
            ROOT / "images/og-card.png", optimize=True
        )
        browser.close()
    server.shutdown()

    for file in ("atlas-day.webp", "atlas-night.webp", "og-card.png"):
        print(f"images/{file}  {(ROOT / 'images' / file).stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()

"""Render the page's social preview image and PNG favicon with headless Chromium.

Run from the repository root:  uv run python paper_page/build/make_social_card.py
Outputs figures/social-card.png (the 1200 x 627 card, rendered at 2x and shrunk with a Lanczos filter, from build/social_card.html, a
text-free enlarged illustration of the visual abstract with the institutions' logos; it draws itself from its own
inline script, so it does not follow edits to js/abstract.js) and
favicon.png (64 x 64) and apple-touch-icon.png (180 x 180), both from favicon.svg. Needs the Playwright Chromium browser.
"""

import io
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

PAGE_DIR = Path(__file__).resolve().parents[1]
CARD_SIZE = {"width": 1200, "height": 627}   # LinkedIn's recommended size; fine on X and Slack too
# render at 2x, then shrink to 1x ourselves with a Lanczos filter: LinkedIn shows the card at ~550-1200 px
# and its own coarse resampling of a 2x image made the hairlines jagged, so we publish the 1x size
CARD_SCALE = 2
FAVICON_PX = 64
TOUCH_ICON_PX = 180  # iOS home screen / share sheets


def main() -> None:
    card = PAGE_DIR / "build" / "social_card.html"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport=CARD_SIZE, device_scale_factor=CARD_SCALE)
        errors = []   # the card draws itself in script: an exception leaves it blank
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(card.as_uri())
        page.wait_for_load_state("networkidle")
        page.evaluate("document.fonts.ready")
        if errors:
            raise RuntimeError("social_card.html failed to draw: " + "; ".join(errors))
        shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        small = shot.resize((CARD_SIZE["width"], CARD_SIZE["height"]), Image.LANCZOS)
        small.save(PAGE_DIR / "figures" / "social-card.png", optimize=True)
        icon = browser.new_page(viewport={"width": FAVICON_PX, "height": FAVICON_PX})
        # the SVG has only a viewBox, so opened directly it fills the 64 px viewport
        icon.goto((PAGE_DIR / "favicon.svg").as_uri())
        icon.screenshot(path=str(PAGE_DIR / "favicon.png"), omit_background=True)
        touch = browser.new_page(viewport={"width": TOUCH_ICON_PX, "height": TOUCH_ICON_PX})
        touch.goto((PAGE_DIR / "favicon.svg").as_uri())
        touch.screenshot(path=str(PAGE_DIR / "apple-touch-icon.png"), omit_background=True)
        browser.close()


if __name__ == "__main__":
    main()

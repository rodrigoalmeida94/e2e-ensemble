"""Render the page's social preview image and PNG favicon with headless Chromium.

Run from the repository root:  uv run python paper_page/build/make_social_card.py
Outputs figures/social-card.png (2400 x 1260: the 1200 x 630 card at 2x pixel density, from build/social_card.html, which embeds a
frozen frame of the visual abstract, so re-run it after changing js/abstract.js) and
favicon.png (64 x 64) and apple-touch-icon.png (180 x 180), both from favicon.svg. Needs the Playwright Chromium browser.
"""

import re
from pathlib import Path

from playwright.sync_api import sync_playwright

PAGE_DIR = Path(__file__).resolve().parents[1]
CARD_SIZE = {"width": 1200, "height": 630}
# render at 2x: previews are shown on high-density screens, where a 1:1 render of the abstract's small
# labels and hairlines is upscaled and looks pixelated (X and LinkedIn accept up to 5 MB)
CARD_SCALE = 2
FAVICON_PX = 64
TOUCH_ICON_PX = 180  # iOS home screen / share sheets
# the abstract's words live in index.html (<template class="ui-text" data-scope="abstract">); the card
# is rendered from a copy of social_card.html with that block and js/text.js added, next to the original
# so its relative links still resolve
TEXT_BLOCK = re.compile(r'<template class="ui-text" data-scope="abstract">.*?</template>', re.S)
CARD_FRAME_S = 14.0  # time in the 18.3 s abstract loop shown on the card (run 2 drawn over run 1's ghost, after the IASI denial)


def card_with_page_text() -> Path:
    """Write social_card.html with the abstract's text block from index.html; returns the copy's path."""
    block = TEXT_BLOCK.search((PAGE_DIR / "index.html").read_text())
    if not block:
        raise RuntimeError('index.html has no <template class="ui-text" data-scope="abstract">')
    card = (PAGE_DIR / "build" / "social_card.html").read_text()
    anchor = '  <script src="js/abstract.js"></script>'
    if anchor not in card:
        raise RuntimeError(f"social_card.html no longer loads js/abstract.js as {anchor.strip()!r}")
    card = card.replace(anchor, f'  {block.group(0)}\n  <script src="js/text.js"></script>\n{anchor}')
    out = PAGE_DIR / "build" / ".social_card_render.html"
    out.write_text(card)
    return out


def main() -> None:
    card = card_with_page_text()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport=CARD_SIZE, device_scale_factor=CARD_SCALE)
        warnings = []
        page.on("console", lambda m: "page text" in m.text and warnings.append(m.text))
        page.goto(card.as_uri())
        page.wait_for_load_state("networkidle")
        page.evaluate("document.fonts.ready")   # the vendored Inter, as on the page
        # freeze the visual abstract on one frame (the IASI denial, everything drawn) and let the
        # satellites, which follow the SVG clock, catch up before the screenshot
        page.evaluate(f"""() => {{ const s = document.querySelector('#visual-abstract-host svg');
                                    s.pauseAnimations(); s.setCurrentTime({CARD_FRAME_S}); }}""")
        page.wait_for_timeout(500)
        if warnings:
            raise RuntimeError("card text missing from index.html: " + "; ".join(warnings))
        page.screenshot(path=str(PAGE_DIR / "figures" / "social-card.png"))
        icon = browser.new_page(viewport={"width": FAVICON_PX, "height": FAVICON_PX})
        # the SVG has only a viewBox, so opened directly it fills the 64 px viewport
        icon.goto((PAGE_DIR / "favicon.svg").as_uri())
        icon.screenshot(path=str(PAGE_DIR / "favicon.png"), omit_background=True)
        touch = browser.new_page(viewport={"width": TOUCH_ICON_PX, "height": TOUCH_ICON_PX})
        touch.goto((PAGE_DIR / "favicon.svg").as_uri())
        touch.screenshot(path=str(PAGE_DIR / "apple-touch-icon.png"), omit_background=True)
        browser.close()
    card.unlink()


if __name__ == "__main__":
    main()

# Maintaining the paper page

Notes for editing and rebuilding the page. It is a plain static site with no build
step and no external requests; the public description is in `../README.md`.

## Files

```
index.html          all reader-facing text, incl. figure labels and tooltips (edit this for wording)
legal.html          imprint and privacy notice (linked from the footer)
css/paper.css       layout and typography
fonts/              Inter variable font (SIL OFL, fonts/OFL.txt), subset to the page's characters
js/text.js          reads the text templates of index.html for the scripts
js/figures.js       interactive figures (incl. Fig. 1 schematic) + card sparklines
js/theme.js         day/night toggle (sets <html data-theme>, stores the choice)
js/abstract.js      animated visual abstract (inline SVG + SMIL, 18.3 s loop, captions, step dots, play/pause + step controls; STYLE = "clean" or "illustrative"); its hover texts are in index.html (`<dl class="va-zone-text">`)
data/figdata.js     curves, confidence bands, significance flags (~25 kB)
data/maps/          quantised spatial fields + coastlines, split so each figure loads only what it shows:
                    base.js (coastlines, grid, 70 kB), stations.js (Fig. 3d, 0.5 MB),
                    grid/<var>-<lead>.js (the three Fig. 4c maps of one variable and lead, 0.1 MB each)
figures/            PNG/PDF of the published figures, social-card.png, abstract-*.png (map tiles, globe)
favicon.svg/.png    tab icon (+ apple-touch-icon.png, 180 px)
logos/              institute logos
vendor/             partial Plotly 2.35.2 bundle (MIT)
build/export_data.py       regenerates data/ and the figure PNG/PDFs
build/social_card.html     source of the social preview image
build/make_social_card.py  renders social-card.png, favicon.png and apple-touch-icon.png
build/make_abstract_tiles.py  renders the abstract's map tiles from data/maps/
```

## How it works

The page opens in the reader's light/dark setting (`prefers-color-scheme`); the
day/night button at the top of both pages overrides it and remembers the choice in
`localStorage` (`js/theme.js`, loaded synchronously in `<head>` so there is no flash of
the wrong theme). It sets `<html data-theme>`, which the dark rules in `css/paper.css`
key on, and fires a `themechange` event on which `js/figures.js` redraws the figures
already built (their settings are carried over).

### Page text

All text the scripts put on the page (control labels, axis and panel titles, hover texts,
notes under the plots, Fig. 1 stage descriptions, the visual abstract's captions and buttons,
the day/night labels) is written in `index.html`, in `<template class="ui-text" data-scope="...">`
blocks: one after each figure caption (`method`, `skill`, `stations`, `decomposition`), one after
the visual abstract (`abstract`) and one before the footer (`page`). Each entry is a
`<span data-key="...">`; change the text, keep the key. `{name}` placeholders are filled in by the
script (numbers, variable names); `%{...}` and `<extra></extra>` are Plotly hover codes and must
stay. Inline HTML (`<b>`, `<i>`, `<br>`, `<sub>`) works everywhere. A missing key shows as
`[scope.key]` and logs a "page text:" warning in the console. The theme toggle's words sit on the
button itself (`data-label-night/day`, `data-aria-night/day`, in both pages). Variable names and
units come from `data/figdata.js`, satellite names in the abstract from `js/abstract.js`.

### Formatting index.html

`build/format_html.py` tidies `index.html` for hand editing: repeated inline icons live once in the
`<svg id="icon-sprite">` at the top of `<body>` (use them as `<svg ...><use href="#i-orcid"/></svg>`),
and long lines are wrapped where HTML ignores the whitespace. Re-run it after pasting long markup:
`uv run python paper_page/build/format_html.py`.

### Figure links and shareable views

Figure references in the text ("Fig. 2d", "Figs. 2 and 4") become links automatically (`linkFigRefs`
in `js/figures.js`; the numbers come from the "Figure N |" titles): a click scrolls to that panel,
flashes it, and shows a "Back to text" button. Write the references as plain text in `index.html`.
Every figure and panel has an address that also works from outside the page:
`…/#fig-skill` opens Figure 2, `…/#fig-skill-d` its panel d (figure id + "-" + panel letter);
the headline cards link the same way (`href="#fig-skill-a"`).
The address also carries the figure's settings: moving a control rewrites it in place (no new
history entries) to `#<figure id>[-<panel>]?<name>=<value>&...`, listing only the controls that
differ from their defaults, so copying the address shares that exact view. Names:
Fig. 1 `stage` (inference, s1 to s4), `encoder-noise`, `dropout-noise`, `lead`; Fig. 2 `vars`
(comma list), `events` (above, below), `show` (mean, vars, branches); Fig. 3 `var` (tas, ws),
`metric` (ssr, rmse, crps, spread, bias), `lead`; Fig. 4 `budget` (mean or a variable), `mode`
(stack, share), `stream`, `var`, `lead`. Example: `#fig-decomposition-c?var=z500&lead=5`.
A control joins this by passing a `key` to its helper in `js/figures.js` (`chips`, `segmented`,
`dropdown`, `slider`). The settings also survive the day/night switch.

### Map data

Fig. 4c fetches one small map file per variable and lead when it is shown, then the other leads of
that variable in the background. `figdata.js` carries a hash of the map files
(`meta.maps_version`), appended to their URLs, so a re-export never mixes old and new parts in a
browser cache; `build/export_data.py` writes both.

## Publish on GitHub Pages

Push the contents of this folder to a repository (or to a `docs/` folder or a
`gh-pages` branch) and enable Pages for it. `.nojekyll` is included so the files
are served as they are.

## Preview locally

```bash
python -m http.server -d paper_page 8000   # then open http://localhost:8000
```

Opening `index.html` directly from disk also works.

## Regenerate the data

The export reads the evaluation caches of the uq-e2e repository through
`uq_e2e.paper_figures` (Nature mode, the same run keys and bootstrap settings as
the manuscript figures), so run it from the repository root:

```bash
uv run python paper_page/build/export_data.py              # everything (~15 s)
uv run python paper_page/build/export_data.py --no-maps    # curves only
```

## Before publishing

The page is published from <https://github.com/rodrigoalmeida94/e2e-ensemble> at
<https://rodrigoalmeida94.github.io/e2e-ensemble/>; the social-image URLs, `og:url` and the canonical link in
`index.html` point there, so change them if the page moves. Bump the `?v=` query on the CSS and script links in `index.html` when those files change, so
returning visitors get the new versions. The social card (`build/social_card.html`) is a
text-free, enlarged illustration of the visual abstract with the institutions' logos; it draws itself from its own inline
script (same palette and map tiles as `js/abstract.js`, but not linked to it; its globe is `figures/card-globe.png`, a
large copy turned towards Iberia that `make_abstract_tiles.py` writes), so restyle it there and re-render:

```bash
uv run python paper_page/build/make_social_card.py
```

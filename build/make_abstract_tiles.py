"""Render the small map tiles of the visual abstract from the exported map data.

Run from the repository root after export_data.py:
    uv run python paper_page/build/make_abstract_tiles.py
Writes figures/abstract-enc.png (encoder spread of T2M at the analysis) and
figures/abstract-drop.png (dropout spread of T2M at day 5), both real model output
taken from the map parts in data/maps/, so the abstract shows the same fields as Fig. 4c, and
figures/abstract-layer-<var>.png (encoder spread of each of the six variables at the
analysis, one hue per variable, stacked into the ensemble-member "cubes"), and
figures/abstract-globe.png, an orthographic Earth drawn from the Natural Earth
50m land polygons (through cartopy's cache) with stylised surface colours, plus a larger copy,
figures/card-globe.png, for the social card.
"""

import base64
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

PAGE_DIR = Path(__file__).resolve().parents[1]
TILE_PX = (360, 180)  # width, height; shown at about half size, so sharp on HiDPI
LAT_RANGE = (-60.0, 80.0)
# the ensemble-analysis "cubes": one layer per variable, back to front, each in its own hue
LAYERS = {"z500": "Purples", "mslp": "Greens", "v10": "GnBu", "u10": "Blues", "t850": "RdPu", "t2m": "YlOrRd"}
LAYER_PX = (240, 94)
TILES = {  # output name: (field, lead in days, colormap)
    "abstract-enc.png": ("enc", 0, "YlOrRd"),
    "abstract-drop.png": ("drop", 5, "YlOrRd"),
}


MAPS_DIR = PAGE_DIR / "data" / "maps"


def load_part(name: str) -> dict:
    """Parse one map part, `(window.MAPS = ...)["<name>"] = {...};`, written by export_data.py."""
    text = (MAPS_DIR / f"{name}.js").read_text()
    return json.loads(text[text.index("= {") + 2: text.rindex("}") + 1])


def decode(q: dict) -> np.ndarray:
    """Invert the 8-bit quantisation of export_data.quantise (255 = NaN)."""
    raw = np.frombuffer(base64.b64decode(q["b64"]), dtype=np.uint8).astype(float)
    out = q["v0"] + raw * (q["v1"] - q["v0"]) / 254.0
    out[raw == 255] = np.nan
    return out.reshape(q["shape"])


def render(field: np.ndarray, lat: np.ndarray, lon: np.ndarray, coast: dict, cmap: str, out: Path,
           px: tuple[int, int] = TILE_PX) -> None:
    rows = (lat >= LAT_RANGE[0]) & (lat <= LAT_RANGE[1])
    f, la = field[rows], lat[rows]
    lo, hi = np.nanpercentile(f, [2, 98])
    w, h = px
    fig = plt.figure(figsize=(w / 100, h / 100), dpi=100)
    ax = fig.add_axes((0, 0, 1, 1))
    ax.pcolormesh(lon, la, f, cmap=cmap, vmin=lo, vmax=hi, shading="nearest")
    cx = np.array([np.nan if v is None else v for v in coast["x"]], dtype=float)
    cy = np.array([np.nan if v is None else v for v in coast["y"]], dtype=float)
    ax.plot(cx, cy, color=(0.15, 0.15, 0.15, 0.7), lw=0.5)
    ax.set_xlim(-180, 180)
    ax.set_ylim(*LAT_RANGE)
    ax.set_axis_off()
    fig.savefig(out, dpi=100)
    plt.close(fig)


GLOBE_PX = 520
GLOBE_CENTRE = (-5.0, 28.0)  # lon, lat: Europe, Africa and the Atlantic face the reader
GLOBE_RES = 0.25  # degrees of the colour raster
CARD_GLOBE_PX = 1800  # the social card draws the globe about 5x larger (build/social_card.html)
CARD_GLOBE_RES = 0.12
CARD_GLOBE_CENTRE = (-66.0, 30.0)  # the card shows only the eastern limb: Iberia, West Africa (VIEW in social_card.html)


def _smooth_noise(shape: tuple[int, int], seed: int = 3, coarse: int = 16) -> np.ndarray:
    """Low-frequency texture in [-1, 1]: random on a coarse grid, bilinearly upsampled."""
    rng = np.random.default_rng(seed)
    ny, nx = shape
    c = rng.standard_normal((ny // coarse + 2, nx // coarse + 2))
    yi, xi = np.arange(ny) / coarse, np.arange(nx) / coarse
    y0, x0 = yi.astype(int), xi.astype(int)
    fy, fx = (yi - y0)[:, None], (xi - x0)[None, :]
    a = (c[y0][:, x0] * (1 - fy) * (1 - fx) + c[y0 + 1][:, x0] * fy * (1 - fx)
         + c[y0][:, x0 + 1] * (1 - fy) * fx + c[y0 + 1][:, x0 + 1] * fy * fx)
    return a / np.abs(a).max()


def render_globe(out: Path, px: int = GLOBE_PX, res: float = GLOBE_RES,
                 centre: tuple[float, float] = GLOBE_CENTRE) -> None:
    """Orthographic Earth with ocean depth tones, vegetation, deserts and ice, `px` pixels across
    from a colour raster of `res` degrees, viewed from above `centre` (lon, lat)."""
    import cartopy.crs as ccrs
    import cartopy.io.shapereader as shpreader
    import shapely
    from shapely.ops import unary_union

    land = unary_union(list(shpreader.Reader(
        shpreader.natural_earth(resolution="50m", category="physical", name="land")).geometries()))
    shapely.prepare(land)
    lon = np.arange(-180 + res / 2, 180, res)
    lat = np.arange(-90 + res / 2, 90, res)
    LON, LAT = np.meshgrid(lon, lat)
    is_land = shapely.contains_xy(land, LON, LAT)
    tex = _smooth_noise(LON.shape)

    ocean = np.array([0.08, 0.30, 0.58]) + 0.035 * tex[..., None]
    ocean = ocean * (1 - 0.22 * (np.abs(LAT)[..., None] / 90) ** 2)
    tropic = np.array([0.20, 0.42, 0.17])    # rain forest
    green = np.array([0.38, 0.55, 0.27])     # temperate
    boreal = np.array([0.25, 0.40, 0.24])    # taiga
    dry = np.array([0.82, 0.70, 0.48])       # desert
    ice = np.array([0.94, 0.96, 0.98])
    w_trop = np.exp(-(LAT / 12) ** 2)[..., None]
    w_bor = np.clip((np.abs(LAT) - 50) / 12, 0, 1)[..., None]
    col = green * (1 - w_trop) + tropic * w_trop
    col = col * (1 - w_bor) + boreal * w_bor
    # aridity: the subtropical belts, strongest over North Africa, Arabia and Australia
    arid = np.exp(-((np.abs(LAT) - 25) / 6.5) ** 2)
    arid *= np.where((LAT > 0) & (LON > -20) & (LON < 65), 1.0,
                     np.where((LAT < 0) & (LON > 115) & (LON < 145), 0.95, 0.45))
    arid = np.clip(arid + 0.2 * tex, 0, 1)[..., None]
    col = col * (1 - arid) + dry * arid + 0.04 * tex[..., None]
    icy = ((np.abs(LAT) > 70) | ((LAT > 60) & (LON > -75) & (LON < -12)))[..., None]
    col = np.where(icy, ice, col)
    rgb = np.where(is_land[..., None], col, ocean)
    # sea ice: Arctic ocean north of about 80N, Antarctic coast
    sea_ice = np.clip((LAT - 76) / 6, 0, 1) + np.clip((-LAT - 64) / 4, 0, 1)
    sea_ice = np.clip(sea_ice + 0.25 * tex * (sea_ice > 0), 0, 1)[..., None]
    rgb = np.where(is_land[..., None], rgb, rgb * (1 - sea_ice) + ice * sea_ice)
    rgb = np.clip(rgb, 0, 1)

    proj = ccrs.Orthographic(*centre)
    fig = plt.figure(figsize=(px / 100, px / 100), dpi=100)
    ax = fig.add_axes((0, 0, 1, 1), projection=proj)
    ax.set_global()
    ax.imshow(rgb, origin="lower", extent=(-180, 180, -90, 90), transform=ccrs.PlateCarree(),
              interpolation="bilinear", regrid_shape=px)
    ax.spines["geo"].set_visible(False)
    ax.set_axis_off()
    fig.patch.set_alpha(0)
    ax.patch.set_alpha(0)
    fig.savefig(out, dpi=100, transparent=True)
    plt.close(fig)


def main() -> None:
    base = load_part("base")
    lat, lon = np.asarray(base["lat"]), np.asarray(base["lon"])
    for name, (kind, lead, cmap) in TILES.items():
        field = decode(load_part(f"grid/t2m-{lead}")[kind])
        render(field, lat, lon, base["coast"], cmap, PAGE_DIR / "figures" / name)
        print("wrote", name)
    for var, cmap in LAYERS.items():   # encoder spread at the analysis, per variable
        field = decode(load_part(f"grid/{var}-0")["enc"])
        render(field, lat, lon, base["coast"], cmap, PAGE_DIR / "figures" / f"abstract-layer-{var}.png", LAYER_PX)
        print("wrote", f"abstract-layer-{var}.png")
    render_globe(PAGE_DIR / "figures" / "abstract-globe.png")
    print("wrote abstract-globe.png")
    render_globe(PAGE_DIR / "figures" / "card-globe.png", CARD_GLOBE_PX, CARD_GLOBE_RES, CARD_GLOBE_CENTRE)
    print("wrote card-globe.png")


if __name__ == "__main__":
    main()

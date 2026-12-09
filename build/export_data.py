"""Export the data behind the interactive paper page (``paper_page/``).

The page is a hand-written, condensed summary of the manuscript
(``overleaf/nature_main_v3.tex``) built around its main results figures, which
are redrawn there as interactive Plotly charts. This module writes what the
page reads:

* ``paper_page/data/figdata.js``: every curve, confidence band and significance
  flag of the interactive figures, computed with the *same* loaders, run keys
  and inference settings as :mod:`uq_e2e.paper_figures` in Nature mode, so the
  page and the PDF figures cannot drift apart.
* ``paper_page/data/maps/``: the spatial fields (branch spread maps, the
  dropout fraction, per-station scores) quantised to 8 bits per map (min/max per
  map, 255 = missing) and base64-encoded, plus Natural Earth coastlines. They are
  split so a figure loads only what it shows: ``base.js`` (coastlines, grid
  axes), ``stations.js`` (Fig. 3d) and ``grid/<var>-<lead>.js`` (the three
  Fig. 4c maps of one variable and lead, ~0.1 MB each). Each part registers
  itself as ``window.MAPS[<name>]``; ``figdata.js`` carries a hash of all parts
  (``meta.maps_version``) that the page appends to their URLs, so browsers never
  mix parts of an old and a new export.
* ``paper_page/figures/``: PNG + PDF copies of the static manuscript figures the
  page shows (schematics, and the published version of each interactive figure).

Run from the root of the uq-e2e repository (it reads the evaluation caches in
``results/`` through :mod:`uq_e2e.paper_figures`)::

    uv run python paper_page/build/export_data.py              # everything
    uv run python paper_page/build/export_data.py --no-maps    # curves only
    uv run python paper_page/build/export_data.py --n-boot 500 # quick iteration

The page text itself is hand-written in ``paper_page/index.html``.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import logging
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

PAGE_DIR = Path(__file__).resolve().parents[1]
REPO = PAGE_DIR.parent
OVERLEAF = REPO / "overleaf"

MISSING_CODE = 255  # uint8 code for NaN in quantised fields
SIG_DIGITS = 4  # significant digits kept for curve values in the JSON

# Manuscript figure PDFs (overleaf/figures/<stem>.pdf) shown as images: the two
# schematics, and the published version behind each interactive figure's
# "Published figure" tab.
STATIC_FIGURES = (
    "fig_methodology_slim_v2",
    "nature_e2e_skill_calibration_v2",
    "nature_station_verification_v2",
    "nature_e2e_decomposition_v2",
)


# ═══════════════════════════════════════════════════════════════════════════════
# Figure data
# ═══════════════════════════════════════════════════════════════════════════════


def _r(a, sig: int = SIG_DIGITS):
    """Round an array (or scalar) to ``sig`` significant digits, NaN -> None."""
    arr = np.asarray(a, dtype=float)
    with np.errstate(divide="ignore", invalid="ignore"):
        mag = np.where(np.isfinite(arr) & (arr != 0),
                       np.floor(np.log10(np.abs(np.where(arr == 0, 1, arr)))), 0)
    scale = 10.0 ** (sig - 1 - mag)
    out = np.round(arr * scale) / scale
    lst = out.tolist()

    def clean(x):
        if isinstance(x, list):
            return [clean(v) for v in x]
        return None if x is None or not np.isfinite(x) else float(x)

    return clean(lst)


def quantise(field: np.ndarray) -> dict:
    """8-bit min/max quantisation of a field, base64-encoded (255 = NaN)."""
    f = np.asarray(field, dtype=float)
    ok = np.isfinite(f)
    if not ok.any():
        return {"v0": 0.0, "v1": 0.0, "shape": list(f.shape), "b64": ""}
    v0, v1 = float(f[ok].min()), float(f[ok].max())
    span = v1 - v0 if v1 > v0 else 1.0
    q = np.full(f.shape, MISSING_CODE, dtype=np.uint8)
    q[ok] = np.clip(np.round((f[ok] - v0) / span * 254), 0, 254).astype(np.uint8)
    return {"v0": v0, "v1": v1, "shape": list(f.shape),
            "b64": base64.b64encode(q.tobytes()).decode("ascii")}


def _to_display_grid(field: np.ndarray, lon: np.ndarray) -> np.ndarray:
    """Roll a (lat, lon) field from 0..360 to -180..180 longitude."""
    shift = int(np.searchsorted(lon, 180.0))
    return np.roll(field, -shift, axis=-1)


def coastlines(resolution: str = "110m") -> dict[str, list]:
    """Natural Earth coastlines as one polyline with ``None`` breaks (lon, lat)."""
    import cartopy.io.shapereader as shpreader

    path = shpreader.natural_earth(resolution=resolution, category="physical",
                                   name="coastline")
    xs: list = []
    ys: list = []
    for geom in shpreader.Reader(path).geometries():
        lines = getattr(geom, "geoms", [geom])
        for line in lines:
            x, y = line.xy
            xs.extend(np.round(np.asarray(x), 2).tolist() + [None])
            ys.extend(np.round(np.asarray(y), 2).tolist() + [None])
    return {"x": xs, "y": ys}


def _skill_data(pf) -> dict:
    """Figure 3 (skill + calibration on the grid)."""
    from uq_e2e.significance import bootstrap_mean_ci

    run = pf.MAIN_RUN
    vars_ = pf.HEADLINE_VARS
    ci = [pf.CIDX[v] for v in vars_]
    leads = pf.gridded0(run, "leads")
    leads_f = leads[1:]

    # (a) RMSE change vs Aardvark with paired CIs + DM significance.
    rmse, rmse_up = pf.gridded0(run, "curve_rmse"), pf.gridded0("upstream", "curve_rmse")
    rchg = (rmse / rmse_up - 1.0) * 100.0
    rstats = pf.paired_panel_stats(pf.gridded_series0(run, "mse"),
                                   pf.gridded_series0("upstream", "mse"),
                                   vars_, pf._rmse_chg_stat)
    rmse_panel = {v: {"y": _r(rchg[:, pf.CIDX[v]]), "lo": _r(rstats[v]["lo"]),
                      "hi": _r(rstats[v]["hi"]), "sig": rstats[v]["sig"].tolist()}
                  for v in vars_}
    rmse_abs = {v: {"ens": _r(rmse[:, pf.CIDX[v]]), "det": _r(rmse_up[:, pf.CIDX[v]])}
                for v in vars_}

    # (b) max-REV difference per tail (1 = above q90, 0 = below q10).
    ha, hb = pf.gridded_event_hist0(run), pf.gridded_event_hist0("upstream")
    value = {}
    for ev, tail in ((1, "above"), (0, "below")):
        st = pf.value_panel_stats(ha, hb, vars_, ev)
        value[tail] = {v: {"y": _r(st[v]["point"]), "lo": _r(st[v]["lo"]),
                           "hi": _r(st[v]["hi"]), "sig": st[v]["sig"].tolist()}
                       for v in vars_}

    # (c) CRPS change vs IFS ENS (leads 1-10; band = our sampling uncertainty).
    crps = pf.gridded0(run, "curve_crps")
    crps_s = pf.gridded_series0(run, "crps")
    ens = pf.load_ifs_ens_scores(pf.ENS_SCORES, leads_days=leads_f)
    crps_panel = {}
    for v in vars_:
        e = np.asarray(ens[v]["crps"], dtype=float)
        chg = (crps[1:, pf.CIDX[v]] / e - 1.0) * 100.0
        band = np.array([bootstrap_mean_ci(crps_s[li, :, pf.CIDX[v]], alpha=pf.SIG_ALPHA,
                                           n_boot=pf.SIG_NBOOT)[1:]
                         for li in range(1, len(leads))])
        band = (band / e[:, None] - 1.0) * 100.0
        crps_panel[v] = {"y": _r(chg), "lo": _r(band[:, 0]), "hi": _r(band[:, 1]),
                         "crps": _r(crps[1:, pf.CIDX[v]]), "ifs": _r(e)}

    # (d) spread-skill ratio: total + branches, per variable, and IFS ENS.
    ens0 = pf.load_ifs_ens_scores(pf.ENS_SCORES, leads_days=leads)
    ens_an = pf.load_ifs_ens_scores(pf.ENS_SCORES_ANALYSIS, leads_days=leads)
    ssr = {key: pf.branch_ssr0(run, key) for key in
           ("spread", "encoder_spread", "dropout_spread")}
    ssr_panel = {
        "mean": {k: _r(a[:, ci].mean(axis=1)) for k, a in ssr.items()},
        "per_var": {v: {k: _r(a[:, pf.CIDX[v]]) for k, a in ssr.items()} for v in vars_},
        "ifs": {"mean": _r(np.mean([pf.ifs_ens_ssr(ens0, v) for v in vars_], axis=0)),
                **{v: _r(pf.ifs_ens_ssr(ens0, v)) for v in vars_}},
        "ifs_an": {"mean": _r(np.mean([pf.ifs_ens_ssr(ens_an, v) for v in vars_], axis=0)),
                   **{v: _r(pf.ifs_ens_ssr(ens_an, v)) for v in vars_}},
    }
    return {"leads": leads.tolist(), "leads_f": leads_f.tolist(),
            "rmse": rmse_panel, "rmse_abs": rmse_abs, "value": value,
            "crps_ifs": crps_panel, "ssr": ssr_panel}


def _stations_data(pf) -> dict:
    """Figure 4 (HadISD station verification) curves."""
    from uq_e2e.significance import bootstrap_mean_ci, dm_test, significance_mask

    out = {}
    for var, name in pf.JOINT_STATION_JSON.items():
        d = pf.nested_curves(var, name)
        ser = pf.station_series(var, name)
        up = pf.load_json(pf.UPSTREAM_STATION_JSON.format(var=var))["per_lead"]
        up_mse = np.array([p["series"]["mse"] for p in up], dtype=float)
        band = np.array([bootstrap_mean_ci(row, alpha=pf.SIG_ALPHA, transform=np.sqrt,
                                           n_boot=pf.SIG_NBOOT)[1:] for row in ser["mse"]])
        ps = np.array([dm_test(row[np.isfinite(row)])[1] for row in ser["mse"] - up_mse])
        out[var] = {
            "leads": d["lead_time"].tolist(),
            "rmse": _r(d["rmse"]), "rmse_lo": _r(band[:, 0]), "rmse_hi": _r(band[:, 1]),
            "rmse_sig": significance_mask(ps, alpha=pf.SIG_ALPHA).tolist(),
            "rmse_det": _r([p["rmse"] for p in up]),
            "leads_det": [p["lead_time"] for p in up],
            "crps": _r(d["crps"]),
            "spread": _r(d["total_spread"]), "enc": _r(d["encoder_spread"]),
            "drop": _r(d["dropout_spread"]), "ssr": _r(d["spread_skill"]),
        }
    return out


def _station_map_data(pf) -> dict:
    """Per-station fields of the T2M joint finetune for the station map."""
    smap = np.load(pf.RESULTS_DIR / pf.JOINT_STATION_MAP_NPZ["tas"], allow_pickle=True)
    ssr = pf.station_map_ssr(smap)
    ok = np.isfinite(ssr).any(axis=0)
    fields = {"ssr": np.clip(ssr, 0.0, 2.0), "rmse": smap["rmse"],
              "crps": smap["crps"], "spread": smap["spread"], "bias": smap["bias"]}
    return {
        "leads": np.asarray(smap["leads"]).tolist(),
        "lon": _r(smap["lons"][ok], 5), "lat": _r(smap["lats"][ok], 5),
        "fields": {k: [quantise(np.asarray(v)[li, ok]) for li in range(v.shape[0])]
                   for k, v in fields.items()},
    }


def _decomposition_data(pf) -> dict:
    """Figure 5 curves: variance budget + observation denial for every stream."""
    from uq_e2e.ose_disentanglement import denial_response_stats, load_payload

    run = pf.MAIN_RUN
    vars_ = pf.HEADLINE_VARS
    leads0 = pf.gridded0(run, "leads")
    enc2 = pf.gridded0(run, "curve_encoder_spread") ** 2
    drop2 = pf.gridded0(run, "curve_dropout_spread") ** 2
    budget = {}
    for v in vars_:
        c = pf.CIDX[v]
        ref = enc2[-1, c] + drop2[-1, c]
        budget[v] = {"enc": _r(enc2[:, c] / ref), "drop": _r(drop2[:, c] / ref),
                     "enc_abs": _r(np.sqrt(enc2[:, c])), "drop_abs": _r(np.sqrt(drop2[:, c]))}
    budget["mean"] = {
        "enc": _r(np.mean([budget[v]["enc"] for v in vars_], axis=0)),
        "drop": _r(np.mean([budget[v]["drop"] for v in vars_], axis=0)),
    }

    ose = load_payload(pf.RESULTS_DIR / pf.OSE_PAYLOADS[pf.OSE_RUN])
    ose_vars = [v for v in vars_ if v in ose["meta"]["vars"]]
    denial = {}
    for stream in ose["meta"]["streams"]:
        st = pf_safe_denial(denial_response_stats, ose, stream, ose_vars, pf)
        denial[stream] = {
            f: {"y": _r(sub["pct"]), "lo": _r(sub["lo"]), "hi": _r(sub["hi"]),
                "sig": sub["significant"].astype(bool).tolist()}
            for f, sub in ((f, st[st["field"] == f].sort_values("lead"))
                           for f in ("var_enc", "var_drop", "var_tot"))
        }
    return {"leads": leads0.tolist(), "budget": budget,
            "ose_leads": list(ose["meta"]["leads"]), "ose_vars": ose_vars,
            "ose_n_inits": ose["meta"]["n_inits"], "denial": denial}


def pf_safe_denial(fn, ose, stream, variables, pf):
    """Denial stats with the manuscript's inference settings."""
    return fn(ose, stream, variables=variables, alpha=pf.SIG_ALPHA, n_boot=pf.SIG_NBOOT)


def _gridded_map_data(pf) -> dict:
    """Spread maps of both branches and the dropout fraction, every var and lead."""
    run = pf.MAIN_RUN
    lat = pf.gridded(run, "grid_lat")
    lon = pf.gridded(run, "grid_lon")
    order = np.argsort(lat)  # ascending latitude for the heatmap y axis
    enc = pf.gridded0(run, "encoder_spread_map")  # (11, C, lat, lon), lead 0 first
    drop = pf.gridded(run, "dropout_spread_map")  # (10, C, lat, lon), leads 1-10

    def prep(f):
        return _to_display_grid(f[order], lon)

    maps = {}
    for v in pf.HEADLINE_VARS:
        c = pf.CIDX[v]
        e_list = [quantise(prep(enc[li, c])) for li in range(enc.shape[0])]
        d_list = [None] + [quantise(prep(drop[li, c])) for li in range(drop.shape[0])]
        rho = [None]
        for li in range(drop.shape[0]):
            e2, d2 = enc[li + 1, c] ** 2, drop[li, c] ** 2
            with np.errstate(divide="ignore", invalid="ignore"):
                rho.append(quantise(prep(d2 / (e2 + d2))))
        maps[v] = {"enc": e_list, "drop": d_list, "rho": rho}
    lon_disp = np.where(lon >= 180.0, lon - 360.0, lon)
    lon_disp = np.roll(lon_disp, -int(np.searchsorted(lon, 180.0)))
    return {"lat": _r(lat[order], 5), "lon": _r(lon_disp, 5), "maps": maps}


def export_figure_data(out_dir: Path = PAGE_DIR / "data", n_boot: int | None = None,
                       with_maps: bool = True) -> list[Path]:
    """Write ``figdata.js`` (curves) and the map parts ``maps/`` (fields) for the page.

    ``n_boot`` overrides the bootstrap resample count (the manuscript uses
    ``paper_figures.SIG_NBOOT``); lower it only for quick layout iterations.
    """
    from uq_e2e import paper_figures as pf

    pf.set_paper_style("nature")
    if n_boot is not None:
        pf.SIG_NBOOT = n_boot
    log.info("Main gridded run: %s, OSE payload: %s", pf.MAIN_RUN, pf.OSE_RUN)

    # Superscripts first, so stripping the LaTeX braces cannot eat them.
    units = {k: re.sub(r"\$|\\mathrm\{|\}", "",
                       u.replace("^{-1}", "⁻¹").replace("^{-2}", "⁻²").replace("^2", "²"))
             .replace("\\,", " ")
             for k, u in pf.UNITS.items()}
    style = {v: {"color": c, "marker": m} for v, (c, m) in pf.VAR_STYLE.items()}
    figdata = {
        "meta": {"main_run": pf.MAIN_RUN, "vars": pf.HEADLINE_VARS,
                 "display": pf.DISPLAY, "units": units, "style": style,
                 "colors": {"enc": pf.C_ALEA, "drop": pf.C_EPIS, "tot": pf.C_COMB,
                            "det": pf.C_UPSTREAM, "ref": "#000000"},
                 "n_boot": pf.SIG_NBOOT, "alpha": pf.SIG_ALPHA},
        "skill": _skill_data(pf),
        "stations": _stations_data(pf),
        "decomposition": _decomposition_data(pf),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    if with_maps:
        mapdata = {"grid": _gridded_map_data(pf), "stations": _station_map_data(pf),
                   "coast": coastlines()}
        version, parts = write_map_parts(mapdata, out_dir / "maps")
        figdata["meta"]["maps_version"] = version
        written += parts
    else:   # keep the stamp of the parts already on disk
        figdata["meta"]["maps_version"] = maps_version(out_dir / "maps")
    written.insert(0, _write_js(out_dir / "figdata.js", "FIGDATA", figdata))
    return written


def write_map_parts(mapdata: dict, maps_dir: Path) -> tuple[str, list[Path]]:
    """Split the map data into the per-figure / per-lead parts the page loads on demand.

    Returns the content hash of all parts (``figdata.js`` ``meta.maps_version``) and
    the files written. Stale parts of an earlier export are removed first.
    """
    grid = mapdata["grid"]
    parts = {"base": {"coast": mapdata["coast"], "lat": grid["lat"], "lon": grid["lon"],
                      "vars": list(grid["maps"]), "n_leads": len(next(iter(grid["maps"].values()))["enc"])},
             "stations": mapdata["stations"]}
    for var, m in grid["maps"].items():
        for lead in range(len(m["enc"])):
            parts[f"grid/{var}-{lead}"] = {k: m[k][lead] for k in ("enc", "drop", "rho")}
    if maps_dir.exists():
        shutil.rmtree(maps_dir)
    (maps_dir / "grid").mkdir(parents=True)
    written = []
    for name, obj in parts.items():
        path = maps_dir / f"{name}.js"
        path.write_text(f"(window.MAPS = window.MAPS || {{}})[{json.dumps(name)}] = "
                        + json.dumps(obj, separators=(",", ":")) + ";\n")
        written.append(path)
    version = maps_version(maps_dir)
    log.info("wrote %d map parts to %s (%.1f MB, version %s)", len(written), maps_dir,
             sum(p.stat().st_size for p in written) / 1e6, version)
    return version, written


def maps_version(maps_dir: Path) -> str:
    """Short content hash of all map parts: the page's cache-busting stamp for them."""
    h = hashlib.sha1()
    for path in sorted(maps_dir.rglob("*.js")):
        h.update(path.relative_to(maps_dir).as_posix().encode())
        h.update(path.read_bytes())
    return h.hexdigest()[:10]


def _write_js(path: Path, name: str, obj) -> Path:
    path.write_text(f"window.{name} = " + json.dumps(obj, separators=(",", ":"))
                    + ";\n")
    log.info("wrote %s (%.1f MB)", path, path.stat().st_size / 1e6)
    return path


# the figures are about 6 in wide and shown up to ~950 CSS px, i.e. ~1900 device px on a 2x
# (HiDPI) screen: 200 dpi (~1200 px) was upscaled and looked soft, 400 dpi stays sharp
STATIC_DPI = 400


def convert_figures(stems=STATIC_FIGURES, out_dir: Path = PAGE_DIR / "figures",
                    dpi: int = STATIC_DPI) -> list[Path]:
    """Rasterise manuscript figure PDFs to PNG (and copy the PDF for download)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for stem in stems:
        src = OVERLEAF / "figures" / f"{stem}.pdf"
        if not src.exists():
            raise FileNotFoundError(src)
        png = out_dir / f"{stem}.png"
        subprocess.run(["pdftocairo", "-png", "-singlefile", "-r", str(dpi),
                        str(src), str(png.with_suffix(""))], check=True)
        shutil.copy2(src, out_dir / f"{stem}.pdf")
        written.append(png)
        log.info("wrote %s", png)
    return written


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--n-boot", type=int, default=None,
                    help="bootstrap resamples (default: the manuscript's SIG_NBOOT)")
    ap.add_argument("--no-maps", action="store_true", help="skip the map parts (data/maps/)")
    ap.add_argument("--no-figures", action="store_true", help="skip the PDF->PNG step")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    if not args.no_figures:
        convert_figures()
    export_figure_data(n_boot=args.n_boot, with_maps=not args.no_maps)


if __name__ == "__main__":
    main()

# Uncertainty-Aware End-to-End AI Weather Forecasting

**Interactive companion page to the paper**
*Uncertainty-Aware End-to-End AI Weather Forecasting: Disentangling Observation and Model Contributions*
by Rodrigo Almeida, Noelia Otero, Jost Arndt, Simon Baur, Wojciech Samek and Jackie Ma (2026).

**[Open the page](https://rodrigoalmeida94.github.io/e2e-ensemble/)** ·
[Paper (arXiv:2608.30795)](https://arxiv.org/abs/2608.30795) ·
[Code](https://doi.org/10.5281/zenodo.24534696) ·
[Weights & data](https://doi.org/10.57967/hf/11853)

## About the paper

End-to-end AI weather models such as Aardvark Weather go straight from raw observations to a
forecast, with no traditional data assimilation. We turn this model into a probabilistic ensemble
with two sources of spread:
- **Encoder:** a stochastic encoder produces several plausible analyses from the observations.
- **Processor:** Monte Carlo dropout in the processor carries model uncertainty through the forecast.

The resulting ensemble is more accurate than the deterministic model and close to calibrated, and
it splits the forecast uncertainty into an observation part and a model part. Withholding one
observation stream at a time shows how much each source contributes.

## What the page offers

- **A short summary of the paper**, with the headline results up front and details that fold out
  on demand.
- **Interactive versions of the main figures.** You can switch variables, lead times, metrics and
  withheld observation streams, explore the global maps, and compare against the published
  figures.
- **An animated visual abstract** of how the ensemble is built.

The page is a static site: it makes no external requests and sets no cookies.

## Citation

```bibtex
@article{almeida2026uncertainty,
  title   = {Uncertainty-Aware End-to-End {AI} Weather Forecasting:
             Disentangling Observation and Model Contributions},
  author  = {Almeida, Rodrigo and Otero, Noelia and Arndt, Jost and
             Baur, Simon and Samek, Wojciech and Ma, Jackie},
  journal = {arXiv preprint arXiv:2608.30795},
  year    = {2026}
}
```

## View it locally

Open `index.html` in a browser, or serve the folder:

```bash
python -m http.server 8000   # then open http://localhost:8000
```

Notes for editing and rebuilding the page are in [build/MAINTAINING.md](build/MAINTAINING.md).

## Credits

Interactive charts use [Plotly.js](https://plotly.com/javascript/) (MIT license, bundled in
`vendor/`); text is set in [Inter](https://rsms.me/inter/) (SIL Open Font License, `fonts/OFL.txt`).

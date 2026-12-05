# Independent Shapely reference (owner: geometry)

This is an independent model of the plot geometry. It reads only the WGS84 fixtures in `tests/fixtures/plots/` and writes `expected/*.json`. The TypeScript tests in `src/engine/geom/geom.test.ts` must agree with those files within 0.01 m².

| Side | Projection | Polygon maths |
|---|---|---|
| TypeScript engine | In-house Krüger series (`src/engine/geom/projection.ts`) | clipper2-ts 2.0.1 plus in-house shoelace |
| This reference | PROJ 9.4.1 via pyproj 3.7.0 | GEOS 3.11.4 via Shapely 2.0.6 |

The two sides share no code.

## Regenerate

```sh
python -m venv .venv-shapely
.venv-shapely/Scripts/pip install -r reference/shapely/requirements.txt   # bin/ on macOS/Linux
.venv-shapely/Scripts/python reference/shapely/compare.py
```

Commit `expected/*.json` with any fixture change. Keep the virtual environment out of the repo.

# Visualization data

Public data for the hidden overlay, stored as static JSON. No API keys, no dependencies.

| Dataset | Contents | Source and terms |
| --- | --- | --- |
| `superfund` | Every EPA National Priorities List site: name, place, dates listed and deleted | [EPA](https://www.epa.gov/superfund/superfund-national-priorities-list-npl), U.S. government data |
| `county-income` | Median household income by county, 2025 | [Census SAIPE](https://www.census.gov/programs-surveys/saipe.html), U.S. government data |
| `cbr-rates` | Official rouble rates for 17 currencies, past year, daily | [Bank of Russia](https://www.cbr.ru/eng/currency_base/daily/), credit the source |
| `earthquakes` | Magnitude 4.5+ worldwide, past 30 days | [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php), [public domain](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) |
| `solar-wind` | Speed, density and magnetic field, past 7 days, 10-minute averages | [NOAA SWPC](https://www.swpc.noaa.gov/products/real-time-solar-wind), [public domain](https://www.weather.gov/disclaimer) |
| `co2` | Monthly mean at Mauna Loa since 1958 | [NOAA GML](https://gml.noaa.gov/ccgg/trends/data.html) and Scripps, freely available, credit requested |

Each dataset carries the credit line to show in `source.attribution`. Don't present the data as official
or imply that the agencies endorse the page.

## Using it

```js
import { loadIndex, loadDataset } from './data.js';

const { columns, rows } = await loadDataset('earthquakes');
const [time, lon, lat, depth, mag] = rows[0];
```

## Schema (version 1)

`data/index.json` is `{ schema, datasets }`, with an `id`, `title`, `file`, `kind`, `units`, `source`,
`updated`, `coverage` and row count (`rows`) for each dataset. Each dataset file has:

- `schema`, `id`, `title`, `description`
- `kind`: `events` (irregular, one row per event) or `series` (samples over time)
- `source`: `name`, `url`, `licence`, `attribution`
- `updated`: when the content last changed, not when it was last checked
- `coverage`: `start` and `end`, the times of the first and last rows
- `columns`: `name`, `unit`, `description`, and the `min` and `max` in this file, for scaling
- `rows`: arrays of numbers, or text where a column's `unit` is `text`, in column order, oldest first. The first column is always `time`, in Unix
  seconds UTC (negative before 1970). There are no nulls; missing samples are left out.

## Refreshing

```sh
node hidden/pipeline/refresh.mjs                   # needs Node 20 or later
node --test hidden/pipeline/pipeline.test.mjs
```

A source that fails, looks wrong or has gone stale keeps its last good file. The others still refresh, and
the exit code is 1. Files whose data hasn't changed aren't rewritten.

`.github/workflows/refresh-data.yml` does this daily, commits any changes, and requests a Pages build, because
commits pushed with a workflow's built-in token
[don't trigger one](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Adding a dataset

1. Copy a file in `pipeline/sources/`. Set the metadata, column ranges, `minRows` and `maxAgeDays`, and write
   `parse(text)` to return rows, throwing if the input looks wrong.
2. Add it to `SOURCES` in `pipeline/refresh.mjs`, and add a test.
3. Run the refresh and the tests. Files over 250 KB are refused.

## The scenes

`scroll.js` shows three scenes, one after another: `viz.js` (the map), `sky.js` (static that resolves into the
cosmic microwave background) and `rates.js` (exchange rates against the rouble, as lines from a common start).

## The sky

`data/planck-cmb.jpg` is the Planck 2015 map of the cosmic microwave background (SMICA): the whole sky in galactic
coordinates, equirectangular, longitude 0 in the middle and increasing to the left. Black to white is -500 to +500
microkelvin. Image made with the CDS [hips2fits](https://alasky.cds.unistra.fr/hips-image-services/hips2fits) service
from the `CDS/P/PLANCK/R2/CMB` survey (CNRS/Unistra, ODbL 1.0; data: Planck Legacy Archive). Based on observations
obtained with [Planck](http://www.esa.int/Planck), an ESA science mission with instruments and contributions directly
funded by ESA Member States, NASA, and Canada. The static around it is generated in the browser and is not data.

## The map

`viz.js` draws `superfund` over `county-income`, on county shapes in `data/us-counties.json`, for the
48 contiguous states and D.C. The shapes are
not part of the daily refresh. Rebuild them with `node hidden/pipeline/build-map.mjs` if county boundaries
change. `county-income` is pinned to one year: a new one comes out each winter, set by `YEAR` in its source.

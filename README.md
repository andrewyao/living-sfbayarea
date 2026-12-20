# Living San Francisco Bay Area

**Live at [andrewyao.app/living-sfbayarea](https://andrewyao.app/living-sfbayarea)**

San Francisco, Oakland, Silicon Valley and the bay between them in miniature, running on live public data.

![San Francisco and the bay as a 3D miniature](cities/sfbayarea/static/media/poster.jpg)

An independent experiment. Not affiliated with or endorsed by any data provider. Not for navigation, safety or travel decisions.

**Status:** the map covers Marin and Berkeley to San Jose. The public site has live ships and weather. Live planes and transit are not connected; the BART lines are drawn from its published schedule.

## Run it

Needs Node 22.12 or newer (20.19+ also works), plus [uv](https://docs.astral.sh/uv/) and `curl` to build the map.

```sh
git clone https://github.com/andrewyao/living-sfbayarea && cd living-sfbayarea
npm install
cp .env.example .env     # then set CITY=sfbayarea in .env
npm run bake             # build the map tiles from public data
npm run dev              # http://localhost:5173
```

Set `CITY=sfbayarea` before you bake or run anything: the code defaults to a different city without it.

There is no ready-made tile pack to download, so the bake is required. It fetches OpenStreetMap, Overture Maps, elevation and BART schedule data, and writes the tiles to `web/public/city`. Without them the server starts but the map is empty.

To run the map without live feeds, use `DISABLE_ADAPTERS=. npm run dev`.

### API keys (optional)

The local server runs with no keys. These free ones, set in `.env`, turn on more feeds:

| Key | What it adds | Get one |
|---|---|---|
| `TOMTOM_API_KEY` | Live traffic speeds on the roads | [developer.tomtom.com](https://developer.tomtom.com/) |
| `NPS_API_KEY` | Events at Bay Area national parks | [nps.gov/subjects/developer](https://www.nps.gov/subjects/developer/get-started.htm) |
| `TICKETMASTER_API_KEY` | Concerts, games and shows | [developer.ticketmaster.com](https://developer.ticketmaster.com/) |

`.env` is ignored by git; never commit it. The public site does not use these feeds.

## Where things are

| Path | Purpose |
|------|---------|
| `cities/sfbayarea/city.json` | Centre, bounds, airports, views, place names and credits |
| `cities/sfbayarea/bake.json` | Map sources, building styles, and the bridges with the source of each height |
| `cities/sfbayarea/areas.geojson` | Neighborhood and city outlines |
| `deploy/cloudflare/` | The Worker that serves live ships and weather |

## Test and publish

```sh
CITY=sfbayarea npm test
tools/deploy-map.sh build    # build the public site into out/map-only
tools/deploy-map.sh          # build and publish to andrewyao.app/living-sfbayarea
```

Publishing needs access to the site's Cloudflare account.

## Data credits

- **Map:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and [Overture Maps Foundation](https://overturemaps.org/)
- **Neighborhoods:** [DataSF](https://data.sf.gov/) and US Census Bureau
- **BART lines:** [BART](https://www.bart.gov/schedules/developers)
- **Ships:** [Open Waters AIS](https://openwaters.io/)
- **Weather:** [Open-Meteo](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))

## Licence

MIT; see [LICENSE](LICENSE). Built on [Living Boston](https://github.com/RealMithrandir/living-boston) by Philip Anderson, through [Ankit Badatala's port](https://github.com/asbadatala/living-dc) of it.

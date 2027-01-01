# Living San Francisco Bay Area

**Live at [andrewyao.app/living-sfbayarea](https://andrewyao.app/living-sfbayarea)**

San Francisco, Oakland, Silicon Valley and the bay between them in miniature, running on live public data.

![San Francisco and the bay as a 3D miniature](cities/sfbayarea/static/media/poster.jpg)

An independent experiment. Not affiliated with or endorsed by any data provider. Not for navigation, safety or travel decisions.

**Status:** the map covers Marin and Berkeley to San Jose. The public site has live ships and weather. Locally, planes, Bay Wheels, estimated BART trains, and street closures run with no keys. Muni vehicles and TomTom road speeds need the free keys below. Muni lines appear on the map after the SFMTA GTFS file is accepted and the lines are rebuilt.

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

There is no ready-made tile pack to download, so the bake is required. It fetches OpenStreetMap, Overture Maps, elevation, LiDAR, aerial photographs and BART schedule data, and writes the tiles to `web/public/city`. The first bake reads about 180 GB of LiDAR over the network, which takes an hour or more. It keeps only a summary: about 13 GB of disk in `.geo`, reused by later bakes. Without them the server starts but the map is empty.

To run the map without live feeds, use `DISABLE_ADAPTERS=. npm run dev`.

### API keys (optional)

The local server runs with no keys. Planes, Bay Wheels, BART and street closures do not need one. These free keys, set in `.env`, turn on Muni and traffic. Restart the server after you add them.

| Key | What it adds | Get one |
|---|---|---|
| `API_511_KEY` | Live Muni bus and rail positions | [511.org/open-data/token](https://511.org/open-data/token) |
| `TOMTOM_API_KEY` | Live traffic speeds and incidents on the roads | [my.tomtom.com](https://my.tomtom.com/) |
| `NPS_API_KEY` | Events at Bay Area national parks | [nps.gov/subjects/developer](https://www.nps.gov/subjects/developer/get-started.htm) |
| `TICKETMASTER_API_KEY` | Concerts, games and shows | [developer.ticketmaster.com](https://developer.ticketmaster.com/) |

**511 (`API_511_KEY`).** Open [Request or Retrieve a Token](https://511.org/open-data/token), accept the terms, and submit the form. 
511 emails the token after it verifies the address. Put that token in `.env` as `API_511_KEY=...`. 
The default limit is 60 requests an hour; this map polls Muni every 90 seconds (40 an hour). Details: [511.org/open-data/transit](https://511.org/open-data/transit).

**TomTom (`TOMTOM_API_KEY`).** Register or sign in at [my.tomtom.com](https://my.tomtom.com/). 
Open **API & SDK Keys**. A free key named “My first API key” is created for you; copy it into `.env` as `TOMTOM_API_KEY=...`. 
The Freemium plan needs no credit card. Traffic Flow vector tiles are free up to 200,000 requests a month; 
this city asks for 13 tiles every 6 minutes, about 93,600 requests in 30 days. Incidents are polled every 20 minutes. 
Steps: [How to get a TomTom API key](https://docs.tomtom.com/platform/documentation/my-tomtom/how-to-get-a-tomtom-api-key).

`.env` is ignored by git; never commit it. The public site does not use these feeds.

Muni’s schedule file is a separate download. Read and accept the [SFMTA GTFS license](https://sfmta.com/GTFS) before you fetch `https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip`. Until those lines are baked, Muni vehicles can appear but will not follow their routes.

## Where things are

| Path | Purpose |
|------|---------|
| `cities/sfbayarea/city.json` | Centre, bounds, airports, views, place names and credits |
| `cities/sfbayarea/bake.json` | Map sources, building styles, and the bridges with the source of each height |
| `cities/sfbayarea/areas.geojson` | Neighborhood and city outlines |
| `deploy/cloudflare/` | The Worker that serves live ships and weather |

## How the buildings and trees are made

Footprints come from OpenStreetMap and Overture. A tower mapped in pieces is built from those pieces. USGS LiDAR surveys, flown from 2018 to 2023, give each roof its height and shape (flat, pitched, or stepped) and each tree its place and height. Aerial photographs from 2024 give roofs up to 60 m their color. Walls, windows, doors, bay windows and chimneys are drawn, not photographed or measured. [docs/BUILDINGS.md](docs/BUILDINGS.md) says how it works and how accurate it is.

Google's 3D Tiles and Street View are not used: [their terms](https://cloud.google.com/maps-platform/terms) do not allow building models from them or showing Street View beside another map.

## Paint and curbs

Every street in the Bay Area has lane lines that stop at junctions. Divided streets have yellow lines along the median. Crosswalks and stop lines are drawn where OpenStreetMap records them:

- **Crosswalks** appear only where the map says one is painted. Central San Francisco has about 11 to a kilometer of street, Oakland and San Jose about 5, and Fremont, Concord and Livermore about 1, so in many suburbs a missing crosswalk only means nobody has mapped it. Three in ten are mapped as a single spot, and those are drawn straight across the road.
- **Stop lines** are drawn at mapped stop signs, and before a crosswalk at a traffic signal.
- **Yellow center lines** are drawn on every two-way street. Many quiet streets have none in real life.

In San Francisco, 1,480 of 1,750 km of street also run from curb to curb, with their real width, islands, bike lanes and parking lines. The city last changed its curb map in 2016, so newer bulb-outs and protected bike lanes can be missing. A street whose curbs are missing from that map, or that was rebuilt since, keeps a standard width.

Paint fades out as you zoom away, and the **Photo** layer covers it. Turn arrows and painted words are not drawn.

The simulated cars are solid wherever a street is large enough on screen to show its paint. They keep to their lanes, turn at junctions, give way to each other and cross the bridges. They do not know about traffic signals or stop signs. Farther out, they are flat shapes drawn on the road.

## Walk a street

Press the walking figure in the toolbar, or G, and pick Market, Valencia or Lombard Street to walk its length. A walk begins at eye level, in the right-hand lane as if you were driving, and slows behind a car in front. **Above** lifts it over the street. The fronts you pass are drawn, not photographed: they do not show what a building really looks like. The ground follows a 31 m grid, so Lombard's crooked block is smoother than the real one.

Street lamps, hydrants, meters, benches and other street furniture beside the walk are invented, like the parked cars. So are the road's cracks and patches. Raised curbs follow the city's curb map, without ramps. That map leaves out the Presidio, so on Lombard Street west of Lyon the curbs are worked out from OpenStreetMap's road and footpaths, and no cars are parked there. There are no traffic signals, because the simulated cars would not obey them.

A walk has sound: passing cars, footsteps, rain, wind and birds, all made in the page with no recordings. **Sound** on the walk's card turns it off, and the page remembers.

The paths come from OpenStreetMap and go inside the page's script, because the published site is close to its host's limit on files. To change them, edit the list in `cities/sfbayarea/walks.py` and run:

```sh
CITY=sfbayarea PYTHONPATH=tools/bake:cities/sfbayarea/planned .geo/venv-world/bin/python cities/sfbayarea/walks.py
```

## San Francisco to come

The time panel has a slider for the years ahead. It draws the city's large planned projects as plain blocks. Most stand on their own lot; a project on several lots names only one, so its block is spread over neighboring lots and marked as an estimate. The city publishes each project's stage but no finish date, so every year is an estimate from the stage and size; the assumptions are in one table at the top of `cities/sfbayarea/bake/pipeline.py`. Heights come from the project's description, or are estimated and marked so. For the projects in `cities/sfbayarea/planned/projects.json`, researched one by one by [barrybecker4](https://github.com/barrybecker4), the height, lots and source come from there instead, and 469 Stevenson Street is drawn from its approved plans. The largest master plans are listed, not drawn. Nothing outside San Francisco is covered yet.

The pipeline is published every quarter. After the map is baked, build or refresh this layer on its own (delete `.geo/sfbayarea/future` first to fetch a new quarter):

```sh
CITY=sfbayarea .geo/venv-world/bin/python cities/sfbayarea/bake/future.py .geo/sfbayarea web/public/city
```

Below the slider is a list of planned transit and street works, also by barrybecker4, with lines on the map for those that have a settled place. It comes from `cities/sfbayarea/planned/works.json`:

```sh
CITY=sfbayarea .geo/venv-world/bin/python cities/sfbayarea/bake/planned.py web/public/city
```

Only works with a date in `checked` are baked: fill it in after confirming an entry against its links. Add `--all` to preview the rest on your own computer.

## Test and publish

```sh
CITY=sfbayarea npm test
.geo/venv-world/bin/python -m unittest discover -s cities/sfbayarea/tests/bake
tools/deploy-map.sh build    # build the public site into out/map-only
tools/deploy-map.sh          # build and publish to andrewyao.app/living-sfbayarea
```

Publishing needs access to the site's Cloudflare account.

## Data credits

- **Map:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and [Overture Maps Foundation](https://overturemaps.org/)
- **Building heights, roof shapes and trees:** [USGS 3DEP LiDAR](https://www.usgs.gov/3d-elevation-program), surveys from 2018 to 2023 (public domain)
- **Street tree species in San Francisco:** [Street Tree Inventory](https://data.sf.gov/d/tkzw-k3nq), San Francisco Public Works (public domain, PDDL)
- **Planned buildings in San Francisco:** [Development Pipeline](https://data.sf.gov/d/6jgi-cpb4) (CC0) and [parcels](https://data.sf.gov/d/acdm-wktn), San Francisco Planning and DataSF. Years are this project's estimates
- **Roof colors:** [USDA NAIP](https://planetarycomputer.microsoft.com/dataset/naip) aerial photographs, 2024 (public domain)
- **Neighborhoods:** [DataSF](https://data.sf.gov/) and US Census Bureau
- **BART lines and arrival predictions:** [BART](https://www.bart.gov/schedules/developers)
- **Muni:** [SFMTA](https://www.sfmta.com/) schedules and [511.org](https://511.org/open-data/transit) vehicle positions
- **Traffic:** [TomTom](https://developer.tomtom.com/) when `TOMTOM_API_KEY` is set
- **Ships:** [Open Waters AIS](https://openwaters.io/)
- **Weather:** [Open-Meteo](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))

## Licence

MIT; see [LICENSE](LICENSE). Built on [Living Boston](https://github.com/RealMithrandir/living-boston) by Philip Anderson, through [Ankit Badatala's port](https://github.com/asbadatala/living-dc) of it.

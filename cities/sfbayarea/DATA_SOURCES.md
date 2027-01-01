# Data sources

Generated 2026-12-28 17:24 UTC by `npm run registry` from the registry files and a running server. Do not edit by hand; edit the registry.

**52 sources investigated.** 28 integrated with no credentials, 18 integrated but waiting for a key, 6 baked into the city, 0 verified but not integrated, 0 restricted by terms or access, 0 unavailable, 0 rejected. At generation time 27 adapters were healthy and 1 were failing.

Classes: *live*, *near-real-time*, *scheduled*, *historical*, *static*, *simulated*. "Age" is how old the newest observation was when we last heard from the source. Full fields (endpoints, limits, licenses, caveats) are in the registry files and in the app under data sources.

## Waiting for a key

| Source | What it adds | To activate |
|---|---|---|
| Traffic flow vector tiles | Vector tiles: speed relative to free flow, closures | TOMTOM_API_KEY (free) |
| Traffic incidents | JSON | TOMTOM_API_KEY |
| Muni vehicle positions | GTFS-realtime vehicle positions | API_511_KEY from https://511.org/open-data |
| Birds | JSON | EBIRD_API_KEY |
| AIS Stream | AIS position and static messages over websocket | AISSTREAM_API_KEY (free at aisstream.io) |
| AISHub data exchange | Latest vessel positions JSON | AISHUB_USERNAME (run and share an AIS receiver) |
| Open Charge Map | JSON | OPENCHARGEMAP_API_KEY (free) |
| Real-time traffic flow | JSON: speed, free flow, jam factor, shape | HERE_API_KEY |
| Traffic incidents | JSON | HERE_API_KEY |
| Amtrak live trains (Amtraker v3) | JSON train positions | set AMTRAKER_PERMISSION=1 after obtaining permission |
| PurpleAir | JSON | PURPLEAIR_API_KEY |
| OpenAQ | JSON | OPENAQ_API_KEY |
| AirNow monitoring sites | JSON | AIRNOW_API_KEY |
| Cloudflare Radar outages | JSON | CLOUDFLARE_RADAR_TOKEN |
| National Park Service events | JSON | NPS_API_KEY |
| Ticketmaster Discovery API v2 | JSON | TICKETMASTER_API_KEY |
| SeatGeek API | JSON | SEATGEEK_CLIENT_ID |
| PredictHQ events | JSON | PREDICTHQ_TOKEN |

## Integrated (28)

| Source | Provider | Class | State | Age | Response | License | Known limitations |
|---|---|---|---|---|---|---|---|
| [Sensor.Community](https://github.com/opendata-stuttgart/meta/wiki/EN-APIs) | Sensor.Community | live | ok | 2 min | 9842 ms | Open Database License (as commonly published by the provide… | Sparse here. The provider already rounds positions. |
| [FAA NAS airport status](https://nasstatus.faa.gov/) | FAA ATCSCC | live | ok | 22 s | 42 ms | US government work | Coverage depends on FAA listing BOS. "Closed to" NOTAM restrictions are ignored. |
| [FAA temporary flight restrictions](https://tfr.faa.gov/) | FAA | near-real-time | ok | 21 d | 131 ms | US government work | No local TFR available to verify the polygon join end to end. |
| [Live aircraft positions (adsb.fi, fallback adsb.lol)](https://github.com/adsbfi/opendata) | adsb.fi / adsb.lol | live | ok | 2 s | 280 ms | adsb.fi: personal, non-commercial use, must cite and link a… | PIA, LADD, military, government, police, medical and unowned rotorcraft are withheld. Private aircraft carry a salted id and no registratio… |
| [Pilot reports (PIREP)](https://aviationweather.gov/data/api/) | NWS Aviation Weather Center | near-real-time | ok | 21 min | 198 ms | US government work | Only reports with turbulence, icing or wind shear are shown. |
| [TSA typical checkpoint waits at BOS](https://www.tsa.gov/) | TSA | historical | ok | 7 d | 132 ms | US government work | Statistical pattern, not a live queue. Undocumented JSON; the TSA APIs page returned 404. |
| [District 4 lane closures](https://cwwp2.dot.ca.gov/documentation/lcs/lcs.htm) | Caltrans | near-real-time | ok | 6 min | 397 ms | Caltrans public data | Each occurrence is kept by its unique index because closureID repeats. Ended closures and those starting more than two days ahead are dropp… |
| [Temporary street closures](https://data.sf.gov/d/8x25-yybr) | SFMTA / DataSF | near-real-time | ok | 33 h | 576 ms | Public domain | Covers closures permitted by SFMTA. Closures managed by Public Works or the police are not in this dataset. Shared Spaces closures are seve… |
| [Earthquakes](https://earthquake.usgs.gov/fdsnws/event/1/) | USGS | live | ok | 15 min | 148 ms | US Government work, public domain | Small events can appear hours later, after review. |
| [Tsunami messages](https://www.tsunami.gov/) | NOAA NTWC | live | ok | – | 0.21 s | US Government work, public domain | Event only when a warning, watch or advisory names this coast. That path has not been seen live. |
| [IPAWS archived alerts](https://www.fema.gov/openfema-data-page/ipaws-archived-alerts-v1) | FEMA OpenFEMA | historical | ok | – | 2213 ms | US Government public domain | Names and descriptions in alerts are discarded; cancellations, tests and weather skipped |
| [Non-weather public alerts (AMBER, evacuation, hazmat, 911 outage)](https://www.weather.gov/documentation/services-web-api) | NOAA National Weather Service | live | ok | – | 310 ms | US Government public domain | Event type, area and times only: descriptions may name people. Weather alerts belong to the env domain. Populated path not seen live. |
| [Alternative fuel stations: EV charging](https://developer.nlr.gov/docs/transportation/alt-fuel-stations-v1/nearest/) | U.S. DOE AFDC / National Laboratory of … | near-real-time | ok | 9 h | 2598 ms | U.S. government work, public domain; credit AFDC | Locations and equipment only, no live occupancy. |
| [Internet outage signals](https://api.ioda.inetintel.cc.gatech.edu/v2/) | IODA, Georgia Tech | near-real-time | ok | 14 min | 888 ms | copyright Georgia Tech, data license unclear | Responses carry "All Rights Reserved" and no data license was found. The related software is licensed for academic use. Get permission befo… |
| [Wildlife seen in the last 48 h](https://api.inaturalist.org/v2/docs/) | iNaturalist | near-real-time | ok | 66 s | 387 ms | per observation, mostly CC BY-NC | People excluded by taxon. Positions rounded to 100 m, obscured ones to 0.1 degree and kept obscured. No observer names; photos only when CC… |
| [Shortwave radio conditions](https://wspr.live/) | WSPR.live | live | ok | 4 min | 498 ms | free, volunteer service (as commonly published by the provi… | Totals only, no callsigns. |
| [Asteroid close approaches](https://ssd-api.jpl.nasa.gov/doc/cad.html) | NASA JPL CNEOS | scheduled | ok | 17 h | 197 ms | US Government work, public domain | Sizes are a range inferred from brightness. |
| [Kp, aurora, flares, solar wind](https://www.swpc.noaa.gov/products) | NOAA SWPC | live | ok | 2 h | 138 ms | US Government work, public domain | Products now use objects instead of arrays of arrays; both shapes are handled. |
| [Moon, planets, meteor showers, eclipses](https://www.imo.net/) | Computed (Meeus; JPL approximate elemen… | scheduled | ok | 0 s | – | own computation | Moon 0.02 degree, planets a few arcminutes; planet magnitudes rough. |
| [Satellites overhead and ISS/Tiangong/Hubble passes](https://celestrak.org/NORAD/documentation/gp-data-formats.php) | CelesTrak + local SGP4 | live | ok | 0 s | 108 ms | free, credit CelesTrak (as commonly published by the provid… | Basis is estimated. Near-Earth orbits only. Elements refreshed every 6 h (limit 1 per 2 h). Reboosts shift passes by seconds to minutes unt… |
| [Bay Wheels GBFS](https://lyftbikes.com/system-data) | Lyft / Bay Wheels | live | ok | 53 s | 149 ms | Lyft Bike License Agreement; display with attribution; not … | Station-level counts only; no history frames; no floating-bike inventory. The system_information name is Lyft Bike. |
| [Train positions from arrival predictions](https://www.bart.gov/schedules/developers/gtfs-realtime) | BART | live | ok | 1 s | 186 ms | BART developer license. Do not use the BART logo. This site… | Positions are calculated between stations and labelled Estimated. The public permalink currently redirects to the next schedule, so the ada… |
| [ODIN real-time outages (county)](https://odin.ornl.gov/) | Oak Ridge National Laboratory / US DOE | near-real-time | error | – | 357 ms | No licence stated; public US DOE programme | County level. National Grid is the only utility reporting in eastern Massachusetts: no Eversource, so Boston proper is not covered. Happy p… |
| Curated venues | Each city's venue list | static | ok | – | – | © OpenStreetMap contributors (ODbL) for coordinates; capaci… | A curated list, not every venue. A listing whose own coordinates are more than 2 km from a venue it names keeps its own. |
| [Open Waters AIS](https://openwaters.io/api/ais/) | Open Waters | live | ok | 54 s | 700 ms | Free personal use, beta, no SLA. Volunteer-receiver data CC… | Depends on volunteer receivers near the harbor; one station supplies most positions. Aids to navigation and base stations are dropped. Boat… |
| [Airport weather stations](https://aviationweather.gov/data/api/) | FAA/NWS via aviationweather.gov | live | ok | 9 min | 2662 ms | US Government work, public domain | Ceiling stands in for a ceilometer feed; Logan's lidar/ceilometer raw data is not public. |
| [Current weather at the city's centre](https://open-meteo.com/en/docs) | Open-Meteo | near-real-time | ok | 9 min | 134 ms | CC BY 4.0, non-commercial free tier | A weather model, not a station: readings are marked estimated. A city with its own weather service replaces this feed with one of the same … |
| [Lightning strike density](https://nowcoast.noaa.gov/) | NOAA nowCOAST / OPC | near-real-time | ok | 24 min | 168 ms | US Government work, public domain | 8 km, 15 min density derived from NLDN and GLD360; metadata states it is appropriate for public distribution. The renderer smooths color ou… |

## Baked into the city (6)

| Source | Provider | License | Result | Limitations |
|---|---|---|---|---|
| [Curbs and Islands](https://data.sf.gov/d/emxt-b6yg) | San Francisco Public Works via DataSF | Public domain (PDDL) | 5,608 blocks and 1,106 islands across San Francisco | From working drawings last changed in 2016, so some lines are missing or out of date. A street with a curb missing on either side, or rebuilt since, keeps a road and sidewalks of set width. The Presidio is not in it: the curbs of Lombard Street west of Lyon are estimated from OpenStreetMap's road and footpaths. |
| [NAIP aerial photographs, 2024](https://planetarycomputer.microsoft.com/dataset/naip) | USDA via Microsoft Planetary Computer | Public domain | 174 photographs from 2024 cover every land tile | Colors roofs up to 60 m, confirms which LiDAR cells are plants, and covers the ground in the Photo view (2 m a pixel). Taller roo… |
| [Parcels, active and retired](https://data.sf.gov/d/acdm-wktn) | City and County of San Francisco via Da… | Public domain (PDDL) | All 209 lots asked for were found | A project on several lots names only one; 20 are spread over their block and marked as estimates. |
| [San Francisco Development Pipeline](https://data.sf.gov/d/6jgi-cpb4) | San Francisco Planning via DataSF | Public domain (CC0 1.0) | 2026 Q3: 1,920 records; 209 large new buildings drawn, 19 master plans listed | No finish dates and no height field: years are estimated from the stage, 185 heights are read from descriptions and 24 estimated.… |
| [San Francisco Street Tree Inventory](https://data.sf.gov/d/tkzw-k3nq) | San Francisco Public Works via DataSF | Public domain (PDDL) | 137,606 listed trees have a position; 66,410 scanned treetops took their species from one | Street trees only, not parks or yards. Gives the kind of tree drawn; position and height come from LiDAR. |
| [USGS 3DEP LiDAR point clouds](https://registry.opendata.aws/usgs-lidar/) | USGS via AWS Open Data | Public domain | 5,278 of 5,287 land tiles covered. Of 3,104 roofs mapped as pitched, 2,830 read so; of 279 mapped as flat, 51 read as pitched | Surveys flown 2018 to 2023. Newer buildings keep the mapped height. Hipped and gabled roofs are sometimes confused. |

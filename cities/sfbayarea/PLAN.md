# Plan: first load, then bridges

Written 19 December 2026. Timings are from the live site, a desktop Chrome engine and one fast connection.

## Part 1: a lighter first load

### What was measured

- The opening view is complete in 2 to 3 seconds, with 12 MB downloaded. San Jose took 3.0 s with most of its tiles not yet in Cloudflare's cache, and 1.9 s afterwards.
- After that, the page downloads the whole region's distant tiles in the background: 39 MB in all, finished at about 16 s. The earlier "44 seconds" was this background work on a first, uncached visit, not a wait for the view.
- So the cost falls on slower connections. At 10 Mbps, 12 MB is about 10 seconds before the view is complete, and the background work adds 27 MB of data.

| In the opening 12 MB | Size | Needed for the first view? |
|---|---|---|
| Terrain heights, whole region | 5.1 MB | Only coarsely |
| Map tiles in view | 4.6 MB | Yes |
| Place and street names for search and labels | 1.0 MB | No |
| Shoreline, code, fonts, transit lines | about 1.3 MB | Mostly |

### Steps

- [x] **1. Repeatable measurement.** `node tools/measure-load.mjs [site folder] --mbps 10` serves a build through one shared speed limit, web workers included.
- [x] **2. Coarse terrain first.** `tools/bake/codec.py` writes `height-coarse.bin.gz` (1.1 MB: half the resolution, 0.25 m steps). The full grid follows the opening view. Twin Peaks and Marin look slightly softer until then, with nothing floating or buried. The full file stays at 1/16 m, 5.1 MB; storing it in 0.25 m steps would save about another 1.7 MB in the background.
- [x] **3. Names after the view**, or at once when search opens.
- [x] **4. Gentler background loading.** Distant tiles load nearest first, within 16 km of where the camera is headed, and not at all when the browser asks to save data. A tile still on its way is drawn as plain land from the terrain and shoreline, so a flight from San Francisco to San Jose no longer shows sea where towns should be.
- [x] **5. Tested, published and measured again**, 19 December 2026.

### Result

Local build, opening view, `tools/measure-load.mjs`:

| | Before | After |
|---|---|---|
| Opening view complete, 10 Mbps | 11.9 s | 6.1 s |
| Opening view complete, San Jose, 10 Mbps | 9.2 s | 5.0 s |
| Downloaded by then, 10 Mbps | 13.6 MB | 7.0 MB |
| Downloaded in all | 38.7 MB | 17.7 MB |
| San Francisco to San Jose, leaving at once: frames with missing ground | 63% | 0% |

The cost: after background loading has finished, that same flight used to show full detail all the way. Now it crosses plain land that fills in as tiles arrive. Both builds complete the San Jose view about 2 s after landing.

## Part 2: bridges

### Causes found

- **Decks on the water.** `profile()` in `tools/bake/bake.py` sets a deck to the ground or water level plus an arch of at most 3.8 m. Nothing gives it a real height. The Golden Gate's roadway is drawn near the water; OpenStreetMap's tower data puts it at about 74 m.
- **Golden Gate towers missing.** OpenStreetMap has both towers in detail, up to 225 m and in their real colour, as building parts. The extract keeps them (`L['part']`, 5,795 in the region) but the bake never uses them. It uses the tower outlines instead, whose height is recorded as 0.01 m.
- **Bay Bridge towers are slabs.** Each is one outline, 160 m tall, with no parts.
- **Decks vanish when zoomed out.** Not proven. The likely cause is that a deck this low loses to the water surface at a distance. Step 2 tests it: if high decks still vanish, look at how the distant tiles are drawn.

### Steps

- [ ] **1. Deck heights.** Add a `bridges` list to `bake.json`: a name or road number, and heights along the crossing. Join a bridge's separate road pieces into one line first, so the deck has no steps, and bring both ends down to the land. Cities without the list bake exactly as before.
- [ ] **2. Golden Gate as the trial.** Bake, then check it up close, from a distance and end to end. This settles whether vanishing is fixed.
- [ ] **3. Golden Gate towers** from the OpenStreetMap parts, with their colour. Turn parts on for bridge supports only, so no other building changes.
- [ ] **4. Bay Bridge.** The western span carries two stacked decks; the eastern span has side-by-side decks and one tower. Replace the slab towers with simple shapes.
- [ ] **5. San Mateo, Dumbarton and Richmond-San Rafael** deck heights. Take heights from published Caltrans or Coast Guard clearances and note the source beside each.
- [ ] **6. Main cables** for the Golden Gate and Bay Bridge, as simple curves between tower tops. Optional: decide after seeing steps 2 to 4.
- [ ] **7. Full bake** (about 5½ minutes), compare tiles with the old map so that only bridge areas changed, run the tests, publish.

**Done when:** each of the five crossings has a continuous raised deck, stays visible when zoomed out, and carries its simulated cars; no tile away from a bridge has changed.

**Risks:** the site has room for only about 1,000 more files on Cloudflare's free plan. Neither part should add many, and `tools/pack-map.mjs` stops the build if the limit is passed.

## Order

Part 1 first. It needs a new height file but no new tiles, so it can be published alone. Part 2 changes tiles and needs the full bake.

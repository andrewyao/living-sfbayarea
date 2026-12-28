# How buildings and trees are measured

Footprints come from OpenStreetMap and Overture. Their heights, roof shapes and roof colors, and the trees around them, are measured from the air.

| Step | File | Source |
|---|---|---|
| Point clouds to 1 m cells | `tools/bake/fetch_ept.py` | USGS 3DEP LiDAR, 2018 to 2023, public domain |
| Photographs to 2 m cells | `tools/bake/fetch_naip.py` | USDA NAIP, 2024, public domain |
| Heights, roof shapes, colors | `tools/bake/roofs.py` | both |
| Trees | `tools/bake/trees.py` | both |
| Towers mapped in pieces | `tools/bake/parts.py` | OpenStreetMap |
| Which wall faces the street, and house details | `tools/bake/facade.py` | OpenStreetMap; details are invented |

## Roofs

A plane is fitted to each roof cell and its neighbors. If at least 45% of the cells lie on clean slopes, the roof is pitched. Its ridge runs across the way most of the roof falls, and its rise comes from the slope. Buildings of 250 m² or more can have up to four flat levels.

Checked against the 3,461 roofs of 30 to 500 m² whose shape is in OpenStreetMap:

| | Pitched roofs found | Narrower than 9 m | Flat roofs read as pitched |
|---|---|---|---|
| San Francisco | 92 of 110 | 47 of 64 | 4 of 105 |
| Whole map | 2,830 of 3,104 | 514 of 625 | 51 of 279 |

Roofs hidden under trees are left out of these counts (78 of 3,461); they keep the map's height. The 45% limit was chosen on San Francisco and Santa Clara roofs only. Telling a hipped roof from a gable is less reliable, most of all on nearly square houses.

A survey's height outranks the map's, with one exception. When the map lists 35 m or more and a survey from before 2023 saw less than 27% of that, the building is taken to be newer than the survey. A map height about 3.3 times too great is feet entered as meters, and the survey corrects it.

### On top of flat roofs

Stair heads, lift rooms and air handlers are drawn as plain boxes on flat roofs of 150 m² or more (buildings of 200 m² or more). A box is a patch of survey cells 1.2 to 14 m above the roof around it, squared to the building, at most 14 to a roof level. Parapets, masts and anything narrower than about 2.4 m are left out.

Checked on 3,164 boxes in six downtown San Francisco tiles: the median error in height above the roof is 0.05 m, and nine in ten are within about 1.8 m. About 5% cover mostly bare roof.

## Walls and house details

Every wall in a tile carries its width and whether it faces the street, in one byte beside the roof color (`walls` in `tools/bake/facade.py`). The front is the wall turned toward the nearest street, unless another building stands against it. As a tile loads, `web/src/engine/walls.ts` measures each wall from its own corner, and the shader in `web/src/engine/buildings.ts` uses that to fit whole windows clear of the wall's ends.

These details are invented, to look like the place. They do not show what a particular house has:

- **Doors, garages, windows, shopfronts and trim** are drawn by the shader. Doors and garages are only on the street side.
- **Wall colors** are picked at random for each building from `look.walls` in `city.json`.
- **Eaves, parapets, chimneys and bay windows** are real shapes, set by `facade` in `bake.json`. Bays are only in the San Francisco neighborhoods it lists, on fronts 5 to 10 m wide with two floors or more, and not where the outline has a bay already. A parapet adds 0.35 m to the measured height of a small flat roof.

Only the nearest tiles have these shapes. Tiles further off keep plain boxes.

## Trees

A cell is canopy when its laser pulses came back as several echoes and the photograph's near-infrared shows plants there. Each treetop becomes one tree. The Santa Clara survey labels its plants, so the method was tested there with the labels hidden: it found 96% of the canopy cells.

A tile holds at most 5,200 trees, so dense forest is thinned. In San Francisco, a treetop within 5 m of a tree on the city's [street tree list](https://data.sf.gov/d/tkzw-k3nq) is drawn as that kind: broad and bare in winter (London plane), round, upright, small and flowering, pointed, flat-topped, or a palm. That names 66,410 trees. The list never adds a tree or moves one.

A treetop over 18 m tall within 6 m of a building at least 12 m tall and near its height is dropped, because tower edges split laser pulses as leaves do. Downtown San Francisco is kept clear of trees (`noTrees` in `city.json`).

The place, height and (in San Francisco) kind of a tree are measured. Its shape is drawn, in `web/src/engine/trees.ts`:

- **Leafy trees** are seven clumps of leaf sprays over a dark core, wider, rounder or narrower by kind.
- **Bare trees** are forked limbs that end in twigs. A tree that drops its leaves changes shape when the season passes the halfway point.
- **Palms** are a slim trunk under arching fronds.
- **Conifers**, pointed and flat-topped, are boughs in a spiral up a trunk, each carrying crossed sprays of needles, after the Christmas tree in lightandxmas. Of the unnamed trees over 12 m, one in seven is taken for a conifer.

Each shape has a full, a lighter and a far version. `splitTrees` sorts a tile's trees by shape.

Elsewhere species are not known, so three trees in four, picked at random, keep their leaves all year (`look.evergreen` in `city.json`). That is the evergreen share of San Francisco's street trees in the [2004 USDA analysis](https://research.fs.usda.gov/treesearch/45986). [Hayward's city trees](https://www.hayward-ca.gov/sites/default/files/Urban%20Forest%20Resource%20Analysis.pdf) are nearer half.

## What is not measured

Walls, windows and house details are drawn. Roofs over 60 m keep a drawn color, because tall buildings lean in the photographs. Nine tiles, almost all water, have no survey.

#!/bin/sh
# The worldwide recipe: any place from OpenStreetMap, Overture Maps and open elevation tiles.
# Run through `npm run bake` (tools/bake.sh), which sets CITY, ROOT, G (downloads) and OUT (tiles).
# Needs: uv (or python3.12 + pip), curl, 1 to 2 GB of disk, about 4 GB of memory, 5 to 15 minutes. A city with "lidar.surveys"
# also reads its point clouds once: for the Bay Area about 180 GB over the network, 13 GB kept, and 16 GB of memory.
# cities/<CITY>/bake.json must name an OpenStreetMap extract that covers the place:
#   { "osm": "https://download.geofabrik.de/north-america/us/washington-latest.osm.pbf", "gtfs": ["https://.../gtfs.zip"] }
set -e
: "${ROOT:?run this with: npm run bake}"; cd "$ROOT"; B=tools/bake; C=cities/$CITY
mkdir -p "$G/osm" "$G/overture" "$G/ras" "$G/misc" "$OUT" "$ROOT/data"
V=$ROOT/.geo/venv-world
[ -x "$V/bin/python" ] || { uv venv -q --python 3.12 "$V"; uv pip install -q --python "$V/bin/python" -r $B/requirements.txt; }
PY=$V/bin/python
[ -f "$C/bake.json" ] || { echo "$C/bake.json is missing: it names the OpenStreetMap extract to build from (see docs/NEW_CITY.md)"; exit 1; }
cfg() { "$PY" -c "import json,sys; v=json.load(open('$C/bake.json')).get(sys.argv[1]); print('\n'.join(v) if isinstance(v,list) else (v or ''))" "$1"; }
get() { [ -s "$2" ] || { echo "downloading $1"; curl -fSL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"; }; }
OSM=$(cfg osm); [ -n "$OSM" ] || { echo "$C/bake.json needs \"osm\": the address of an .osm.pbf extract that covers the place (download.geofabrik.de lists them)"; exit 1; }
get "$OSM" "$G/osm/region.osm.pbf"
T=$(cfg streetTrees); [ -z "$T" ] || get "$T" "$G/misc/street_trees.csv"
i=0; cfg gtfs | while read -r u; do [ -n "$u" ] || continue; get "$u" "$G/misc/gtfs_$i.zip" || echo "could not fetch $u; its lines will be missing"; i=$((i + 1)); done
[ -s "$G/overture/water.parquet" ] || "$PY" $B/fetch_overture.py "$G/overture"
[ -s "$G/osm/layers.pkl" ] || "$PY" $B/osm_extract.py "$G/osm/region.osm.pbf" "$G/osm/layers.pkl"
[ -s "$G/ras/dtm10f.npy" ] || "$PY" $B/fill_dtm.py "$G/ras"
if "$PY" -c "import json,sys; sys.exit(not (json.load(open('$C/bake.json')).get('lidar') or {}).get('surveys'))"; then
  [ -s "$G/land.json" ] || "$PY" $B/land_tiles.py "$G/overture" "$G/land.json"
  uv pip install -q --python "$PY" -r $B/requirements.txt; "$PY" $B/fetch_ept.py "$G/lidar" "$G/land.json"
  [ -z "$(cfg roofColour)" ] || "$PY" $B/fetch_naip.py "$G/photo" "$G/land.json"
fi
CURBS=$(cfg curbs); [ -z "$CURBS" ] || [ -s "$G/misc/curbs.json" ] || PYTHONPATH=$B "$PY" "$C/$CURBS" "$G/misc/curbs.json"
# what is painted on the streets; older than the extract, it is made again
[ -z "$(cfg markings)" ] || [ "$G/osm/paint.json" -nt "$G/osm/region.osm.pbf" ] || "$PY" $B/osm_paint.py "$G/osm/region.osm.pbf" "$G/osm/paint.json"
"$PY" $B/bake.py "$G" "$OUT"
"$PY" $B/shore.py "$G" "$OUT"
"$PY" $B/shapes.py "$G" "$OUT"
"$PY" $B/codec.py "$OUT"
[ ! -d "$G/photo" ] || "$PY" $B/photo.py "$G/photo" "$OUT"
echo "$CITY baked into $OUT"

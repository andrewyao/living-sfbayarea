"""The 1 km tiles of the bake frame with any land in them, as a JSON list: what the LiDAR and the photographs are fetched for.

  land_tiles.py OVERTURE_DIR OUT.json"""
import json, sys
import duckdb, shapely
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from geo import TILE, TX0, TY0, TX1, TY1, to_local

sea = [to_local(shapely.make_valid(shapely.from_wkb(bytes(w)))) for (w,) in duckdb.connect().execute(f"select wkb from '{sys.argv[1]}/water.parquet' where subtype = 'ocean' or class in ('ocean', 'bay', 'strait')").fetchall()]
sea = [g for g in sea if g.area > 0]; tree = shapely.STRtree(sea); out = []
for x in range(TX0, TX1 + 1):
    for y in range(TY0, TY1 + 1):
        b = shapely.box(x * TILE, y * TILE, (x + 1) * TILE, (y + 1) * TILE); wet = shapely.union_all([shapely.intersection(sea[k], b) for k in tree.query(b, predicate='intersects')])
        if wet.area < .9999 * b.area: out.append((x, y))
json.dump(out, open(sys.argv[2], 'w')); print(len(out), 'tiles with land')

"""Buildings drawn from their OpenStreetMap parts (building:part): stepped towers, spires and domes instead of one box.

A part replaces nothing on its own. The parts of a building are used only when together they cover its outline, because
drawing both the outline and its parts stands a box around the real shape."""
import os, sys
from dataclasses import dataclass, replace
import numpy as np, shapely
# the roof shapes and tag rules are the ones written for DC's landmarks
sys.path.append(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'cities', 'dc', 'bake'))
from landmarks_osm.build import _SHAPE_ALIAS, _default_roof_height
from landmarks_osm.geometry import extrude_polygon
from landmarks_osm.osmio import parse_direction, part_heights

COVER = 0.8      # share of the outline its parts must cover
REACH = 0.9      # share of the building's height its parts must reach
MAX_H = 400.0
BELOW = 4.0      # walls run this far under the ground, so a slope shows no gap


@dataclass(frozen=True)
class Part:
    poly: shapely.Polygon
    base: float
    top: float | None    # None: the map gives this part no height
    shape: str
    roof: float | None   # None: work it out from the shape
    angle: float | None
    direction: float | None
    orientation: str | None


def read(layer):
    """The parts in the OSM layer [(geometry, tags)] that stand above ground, one Part per polygon."""
    out = []
    for g, t in layer:
        if t.get('building:part') == 'no' or t.get('location') == 'underground': continue
        top, base, roof, angle = part_heights(t); base = max(base, 0.0)
        if top is not None:
            top = min(top, MAX_H)
            if top <= base + 0.05: continue
        shape = _SHAPE_ALIAS.get((t.get('roof:shape') or 'flat').lower(), 'flat')
        for p in shapely.get_parts(g if g.is_valid else g.buffer(0)):
            if p.geom_type != 'Polygon' or p.area < 0.5: continue
            out.append(Part(p, base, top, shape, roof, angle, parse_direction(t.get('roof:direction')), t.get('roof:orientation')))
    return out


def replacing(outline, parts, height=None):
    """The parts that stand in for this outline, or [] when they do not describe it whole.

    They must cover the outline and reach the building's own height. Where the known parts stop short, the part that was
    left without a height is taken to be the one that reaches it (the shaft of 140 New Montgomery)."""
    if not outline.is_valid: outline = outline.buffer(0)
    mine = [p for p in parts if outline.contains(p.poly.representative_point())]
    known = [p for p in mine if p.top is not None]
    if not known or not outline.area: return []
    if height and max(p.top for p in known) < REACH * height:
        known += [replace(p, top=min(height, MAX_H)) for p in mine if p.top is None and p.base < height]
        if max(p.top for p in known) < REACH * height: return []
    covered = shapely.union_all([p.poly for p in known]).intersection(outline).area
    return known if covered >= COVER * outline.area else []


def pyramid(pieces, height):
    """A pyramid mapped as a stack of flat boxes around one pyramidal part: keep that part, at full height, and its trim."""
    return [replace(p, base=0.0, top=min(height, MAX_H)) if p.shape == 'pyramidal' else p for p in pieces if p.shape != 'flat']


def mesh(p, z0):
    """A part as (vertices, triangle indices), standing on ground at z0."""
    roof = min(_default_roof_height(p.shape, p.poly, p.angle, p.roof), p.top - p.base)
    m = extrude_polygon(p.poly, min_z=p.base if p.base > 0.05 else -BELOW, height=p.top, roof_height=roof, roof_shape=p.shape,
                        roof_direction=p.direction, roof_orientation=p.orientation)
    v = np.array(m.vertices, 'f8'); v[:, 2] += z0
    return v, np.asarray(m.triangles).reshape(-1)

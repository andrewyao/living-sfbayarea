"""Where the trees stand, and how tall: the tops of the canopy in a LiDAR survey.

A cell is canopy when most of its pulses split on the way down, as they do in leaves, and the aerial photograph shows
plants there. Either alone is fooled: roof edges and wires split pulses, and lawns and green roofs are green."""
import numpy as np
from scipy import ndimage
from roofs import TILE

LOW, HIGH = 3.0, 75.0           # metres: shrubs and parked vans are below, the tallest redwoods here above


def canopy(survey, photos, tx, ty):
    """(height above ground, is canopy) in 1 m cells over a tile, and which cells the survey reaches; None with no survey."""
    if survey is None or survey.tile(tx, ty) is None: return None
    box = tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE; w, _, _ = survey.window(*box)
    seen = np.isfinite(w['ground']); top = np.fmax(w['roof'], w['canopy']) - w['ground']; top = np.where(np.isfinite(top), top, 0); up = (top > LOW) & (top < HIGH)
    def blur(a): return ndimage.gaussian_filter(np.where(up, a, 0).astype('f4'), 1.5)
    split = blur(w['leaf']) / np.maximum(blur(w['n']), 1e-3); px = photos.raw(*box)[0]['rgbn'].astype('f4') if photos else np.zeros((TILE // 2, TILE // 2, 4), 'f4')
    red, near = px[..., 0], px[..., 3]; green = ndimage.maximum_filter((near - red) / np.maximum(near + red, 1), 3); green = np.where(px[..., :3].any(2), green, np.nan)
    green = np.repeat(np.repeat(green, 2, 0), 2, 1)
    with np.errstate(invalid='ignore'): leafy = np.where(np.isnan(green), split > .5, (split > .3) & (green > .05))
    return top, up & leafy, seen


def tops(height, leafy, kill, cap):
    """Tree tops as (n, 3): metres east and north in the tile, and height. A tree is the highest point within a crown's
    reach, which grows with its height. Over `cap`, an even sample, the same one every bake."""
    H = np.where(leafy & ~kill, height, 0).astype('f4'); S = ndimage.gaussian_filter(H, 1.0); peak = np.zeros(H.shape, bool)
    S += np.add.outer(np.arange(H.shape[0]), np.arange(H.shape[1]) * 1.7).astype('f4') * 1e-5       # one winner where a crown's top is level
    for lo, hi, size in ((LOW, 8, 5), (8, 16, 7), (16, HIGH, 11)): peak |= (S == ndimage.maximum_filter(S, size=size)) & (H >= lo) & (H < hi)
    peak &= ndimage.uniform_filter((H > 0).astype('f4'), 3) > .5       # a crown, not a pole or a wire
    r, c = np.nonzero(peak)
    if len(r) > cap: k = np.argsort((r * 7919 + c * 104729) % 100003, kind='stable')[:cap]; r, c = r[k], c[k]
    return np.column_stack([c + .5, H.shape[0] - r - .5, H[r, c]]).astype('f4')

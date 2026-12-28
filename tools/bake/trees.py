"""Where the trees stand, and how tall: the tops of the canopy in a LiDAR survey.

A cell is canopy when most of its pulses split on the way down, as they do in leaves, and the aerial photograph shows
plants there. Either alone is fooled: roof edges and wires split pulses, and lawns and green roofs are green."""
import csv
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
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


def walls(height, buildings):
    """How high the buildings within 6 m of each cell stand. The survey splits its pulses on a tower's edge as leaves do."""
    return ndimage.maximum_filter(np.where(buildings, height, 0), 13)


def tops(height, leafy, kill, cap, beside=None):
    """Tree tops as (n, 3): metres east and north in the tile, and height. A tree is the highest point within a crown's
    reach, which grows with its height. Over `cap`, an even sample, the same one every bake."""
    H = np.where(leafy & ~kill, height, 0).astype('f4'); S = ndimage.gaussian_filter(H, 1.0); peak = np.zeros(H.shape, bool)
    S += np.add.outer(np.arange(H.shape[0]), np.arange(H.shape[1]) * 1.7).astype('f4') * 1e-5       # one winner where a crown's top is level
    for lo, hi, size in ((LOW, 8, 5), (8, 16, 7), (16, HIGH, 11)): peak |= (S == ndimage.maximum_filter(S, size=size)) & (H >= lo) & (H < hi)
    peak &= ndimage.uniform_filter((H > 0).astype('f4'), 3) > .5       # a crown, not a pole or a wire
    if beside is not None: peak &= (H < 18) | (H < .6 * beside) | (beside < 12)       # not a piece of the tower next to it
    r, c = np.nonzero(peak)
    if len(r) > cap: k = np.argsort((r * 7919 + c * 104729) % 100003, kind='stable')[:cap]; r, c = r[k], c[k]
    return np.column_stack([c + .5, H.shape[0] - r - .5, H[r, c]]).astype('f4')


# How a tree is drawn, by the first word of its botanical name. The shader (web/src/engine/trees.ts) reads the same numbers.
KINDS = {
    1: """Platanus Ginkgo Ulmus Acer Quercus Liquidambar Jacaranda Fraxinus Pistacia Koelreuteria Populus Aesculus Zelkova
          Tilia Betula Robinia Liriodendron Celtis Carpinus Gleditsia Morus Salix Alnus Albizia Ceiba Parrotia""",      # broad, bare in winter
    2: """Magnolia Pittosporum Metrosideros Ficus Arbutus Olea Eriobotrya Ligustrum Laurus Schinus Myoporum Leptospermum
          Ceratonia Syzygium Ceanothus Rhaphiolepis Photinia Rhamnus Cinnamomum Persea Citrus Ilex Heteromeles Cotoneaster
          Cupaniopsis Dodonaea Cassia""",                                                                                # round, evergreen
    3: """Lophostemon Tristaniopsis Acacia Callistemon Maytenus Corymbia Eucalyptus Melaleuca Lagunaria Agonis Podocarpus
          Afrocarpus Lyonothamnus Geijera Hymenosporum Elaeocarpus Casuarina Grevillea Hakea""",                         # upright, evergreen
    4: "Prunus Pyrus Crataegus Crateagus Malus Cercis Lagerstroemia Chitalpa",                                          # small, flowers in spring
    5: "Sequoia Sequoiadendron Juniperus Taxus Cedrus Thuja Araucaria Cupressocyparis Calocedrus Abies Picea Pseudotsuga",  # pointed
    6: "Pinus Cupressus",                                                                                               # flat-topped, as the Monterey ones are
    7: "Washingtonia Syagrus Phoenix Trachycarpus Chamaerops Brahea Cordyline Yucca",                                    # palm
}
KIND = {g.lower(): k for k, names in KINDS.items() for g in names.split()}
WINTER_OAKS = 'rubra', 'palustris', 'coccinea', 'lobata', 'kelloggii', 'robur'


def kind(name):
    """The drawn kind of a species such as 'Platanus x hispanica :: Sycamore, London Plane'; 0 when it is not known."""
    w = name.split('::')[0].lower().split()
    if not w: return 0
    if w[0] == 'quercus': return 1 if any(o in w for o in WINTER_OAKS) else 2       # most oaks here are live oaks
    return KIND.get(w[0], 0)


class Listed:
    """A city's own list of street trees: (n, 2) metres east and north, and each one's kind. It names the trees; where a tree
    stands and how tall it is come from the survey."""
    def __init__(s, at, kinds): s.at, s.kinds, s.tree = np.asarray(at, 'f8').reshape(-1, 2), np.asarray(kinds, int), cKDTree(np.asarray(at, 'f8').reshape(-1, 2))
    @classmethod
    def read(cls, path, project):
        """From a CSV with species, latitude and longitude. project: (longitudes, latitudes) to metres east and north."""
        with open(path, newline='') as f: rows = [(float(r['longitude']), float(r['latitude']), kind(r['species'])) for r in csv.DictReader(f) if r['latitude'] and r['longitude']]
        a = np.array([r for r in rows if r[2]], 'f8').reshape(-1, 3); return cls(np.column_stack(project(a[:, 0], a[:, 1])), a[:, 2])
    def name(s, at, reach=5.0):
        """The kind of each tree at (n, 2), from the closest listed one within reach. A listed tree names one tree."""
        out = np.zeros(len(at), int)
        if not len(at) or not len(s.at): return out
        d, k = s.tree.query(at, k=min(4, len(s.at)), distance_upper_bound=reach); d, k = d.reshape(len(at), -1), k.reshape(len(at), -1); used = set(); done = np.zeros(len(at), bool)
        for q in np.argsort(d, axis=None):
            i, j = divmod(int(q), d.shape[1])
            if not np.isfinite(d[i, j]): break
            if done[i] or int(k[i, j]) in used: continue
            done[i] = True; used.add(int(k[i, j])); out[i] = s.kinds[k[i, j]]
        return out

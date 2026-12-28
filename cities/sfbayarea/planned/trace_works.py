"""Draws the planned transit and street works as GeoJSON in geometry/, for a person to check against each agency's map.
  CITY=sfbayarea PYTHONPATH=tools/bake python cities/sfbayarea/planned/trace_works.py [G]     G defaults to .geo/sfbayarea
The Portal comes from MTC's Plan Bay Area 2050 line (a sketch of seven points). Streets and existing tracks are traced
from the OpenStreetMap extract the bake already downloaded. The extract keeps no proposed or under-construction rail,
so nothing here is taken from such tags. Each file says where its lines came from and how precise they are."""
import json, os, pickle, sys
import numpy as np, shapely
from shapely.ops import linemerge
from geo import fwd, inv

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'geometry')
MTC = ('https://services3.arcgis.com/i2dkYWmb4wHvYPda/arcgis/rest/services/planbayarea2050_rtp_line/FeatureServer/0/query'
       "?where=map_id%3D%27SF-026%27&outFields=map_id,rtp_id,subcompone&outSR=4326&f=geojson")


def box(w, s, e, n):
    (x0, x1), (n0, n1) = fwd([w, e], [s, n]); return shapely.box(float(x0), float(n0), float(x1), float(n1))


def deg(g):
    """A local line or point, in metres, as GeoJSON coordinates."""
    a = np.asarray(g.coords); lon, lat = inv(a[:, 0], a[:, 1])
    c = [[round(float(x), 7), round(float(y), 7)] for x, y in zip(lon, lat)]
    return c[0] if g.geom_type == 'Point' else c


def feature(g, **props):
    parts = [p for p in shapely.get_parts(g) if not p.is_empty]
    if g.geom_type == 'Point': geom = {'type': 'Point', 'coordinates': deg(g)}
    elif len(parts) == 1: geom = {'type': 'LineString', 'coordinates': deg(parts[0])}
    else: geom = {'type': 'MultiLineString', 'coordinates': [deg(p) for p in parts]}
    return {'type': 'Feature', 'properties': props, 'geometry': geom}


def save(id, about, features):
    json.dump({'type': 'FeatureCollection', 'properties': {'id': id, **about}, 'features': features}, open(f'{OUT}/{id}.geojson', 'w'), indent=1)
    print(id, len(features), 'features')


def street(roads, name, area):
    """One street's centreline inside an area, joined into as few runs as it allows."""
    g = [r[0] for r in roads if r[6] == name and not r[4] and r[1] <= 5 and r[0].intersects(area)]
    return linemerge(shapely.intersection(shapely.union_all(g), area))


def corner(roads, a, b):
    """Where two named streets cross."""
    A = shapely.union_all([r[0] for r in roads if r[6] == a and not r[4]]); B = shapely.union_all([r[0] for r in roads if r[6] == b and not r[4]])
    p = shapely.intersection(A, B)
    return shapely.centroid(p) if not p.is_empty else None


def main():
    G = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(HERE))), '.geo', 'sfbayarea')
    os.makedirs(OUT, exist_ok=True)
    L = pickle.load(open(f'{G}/osm/layers.pkl', 'rb')); soma = box(-122.425, 37.735, -122.385, 37.796)
    roads = [r for r in L['road'] if r[6] and r[0].intersects(soma)]

    import requests
    mtc = requests.get(MTC, timeout=60, headers={'User-Agent': 'open-data-client/1.0'}).json()['features'][0]
    line = shapely.LineString(np.column_stack(fwd(*np.asarray(mtc['geometry']['coordinates']).T)))
    stations = [('Fourth & Townsend', corner(roads, '4th Street', 'Townsend Street')),
                ('Salesforce Transit Center', shapely.Point(fwd(-122.39637, 37.78963)))]
    save('the-portal', {'source': 'https://www.arcgis.com/sharing/rest/content/items/0b97f13ec45a48ef920c1ad597c44d60', 'revision': 'Plan Bay Area 2050 (October 2021), map_id SF-026',
                        'note': 'The corridor is MTC\'s sketch of seven points, not an engineering alignment. The stations are placed at the street corners TJPA names.'},
         [feature(line, role='corridor', precision='schematic', geometrySource=MTC)]
         + [feature(p, role='station', name=n, precision='approximate', geometrySource='https://www.tjpa.org/portaldtx/about-portal') for n, p in stations if p is not None])

    cut = lambda a, b: shapely.box(*shapely.union_all([a, b]).buffer(12).bounds)
    h4, h11, hE = corner(roads, 'Howard Street', '4th Street'), corner(roads, 'Howard Street', '11th Street'), corner(roads, 'Howard Street', 'The Embarcadero')
    # Howard runs diagonally, so a box from corner to corner holds it and little else; the street name does the rest.
    save('howard-4th-11th', {'source': 'https://www.sfmta.com/howard-streetscape-project', 'revision': 'SFMTA project page, October 2025 update', 'note': 'Traced along Howard Street from 4th to 11th.'},
         [feature(street(roads, 'Howard Street', cut(h4, h11)), role='street', precision='approximate', geometrySource='OpenStreetMap, traced')])
    save('transbay-howard', {'source': 'https://www.sfmta.com/projects/transbay-howard-streetscape-improvement-project', 'revision': 'SFMTA project page, construction update (February 2026)', 'note': 'Traced along Howard Street from 4th Street to The Embarcadero.'},
         [feature(street(roads, 'Howard Street', cut(h4, hE)), role='street', precision='approximate', geometrySource='OpenStreetMap, traced')])

    islais = [r[0] for r in roads if r[6] == '3rd Street' and r[3] and r[0].intersects(box(-122.392, 37.744, -122.383, 37.750))]
    save('islais-creek-bridge', {'source': 'https://sfpublicworks.org/node/35198', 'revision': 'SF Public Works project page', 'note': 'The existing Third Street bridge over Islais Creek, which the project replaces.'},
         [feature(linemerge(shapely.union_all(islais)), role='structure', precision='approximate', geometrySource='OpenStreetMap, traced')])

    # The first phase of the train-control upgrade is on the surface tracks of the Embarcadero and Third Street.
    corridor = shapely.union_all([box(-122.3960, 37.7755, -122.3870, 37.7930), box(-122.3960, 37.7120, -122.3830, 37.7760), box(-122.4060, 37.7080, -122.3880, 37.7250)])
    # Main tracks only: yards, spurs and crossovers carry a service tag.
    tracks = [r[0] for r in L['rail'] if r[1] == 'light_rail' and not r[3] and not r[6] and r[0].intersects(corridor)]
    save('train-control-phase-1', {'source': 'https://www.sfmta.com/projects/train-control-upgrade-project', 'revision': 'SFMTA project page', 'note': 'Existing Muni Metro surface tracks on The Embarcadero and Third Street, where the first phase installs the new train control. No new track.'},
         [feature(linemerge(shapely.intersection(shapely.union_all(tracks), corridor)).simplify(1.5), role='existing-line-upgrade', precision='approximate', geometrySource='OpenStreetMap, traced')])


if __name__ == '__main__':
    main()

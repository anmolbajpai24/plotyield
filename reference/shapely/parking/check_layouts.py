"""Independent Shapely re-check of packed parking layouts (GEOMETRY-DECISIONS.md, G-9).

Usage: python -I check_layouts.py layouts.json out_dir
layouts.json is a list of {name, level: [[x, y], ...], r: PackResult}, dumped from packParking (one
floor of a packStack result per entry, with the ramps touching that floor). Ramps count as obstacles.
Checks, in GEOS and independently of the TypeScript validator: each stall is inside its level,
clear of aisles and obstacles, disjoint from every other stall, and at least 2.40 x 5.00 m, and has
a 6 m manoeuvre box in front of a short side that lies wholly in the aisle union and is clear of
obstacles. Writes a PNG per layout if matplotlib is installed. Limits here are TEST VALUES (R21 today).
"""
import json, sys
from shapely.geometry import Polygon, box
from shapely.ops import unary_union
from shapely import affinity
data = json.load(open(sys.argv[1]))
for d in data:
    lvl = Polygon(d['level']); lay = d['r']['layout']
    stalls = [Polygon(s['corners']) for s in lay['stalls']]
    aisles = unary_union([Polygon(a['polygon']['outer']) for a in lay['aisles']])
    obst = [Polygon(o['polygon']['outer']) for o in lay['obstacles']] + [Polygon(r['polygon']['outer']) for r in lay.get('ramps', [])]
    bad = []
    for i, s in enumerate(stalls):
        if s.difference(lvl).area > 1e-4: bad.append(f'{i} outside')
        if s.intersection(aisles).area > 1e-4: bad.append(f'{i} in aisle')
        for o in obst:
            if s.intersection(o).area > 1e-4: bad.append(f'{i} hits obstacle')
        for j in range(i+1, len(stalls)):
            if s.intersection(stalls[j]).area > 1e-4: bad.append(f'{i},{j} overlap')
        # front box: find the short side whose 6 m box is inside aisle union
        c = list(s.exterior.coords)[:4]
        okfront = False
        for k in range(4):
            a, b = c[k], c[(k+1)%4]
            L = ((b[0]-a[0])**2+(b[1]-a[1])**2)**.5
            if abs(L-2.4) > 1e-6: continue
            nx, ny = -(b[1]-a[1])/L, (b[0]-a[0])/L
            cx, cy = s.centroid.x, s.centroid.y; mx, my = (a[0]+b[0])/2, (a[1]+b[1])/2
            if (cx-mx)*nx+(cy-my)*ny > 0: nx, ny = -nx, -ny
            fb = Polygon([a, b, (b[0]+6*nx, b[1]+6*ny), (a[0]+6*nx, a[1]+6*ny)])
            if fb.difference(aisles).area < 1e-4 and all(fb.intersection(o).area < 1e-4 for o in obst): okfront = True
        if not okfront: bad.append(f'{i} no 6 m front box')
        w = sorted([((c[k][0]-c[(k+1)%4][0])**2+(c[k][1]-c[(k+1)%4][1])**2)**.5 for k in range(4)])
        if w[0] < 2.4-1e-6 or w[2] < 5-1e-6: bad.append(f'{i} small {w}')
    if aisles.difference(lvl).area > 1e-4: bad.append('aisle outside level')
    print(f"{d['name']}: {len(stalls)} stalls, {len(obst)} obstacles, aisle union parts={getattr(aisles,'geoms',[aisles]).__len__() if aisles.geom_type=='MultiPolygon' else 1}, shapely issues={len(bad)} {bad[:5]}")
    try:
        import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
        fig, ax = plt.subplots(figsize=(6,6)); ax.set_aspect('equal')
        ax.plot(*lvl.exterior.xy, 'k-')
        for g in (aisles.geoms if aisles.geom_type=='MultiPolygon' else [aisles]): ax.fill(*g.exterior.xy, color='#cde', ec='b')
        for s in stalls: ax.fill(*s.exterior.xy, color='#fd9', ec='#a60', lw=.5)
        for o in obst: ax.fill(*o.exterior.xy, color='k')
        fig.savefig(sys.argv[2] + f"/{d['name']}.png", dpi=80); plt.close(fig)
    except ImportError as e: print('no matplotlib', e)

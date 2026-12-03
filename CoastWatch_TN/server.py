#!/usr/bin/env python3
"""
CoastWatch TN – Local GIS Coastal Inundation Decision Support System
Pure Python (standard library only). Run: python server.py
"""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
import json, sqlite3, hashlib, secrets, time, mimetypes, os, re, math, urllib.request, urllib.parse, urllib.error, threading, base64, gzip
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
DATA = ROOT / "data"
UPLOADS = DATA / "uploads"
REPORTS = DATA / "reports"
for p in (DATA, UPLOADS, REPORTS):
    p.mkdir(parents=True, exist_ok=True)

GEO_DIR = ROOT / "database"
GEO_DIR.mkdir(parents=True, exist_ok=True)
GEO_DB = GEO_DIR / "coastwatch_geo.sqlite3"
DB = DATA / "coastwatch.sqlite3"
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8765"))
MAX_BODY = 8 * 1024 * 1024

# ──────────────────────────── Database ────────────────────────────

def db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS saved_items (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS datasets (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        filename TEXT NOT NULL,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        uploaded_by INTEGER,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity (
        id INTEGER PRIMARY KEY,
        user_id INTEGER,
        action TEXT NOT NULL,
        detail TEXT,
        created_at TEXT NOT NULL
    );

    """)
    conn.commit()
    return conn

def geo_db():
    """Open the dedicated CoastWatch geospatial database."""
    conn=sqlite3.connect(GEO_DB)
    conn.row_factory=sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript("""CREATE TABLE IF NOT EXISTS geo_districts (
 district_id TEXT PRIMARY KEY, name TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL,
 coastal INTEGER NOT NULL, base_area_km2 REAL NOT NULL DEFAULT 0, base_population INTEGER NOT NULL DEFAULT 0,
 vulnerability_score REAL NOT NULL DEFAULT 0, reference_elevation_m REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'READY'
);
CREATE TABLE IF NOT EXISTS coastal_locations (
 location_id TEXT PRIMARY KEY, district_id TEXT NOT NULL REFERENCES geo_districts(district_id),
 name TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS terrain_cells (
 cell_x INTEGER NOT NULL, cell_y INTEGER NOT NULL, elevation_m REAL NOT NULL,
 is_sea INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(cell_x,cell_y)
);
CREATE TABLE IF NOT EXISTS facility_assets (
 asset_id TEXT PRIMARY KEY, district_id TEXT NOT NULL REFERENCES geo_districts(district_id),
 name TEXT NOT NULL, asset_type TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS scenario_runs (
 run_id INTEGER PRIMARY KEY AUTOINCREMENT, water_level_m REAL NOT NULL, created_at TEXT NOT NULL, model_version TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scenario_district_results (
 run_id INTEGER NOT NULL REFERENCES scenario_runs(run_id) ON DELETE CASCADE,
 district_id TEXT NOT NULL REFERENCES geo_districts(district_id),
 affected_area_km2 REAL NOT NULL, exposed_population INTEGER NOT NULL, facilities_at_risk INTEGER NOT NULL,
 vulnerability_score REAL NOT NULL, risk_class TEXT NOT NULL, PRIMARY KEY(run_id,district_id)
);
CREATE TABLE IF NOT EXISTS district_boundaries (
 district_name TEXT PRIMARY KEY, feature_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS geo_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);""")
    return conn

def _norm_geo_name(value):
    return "".join(ch for ch in str(value or "").lower() if ch.isalpha()).removeprefix("the")

def _point_in_ring(lon, lat, ring):
    inside=False
    if not ring: return False
    j=len(ring)-1
    for i in range(len(ring)):
        xi,yi=ring[i][0],ring[i][1]; xj,yj=ring[j][0],ring[j][1]
        if ((yi>lat)!=(yj>lat)) and lon < (xj-xi)*(lat-yi)/(yj-yi)+xi: inside=not inside
        j=i
    return inside

def _feature_contains(feature, lon, lat):
    geometry=feature.get("geometry") or {}; kind=geometry.get("type"); coords=geometry.get("coordinates") or []
    polygons=[coords] if kind=="Polygon" else coords if kind=="MultiPolygon" else []
    for polygon in polygons:
        if polygon and _point_in_ring(lon,lat,polygon[0]) and not any(_point_in_ring(lon,lat,h) for h in polygon[1:]): return True
    return False

def _load_boundary_features(conn):
    features=[json.loads(r["feature_json"]) for r in conn.execute("SELECT feature_json FROM district_boundaries")]
    if len(features)!=38: raise RuntimeError(f"Expected 38 bundled district boundaries; database has {len(features)}")
    return features

def _grid_geography(features,width=180,height=108):
    points=[]
    for f in features:
        g=f.get("geometry") or {}; c=g.get("coordinates") or []
        for poly in ([c] if g.get("type")=="Polygon" else c if g.get("type")=="MultiPolygon" else []):
            for ring in poly: points.extend(ring)
    if not points: raise RuntimeError("Bundled district GeoJSON contains no polygon coordinates")
    minlon=min(p[0] for p in points); maxlon=max(p[0] for p in points)
    minlat=min(p[1] for p in points); maxlat=max(p[1] for p in points)
    if maxlon<=minlon or maxlat<=minlat: raise RuntimeError("Invalid district boundary extent")
    dx=(maxlon-minlon)/width; dy=(maxlat-minlat)/height
    registry={_norm_geo_name(d["name"]):d["id"] for d in DISTRICT_REGISTRY}
    aliases={"kanchipuram":"kancheepuram","villupuram":"viluppuram","kanyakumari":"kanniyakumari","thiruvallur":"tiruvallur","thiruvarur":"tiruvarur","tuticorin":"thoothukudi","tirupattur":"tirupathur"}
    byid={}
    for f in features:
        p=f.get("properties") or {}; key=_norm_geo_name(p.get("name") or p.get("dtname") or p.get("district"))
        key=aliases.get(key,key); did=registry.get(key)
        if did: byid[did]=f
    if len(byid)!=38:
        unmatched=sorted(set(registry)-{_norm_geo_name((f.get("properties") or {}).get("name") or (f.get("properties") or {}).get("dtname") or (f.get("properties") or {}).get("district")) for f in features})
        found=sorted((f.get("properties") or {}).get("name") or (f.get("properties") or {}).get("dtname") or (f.get("properties") or {}).get("district") or "<missing>" for f in features)
        raise RuntimeError(f"District GeoJSON name matching failed: {len(byid)}/38; registry keys missing={unmatched}; boundary names={found}")
    owner=[[None]*width for _ in range(height)]; land=[[False]*width for _ in range(height)]
    feature_bounds={}
    for did,f in byid.items():
        g=f.get("geometry") or {}; c=g.get("coordinates") or []
        polys=[c] if g.get("type")=="Polygon" else c if g.get("type")=="MultiPolygon" else []
        pts=[p for poly in polys for ring in poly for p in ring]
        feature_bounds[did]=(min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts))
    for y in range(height):
        lat=maxlat-(y+.5)*dy
        for x in range(width):
            lon=minlon+(x+.5)*dx
            for did,f in byid.items():
                bx0,by0,bx1,by1=feature_bounds[did]
                if bx0<=lon<=bx1 and by0<=lat<=by1 and _feature_contains(f,lon,lat):
                    owner[y][x]=did; land[y][x]=True; break
    east_edge=[max((x for x in range(width) if land[y][x]),default=-1) for y in range(height)]
    west_edge=[min((x for x in range(width) if land[y][x]),default=width) for y in range(height)]
    south_edge=[max((y for y in range(height) if land[y][x]),default=-1) for x in range(width)]
    sea=[[False]*width for _ in range(height)]
    # The eastern and southern edges face the Bay of Bengal and Indian Ocean.
    # Add the Arabian Sea only beside the far-southern Kanyakumari coast; the
    # remaining western/northern exterior is a state boundary, not ocean.
    arabian_coast_start=int(height*0.92)
    for y in range(height):
        for x in range(width):
            east_ocean=east_edge[y]>=0 and x>east_edge[y]
            south_ocean=x>=int(width*0.28) and south_edge[x]>=0 and y>south_edge[x]
            west_ocean=y>=arabian_coast_start and x<west_edge[y]
            if not land[y][x] and (east_ocean or south_ocean or west_ocean):
                sea[y][x]=True
    return {"min_lon":minlon,"max_lon":maxlon,"min_lat":minlat,"max_lat":maxlat,"dx":dx,"dy":dy,"owner":owner,"land":land,"sea":sea}

_GEO_GRID_CACHE={}
_TERRAIN_GRID_CACHE={}
# Scenario rasters are deterministic for a given water level. Reuse the full
# payload during slider interaction instead of repeating flood-fill + SQL writes.
_IMPACT_RESULT_CACHE={}
_IMPACT_RESULT_CACHE_LOCK=threading.Lock()
def _cached_grid_geography(features,width,height):
    key=(width,height)
    if key not in _GEO_GRID_CACHE:
        _GEO_GRID_CACHE[key]=_grid_geography(features,width,height)
    return _GEO_GRID_CACHE[key]

def _cached_terrain_grid(conn,width,height):
    key=(width,height)
    if key not in _TERRAIN_GRID_CACHE:
        terrain=[[50.0]*width for _ in range(height)]
        sea=[[False]*width for _ in range(height)]
        for cell in conn.execute("SELECT cell_x,cell_y,elevation_m,is_sea FROM terrain_cells"):
            x,y=cell["cell_x"],cell["cell_y"]
            terrain[y][x]=cell["elevation_m"]; sea[y][x]=bool(cell["is_sea"])
        _TERRAIN_GRID_CACHE[key]=(terrain,sea)
    return _TERRAIN_GRID_CACHE[key]

def _build_geographic_terrain(geo,width=180,height=108):
    """Create a coarse illustrative elevation surface rising inland from ocean-facing coast cells."""
    from collections import deque
    land=geo["land"]; sea=geo["sea"]
    dist=[[10**6]*width for _ in range(height)]; q=deque()
    # Seed only land cells touching the mapped ocean mask. Inland state/district borders
    # must never be treated as shorelines.
    for y in range(height):
        for x in range(width):
            if land[y][x] and any(0<=nx<width and 0<=ny<height and sea[ny][nx]
                for nx,ny in ((x-1,y),(x+1,y),(x,y-1),(x,y+1))):
                dist[y][x]=0; q.append((x,y))
    while q:
        x,y=q.popleft()
        for nx,ny in ((x-1,y),(x+1,y),(x,y-1),(x,y+1)):
            if 0<=nx<width and 0<=ny<height and land[ny][nx] and dist[ny][nx]>dist[y][x]+1:
                dist[ny][nx]=dist[y][x]+1; q.append((nx,ny))
    cells=[]
    for y in range(height):
        for x in range(width):
            if sea[y][x]:
                elev=-0.35; is_sea=1
            elif not land[y][x]:
                elev=50.0; is_sea=0
            else:
                # Smooth alongshore variation means not every coastal cell is equally low.
                # This is a classroom terrain proxy, not a measured DEM.
                alongshore=0.22+0.78*(0.5+0.5*math.sin(y*0.19+x*0.035))
                ridge=0.38*abs(math.sin((x+11)*0.047)*math.cos((y+7)*0.061))
                n=(x*374761393+y*668265263+1442695041)&0xffffffff
                n=((n^(n>>13))*1274126177)&0xffffffff
                noise=(((n^(n>>16))&0xffffffff)/4294967295-.5)*.10
                inland=max(0,dist[y][x])
                elev=max(0.08,round(alongshore+inland*0.58+ridge+noise,3))
                is_sea=0
            cells.append((x,y,elev,is_sea))
    return cells

def seed_geospatial_database():
    """Idempotently seed local district, boundary, asset and illustrative terrain data."""
    width,height=180,108
    with geo_db() as conn:
        for d in DISTRICT_REGISTRY:
            base=DEMO_BASE_AREA.get(d["name"],0); seed=sum(ord(c) for c in d["name"])
            vulnerability=round(48+(seed%45),1) if d["coastal"] else 0
            elevation=round(1.2+(seed%75)/10,1) if d["coastal"] else 0
            conn.execute("""INSERT INTO geo_districts VALUES(?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(district_id) DO UPDATE SET name=excluded.name,latitude=excluded.latitude,longitude=excluded.longitude,
                coastal=excluded.coastal,base_area_km2=excluded.base_area_km2,base_population=excluded.base_population,
                vulnerability_score=excluded.vulnerability_score,reference_elevation_m=excluded.reference_elevation_m,status=excluded.status""",
                (d["id"],d["name"],d["lat"],d["lon"],int(d["coastal"]),base,int(base*(850+(seed%3350))),vulnerability,elevation,d["status"]))
        boundary_file=APP/"data"/"tamil-nadu-districts.geojson.gz.b64"
        boundary_count=conn.execute("SELECT COUNT(*) FROM district_boundaries").fetchone()[0]
        if boundary_count!=38:
            if not boundary_file.exists(): raise RuntimeError("Bundled district boundary file is missing")
            packed=base64.b64decode(boundary_file.read_text(encoding="ascii").strip())
            geojson=json.loads(gzip.decompress(packed).decode("utf-8")); features=geojson.get("features",[])
            if len(features)!=38: raise RuntimeError(f"Bundled GeoJSON must contain 38 features; found {len(features)}")
            conn.execute("DELETE FROM district_boundaries")
            for f in features:
                p=f.get("properties") or {}; name=p.get("name") or p.get("dtname") or p.get("district")
                if name: conn.execute("INSERT OR REPLACE INTO district_boundaries VALUES(?,?)",(name,json.dumps(f,separators=(",",":"))))
        features=_load_boundary_features(conn)
        for loc in COASTAL_LOCATIONS:
            did=loc["district"].lower().replace(" ","-")
            conn.execute("""INSERT INTO coastal_locations VALUES(?,?,?,?,?) ON CONFLICT(location_id) DO UPDATE SET
                district_id=excluded.district_id,name=excluded.name,latitude=excluded.latitude,longitude=excluded.longitude""",
                (loc["id"],did,loc["name"],loc["lat"],loc["lon"]))
            for idx,kind in enumerate(FACILITY_TYPES):
                titles={"hospital":"District Hospital","clinic":"Primary Health Centre","school":"Government School","fire_station":"Fire & Rescue Station","police":"Police Station","shelter":"Coastal Relief Shelter"}
                conn.execute("""INSERT INTO facility_assets VALUES(?,?,?,?,?,?) ON CONFLICT(asset_id) DO UPDATE SET
                    district_id=excluded.district_id,name=excluded.name,asset_type=excluded.asset_type,latitude=excluded.latitude,longitude=excluded.longitude""",
                    (f"{loc['id']}-{idx}",did,f"{loc['district']} {titles[kind]}",kind,loc["lat"]+(idx-2)*.012,loc["lon"]+(idx-2)*.014))
        meta=conn.execute("SELECT value FROM geo_metadata WHERE key='terrain_model'").fetchone()
        n=conn.execute("SELECT COUNT(*) FROM terrain_cells").fetchone()[0]
        if not meta or meta["value"]!="coast-distance-terrain-proxy-v5" or n!=width*height:
            geo=_cached_grid_geography(features,width,height); cells=_build_geographic_terrain(geo,width,height); _TERRAIN_GRID_CACHE.clear()
            conn.execute("DELETE FROM terrain_cells"); conn.executemany("INSERT INTO terrain_cells VALUES(?,?,?,?)",cells)
            conn.execute("""INSERT INTO geo_metadata VALUES('terrain_model','coast-distance-terrain-proxy-v5')
                ON CONFLICT(key) DO UPDATE SET value=excluded.value""")
        conn.commit()
        return {"database":str(GEO_DB.relative_to(ROOT)),"districts":conn.execute("SELECT COUNT(*) FROM geo_districts").fetchone()[0],
            "boundaries":conn.execute("SELECT COUNT(*) FROM district_boundaries").fetchone()[0],
            "terrain_cells":conn.execute("SELECT COUNT(*) FROM terrain_cells").fetchone()[0],
            "facilities":conn.execute("SELECT COUNT(*) FROM facility_assets").fetchone()[0]}

def database_impact(level):
    """Flood-fill the boundary-aligned illustrative raster and aggregate by actual district polygons."""
    cache_key=round(float(level),2)
    with _IMPACT_RESULT_CACHE_LOCK:
        cached=_IMPACT_RESULT_CACHE.get(cache_key)
        if cached is not None:
            return cached
    from collections import deque
    width,height=180,108
    with geo_db() as conn:
        profiles=[dict(r) for r in conn.execute("SELECT * FROM geo_districts ORDER BY name")]
        geo=_cached_grid_geography(_load_boundary_features(conn),width,height)
        terrain,sea=_cached_terrain_grid(conn,width,height)
        # Flood extent is scoped to the 14 designated coastal districts. This
        # prevents legacy boundary geometry for inland districts (notably the
        # Kancheepuram split) from being misread as a coastal flood corridor.
        coastal_ids={d["district_id"] for d in profiles if d["coastal"]}
        coastal_land=[[bool(geo["land"][y][x] and geo["owner"][y][x] in coastal_ids)
                       for x in range(width)] for y in range(height)]
        wet=[row[:] for row in sea]; q=deque()
        for y in range(height):
            for x in range(width):
                if coastal_land[y][x] and terrain[y][x]<=level and any(
                    0<=nx<width and 0<=ny<height and sea[ny][nx]
                    for nx,ny in ((x-1,y),(x+1,y),(x,y-1),(x,y+1))):
                    wet[y][x]=True; q.append((x,y))
        while q:
            x,y=q.popleft()
            for nx,ny in ((x-1,y),(x+1,y),(x,y-1),(x,y+1)):
                if 0<=nx<width and 0<=ny<height and not wet[ny][nx] and coastal_land[ny][nx] and terrain[ny][nx]<=level:
                    wet[ny][nx]=True; q.append((nx,ny))
        totals={d["district_id"]:0 for d in profiles}; counts=totals.copy(); areas={d["district_id"]:0.0 for d in profiles}; wetareas=areas.copy()
        for y in range(height):
            lat=geo["max_lat"]-(y+.5)*geo["dy"]
            cell_area=111.32*geo["dx"]*math.cos(math.radians(lat))*110.574*geo["dy"]
            for x in range(width):
                did=geo["owner"][y][x]
                if did:
                    totals[did]+=1; areas[did]+=cell_area
                    if wet[y][x]: counts[did]+=1; wetareas[did]+=cell_area
        facilities={d["district_id"]:0 for d in profiles}
        for asset in conn.execute("SELECT district_id,latitude,longitude FROM facility_assets"):
            x=int((asset["longitude"]-geo["min_lon"])/geo["dx"]); y=int((geo["max_lat"]-asset["latitude"])/geo["dy"])
            if 0<=x<width and 0<=y<height and wet[y][x]: facilities[asset["district_id"]]=facilities.get(asset["district_id"],0)+1
        run=conn.execute("INSERT INTO scenario_runs(water_level_m,created_at,model_version) VALUES(?,?,?)",
            (level,now_iso(),"coast-connected-demo-3.3")); run_id=run.lastrowid; results=[]
        for d in profiles:
            did=d["district_id"]; ratio=counts[did]/max(1,totals[did]); area=round(wetareas[did],2); pop=round(d["base_population"]*ratio)
            score=d["vulnerability_score"]
            risk="Outside coastal scope" if not d["coastal"] else ("Very High" if score>=82 else "High" if score>=68 else "Moderate" if score>=55 else "Low")
            status="SIMULATED IMPACT" if area>0 else ("NO CELLS INUNDATED" if d["coastal"] else "OUTSIDE COASTAL STUDY")
            fac=facilities[did]
            conn.execute("INSERT INTO scenario_district_results VALUES(?,?,?,?,?,?,?)",(run_id,did,area,pop,fac,score,risk))
            results.append({"id":did,"name":d["name"],"lat":d["latitude"],"lon":d["longitude"],"coastal":bool(d["coastal"]),
                "scenario_level_m":level,"affected_km2":area,"exposed_population":pop,"facilities_at_risk":fac,
                "vulnerability_score":score,"mean_elevation_m":d["reference_elevation_m"],"risk_class":risk,"status":status,
                "data_type":"LOCAL DATABASE SIMULATION","model_method":"ILLUSTRATIVE BOUNDARY-ALIGNED GRID; NOT OBSERVED DEM DATA","district_grid_cells":totals[did],"inundated_grid_cells":counts[did]})
        conn.commit()
        coast=[r for r in results if r["coastal"]]
        impacted=[r for r in results if r["affected_km2"]>0]
        wet_cells=[[x,y] for y in range(height) for x in range(width) if wet[y][x] and not sea[y][x]]
        payload={"run_id":run_id,"data":results,"scenario_level_m":level,"connected_land_cells":len(wet_cells),
            "grid":{"width":width,"height":height,"bounds":{"min_lon":geo["min_lon"],"max_lon":geo["max_lon"],"min_lat":geo["min_lat"],"max_lat":geo["max_lat"]}},
            "wet_cells":wet_cells,
            "land_mask":["".join("1" if v else "0" for v in row) for row in geo["land"]],
            "coastal_mask":["".join("1" if v else "0" for v in row) for row in coastal_land],
            "sea_mask":["".join("1" if v else "0" for v in row) for row in sea],
            "terrain_grid":[[round(v,3) for v in row] for row in terrain],
            "model_method":"Connected 4-neighbour inundation restricted to designated coastal districts on a coarse illustrative terrain proxy; not an observed DEM or engineering flood model.",
            "summary":{"districts":len(results),"coastal_districts":len(coast),"impacted_districts":len(impacted),
                "affected_area_km2":round(sum(r["affected_km2"] for r in results),2),
                "exposed_population":sum(r["exposed_population"] for r in results),
                "facilities_at_risk":sum(r["facilities_at_risk"] for r in results),
                "highest_impact":max(results,key=lambda r:r["affected_km2"])["name"] if impacted else None}}
        with _IMPACT_RESULT_CACHE_LOCK:
            _IMPACT_RESULT_CACHE[cache_key]=payload
            while len(_IMPACT_RESULT_CACHE)>20:
                _IMPACT_RESULT_CACHE.pop(next(iter(_IMPACT_RESULT_CACHE)))
        return payload


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def pw_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 180000)
    return f"{salt}:{h.hex()}"

def pw_ok(password, stored):
    try:
        salt, digest = stored.split(":")
        h = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 180000)
        return secrets.compare_digest(h.hex(), digest)
    except Exception:
        return False

def log_activity(user_id, action, detail=""):
    with db() as conn:
        conn.execute(
            "INSERT INTO activity (user_id, action, detail, created_at) VALUES (?,?,?,?)",
            (user_id, action, detail, now_iso())
        )
        conn.commit()

# ──────────────────────────── Central district registry ────────────────────────────
# Centroids are approximate locator coordinates for weather/facility discovery, not boundaries.
DISTRICT_REGISTRY = [{'id': 'ariyalur', 'name': 'Ariyalur', 'lat': 11.1401, 'lon': 79.0786, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'chengalpattu', 'name': 'Chengalpattu', 'lat': 12.6819, 'lon': 79.9888, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'chennai', 'name': 'Chennai', 'lat': 13.0827, 'lon': 80.2707, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'coimbatore', 'name': 'Coimbatore', 'lat': 11.0168, 'lon': 76.9558, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'cuddalore', 'name': 'Cuddalore', 'lat': 11.748, 'lon': 79.7714, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'dharmapuri', 'name': 'Dharmapuri', 'lat': 12.1277, 'lon': 78.1579, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'dindigul', 'name': 'Dindigul', 'lat': 10.3673, 'lon': 77.9803, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'erode', 'name': 'Erode', 'lat': 11.341, 'lon': 77.7172, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'kallakurichi', 'name': 'Kallakurichi', 'lat': 11.738, 'lon': 78.9639, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'kancheepuram', 'name': 'Kancheepuram', 'lat': 12.8185, 'lon': 79.6947, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'kanniyakumari', 'name': 'Kanniyakumari', 'lat': 8.0883, 'lon': 77.5385, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'karur', 'name': 'Karur', 'lat': 10.9601, 'lon': 78.0766, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'krishnagiri', 'name': 'Krishnagiri', 'lat': 12.5186, 'lon': 78.2137, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'madurai', 'name': 'Madurai', 'lat': 9.9252, 'lon': 78.1198, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'mayiladuthurai', 'name': 'Mayiladuthurai', 'lat': 11.1035, 'lon': 79.655, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'nagapattinam', 'name': 'Nagapattinam', 'lat': 10.7672, 'lon': 79.8449, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'namakkal', 'name': 'Namakkal', 'lat': 11.2189, 'lon': 78.1677, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'perambalur', 'name': 'Perambalur', 'lat': 11.2342, 'lon': 78.8807, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'pudukkottai', 'name': 'Pudukkottai', 'lat': 10.3833, 'lon': 78.8001, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'ramanathapuram', 'name': 'Ramanathapuram', 'lat': 9.3639, 'lon': 78.837, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'ranipet', 'name': 'Ranipet', 'lat': 12.9273, 'lon': 79.3333, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'salem', 'name': 'Salem', 'lat': 11.6643, 'lon': 78.146, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'sivaganga', 'name': 'Sivaganga', 'lat': 9.8433, 'lon': 78.4809, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'tenkasi', 'name': 'Tenkasi', 'lat': 8.959, 'lon': 77.3152, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'thanjavur', 'name': 'Thanjavur', 'lat': 10.7869, 'lon': 79.1378, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'theni', 'name': 'Theni', 'lat': 10.0104, 'lon': 77.4777, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'thoothukudi', 'name': 'Thoothukudi', 'lat': 8.7642, 'lon': 78.1348, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'tiruchirappalli', 'name': 'Tiruchirappalli', 'lat': 10.7905, 'lon': 78.7047, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'tirunelveli', 'name': 'Tirunelveli', 'lat': 8.7139, 'lon': 77.7567, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'tirupathur', 'name': 'Tirupathur', 'lat': 12.4967, 'lon': 78.573, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'tiruppur', 'name': 'Tiruppur', 'lat': 11.1085, 'lon': 77.3411, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'tiruvallur', 'name': 'Tiruvallur', 'lat': 13.1439, 'lon': 79.9089, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'tiruvannamalai', 'name': 'Tiruvannamalai', 'lat': 12.2253, 'lon': 79.0747, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'tiruvarur', 'name': 'Tiruvarur', 'lat': 10.7727, 'lon': 79.6368, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'vellore', 'name': 'Vellore', 'lat': 12.9165, 'lon': 79.1325, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'viluppuram', 'name': 'Viluppuram', 'lat': 11.9401, 'lon': 79.4861, 'coastal': True, 'status': 'NOT ASSESSED', 'status_reason': 'Coastal hazard assessment requires district boundary and DEM raster inputs.'}, {'id': 'virudhunagar', 'name': 'Virudhunagar', 'lat': 9.568, 'lon': 77.9624, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}, {'id': 'the-nilgiris', 'name': 'The Nilgiris', 'lat': 11.4102, 'lon': 76.695, 'coastal': False, 'status': 'NOT AFFECTED', 'status_reason': 'Outside the defined direct coastal inundation study area; inland hazards are not modelled.'}]
COASTAL_DISTRICT_NAMES = ['Chengalpattu', 'Chennai', 'Cuddalore', 'Kanniyakumari', 'Mayiladuthurai', 'Nagapattinam', 'Pudukkottai', 'Ramanathapuram', 'Thanjavur', 'Thoothukudi', 'Tirunelveli', 'Tiruvallur', 'Tiruvarur', 'Viluppuram']
SCENARIO_LEVELS = ["0.5m", "1.0m", "1.5m", "2.0m"]

# Representative coastal observation points, explicitly labelled as reference locations.
COASTAL_LOCATIONS = [
 {"id":"tiruvallur","name":"Pulicat Coast","lat":13.4167,"lon":80.3167,"district":"Tiruvallur"},
 {"id":"chennai","name":"Chennai Coast","lat":13.0827,"lon":80.2707,"district":"Chennai"},
 {"id":"chengalpattu","name":"Mahabalipuram Coast","lat":12.6269,"lon":80.1927,"district":"Chengalpattu"},
 {"id":"viluppuram","name":"Marakkanam Coast","lat":12.1930,"lon":79.9480,"district":"Viluppuram"},
 {"id":"cuddalore","name":"Cuddalore Coast","lat":11.7480,"lon":79.7714,"district":"Cuddalore"},
 {"id":"mayiladuthurai","name":"Poompuhar Coast","lat":11.1430,"lon":79.8540,"district":"Mayiladuthurai"},
 {"id":"nagapattinam","name":"Nagapattinam Coast","lat":10.7672,"lon":79.8449,"district":"Nagapattinam"},
 {"id":"tiruvarur","name":"Muthupet Coast","lat":10.3950,"lon":79.5000,"district":"Tiruvarur"},
 {"id":"thanjavur","name":"Sethubavachatram Coast","lat":10.3500,"lon":79.3000,"district":"Thanjavur"},
 {"id":"pudukkottai","name":"Manamelkudi Coast","lat":10.0330,"lon":79.2300,"district":"Pudukkottai"},
 {"id":"ramanathapuram","name":"Rameswaram Coast","lat":9.2881,"lon":79.3129,"district":"Ramanathapuram"},
 {"id":"thoothukudi","name":"Thoothukudi Coast","lat":8.7642,"lon":78.1348,"district":"Thoothukudi"},
 {"id":"tirunelveli","name":"Koodankulam Coast","lat":8.1700,"lon":77.7100,"district":"Tirunelveli"},
 {"id":"kanniyakumari","name":"Kanyakumari Coast","lat":8.0883,"lon":77.5385,"district":"Kanniyakumari"}
]
def _district_by_id(did):
    return next((d for d in DISTRICT_REGISTRY if d["id"]==did),None)

def _coastal_location(did):
    d=_district_by_id(did)
    if d and d["coastal"]:
        return next((x for x in COASTAL_LOCATIONS if x["district"]==d["name"]),None)
    # Accept stable coastal-location slugs used by the browser selector.
    return next((x for x in COASTAL_LOCATIONS if x["id"]==did),None)

# ──────────────────────────── Academic simulation dataset ────────────────────────────
# Deterministic illustrative values for a classroom demonstration. Not observations.
import random
DEMO_BASE_AREA = {
    "Chengalpattu": 38, "Chennai": 22, "Cuddalore": 64, "Kanniyakumari": 19,
    "Mayiladuthurai": 48, "Nagapattinam": 110, "Pudukkottai": 31,
    "Ramanathapuram": 138, "Thanjavur": 26, "Thoothukudi": 49,
    "Tirunelveli": 22, "Tiruvallur": 34, "Tiruvarur": 29, "Viluppuram": 41
}
SCENARIO_FACTORS = {"0.5m": 0.32, "1.0m": 1.0, "1.5m": 1.82, "2.0m": 2.85}
FACILITY_TYPES = ["hospital", "clinic", "school", "fire_station", "police", "shelter"]

def demo_district_result(d, level):
    if not d["coastal"]:
        return {**d, "scenario_level_m": level, "affected_km2": 0.0, "exposed_population": 0,
                "facilities_at_risk": 0, "vulnerability_score": 0.0, "risk_class": "Outside coastal scope",
                "status": "NOT AFFECTED", "data_type": "SIMULATED DEMONSTRATION",
                "status_reason": "Inland district shown for statewide completeness; direct coastal inundation is outside this demonstration model."}
    base = DEMO_BASE_AREA.get(d["name"], 30)
    factor = SCENARIO_FACTORS.get(f"{level:.1f}m", (level / 1.0) ** 1.48)
    area = round(base * factor, 1)
    seed = sum(ord(c) for c in d["name"])
    rng = random.Random(seed)
    density = rng.randint(850, 4200)
    population = int(area * density)
    facilities = max(1, int(area / rng.uniform(5.5, 10.5)))
    vulnerability = min(98.0, round(32 + (base / 1.55) + rng.uniform(2, 14), 1))
    mean_elevation = round(rng.uniform(1.0, 9.5), 1)
    risk = "Very High" if vulnerability >= 78 else "High" if vulnerability >= 65 else "Moderate" if vulnerability >= 50 else "Low"
    return {**d, "scenario_level_m": level, "affected_km2": area, "exposed_population": population,
            "facilities_at_risk": facilities, "vulnerability_score": vulnerability, "mean_elevation_m": mean_elevation, "risk_class": risk,
            "status": "SIMULATED IMPACT", "data_type": "SIMULATED DEMONSTRATION",
            "status_reason": "Illustrative classroom estimate generated from a deterministic district profile; not measured GIS output."}

def demo_facilities(did, category="all"):
    loc = _coastal_location(did)
    d = next((x for x in DISTRICT_REGISTRY if x["id"] == did), None)
    if not loc or not d: return []
    seed = sum(ord(c) for c in did); rng = random.Random(seed)
    count = rng.randint(10, 24)
    rows=[]
    for i in range(count):
        kind = FACILITY_TYPES[i % len(FACILITY_TYPES)]
        if category not in ("all", kind): continue
        lat = loc["lat"] + rng.uniform(-.045, .045); lon = loc["lon"] + rng.uniform(-.05, .05)
        title = {"hospital":"General Hospital", "clinic":"Primary Health Centre", "school":"Government Higher Secondary School", "fire_station":"Fire and Rescue Station", "police":"Police Station", "shelter":"Cyclone Relief Shelter"}[kind]
        rows.append({"type":"node","id":seed*100+i,"lat":round(lat,5),"lon":round(lon,5),"tags":{"name":f"{d['name']} {title} {i+1}","amenity":kind,"simulation":"true"}})
    return rows


def get_session_user(handler):
    cookie = handler.headers.get("Cookie", "")
    token = None
    for part in cookie.split(";"):
        part = part.strip()
        if part.startswith("cw_session="):
            token = part.split("=", 1)[1]
            break
    if not token:
        return None
    with db() as conn:
        row = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?",
            (token, int(time.time()))
        ).fetchone()
        return dict(row) if row else None

# ──────────────────────────── Request Handler ────────────────────────────

class CoastWatchHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP), **kwargs)

    def log_message(self, fmt, *args):
        print(f"[{self.log_date_time_string()}] {fmt % args}")

    def _json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _binary(self, payload, content_type, filename):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(payload)

    def _read_body(self):
        length = int(self.headers.get("Content-Length", 0))
        if length > MAX_BODY:
            return None
        return self.rfile.read(length)

    def _set_cookie(self, token, max_age=86400 * 7):
        self.send_header(
            "Set-Cookie",
            f"cw_session={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}" + ("; Secure" if os.environ.get("COOKIE_SECURE","").lower()=="true" else "")
        )

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        # API routes
        if path.startswith("/api/"):
            return self.handle_api_get(path, parse_qs(parsed.query))

        # Serve HTML pages cleanly
        if path == "/" or path == "":
            self.path = "/index.html"
        elif path.endswith("/") and not path.startswith("/api"):
            self.path = path + "index.html"

        return SimpleHTTPRequestHandler.do_GET(self)

    def do_POST(self):
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/"):
            self.send_error(404)
            return
        body = self._read_body()
        if body is None:
            return self._json({"error": "Body too large"}, 413)
        try:
            data = json.loads(body.decode("utf-8")) if body else {}
        except Exception:
            return self._json({"error": "Invalid JSON"}, 400)
        return self.handle_api_post(parsed.path, data)

    # ─── API GET ───
    def handle_api_get(self, path, qs):
        user = get_session_user(self)

        if path == "/api/me":
            if user:
                return self._json({"user": {"id": user["id"], "username": user["username"],
                                            "email": user["email"], "role": user["role"]}})
            return self._json({"user": None})

        if path == "/api/geospatial/boundaries":
            seed_geospatial_database()
            with geo_db() as conn:
                rows=conn.execute("SELECT feature_json FROM district_boundaries ORDER BY district_name").fetchall()
            features=[json.loads(row["feature_json"]) for row in rows]
            return self._json({"type":"FeatureCollection","features":features,"count":len(features),
                "source":"Bundled Tamil Nadu 38-district boundary asset; served from CoastWatch TN SQLite database",
                "external_sources":False})

        if path == "/api/geospatial/bootstrap":
            seed_geospatial_database()
            with geo_db() as conn:
                districts=[dict(r) for r in conn.execute("SELECT * FROM geo_districts ORDER BY name")]
                locations=[dict(r) for r in conn.execute("SELECT * FROM coastal_locations ORDER BY latitude DESC")]
                facilities=[dict(r) for r in conn.execute("SELECT * FROM facility_assets ORDER BY district_id,asset_type")]
                terrain=[dict(r) for r in conn.execute("SELECT cell_x,cell_y,elevation_m,is_sea FROM terrain_cells ORDER BY cell_y,cell_x")]
            return self._json({"districts":districts,"locations":locations,"facilities":facilities,
                "terrain":{"width":180,"height":108,"cells":terrain},
                "database":"CoastWatch TN Local Geospatial Database","external_sources":False})

        if path == "/api/health":
            return self._json({"status":"ok","service":"CoastWatch TN","time":now_iso()})

        if path == "/api/districts":
            seed_geospatial_database()
            with geo_db() as conn:
                rows=[dict(r) for r in conn.execute("SELECT * FROM geo_districts ORDER BY name")]
            districts=[{"id":r["district_id"],"name":r["name"],"lat":r["latitude"],"lon":r["longitude"],
                "coastal":bool(r["coastal"]),"status":r["status"],"base_area_km2":r["base_area_km2"],
                "vulnerability_score":r["vulnerability_score"],"reference_elevation_m":r["reference_elevation_m"]} for r in rows]
            return self._json({"districts":districts,"count":len(districts),
                "coastal_count":sum(d["coastal"] for d in districts),
                "source_note":"CoastWatch TN Local Geospatial Database; coordinates are representative district locator points."})

        if path == "/api/coastal-locations":
            seed_geospatial_database()
            with geo_db() as conn:
                rows=[dict(r) for r in conn.execute("SELECT * FROM coastal_locations ORDER BY latitude DESC")]
            locations=[{"id":r["location_id"],"district":next((d["name"] for d in DISTRICT_REGISTRY if d["id"]==r["district_id"]),r["district_id"]),
                "name":r["name"],"lat":r["latitude"],"lon":r["longitude"]} for r in rows]
            return self._json({"locations":locations,"count":len(locations),
                "note":"Representative coastal reference locations stored in the local geospatial database."})

        if path == "/api/scenarios":
            return self._json({"scenarios":SCENARIO_LEVELS,
              "method":"Deterministic simulated classroom dataset; all metrics are illustrative and not observed GIS results.",
              "simulation":True,"impact":"available"})

        if path == "/api/impact":
            scenario=(qs.get("scenario") or ["1.0m"])[0]
            if scenario == "custom":
                try:
                    level=float((qs.get("level") or [""])[0])
                    if not math.isfinite(level) or level <= 0 or level > 10: raise ValueError()
                    scenario=f"{level:g}m (custom)"
                except Exception:
                    return self._json({"error":"Custom water level must be above 0 and at most 10 metres"},400)
            else:
                if scenario not in SCENARIO_LEVELS: return self._json({"error":"Unsupported scenario"},400)
                level=float(scenario.replace("m", ""))
            seed_geospatial_database()
            result=database_impact(level)
            return self._json({**result,"scenario":scenario,"simulation":True,
                "label":"LOCAL DATABASE SCENARIO OUTPUT","database":"CoastWatch TN Local Geospatial Database"})

        if path == "/api/live/conditions":
            did=(qs.get("district") or ["chennai"])[0]
            location=_coastal_location(did)
            if not location: return self._json({"error":"Choose one of the 14 coastal districts"},400)
            seed=sum(ord(c) for c in did); rng=random.Random(seed + datetime.now().day)
            stamp=datetime.now().strftime("%Y-%m-%dT%H:00")
            temp=round(rng.uniform(27.0,33.5),1); wind=round(rng.uniform(8,27),1); wave=round(rng.uniform(.45,1.85),2)
            times=[(datetime.now().replace(minute=0,second=0,microsecond=0)).strftime("%Y-%m-%dT%H:00")]
            from datetime import timedelta
            times=[(datetime.now().replace(minute=0,second=0,microsecond=0)+timedelta(hours=i)).strftime("%Y-%m-%dT%H:00") for i in range(24)]
            wh=[round(max(0,rng.gauss(1.2,.35)),2) for _ in times]; winds=[round(max(3,rng.gauss(wind,4)),1) for _ in times]
            waves=[round(max(.1,rng.gauss(wave,.25)),2) for _ in times]
            marine={"latitude":location["lat"],"longitude":location["lon"],"hourly":{"time":times,"wave_height":waves,"wave_period":[round(rng.uniform(5,11),1) for _ in times],"wave_direction":[rng.randint(80,160) for _ in times],"sea_surface_temperature":[round(temp-1.5,1) for _ in times],"sea_level_height_msl":[round(rng.uniform(-.1,.25),2) for _ in times],"ocean_current_velocity":[round(rng.uniform(.2,1.2),1) for _ in times],"ocean_current_direction":[rng.randint(60,180) for _ in times]}}
            weather={"latitude":location["lat"],"longitude":location["lon"],"timezone":"Asia/Kolkata","current":{"time":stamp,"temperature_2m":temp,"relative_humidity_2m":rng.randint(62,88),"wind_speed_10m":wind,"precipitation":round(rng.uniform(0,5),1),"wind_gusts_10m":round(wind*rng.uniform(1.2,1.7),1),"pressure_msl":round(rng.uniform(1005,1014),1)},"hourly":{"time":times,"wind_speed_10m":winds,"precipitation":[round(rng.uniform(0,2),1) for _ in times]}}
            return self._json({"location":location,"weather":weather,"marine":marine,"retrieved_at":now_iso(),"simulation":True,"source":"CoastWatch TN classroom simulation","data_label":"SIMULATED — NOT LIVE OBSERVATIONS"})

        if path == "/api/live/elevation":
            did=(qs.get("district") or ["chennai"])[0]; loc=_coastal_location(did)
            if not loc: return self._json({"error":"Choose one of the 14 coastal districts"},400)
            seed=sum(ord(c) for c in did); elev=round(random.Random(seed).uniform(1.2,8.5),1)
            return self._json({"location":loc,"data":{"results":[{"elevation":elev,"location":{"lat":loc["lat"],"lng":loc["lon"]}}]},"source":"Simulated reference elevation","simulation":True,"note":"Illustrative point elevation for classroom demonstration."})

        if path == "/api/live/facilities":
            did=(qs.get("district") or ["chennai"])[0]; category=(qs.get("category") or ["all"])[0]
            if not _coastal_location(did): return self._json({"error":"Choose one of the 14 coastal districts"},400)
            rows=demo_facilities(did,category)
            return self._json({"location":_coastal_location(did),"data":{"elements":rows},"source":"CoastWatch TN simulated facility inventory","simulation":True,"cached":False,"retrieved_at":now_iso(),"note":"All facility records are illustrative placeholders, not verified real facilities."})

        if path == "/api/export/districts.csv":
            import csv, io
            scenario=(qs.get("scenario") or ["1.0m"])[0]
            if scenario=="custom":
                try:
                    level=float((qs.get("level") or [""])[0])
                    if not math.isfinite(level) or level<=0 or level>10: raise ValueError()
                except Exception:
                    return self._json({"error":"Custom water level must be above 0 and at most 10 metres"},400)
            elif scenario in SCENARIO_LEVELS:
                level=float(scenario.replace("m",""))
            else:
                return self._json({"error":"Unsupported scenario"},400)
            seed_geospatial_database()
            scenario_result=database_impact(level)
            output=io.StringIO()
            fields=["scenario_level_m","id","name","coastal","status","affected_km2","exposed_population","facilities_at_risk","vulnerability_score","mean_elevation_m","risk_class","data_type"]
            writer=csv.DictWriter(output,fieldnames=fields);writer.writeheader()
            for row in scenario_result["data"]:
                writer.writerow({"scenario_level_m":level,**{k:row.get(k) for k in fields if k!="scenario_level_m"}})
            filename=f"coastwatch_tn_{level:g}m_district_results.csv".replace(".","_")
            return self._binary(output.getvalue().encode("utf-8-sig"),"text/csv; charset=utf-8",filename)

        if path == "/api/report.pdf":
            scenario=(qs.get("scenario") or ["1.0m"])[0]
            if scenario == "custom":
                try:
                    level=float((qs.get("level") or [""])[0])
                    if not math.isfinite(level) or level<=0 or level>10: raise ValueError()
                    scenario=f"{level:g}m (custom)"
                except Exception: return self._json({"error":"Custom level must be above 0 and at most 10 metres"},400)
            elif scenario not in SCENARIO_LEVELS: return self._json({"error":"Unsupported scenario"},400)
            else:
                level=float(scenario.replace("m",""))
            try:
                seed_geospatial_database()
                scenario_result=database_impact(level)
                from io import BytesIO
                from reportlab.lib import colors
                from reportlab.lib.pagesizes import A4
                from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
                from reportlab.lib.units import mm
                from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
                buf=BytesIO()
                doc=SimpleDocTemplate(buf,pagesize=A4,rightMargin=17*mm,leftMargin=17*mm,topMargin=18*mm,bottomMargin=18*mm)
                styles=getSampleStyleSheet()
                styles.add(ParagraphStyle(name="CWTitle",parent=styles["Title"],textColor=colors.HexColor("#123c78"),fontSize=22,leading=27,spaceAfter=10))
                story=[Paragraph("CoastWatch TN",styles["CWTitle"]),
                       Paragraph("Coastal Intelligence and Inundation Analysis Platform for Tamil Nadu",styles["Heading2"]),
                       Spacer(1,8*mm),Paragraph("Scenario screening report",styles["Heading1"]),
                       Paragraph(f"Scenario: {scenario} sea-level-rise threshold",styles["Heading2"]),
                       Paragraph(f"Generated: {now_iso()}",styles["Normal"]),Spacer(1,5*mm),
                       Paragraph("Executive summary",styles["Heading2"]),
                       Paragraph("Academic demonstration output for all 38 Tamil Nadu districts. The map uses connected four-neighbour flood-fill over a coarse synthetic coastal-gradient terrain grid. These are not measured GIS outputs, official hazard estimates or operational forecasts.",styles["BodyText"]),
                       Spacer(1,5*mm)]
                table_data=[["District","Scope","Status","Area km²","Population*","Facilities*"]]
                for x in scenario_result["data"]:
                    table_data.append([x["name"],"Coastal" if x["coastal"] else "Inland",x["status"],f'{x["affected_km2"]:.2f}',f'{x["exposed_population"]:,}',str(x["facilities_at_risk"])])
                table=Table(table_data,colWidths=[34*mm,20*mm,34*mm,22*mm,28*mm,24*mm],repeatRows=1)
                table.setStyle(TableStyle([
                    ("BACKGROUND",(0,0),(-1,0),colors.HexColor("#123c78")),
                    ("TEXTCOLOR",(0,0),(-1,0),colors.white),("FONTNAME",(0,0),(-1,0),"Helvetica-Bold"),
                    ("FONTSIZE",(0,0),(-1,-1),8),("GRID",(0,0),(-1,-1),.35,colors.HexColor("#cbd5e1")),
                    ("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#f1f5f9")]),
                    ("VALIGN",(0,0),(-1,-1),"MIDDLE"),("TOPPADDING",(0,0),(-1,-1),5),("BOTTOMPADDING",(0,0),(-1,-1),5)
                ]))
                story += [table,Spacer(1,5*mm),Paragraph("Interpretation and limitations",styles["Heading2"]),
                    Paragraph("Affected area is aggregated from the connected raster cells. Population exposure and facility-at-risk counts use illustrative district profiles and representative placeholder assets. Terrain is a synthetic elevation proxy, not a surveyed DEM. These results must not be cited as measured, official or predictive values.",styles["BodyText"]),
                    Spacer(1,3*mm),Paragraph("Weather, marine, elevation and facility panels also use deterministic simulated values in Demo Mode. No external live API call is required for this classroom demonstration.",styles["BodyText"]),
                    Spacer(1,3*mm),Paragraph("Data directory: Government of Tamil Nadu district list. Locator coordinates are approximate reference points and must not be interpreted as official boundary geometry.",styles["BodyText"])]
                def footer(canvas,doc):
                    canvas.saveState();canvas.setFont("Helvetica",8);canvas.setFillColor(colors.HexColor("#64748b"))
                    canvas.drawString(17*mm,10*mm,"CoastWatch TN · Data limitations apply")
                    canvas.drawRightString(A4[0]-17*mm,10*mm,f"Page {doc.page}");canvas.restoreState()
                doc.build(story,onFirstPage=footer,onLaterPages=footer)
                return self._binary(buf.getvalue(),"application/pdf",f"coastwatch_{scenario.replace('.','_')}_report.pdf")
            except ImportError:
                return self._json({"error":"PDF dependency missing. Install requirements.txt and retry."},503)
            except Exception as exc:
                return self._json({"error":"PDF generation failed","detail":str(exc)},500)

        if path == "/api/saved":
            if not user:
                return self._json({"error": "Login required"}, 401)
            with db() as conn:
                rows = conn.execute(
                    "SELECT id, kind, title, created_at FROM saved_items WHERE user_id=? ORDER BY id DESC",
                    (user["id"],)
                ).fetchall()
            return self._json({"items": [dict(r) for r in rows]})

        if path == "/api/reports":
            if not user:
                return self._json({"error": "Login required"}, 401)
            with db() as conn:
                rows = conn.execute(
                    "SELECT id, title, created_at FROM reports WHERE user_id=? ORDER BY id DESC LIMIT 20",
                    (user["id"],)
                ).fetchall()
            return self._json({"reports": [dict(r) for r in rows]})

        if path.startswith("/api/report/"):
            if not user:
                return self._json({"error": "Login required"}, 401)
            rid = path.split("/")[-1]
            with db() as conn:
                row = conn.execute(
                    "SELECT * FROM reports WHERE id=? AND user_id=?", (rid, user["id"])
                ).fetchone()
            if not row:
                return self._json({"error": "Not found"}, 404)
            return self._json(dict(row))

        if path == "/api/admin/overview":
            if not user or user["role"] != "admin":
                return self._json({"error": "Admin only"}, 403)
            with db() as conn:
                users = conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"]
                pending = conn.execute("SELECT COUNT(*) c FROM datasets WHERE status='pending'").fetchone()["c"]
                activity = conn.execute(
                    "SELECT a.action, a.detail, a.created_at, u.username FROM activity a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 15"
                ).fetchall()
            return self._json({
                "users": users,
                "pending_datasets": pending,
                "activity": [dict(r) for r in activity]
            })

        return self._json({"error": "Unknown endpoint"}, 404)

    # ─── API POST ───
    def handle_api_post(self, path, data):
        user = get_session_user(self)

        if path == "/api/register":
            username = (data.get("username") or "").strip()
            email = (data.get("email") or "").strip().lower()
            password = data.get("password") or ""
            if not username or not email or len(password) < 6:
                return self._json({"error": "Username, email and password (≥6) required"}, 400)
            with db() as conn:
                count = conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"]
                role = "admin" if count == 0 else "user"
                try:
                    conn.execute(
                        "INSERT INTO users (username, email, password_hash, role, created_at) VALUES (?,?,?,?,?)",
                        (username, email, pw_hash(password), role, now_iso())
                    )
                    conn.commit()
                    uid = conn.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()["id"]
                except sqlite3.IntegrityError:
                    return self._json({"error": "Username or email already exists"}, 409)
            log_activity(uid, "register", username)
            token = secrets.token_hex(24)
            with db() as conn:
                conn.execute(
                    "INSERT INTO sessions (token, user_id, expires) VALUES (?,?,?)",
                    (token, uid, int(time.time()) + 86400 * 7)
                )
                conn.commit()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self._set_cookie(token)
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "role": role, "username": username}).encode())
            return

        if path == "/api/login":
            username = (data.get("username") or "").strip()
            password = data.get("password") or ""
            with db() as conn:
                row = conn.execute(
                    "SELECT * FROM users WHERE username=? OR email=?", (username, username)
                ).fetchone()
            if not row or not pw_ok(password, row["password_hash"]):
                return self._json({"error": "Invalid credentials"}, 401)
            token = secrets.token_hex(24)
            with db() as conn:
                conn.execute(
                    "INSERT INTO sessions (token, user_id, expires) VALUES (?,?,?)",
                    (token, row["id"], int(time.time()) + 86400 * 7)
                )
                conn.commit()
            log_activity(row["id"], "login", row["username"])
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self._set_cookie(token)
            self.end_headers()
            self.wfile.write(json.dumps({
                "ok": True, "username": row["username"], "role": row["role"]
            }).encode())
            return

        if path == "/api/logout":
            cookie = self.headers.get("Cookie", "")
            token = None
            for part in cookie.split(";"):
                if part.strip().startswith("cw_session="):
                    token = part.strip().split("=", 1)[1]
            if token:
                with db() as conn:
                    conn.execute("DELETE FROM sessions WHERE token=?", (token,))
                    conn.commit()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Set-Cookie", "cw_session=; Path=/; Max-Age=0")
            self.end_headers()
            self.wfile.write(b'{"ok":true}')
            return

        if path == "/api/save":
            if not user:
                return self._json({"error": "Login required"}, 401)
            kind = data.get("kind", "general")
            title = data.get("title", "Untitled")
            payload = json.dumps(data.get("payload", {}))
            with db() as conn:
                conn.execute(
                    "INSERT INTO saved_items (user_id, kind, title, payload, created_at) VALUES (?,?,?,?,?)",
                    (user["id"], kind, title, payload, now_iso())
                )
                conn.commit()
            return self._json({"ok": True})

        if path == "/api/report":
            if not user:
                return self._json({"error": "Login required"}, 401)
            title = data.get("title", "CoastWatch Report")
            content = data.get("content", "")
            with db() as conn:
                cur = conn.execute(
                    "INSERT INTO reports (user_id, title, content, created_at) VALUES (?,?,?,?)",
                    (user["id"], title, content, now_iso())
                )
                conn.commit()
                rid = cur.lastrowid
            log_activity(user["id"], "report", title)
            return self._json({"ok": True, "id": rid})

        if path == "/api/ahp":
            # Server-side validation / recompute (optional, client also computes)
            matrix = data.get("matrix")
            if not matrix:
                return self._json({"error": "matrix required"}, 400)
            try:
                result = compute_ahp(matrix)
                return self._json(result)
            except Exception as e:
                return self._json({"error": str(e)}, 400)

        if path == "/api/topsis":
            try:
                result = compute_topsis(
                    data.get("matrix", []),
                    data.get("weights", []),
                    data.get("benefit", [])
                )
                return self._json(result)
            except Exception as e:
                return self._json({"error": str(e)}, 400)

        return self._json({"error": "Unknown endpoint"}, 404)

# ──────────────────────────── AHP / TOPSIS (server-side) ────────────────────────────

def compute_ahp(matrix):
    n = len(matrix)
    if n < 2 or n > 10 or any(not isinstance(row,(list,tuple)) or len(row)!=n for row in matrix):
        raise ValueError("AHP matrix must be square with 2 to 10 criteria")
    matrix=[[float(v) for v in row] for row in matrix]
    if any(not math.isfinite(v) or v<=0 for row in matrix for v in row):
        raise ValueError("AHP values must be finite and positive")
    for i in range(n):
        if abs(matrix[i][i]-1)>1e-6: raise ValueError("AHP diagonal values must equal 1")
        for j in range(n):
            if abs(matrix[i][j]*matrix[j][i]-1)>1e-3: raise ValueError("AHP matrix must be reciprocal")
    # Geometric mean weights
    geo = []
    for i in range(n):
        prod = 1.0
        for j in range(n):
            prod *= float(matrix[i][j])
        geo.append(prod ** (1.0 / n))
    total = sum(geo)
    weights = [g / total for g in geo]

    # Lambda max
    weighted_sum = []
    for i in range(n):
        s = sum(float(matrix[i][j]) * weights[j] for j in range(n))
        weighted_sum.append(s)
    lambda_max = sum(weighted_sum[i] / weights[i] for i in range(n)) / n
    ci = (lambda_max - n) / (n - 1) if n > 1 else 0
    ri_table = {1: 0, 2: 0, 3: 0.58, 4: 0.90, 5: 1.12, 6: 1.24, 7: 1.32, 8: 1.41, 9: 1.45, 10: 1.49}
    ri = ri_table.get(n, 1.49)
    cr = ci / ri if ri else 0
    return {
        "weights": [round(w, 4) for w in weights],
        "lambda_max": round(lambda_max, 4),
        "ci": round(ci, 4),
        "cr": round(cr, 4),
        "consistent": cr < 0.10
    }

def compute_topsis(matrix, weights, benefit):
    m = len(matrix)
    if m == 0 or m > 500:
        raise ValueError("Decision matrix must contain 1 to 500 alternatives")
    if not isinstance(matrix[0],(list,tuple)): raise ValueError("Invalid decision matrix")
    n = len(matrix[0])
    if n < 1 or any(not isinstance(row,(list,tuple)) or len(row)!=n for row in matrix):
        raise ValueError("Decision matrix must be rectangular")
    if len(weights)!=n or len(benefit)!=n: raise ValueError("Weights and benefit flags must match criteria count")
    matrix=[[float(v) for v in row] for row in matrix]
    if any(not math.isfinite(v) for row in matrix for v in row): raise ValueError("Matrix values must be finite")
    if any(float(w)<0 or not math.isfinite(float(w)) for w in weights) or sum(map(float,weights))<=0: raise ValueError("Weights must be finite, non-negative and sum to a positive value")
    # Normalize
    norms = [0.0] * n
    for j in range(n):
        norms[j] = math.sqrt(sum(float(matrix[i][j]) ** 2 for i in range(m))) or 1.0
    norm_m = [[float(matrix[i][j]) / norms[j] for j in range(n)] for i in range(m)]
    # Weight
    w = [float(x) for x in weights]
    wsum = sum(w) or 1.0
    w = [x / wsum for x in w]
    weighted = [[norm_m[i][j] * w[j] for j in range(n)] for i in range(m)]
    # Ideal
    ideal_best = []
    ideal_worst = []
    for j in range(n):
        col = [weighted[i][j] for i in range(m)]
        if benefit[j]:
            ideal_best.append(max(col))
            ideal_worst.append(min(col))
        else:
            ideal_best.append(min(col))
            ideal_worst.append(max(col))
    # Distances
    scores = []
    for i in range(m):
        d_best = math.sqrt(sum((weighted[i][j] - ideal_best[j]) ** 2 for j in range(n)))
        d_worst = math.sqrt(sum((weighted[i][j] - ideal_worst[j]) ** 2 for j in range(n)))
        closeness = d_worst / (d_best + d_worst) if (d_best + d_worst) else 0
        scores.append(round(closeness, 4))
    ranking = sorted(range(m), key=lambda i: scores[i], reverse=True)
    return {"scores": scores, "ranking": ranking}

# ──────────────────────────── Main ────────────────────────────

def main():
    # Initialise both the application database and the self-contained geospatial database.
    with db() as conn:
        pass
    print("  Local geospatial database:", seed_geospatial_database())
    print("=" * 60)
    print("  CoastWatch TN – Coastal Inundation Decision Support")
    print("  Saveetha School of Engineering | BTA0117")
    print("=" * 60)
    print(f"  Serving at  http://{HOST}:{PORT}")
    print("  Press Ctrl+C to stop")
    print("=" * 60)
    server = ThreadingHTTPServer((HOST, PORT), CoastWatchHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
        server.server_close()

if __name__ == "__main__":
    main()

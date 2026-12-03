# CoastWatch TN Local Geospatial Database

CoastWatch TN owns and initializes this database. It is not a connection to a hosted or third-party database.

- Runtime file: `database/coastwatch_geo.sqlite3`
- Engine: SQLite
- Initialization: `seed_geospatial_database()` in `server.py`
- Initialization is idempotent: seed records are inserted only when the district table is empty.
- The database is generated locally at application startup; the binary file is intentionally not committed.

## Tables

| Table | Purpose |
|---|---|
| `geo_districts` | 38 district profiles and model parameters |
| `coastal_locations` | 14 reference locations along the Tamil Nadu coast |
| `terrain_cells` | Bundled 180 × 108 local terrain/elevation simulation grid |
| `facility_assets` | Locally stored representative facility inventory |
| `scenario_runs` | Each requested sea-level scenario calculation |
| `scenario_district_results` | District-level outputs linked to a scenario run |

## Application flow

1. The Python server initializes the SQLite database.
2. The browser requests `/api/geospatial/bootstrap` from the same CoastWatch server.
3. The server returns local districts, locations, facilities and terrain cells.
4. The browser's map engine uses those bundled cells to draw the local inundation simulation.
5. `/api/impact` calculates district-level scenario summaries from database profiles and persists each run and its district results.

No remote database, map tile service, boundary download or live data feed is required.

## Scientific scope

The terrain grid and facility inventory are locally generated academic simulation inputs. They are not a surveyed digital elevation model, official administrative boundary dataset, or verified asset register. The map therefore represents a connected terrain-grid simulation, not a validated real-world flood forecast. Replace these inputs with appropriately licensed and documented local GIS datasets before making real-world hazard claims.


## Bundled district geometry

- Source asset: [India GeoJSON Assets, v1](https://github.com/Hari31416/india-geojson-assets)
- Bundled file: `app/data/tamil-nadu-districts.geojson.gz.b64`
- The compressed display geometry contains 38 Tamil Nadu district features.
- On first database initialization, `server.py` decodes the bundled file and imports each feature into the `district_boundaries` SQLite table.
- The map reads `/api/geospatial/boundaries`, which is served by this same CoastWatch server from SQLite. No third-party server or map download is contacted at runtime.

The district geometry is an administrative reference layer from the cited community-maintained asset, not a claim of official survey-grade boundaries. The elevation grid, facility inventory, road context and inundation output remain academic simulation inputs and must not be interpreted as verified hazard data.

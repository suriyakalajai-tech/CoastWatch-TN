# Data Provenance and Demonstration Disclosure

This package is an academic simulation. The 38-district registry and approximate locator coordinates are retained as the geographical directory, while the environmental, exposure, facility and risk indicators are generated demonstration values.

| Data group | Source in this package | Data type | Use |
|---|---|---|---|
| District names and coastal classification | Central `DISTRICT_REGISTRY` in `server.py` | Reference directory | All modules |
| District locator coordinates | Central `DISTRICT_REGISTRY` in `server.py` | Approximate representative points | Map and coastal reference selector |
| District boundary geometry | `app/data/tamil-nadu-districts.geojson.gz.b64` | Bundled 38-feature geometry; source/version not independently verified | Map display and district-level raster aggregation only |
| Sea-level scenario metrics | `demo_district_result()` and `SCENARIO_FACTORS` | Synthetic | Scenario, comparison, PDF/CSV |
| Weather and marine conditions | `/api/live/conditions` simulation generator | Synthetic | Live Coastal Data UI demonstration |
| Point elevation | `/api/live/elevation` simulation generator | Synthetic | Elevation card demonstration |
| Public facilities | `demo_facilities()` | Synthetic placeholders | Facility filters/list/map markers |
| AHP results | Editable pairwise judgments and `compute_ahp()` | Calculated from user-entered demo judgments | Vulnerability module |
| TOPSIS indicators | Shared simulated coastal district indicators | Synthetic inputs, actual TOPSIS calculation | Ranking module |

The package includes a bundled 38-district boundary geometry asset, but its authoritative source and currency have not been independently verified. It does not contain a surveyed DEM raster, verified facility data, observed weather/marine measurements, measured population exposure datasets or validated flood extents. All simulated indicators are visibly disclosed in the UI and in generated reports. They are for demonstrating application workflows only and must not be used as real-world evidence.


## Coastal inundation raster (CoastWatch TN model v3)
The browser map renders the connected land cells returned by the local /api/impact scenario endpoint. Flood propagation and shoreline rendering are masked to the 14 designated coastal districts; inland districts remain in statewide tables with zero direct coastal-model exposure. The ocean mask identifies the eastern and southern ocean-facing edges and a limited far-southern west-facing edge near Kanyakumari; northern and inland western district/state borders are not ocean seeds. The server uses a four-neighbour flood-fill from ocean-adjacent cells over a 180 × 108 grid aligned to the bundled district boundaries. The classroom terrain proxy is generated from distance inland from the modelled ocean-facing boundary, with a small smooth alongshore variation. It is not sourced from a surveyed digital elevation model, LiDAR, tide-gauge record, or hydrodynamic model. Water-depth bands are calculated as scenario water level minus proxy cell elevation for connected wet cells. These outputs are suitable only for demonstrating GIS layer interaction and scenario concepts, not for real-world damage estimates, evacuation decisions, or coastal engineering.

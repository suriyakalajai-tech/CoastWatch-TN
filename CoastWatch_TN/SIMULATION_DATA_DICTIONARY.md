# CoastWatch TN — Simulation Data Dictionary

## Purpose
This is a deterministic academic demonstration dataset. It is designed to show the expected behaviour of a coastal intelligence application, not to describe actual observed conditions in Tamil Nadu.

## Coverage
- 38 district records are included in `server.py` as the central registry.
- 14 coastal districts receive simulated coastal impact indicators.
- 24 inland districts remain visible and are assigned zero direct coastal-inundation impact within the demo's scope.
- Each coastal district has a representative reference location used for map display and simulated local data panels.

## Generated indicators
| Field | Meaning | Generation method |
|---|---|---|
| `affected_km2` | Illustrative affected area | District demonstration baseline × water-level scaling factor |
| `exposed_population` | Illustrative population exposure | Simulated area × deterministic district density factor |
| `facilities_at_risk` | Illustrative count | Simulated area divided by a deterministic district factor |
| `vulnerability_score` | Illustrative 0–100 score | District-specific deterministic score |
| `mean_elevation_m` | Illustrative reference elevation | Deterministic district-level demonstration value |
| `risk_class` | Low / Moderate / High / Very High | Class derived from the simulated vulnerability score |
| Weather fields | Temperature, humidity, wind, precipitation, pressure | Deterministic pseudo-random values keyed by district and current day |
| Marine fields | Wave height, direction, period, SST, sea-level height, currents | Deterministic pseudo-random values keyed by district and current day |
| Elevation | Illustrative reference point elevation | Deterministic value keyed by district |
| Facilities | Named example facilities and coordinates | Deterministic generated records keyed by district and category |

## Scenario scaling
Preset scenario factors are defined in `SCENARIO_FACTORS` and scale the 1.0 m baseline using a power curve. Custom scenarios use the same scaling function. The relationship is deliberately illustrative and is not calibrated to a physical flood model.

## Reproducibility
Impact, population, facilities-at-risk, vulnerability and risk class values are deterministic. The weather and marine demo snapshot is seeded using the district and current day, so the same district's displayed values remain stable during a given day while allowing a new daily snapshot.

## Use in modules
- Scenario Modelling: simulated area, exposure, facilities-at-risk and risk class.
- Interactive Map: approximate district locator points and illustrative impact circles.
- Live Coastal Data: simulated weather, marine, elevation and facilities.
- AHP: editable pairwise judgments and calculated criterion weights/consistency ratio.
- TOPSIS: the 14 coastal districts' shared simulated indicators.
- Comparison: scenario-specific affected area plus district exposure and risk indicators.
- Reports: PDF/CSV outputs labelled as simulated classroom data.

## Limitations
No DEM raster, official district boundary polygons, hydrodynamic simulation, measured population exposure, verified facility inventory, live meteorological observation, tide-gauge record or validated district risk assessment is included. Do not use these values for real-world planning, emergency response, engineering or policy decisions.

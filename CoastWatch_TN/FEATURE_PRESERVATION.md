# Feature preservation checklist — Academic Demonstration Edition

The original Version 1 ZIP remains the primary foundation. The enhanced ZIP supplied the coastal-data page/client and supporting API integration pattern. The final classroom build preserves the backend and replaces the incomplete real-service workflow with deterministic simulation data.

| Capability | Final state |
|---|---|
| Python HTTP backend | Preserved and extended |
| SQLite schema | Preserved |
| Registration/login/logout | Preserved and tested |
| PBKDF2 password hashing | Preserved |
| Sessions and role-aware admin endpoint | Preserved |
| Saved items and report records | Preserved |
| Dashboard and light/dark theme | Preserved and updated |
| Scenario modelling | Functional preset and custom scenarios using simulated metrics |
| Interactive Leaflet map | Functional district locator map with simulated impact circles |
| AHP | Editable pairwise matrix, weights and consistency calculation |
| TOPSIS | All 14 coastal districts preloaded from shared simulated indicators; editable inputs and ranking calculation |
| Comparison | All 38 districts; coastal/inland filter; four scenario charts and data table |
| PDF and CSV reports | Generated from the simulated scenario dataset and labelled as demonstration output |
| Live Coastal Data UI | Retained; weather, marine, elevation and facility data served by the local simulation API |
| Facilities | Category filters and generated sample facility markers/list |
| About & Literature pages | Files retained; removed from main navigation as requested |
| Deployment templates | Netlify and Render templates retained; public deployment not performed |

## Demonstration-only limitations
- District map points are approximate locator coordinates, not official boundary polygons.
- Inundation circles are visual indicators, not real flood extents.
- Environmental, elevation, exposure, facility and risk indicators are synthetic teaching values.
- No external weather, marine, elevation or Overpass API calls are required by the demo endpoints.
- PostgreSQL migration and public deployment are not part of this classroom simulation build.

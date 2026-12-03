/* Interactive statewide demo map: approximate district locators + simulated coastal impact circles. */
const CWMap = (function () {
  let map = null;
  let markers = null;
  let impact = null;
  let activeScenario = "1.0m";

  function esc(value) {
    return String(value).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function init(id, opts = {}) {
    if (map) map.remove();
    map = L.map(id).setView(opts.center || [10.8, 78.5], opts.zoom || 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "© OpenStreetMap"
    }).addTo(map);
    markers = L.layerGroup().addTo(map);
    impact = L.layerGroup().addTo(map);

    fetch("/api/districts").then(r => r.json()).then(payload => {
      markers.clearLayers();
      (payload.districts || []).forEach(d => {
        L.circleMarker([d.lat, d.lon], {
          radius: d.coastal ? 6 : 3,
          color: d.coastal ? "#0b79b7" : "#64748b",
          fillOpacity: 0.8
        }).bindPopup(`<b>${esc(d.name)}</b><br>${d.coastal ? "Coastal district" : "Inland district"}<br><small>Approximate district locator</small>`).addTo(markers);
      });
      showScenario(activeScenario);
    }).catch(() => {});
    return map;
  }

  function showScenario(scenario) {
    activeScenario = scenario;
    if (!map || !impact) return;
    fetch(`/api/impact?scenario=${encodeURIComponent(scenario)}`).then(r => r.json()).then(payload => {
      impact.clearLayers();
      (payload.data || []).filter(d => d.coastal).forEach(d => {
        const circle = L.circleMarker([d.lat, d.lon], {
          radius: Math.max(5, Math.sqrt(d.affected_km2) * 1.35),
          color: "#c2410c", fillColor: "#f59e0b", fillOpacity: 0.35, weight: 2
        });
        circle.bindPopup(`<b>${esc(d.name)}</b><br>Simulated affected area: ${d.affected_km2} km²<br>Population exposure: ${d.exposed_population.toLocaleString()}`);
        circle.addTo(impact);
      });
    }).catch(() => {});
  }

  function toggleScenario(scenario, enabled) {
    if (enabled) showScenario(scenario);
    else if (impact) impact.clearLayers();
  }

  function getMap() { return map; }
  return { init, showScenario, toggleScenario, getMap };
})();

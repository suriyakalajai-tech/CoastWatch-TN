/* Live coastal data connectors. No API keys are required for the public endpoints used here. */
(() => {
  const $ = id => document.getElementById(id);
  let locations = [], selected = null, map = null, pointMarker = null, facilityLayer = null, chart = null;
  const fmt = (v, digits=1) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? "—" : Number(v).toFixed(digits);
  const setStatus = (id, text, ok=true) => { $(id).textContent = text; };
  async function getJSON(url) {
    const response = await fetch(url, {cache:"no-store"});
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
    return body;
  }
  function initMap() {
    map = L.map("liveMap").setView([10.5,79.5], 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:18, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
    facilityLayer = L.layerGroup().addTo(map);
  }
  function selectLocation(id) {
    selected = locations.find(x => x.id === id) || locations[0];
    if (!selected) return;

    // Keep the selector, marker, map centre and displayed location in sync.
    $("locationSelect").value = selected.id;
    const popup = `<b>${escapeHTML(selected.name)}</b><br>${escapeHTML(selected.district)} reference location`;
    if (pointMarker) {
      pointMarker.setLatLng([selected.lat, selected.lon]).setPopupContent(popup);
    } else {
      pointMarker = L.marker([selected.lat, selected.lon]).addTo(map).bindPopup(popup);
    }
    map.setView([selected.lat, selected.lon], 10, {animate: true});
    $("mapLocationLabel").textContent = `Showing: ${selected.district} — ${selected.name} (${Number(selected.lat).toFixed(4)}, ${Number(selected.lon).toFixed(4)})`;
    facilityLayer.clearLayers();
    $("facilityList").innerHTML = '<p class="live-note">Facility records have not been requested for this location.</p>';
    $("facilityCount").textContent = $("healthCount").textContent = $("schoolCount").textContent = "—";
    refreshAll();
  }
  function renderForecast(weather, marine) {
    const wh = weather.hourly || {}, mh = marine.hourly || {};
    const times = wh.time || [], marineTimes = mh.time || [];
    const labels = [], wave = [], wind = [];
    const mIndex = new Map(marineTimes.map((t,i) => [t,i]));
    const now = Date.now();
    for (let i=0; i<times.length && labels.length<24; i++) {
      if (new Date(times[i]).getTime() < now - 3600000) continue;
      const mi = mIndex.get(times[i]);
      labels.push(new Date(times[i]).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"}));
      wave.push(mi === undefined ? null : mh.wave_height?.[mi] ?? null);
      wind.push(wh.wind_speed_10m?.[i] ?? null);
    }
    if (chart) chart.destroy();
    chart = new Chart($("forecastChart"), {type:"line",data:{labels,datasets:[
      {label:"Wave height (m)",data:wave,borderColor:"#0b79b7",backgroundColor:"rgba(11,121,183,.12)",yAxisID:"y",tension:.25,spanGaps:true},
      {label:"Wind speed (km/h)",data:wind,borderColor:"#e08a24",backgroundColor:"rgba(224,138,36,.08)",yAxisID:"y1",tension:.25,spanGaps:true}
    ]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},plugins:{legend:{position:"bottom"}},scales:{y:{beginAtZero:true,title:{display:true,text:"Wave height (m)"}},y1:{beginAtZero:true,position:"right",grid:{drawOnChartArea:false},title:{display:true,text:"Wind speed (km/h)"}}}}});
  }
  async function loadConditions() {
    setStatus("weatherStatus","Loading…"); setStatus("marineStatus","Loading…");
    try {
      const data = await getJSON(`/api/live/conditions?district=${encodeURIComponent(selected.id)}`);
      const c = data.weather.current || {}, m = data.marine.hourly || {};
      const currentTime = c.time || "";
      let ix = 0;
      if (m.time?.length) { const target = new Date(currentTime).getTime(); ix = m.time.reduce((best,t,i) => Math.abs(new Date(t).getTime()-target) < Math.abs(new Date(m.time[best]).getTime()-target) ? i : best,0); }
      $("tempValue").innerHTML = `${fmt(c.temperature_2m)} <span class="metric-unit">°C</span>`;
      $("humidityValue").innerHTML = `${fmt(c.relative_humidity_2m,0)} <span class="metric-unit">%</span>`;
      $("windValue").innerHTML = `${fmt(c.wind_speed_10m)} <span class="metric-unit">km/h</span>`;
      $("rainValue").innerHTML = `${fmt(c.precipitation)} <span class="metric-unit">mm</span>`;
      $("gustValue").innerHTML = `${fmt(c.wind_gusts_10m)} <span class="metric-unit">km/h</span>`;
      $("pressureValue").innerHTML = `${fmt(c.pressure_msl)} <span class="metric-unit">hPa</span>`;
      $("weatherTime").textContent = `Model time: ${currentTime || "not supplied"} · ${data.weather.timezone || "local model time"}. Source: CoastWatch TN simulated dataset.`;
      $("waveValue").innerHTML = `${fmt(m.wave_height?.[ix])} <span class="metric-unit">m</span>`;
      $("periodValue").innerHTML = `${fmt(m.wave_period?.[ix])} <span class="metric-unit">s</span>`;
      $("waveDirectionValue").innerHTML = `${fmt(m.wave_direction?.[ix],0)} <span class="metric-unit">°</span>`;
      $("sstValue").innerHTML = `${fmt(m.sea_surface_temperature?.[ix])} <span class="metric-unit">°C</span>`;
      $("seaLevelValue").innerHTML = `${fmt(m.sea_level_height_msl?.[ix],2)} <span class="metric-unit">m</span>`;
      $("currentValue").innerHTML = `${fmt(m.ocean_current_velocity?.[ix])} <span class="metric-unit">km/h</span>`;
      $("currentDirectionValue").innerHTML = `${fmt(m.ocean_current_direction?.[ix],0)} <span class="metric-unit">°</span>`;
      $("marineTime").textContent = `Nearest marine forecast timestep: ${m.time?.[ix] || "not supplied"}. Grid point: ${data.marine.latitude}, ${data.marine.longitude}. Source: CoastWatch TN simulated dataset.`;
      setStatus("weatherStatus","Simulated data"); setStatus("marineStatus","Simulated data");
      renderForecast(data.weather, data.marine);
      setStatus("serviceStatus","Demo data ready");
      $("serviceStatus").innerHTML = '<span class="live-dot off"></span> Simulated classroom data';
    } catch (e) {
      setStatus("weatherStatus","Unavailable"); setStatus("marineStatus","Unavailable");
      $("weatherTime").textContent = e.message; $("marineTime").textContent = "Marine forecast could not be loaded.";
      $("serviceStatus").innerHTML = '<span class="live-dot off"></span> Live service unavailable';
    }
  }
  async function loadElevation() {
    $("elevationNote").textContent = "Requesting ASTER 30 m point elevation…";
    try {
      const result = await getJSON(`/api/live/elevation?district=${encodeURIComponent(selected.id)}`);
      const item = result.data.results?.[0];
      $("elevationValue").innerHTML = `${fmt(item?.elevation)} <span class="metric-unit">m</span>`;
      $("elevationNote").textContent = `${item?.elevation == null ? "No elevation value returned" : "Elevation sample returned"} at ${selected.name}. Dataset: simulated reference elevation. This is a teaching value, not a measured elevation surface.`;
    } catch(e) { $("elevationNote").textContent = e.message; }
  }
  async function loadFacilities() {
    $("facilityList").innerHTML = '<p class="live-note">Loading simulated facility inventory…</p>';
    try {
      const category = $("facilityCategory")?.value || "all";
      const result = await getJSON(`/api/live/facilities?district=${encodeURIComponent(selected.id)}&category=${encodeURIComponent(category)}&radius=8000`);
      const els = result.data.elements || [];
      facilityLayer.clearLayers();
      const counts = {health:0,school:0};
      const rows = [];
      els.forEach(el => {
        const tags = el.tags || {}, amenity = tags.amenity || "facility";
        if (["hospital","clinic"].includes(amenity)) counts.health++;
        if (amenity === "school") counts.school++;
        const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
        const name = tags.name || `${amenity.replaceAll("_"," ")} (unnamed)`;
        if (Number.isFinite(lat) && Number.isFinite(lon)) L.circleMarker([lat,lon],{radius:6,color:"#0b79b7",fillOpacity:.8}).bindPopup(`<b>${escapeHTML(name)}</b><br>${escapeHTML(amenity)}`).addTo(facilityLayer);
        rows.push({name,amenity});
      });
      $("facilityCount").textContent = els.length; $("healthCount").textContent = counts.health; $("schoolCount").textContent = counts.school;
      $("facilitySourceNote") && ($("facilitySourceNote").textContent = `${result.source} · synthetic records for demonstration only.`);
      $("facilityList").innerHTML = rows.length ? rows.slice(0,60).map(x=>`<div class="facility-row"><strong>${escapeHTML(x.name)}</strong><br><span class="live-note">${escapeHTML(x.amenity.replaceAll("_"," "))}</span></div>`).join("") : '<p class="live-note">No mapped facilities returned within 8 km. This is not proof that no facilities exist.</p>';
      if (els.length) { const bounds = facilityLayer.getBounds(); if (bounds.isValid()) map.fitBounds(bounds.pad(.15)); }
    } catch(e) { $("facilityList").innerHTML = `<p class="live-error">${escapeHTML(e.message)}</p>`; }
  }
  function escapeHTML(s) { return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  async function refreshAll() { await loadConditions(); }
  document.addEventListener("DOMContentLoaded", async () => {
    initMap();
    try {
      const data = await getJSON("/api/coastal-locations"); locations = data.locations;
      $("locationSelect").innerHTML = locations.map(x=>`<option value="${x.id}">${x.district} — ${x.name}</option>`).join("");
      $("locationNote").textContent = data.note + " Live weather/marine values are model estimates at the nearest available grid cell.";
      $("locationSelect").addEventListener("change", e=>selectLocation(e.target.value));
      $("refreshBtn").addEventListener("click", refreshAll);
      $("elevationBtn").addEventListener("click", loadElevation);
      $("facilitiesBtn").addEventListener("click", loadFacilities);
      selectLocation($("locationSelect").value || locations[0].id);
    } catch(e) { $("serviceStatus").textContent = e.message; }
  });
})();

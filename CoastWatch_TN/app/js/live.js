(()=>{const $=id=>document.getElementById(id);let selected="chennai",chart=null,loaded=false,referenceMap=null,referenceMarker=null,locationLayer=null,facilityLayer=null,boundaryLayer=null;
const fmt=(n,d=1)=>Number(n).toFixed(d);
function val(id,n,unit,d=1){$(id).innerHTML=fmt(n,d)+' <span class="metric-unit">'+unit+'</span>';}
function popupText(loc){return "<strong>"+loc.name+"</strong><br>"+loc.district+" District<br><small>Representative coastal reference point — not a surveyed shoreline station.</small>";}
function updateReferenceMarker(){
 if(!referenceMap||!window.CWData)return;
 const loc=CWData.locations.find(x=>x.id===selected)||CWData.locations.find(x=>x.id==="chennai");if(!loc)return;
 const point=[loc.lat,loc.lon];
 if(!referenceMarker){referenceMarker=L.circleMarker(point,{radius:9,color:"#fff",weight:2,fillColor:"#087fa5",fillOpacity:1}).addTo(referenceMap);}
 else referenceMarker.setLatLng(point);
 referenceMarker.bindPopup(popupText(loc));
 referenceMap.setView(point,10,{animate:false});
 if($("mapLocationLabel"))$("mapLocationLabel").textContent="Selected: "+loc.name+" · "+loc.district+" District";
}
function initReferenceMap(){
 const host=$("liveMap"),status=$("liveMapStatus");if(!host)return;
 if(!window.L){if(status)status.textContent="Map library did not load. Check your connection and refresh.";return;}
 try{
  if(referenceMap){referenceMap.remove();referenceMap=null;}
  referenceMap=L.map(host,{preferCanvas:true,zoomControl:true,scrollWheelZoom:true});
  const osm=L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
  let errors=0,usingFallback=false;
  osm.on("tileerror",()=>{errors++;if(errors>=4&&!usingFallback){usingFallback=true;referenceMap.removeLayer(osm);L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,attribution:"Tiles &copy; Esri"}).addTo(referenceMap);if(status)status.textContent="Alternate basemap active · some map tiles may be unavailable.";}});osm.addTo(referenceMap);
  locationLayer=L.layerGroup().addTo(referenceMap);
  facilityLayer=L.layerGroup();
  boundaryLayer=L.geoJSON(null,{style:feature=>({color:"#287f91",weight:1.5,opacity:.8,fillColor:"#64b6b0",fillOpacity:.07,dashArray:"4 3"})});
  const locations=CWData.locations||[];
  locations.forEach(loc=>{
   const marker=L.circleMarker([loc.lat,loc.lon],{radius:5,color:"#fff",weight:1.5,fillColor:"#248b9e",fillOpacity:.95});
   marker.bindPopup(popupText(loc));
   marker.bindTooltip(loc.name+" · "+loc.district,{direction:"top"});
   marker.on("click",()=>{selected=loc.id;if($("locationSelect"))$("locationSelect").value=loc.id;loadConditions();});
   marker.addTo(locationLayer);
  });
  (CWData.facilities||[]).forEach(asset=>{
   const color=({hospital:"#c45b63",clinic:"#d58a56",school:"#8b78b8",shelter:"#397f69",fire_station:"#bd7c35",police:"#547da7"})[asset.type]||"#788895";
   const marker=L.circleMarker([asset.lat,asset.lon],{radius:4,color:"#fff",weight:1,fillColor:color,fillOpacity:.9});
   marker.bindPopup("<strong>"+asset.name+"</strong><br>"+String(asset.type).replaceAll("_"," ")+"<br><small>Illustrative local asset marker; verify before operational use.</small>");
   marker.bindTooltip(asset.name);marker.addTo(facilityLayer);
  });
  Promise.allSettled([
   fetch("/api/geospatial/boundaries",{headers:{Accept:"application/json"}}).then(r=>{if(!r.ok)throw Error("Boundary service unavailable");return r.json();})
  ]).then(results=>{
   if(results[0].status==="fulfilled"){boundaryLayer.addData(results[0].value);boundaryLayer.addTo(referenceMap);}
   if(status)status.textContent="Tamil Nadu coastal reference map · "+locations.length+" coastal locations · "+(CWData.facilities||[]).length+" illustrative asset markers · district boundaries "+(results[0].status==="fulfilled"?"loaded":"unavailable");
  });
  const overlays={"Coastal reference locations":locationLayer,"Illustrative facilities":facilityLayer,"District boundaries":boundaryLayer};
  L.control.layers(null,overlays,{collapsed:true,position:"topright"}).addTo(referenceMap);
  const legend=L.control({position:"bottomleft"});
  legend.onAdd=()=>{const div=L.DomUtil.create("div","cw-live-map-legend");div.innerHTML='<strong>Map key</strong><div><i style="background:#248b9e"></i> Coastal reference point</div><div><i style="background:#c45b63"></i> Health facility</div><div><i style="background:#8b78b8"></i> School</div><div><i style="background:#397f69"></i> Shelter</div><div><i style="background:#287f91"></i> District boundary</div><small>Facilities are illustrative</small>';L.DomEvent.disableClickPropagation(div);return div;};legend.addTo(referenceMap);
  const points=locations.map(x=>[x.lat,x.lon]);if(points.length)referenceMap.fitBounds(L.latLngBounds(points),{padding:[24,24],maxZoom:7});
  requestAnimationFrame(()=>referenceMap&&referenceMap.invalidateSize());setTimeout(()=>referenceMap&&referenceMap.invalidateSize(),250);
  window.addEventListener("resize",()=>referenceMap&&referenceMap.invalidateSize(),{passive:true});
  if(window.ResizeObserver){const observer=new ResizeObserver(()=>referenceMap&&referenceMap.invalidateSize());observer.observe(host);}
  updateReferenceMarker();
 }catch(err){console.error("Coastal reference map:",err);if(status)status.textContent="Map could not be initialized: "+err.message;}
}
function loadConditions(){const c=CWData.conditions(selected);val("tempValue",c.temp,"°C");val("humidityValue",c.humidity,"% ",0);val("windValue",c.wind,"km/h");val("rainValue",c.rain,"mm");val("gustValue",c.gust,"km/h");val("pressureValue",c.pressure,"hPa");val("waveValue",c.wave,"m",2);val("periodValue",c.period,"s");val("waveDirectionValue",c.direction,"°",0);val("sstValue",c.sst,"°C");val("seaLevelValue",c.seaLevel,"m",2);val("currentValue",c.current,"km/h");val("currentDirectionValue",c.currentDirection,"°",0);$("weatherStatus").textContent="Simulation ready";$("marineStatus").textContent="Simulation ready";$("weatherTime").textContent="Preloaded coastal conditions · fixed local scenario dataset";$("marineTime").textContent="Preloaded marine profile · values change with selected coastal district";$("serviceStatus").innerHTML='<span class="live-dot"></span> Local simulation ready';if(chart)chart.destroy();chart=new Chart($("forecastChart"),{type:"line",data:{labels:c.hours.map(x=>x.hour),datasets:[{label:"Wave height (m)",data:c.hours.map(x=>x.wave),borderColor:"#0b79b7"},{label:"Wind speed (km/h)",data:c.hours.map(x=>x.wind),borderColor:"#e08a24"}]},options:{}});$("elevationValue").innerHTML=fmt(c.elevation)+' <span class="metric-unit">m</span>';$("elevationNote").textContent="Preloaded reference elevation for "+c.loc.name+". Select another location to update.";updateReferenceMarker();}
function selectLocation(id){selected=id;const loc=CWData.locations.find(x=>x.id===id)||CWData.locations[1];$("locationSelect").value=id;$("mapLocationLabel").textContent="Selected reference location: "+loc.name+" · "+loc.district+" · "+loc.lat.toFixed(4)+", "+loc.lon.toFixed(4);$("facilityList").innerHTML='<p class="live-note">Select “Show facilities” to display the local facility inventory.</p>';["facilityCount","healthCount","schoolCount"].forEach(x=>$(x).textContent="—");loadConditions();}
function loadFacilities(){const category=$("facilityCategory").value,rows=CWData.facilityRows(selected,category);$("facilityCount").textContent=rows.length;$("healthCount").textContent=rows.filter(x=>["hospital","clinic"].includes(x.type)).length;$("schoolCount").textContent=rows.filter(x=>x.type==="school").length;$("facilitySourceNote").textContent="Preloaded facility inventory · local simulation records";$("facilityList").innerHTML=rows.map(x=>'<div class="facility-row"><strong>'+x.name+'</strong><br><span class="live-note">'+x.type.replaceAll("_"," ")+' · '+x.lat.toFixed(3)+', '+x.lon.toFixed(3)+'</span></div>').join("")||'<p class="live-note">No records in this category.</p>';}
document.addEventListener("DOMContentLoaded",async()=>{await CWData.ready;const sel=$("locationSelect");if(!sel)return;sel.innerHTML=CWData.locations.map(x=>'<option value="'+x.id+'">'+x.district+" — "+x.name+"</option>").join("");$("locationNote").textContent="All weather, marine, elevation and facility values are preloaded local simulation data. No live feed or external service is used.";sel.addEventListener("change",()=>selectLocation(sel.value));$("refreshBtn").addEventListener("click",loadConditions);$("elevationBtn").addEventListener("click",()=>{$("elevationNote").textContent="Reference elevation refreshed from the local dataset.";loadConditions();});$("facilitiesBtn").addEventListener("click",loadFacilities);$("facilityCategory").addEventListener("change",loadFacilities);initReferenceMap();selectLocation("chennai");});})();
/* CoastWatch TN map layer — fixed-size severity markers, not misleading expanding circles. */
const CWMap=(function(){
 let map=null,markers=null,impact=null,activeScenario="1.0m";
 const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function severityColor(v,max){const p=max>0?v/max:0;return p>=.72?"#c2413b":p>=.45?"#e28b36":p>=.22?"#d7b64a":"#238b9b";}
 function init(id,opts={}){
  if(map)map.remove();map=L.map(id,{zoomControl:true}).setView(opts.center||[10.8,78.5],opts.zoom||6);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:18,attribution:"© OpenStreetMap"}).addTo(map);
  markers=L.layerGroup().addTo(map);impact=L.layerGroup().addTo(map);
  fetch("/api/districts").then(r=>r.json()).then(p=>{
   markers.clearLayers();(p.districts||[]).forEach(d=>{
    L.circleMarker([d.lat,d.lon],{radius:d.coastal?5:3,color:d.coastal?"#087e9b":"#8291a4",weight:1.5,fillColor:d.coastal?"#21a6b8":"#aab5c2",fillOpacity:.85})
     .bindPopup("<b>"+esc(d.name)+"</b><br>"+(d.coastal?"Coastal district":"Inland district")+"<br><small>District reference point</small>").addTo(markers);
   });showScenario(activeScenario);
  }).catch(()=>{});return map;
 }
 function showScenario(sc){
  activeScenario=sc;if(!map||!impact)return;
  fetch("/api/impact?scenario="+encodeURIComponent(sc)).then(r=>r.json()).then(p=>{
   impact.clearLayers();const rows=(p.data||[]).filter(d=>d.coastal),max=Math.max(1,...rows.map(d=>Number(d.affected_km2)||0));
   rows.forEach(d=>{
    const color=severityColor(Number(d.affected_km2)||0,max);
    L.circleMarker([d.lat,d.lon],{radius:7,color:"#fff",weight:2,fillColor:color,fillOpacity:.95})
     .bindPopup("<b>"+esc(d.name)+"</b><br>Modelled affected area: "+Number(d.affected_km2).toFixed(1)+" km²<br>Population exposure: "+Number(d.exposed_population).toLocaleString()+"<br><small>Symbol colour indicates relative impact within this scenario.</small>").addTo(impact);
   });
  }).catch(()=>{});
 }
 function toggleScenario(sc,on){if(on)showScenario(sc);else if(impact)impact.clearLayers();}
 function toggleDistricts(on){if(!map||!markers)return;if(on)map.addLayer(markers);else map.removeLayer(markers);}
 function getMap(){return map;}
 return{init,showScenario,toggleScenario,toggleDistricts,getMap};
})();
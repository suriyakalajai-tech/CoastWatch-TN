/* CoastWatch TN — coastal impact map. Flood exposure is shown at coastal study locations, not as a synthetic statewide raster. */
const CWMap=(()=>{
 const instances=new Map(), DEFAULT_BOUNDS=[[7.9,76.2],[13.6,80.5]];
 let activeLevel=1,lastScenario=null,lastRows=[],geoPromise=null,geojson=null,scenarioPromise=null;
 const norm=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"").replace(/^the/,"");
 const aliases={kanchipuram:"kancheepuram",tirupattur:"tirupathur",villupuram:"viluppuram",thiruvallur:"tiruvallur",tuticorin:"thoothukudi",nilgiris:"thenilgiris"};
 const key=s=>aliases[norm(s)]||norm(s);
 const escapeHtml=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function loadGeoJSON(){
  if(!geoPromise)geoPromise=fetch("/api/geospatial/boundaries",{headers:{Accept:"application/geo+json"}}).then(r=>{if(!r.ok)throw Error("District boundary service unavailable");return r.json();}).then(g=>{if(!g.features?.length)throw Error("No district boundaries returned");geojson=g;return g;});
  return geoPromise;
 }
 function makeMap(id){
  if(!window.L)throw Error("Leaflet did not load.");
  const old=instances.get(id);if(old){old.map.remove();instances.delete(id);}
  const map=L.map(id,{preferCanvas:true,zoomControl:true,scrollWheelZoom:true,worldCopyJump:false,minZoom:5,maxZoom:17});
  map.setView([10.65,78.65],6.5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19,crossOrigin:true}).addTo(map);
  const districts=L.geoJSON(null,{style:()=>({color:"#536b78",weight:1,opacity:.8,fillColor:"#d9e3d7",fillOpacity:.08})}).addTo(map);
  const impacts=L.layerGroup().addTo(map);
  const state={id,map,districts,impacts,ready:false,focusMarker:null,selected:null};instances.set(id,state);return state;
 }
 function rowsFrom(result){
  const rows=result?.data||result?.rows||window.CWData?.lastDatabaseScenario?.data||window.CWData?.rows?.(activeLevel)||[];
  lastRows=Array.isArray(rows)?rows:[];
  return lastRows;
 }
 function severity(row,maxArea){
  const area=Math.max(0,Number(row?.affected_km2)||0),score=Number(row?.vulnerability_score)||0;
  if(area<=0)return{color:"#238b83",label:"No modelled inundation"};
  if(area>=maxArea*.72)return{color:"#c73535",label:"Very high"};
  if(area>=maxArea*.42)return{color:"#e47732",label:"High"};
  return{color:"#e4b23c",label:"Moderate"};
 }
 function renderImpacts(state,result){
  state.impacts.clearLayers();
  const rows=rowsFrom(result),coastalRows=rows.filter(r=>r.coastal);
  const maxArea=Math.max(1,...coastalRows.map(r=>Number(r.affected_km2)||0));
  const byDistrict=new Map(coastalRows.map(r=>[key(r.name||r.district||r.id),r]));
  (window.CWData?.locations||[]).forEach(loc=>{
   const row=byDistrict.get(key(loc.district))||byDistrict.get(key(loc.id));
   if(!row||!Number.isFinite(Number(loc.lat))||!Number.isFinite(Number(loc.lon)))return;
   const area=Math.max(0,Number(row.affected_km2)||0),risk=severity(row,maxArea);
   const radius=area>0?Math.max(7,Math.min(19,7+Math.sqrt(area/maxArea)*12)):6;
   const marker=L.circleMarker([Number(loc.lat),Number(loc.lon)],{radius,color:"#fff",weight:1.8,fillColor:risk.color,fillOpacity:.88});
   marker.bindPopup('<strong>'+escapeHtml(loc.name||row.name)+'</strong><br><b>'+risk.label+' modelled exposure</b><br>Affected area: '+area.toFixed(1)+' km²<br>Population exposure: '+Number(row.exposed_population||0).toLocaleString()+'<br>Facilities at risk: '+Number(row.facilities_at_risk||0)+'<br>Vulnerability: '+Number(row.vulnerability_score||0)+'/100<br><small>Indicative scenario estimate · not a live flood warning.</small>');
   marker.bindTooltip(escapeHtml(loc.district||row.name),{direction:"top",offset:[0,-6]});
   marker.addTo(state.impacts);
  });
  state.districts.bringToFront();
 }
 async function setup(state){
  const [geo]=await Promise.all([loadGeoJSON(),window.CWData?.ready||Promise.resolve()]);
  state.districts.addData(geo);
  state.districts.eachLayer(layer=>{
   const p=layer.feature?.properties||{},name=p.dname||p.name||p.dtname||p.district||p.dist||"District";
   layer.bindTooltip(escapeHtml(name),{sticky:true});
  });
  const b=state.districts.getBounds();if(b.isValid())state.map.fitBounds(b,{padding:[18,18],maxZoom:7});
  state.ready=true;
  renderImpacts(state,lastScenario||{data:window.CWData?.rows?.(activeLevel)||[]});
  setTimeout(()=>state.map.invalidateSize(),80);
  return state.map;
 }
 function init(id,options={}){const s=makeMap(id);if(options.center)s.map.setView(options.center,options.zoom||7);return setup(s);}
 function showScenario(value){
  const n=typeof value==="string"?parseFloat(value):Number(value),next=Math.max(.5,Math.min(10,Number.isFinite(n)?n:1));
  if(next===activeLevel&&lastScenario)return Promise.resolve(lastScenario);
  activeLevel=next;
  if(scenarioPromise&&scenarioPromise.level===next)return scenarioPromise;
  const p=(window.CWData?.loadScenario?window.CWData.loadScenario(next):Promise.resolve({data:window.CWData.rows(next)})).then(result=>{
   lastScenario=result;const rows=rowsFrom(result);
   instances.forEach(s=>{if(s.ready)renderImpacts(s,{...result,data:rows});});
   return {...result,data:rows};
  }).finally(()=>{if(scenarioPromise===p)scenarioPromise=null;});
  p.level=next;scenarioPromise=p;return p;
 }
 function toggleLayer(){/* Legacy compatibility: the focused coastal impact map has no misleading raster toggles. */}
 function selectDistrict(id,zoom=true){
  instances.forEach(s=>{
   let matchLayer=null;
   s.districts.eachLayer(layer=>{
    const p=layer.feature?.properties||{},name=p.dname||p.name||p.dtname||p.district||p.dist||"";
    const match=key(name)===key(id);
    layer.setStyle({color:match?"#e58a35":"#536b78",weight:match?3:1,fillColor:match?"#f6c98c":"#d9e3d7",fillOpacity:match?.28:.08});
    if(match)matchLayer=layer;
   });
   if(zoom&&matchLayer){s.map.fitBounds(matchLayer.getBounds(),{padding:[24,24],maxZoom:10});matchLayer.openPopup();}
  });
  const district=(window.CWData?.districts||[]).find(d=>key(d.id)===key(id)||key(d.name)===key(id));
  document.dispatchEvent(new CustomEvent("cw:district",{detail:{id,district}}));
 }
 function focusLocation(id){
  const loc=(window.CWData?.locations||[]).find(x=>x.id===id);
  if(!loc)return false;
  instances.forEach(s=>{
   if(s.focusMarker)s.map.removeLayer(s.focusMarker);
   s.focusMarker=L.circleMarker([Number(loc.lat),Number(loc.lon)],{radius:9,color:"#fff",weight:2,fillColor:"#075985",fillOpacity:1}).addTo(s.map);
   s.focusMarker.bindPopup("<strong>"+escapeHtml(loc.name)+"</strong><br>"+escapeHtml(loc.district||"Coastal reference location"));
   s.map.setView([Number(loc.lat),Number(loc.lon)],9);
  });
  return true;
 }
 async function setMapScenario(id,value){
  const s=instances.get(id);if(!s)return null;
  const n=Number(value),level=Math.max(.5,Math.min(10,Number.isFinite(n)?n:1));
  const result=window.CWData?.loadScenario?await window.CWData.loadScenario(level):{data:window.CWData.rows(level)};
  renderImpacts(s,{...result,data:result?.data||result?.rows||window.CWData.rows(level)});
  s.scenarioLevel=level;return result;
 }
 function zoomBy(direction){instances.forEach(s=>s.map.setZoom(s.map.getZoom()+(direction>0?1:-1)));}
 function resetZoom(){instances.forEach(s=>{const b=s.districts.getBounds();if(b.isValid())s.map.fitBounds(b,{padding:[18,18],maxZoom:7});else s.map.fitBounds(DEFAULT_BOUNDS);});}
 function getMap(id){return instances.get(id)?.map||instances.values().next().value?.map||null;}
 function getRows(){return lastRows.length?lastRows:(window.CWData?.rows?.(activeLevel)||[]);}
 return{init,showScenario,toggleLayer,selectDistrict,focusLocation,setMapScenario,zoomBy,resetZoom,getMap,getRows,get level(){return activeLevel;},districtCount:()=>geojson?.features?.length||0};
})();
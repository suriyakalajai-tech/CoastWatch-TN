/* CoastWatch TN — connected-cell coastal inundation map. */
const CWMap=(()=>{
 const states=new Map(),DEFAULT_BOUNDS=[[7.85,76.15],[13.65,80.55]];
 let activeLevel=1,lastScenario=null,lastRows=[],geoPromise=null,geojson=null,scenarioPromise=null,scenarioSeq=0;
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function loadGeo(){if(!geoPromise)geoPromise=fetch("/api/geospatial/boundaries").then(r=>{if(!r.ok)throw Error("District boundaries unavailable");return r.json();}).then(g=>(geojson=g,g));return geoPromise;}
 function makeCanvas(w,h,draw){const c=document.createElement("canvas");c.width=w*2;c.height=h*2;const ctx=c.getContext("2d");ctx.scale(2,2);ctx.imageSmoothingEnabled=false;draw(ctx);return c.toDataURL("image/png");}
 function colorElevation(v){if(v<.75)return"#e6dca9";if(v<1.5)return"#c9d49b";if(v<3)return"#a5c48d";if(v<5)return"#7eaa7b";if(v<8)return"#668f72";return"#657d70";}
 function depthColor(d){if(d<.25)return"#9be7f5";if(d<.6)return"#55c6e8";if(d<1.2)return"#168ed0";return"#07549e";}
 function gridBounds(g){const b=g.bounds;return L.latLngBounds([[b.min_lat,b.min_lon],[b.max_lat,b.max_lon]]);}
 function buildRaster(result){
  const g=result.grid,w=g.width,h=g.height,land=result.land_mask||[],coastal=result.coastal_mask||land,sea=result.sea_mask||[],elev=result.terrain_grid||[],wetCells=result.wet_cells||[],wet=new Set(wetCells.map(p=>p[0]+","+p[1]));
  const elevation=makeCanvas(w,h,ctx=>{for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(land[y]?.[x]==="1"){ctx.fillStyle=colorElevation(Number(elev[y]?.[x]||0));ctx.fillRect(x,y,1.03,1.03);}});
  const inundation=makeCanvas(w,h,ctx=>{ctx.fillStyle="#168ed0";for(const [x,y] of wetCells){if(land[y]?.[x]==="1")ctx.fillRect(x,y,1.03,1.03);}});
  const depth=makeCanvas(w,h,ctx=>{for(const [x,y] of wetCells){if(land[y]?.[x]!=="1")continue;const d=Math.max(0,Number(result.scenario_level_m)-Number(elev[y]?.[x]||0));ctx.fillStyle=depthColor(d);ctx.fillRect(x,y,1.03,1.03);}});
  const coast=makeCanvas(w,h,ctx=>{ctx.strokeStyle="#f6e7bf";ctx.lineWidth=.8;ctx.beginPath();for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(coastal[y]?.[x]==="1"){if(sea[y]?.[x-1]==="1"){ctx.moveTo(x,y);ctx.lineTo(x,y+1);}if(sea[y]?.[x+1]==="1"){ctx.moveTo(x+1,y);ctx.lineTo(x+1,y+1);}if(sea[y-1]?.[x]==="1"){ctx.moveTo(x,y);ctx.lineTo(x+1,y);}if(sea[y+1]?.[x]==="1"){ctx.moveTo(x,y+1);ctx.lineTo(x+1,y+1);}}ctx.stroke();});
  return{elevation,inundation,depth,coast,wet,land,elev,g,bounds:gridBounds(g)};
 }
 function removeOverlays(s){Object.values(s.rasters).forEach(x=>{if(x&&s.map.hasLayer(x))s.map.removeLayer(x);});s.rasters={};}
 function addRaster(s,key,url,opacity){if(!url)return;const layer=L.imageOverlay(url,s.grid.bounds,{opacity,interactive:false, className:"cw-raster-layer"});layer.addTo(s.map);s.rasters[key]=layer;}
 function renderFacilities(s,result){
  s.facilities.clearLayers();const g=result.grid,wet=s.grid.wet,assets=window.CWData?.facilities||[];
  assets.forEach(a=>{const x=Math.floor((a.lon-g.bounds.min_lon)/(g.bounds.max_lon-g.bounds.min_lon)*g.width),y=Math.floor((g.bounds.max_lat-a.lat)/(g.bounds.max_lat-g.bounds.min_lat)*g.height),atRisk=wet.has(x+","+y);
   const marker=L.circleMarker([a.lat,a.lon],{radius:4.5,color:"#fff",weight:1,fillColor:atRisk?"#d43d3d":"#a18b62",fillOpacity:.95});
   marker.bindPopup("<b>"+esc(a.name)+"</b><br>"+esc(String(a.type).replaceAll("_"," "))+"<br><b>"+(atRisk?"Inside modelled inundation":"Outside modelled inundation")+"</b><br><small>Illustrative asset location; not a verified facility inventory.</small>");
   marker.bindTooltip(esc(a.name),{direction:"top"});marker.addTo(s.facilities);
  });
  s.facilitiesForResult=result;
 }
 function syncLayers(s){
  for(const key of ["elevation","inundation","depth","coast"]){
   const layer=s.rasters[key],visible=!!s.visibility[key];
   if(!layer)continue;
   if(visible&&!s.map.hasLayer(layer))layer.addTo(s.map);
   else if(!visible&&s.map.hasLayer(layer))s.map.removeLayer(layer);
  }
  if(s.visibility.facilities){
   if(s.result&&s.facilitiesForResult!==s.result)renderFacilities(s,s.result);
   if(!s.map.hasLayer(s.facilities))s.facilities.addTo(s.map);
  }else if(s.map.hasLayer(s.facilities))s.map.removeLayer(s.facilities);
  s.boundaries.eachLayer(layer=>layer.bringToFront?.());
  if(s.visibility.coast)s.rasters.coast?.bringToFront?.();
  if(s.visibility.facilities)s.facilities.eachLayer(layer=>layer.bringToFront?.());
  s.selection.eachLayer(layer=>layer.bringToFront?.());
 }
 function render(s,result){
  const changed=s.renderedResult!==result;
  if(changed){
   s.result=result;s.renderedResult=result;s.grid=buildRaster(result);removeOverlays(s);
   s.rasters={
    elevation:L.imageOverlay(s.grid.elevation,s.grid.bounds,{opacity:.55,interactive:false,className:"cw-raster-layer"}),
    inundation:L.imageOverlay(s.grid.inundation,s.grid.bounds,{opacity:.48,interactive:false,className:"cw-raster-layer"}),
    depth:L.imageOverlay(s.grid.depth,s.grid.bounds,{opacity:.86,interactive:false,className:"cw-raster-layer"}),
    coast:L.imageOverlay(s.grid.coast,s.grid.bounds,{opacity:1,interactive:false,className:"cw-raster-layer"})
   };
   if(!s.visibility.facilities){s.facilities.clearLayers();s.facilitiesForResult=null;}
  }
  syncLayers(s);
  const n=result.connected_land_cells||0;
  s.status?.(n+" connected flooded land cells · "+Number(result.scenario_level_m).toFixed(1)+" m scenario");
 }
 function init(id,options={}){
  if(!window.L)throw Error("Leaflet failed to load.");
  if(states.has(id)){states.get(id).map.remove();states.delete(id);}
  const map=L.map(id,{preferCanvas:true,zoomControl:true,minZoom:5,maxZoom:17,scrollWheelZoom:true});
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  const boundaries=L.geoJSON(null,{style:()=>({color:"#5f7784",weight:1,opacity:.85,fillOpacity:0})}).addTo(map);
  const facilities=L.layerGroup().addTo(map),selection=L.layerGroup().addTo(map),s={id,map,boundaries,facilities,selection,rasters:{},visibility:{inundation:true,depth:true,elevation:false,facilities:true,coast:true,...(options.visibility||{})},ready:false,status:null};
  states.set(id,s);
  return Promise.all([loadGeo(),window.CWData?.ready||Promise.resolve()]).then(([geo])=>{
   boundaries.addData(geo);const b=boundaries.getBounds();if(b.isValid())map.fitBounds(b,{padding:[12,12],maxZoom:7});else map.fitBounds(DEFAULT_BOUNDS);
   s.ready=true;map.whenReady(()=>setTimeout(()=>map.invalidateSize(),100));
   if(lastScenario)render(s,lastScenario);
   return map;
  });
 }
 function showScenario(value,targetId){
  const next=Math.max(.1,Math.min(10,Number(value)||1));activeLevel=next;
  if(scenarioPromise&&scenarioPromise.level===next&&!targetId)return scenarioPromise;
  const requestId=++scenarioSeq;
  const p=(window.CWData?.loadScenario?window.CWData.loadScenario(next):Promise.reject(Error("Scenario API unavailable"))).then(result=>{
   if(!result?.grid||!result?.terrain_grid||!result?.land_mask)throw Error("Scenario response is missing raster terrain layers");
   if(requestId===scenarioSeq){
    lastScenario=result;lastRows=Array.isArray(result.data)?result.data:[];
    states.forEach((s,id)=>{if(s.ready&&(!targetId||id===targetId))render(s,result);});
   }
   return result;
  }).finally(()=>{if(scenarioPromise===p)scenarioPromise=null;});
  p.level=next;scenarioPromise=p;return p;
 }
 function toggleLayer(name,enabled){states.forEach(s=>{if(!(name in s.visibility))return;s.visibility[name]=!!enabled;if(s.result)syncLayers(s);});}
 function zoomBy(direction){states.forEach(s=>s.map.setZoom(s.map.getZoom()+(direction>0?1:-1)));}
 function resetZoom(){states.forEach(s=>{const b=s.boundaries.getBounds();if(b.isValid())s.map.fitBounds(b,{padding:[12,12],maxZoom:7});else s.map.fitBounds(DEFAULT_BOUNDS);});}
 function selectDistrict(id){states.forEach(s=>{const loc=(window.CWData?.locations||[]).find(x=>x.id===id||x.district===id||String(x.district||"").toLowerCase()===String(id).toLowerCase());if(loc){s.map.setView([loc.lat,loc.lon],10);s.selection.clearLayers();const marker=L.circleMarker([loc.lat,loc.lon],{radius:7,color:"#fff",weight:2,fillColor:"#0b7898",fillOpacity:1});marker.bindPopup("<b>"+esc(loc.name)+"</b><br>"+esc(loc.district)+"<br><small>Representative coastal reference point</small>");marker.addTo(s.selection).openPopup();}});}
 function getMap(id){return states.get(id)?.map||states.values().next().value?.map||null;}
 function getRows(){return lastRows;}
 return{init,showScenario,toggleLayer,zoomBy,resetZoom,selectDistrict,getMap,getRows,get level(){return activeLevel;},get layers(){return["inundation","depth","elevation","facilities","coast"];}};
})();
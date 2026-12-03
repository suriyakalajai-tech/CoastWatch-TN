/* CoastWatch TN — Leaflet GIS map with fast canvas-based scenario overlays */
const CWMap = (() => {
  const instances = new Map();
  const COLORS = { "0.5m":"#3b82f6", "1.0m":"#f59e0b", "1.5m":"#ef4444", "2.0m":"#7c3aed" };
  const DEFAULT_BOUNDS = [[7.9,76.2],[13.6,80.5]];
  const layerState = { inundation:true, depth:true, elevation:false, infrastructure:true, coastline:true };
  let activeLevel = 1, scenarioPromise = null, lastScenario = null, geoPromise = null, geojson = null;
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z]/g,"").replace(/^the/,"");
  const aliases = { kanchipuram:"kancheepuram", tirupattur:"tirupathur", villupuram:"viluppuram", thiruvallur:"tiruvallur", tuticorin:"thoothukudi", nilgiris:"thenilgiris" };
  const districtId = name => { let n=norm(name); n=aliases[n]||n; const d=(window.CWData?.districts||[]).find(x=>norm(x.name)===n||x.id===n); return d?.id||n; };
  const boundsFromGeo = data => {
    const pts=[];
    (data.features||[]).forEach(f=>{
      const walk=c=>{ if(typeof c?.[0]==="number") pts.push(c); else if(Array.isArray(c)) c.forEach(walk); };
      walk(f.geometry?.coordinates);
    });
    if(!pts.length) return DEFAULT_BOUNDS;
    return [[Math.min(...pts.map(p=>p[1])),Math.min(...pts.map(p=>p[0]))],[Math.max(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[0]))]];
  };
  function loadGeoJSON(){
    if(!geoPromise) geoPromise=fetch("/api/geospatial/boundaries",{headers:{Accept:"application/geo+json"}})
      .then(r=>{if(!r.ok)throw Error("District boundary service unavailable");return r.json();})
      .then(data=>{if(!data.features?.length)throw Error("No district boundaries returned");geojson=data;return data;});
    return geoPromise;
  }
  function makeMap(id){
    if(!window.L) throw Error("Leaflet did not load. Check the map library connection and refresh.");
    const old=instances.get(id); if(old){old.map.remove();instances.delete(id);}
    const map=L.map(id,{preferCanvas:true,zoomControl:true,scrollWheelZoom:true,worldCopyJump:false,minZoom:5,maxZoom:17});
    map.setView([10.65,78.65],6.5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom:19, crossOrigin:true
    }).addTo(map);
    const layers={districts:L.geoJSON(null,{style:()=>({color:"#536b78",weight:1.15,opacity:.9,fillColor:"#d9e3d7",fillOpacity:.12})}),
      inundation:L.layerGroup(),depth:L.layerGroup(),elevation:L.layerGroup(),infrastructure:L.layerGroup(),coastline:L.layerGroup()};
    const state={id,map,layers,geoLayer:null,selected:null,overlayBounds:DEFAULT_BOUNDS,facilityLayer:null,ready:false};
    instances.set(id,state);
    return state;
  }
  const rasterCache=new Map();
  function coastalFeature(feature){
    const p=feature?.properties||{},name=p.dname||p.name||p.dtname||p.district||p.dist||"";
    const id=districtId(name);
    return (window.CWData?.districts||[]).some(d=>d.id===id&&d.coastal);
  }
  function canvasFor(state,kind,scenario){
    const W=window.CWData?.W||180,H=window.CWData?.H||108,scale=2,canvas=document.createElement("canvas");
    canvas.width=W*scale;canvas.height=H*scale;
    const ctx=canvas.getContext("2d",{alpha:true});
    const terrain=window.CWData?.terrain||[];
    const wetSet=new Set((scenario?.wet_cells||[]).map(c=>Array.isArray(c)?c[1]*W+c[0]:c.cell_y*W+c.cell_x));
    const simulated=wetSet.size?null:window.CWData?.simulate?.(activeLevel)?.wet;
    const wetAt=(x,y)=>wetSet.size?wetSet.has(y*W+x):!!simulated?.[y]?.[x];
    // Inundation/depth are coastal-study layers only. Elevation remains statewide.
    if(geojson){
      const b=boundsFromGeo(geojson),west=b[0][1],south=b[0][0],east=b[1][1],north=b[1][0];
      const px=lon=>(lon-west)/(east-west)*canvas.width, py=lat=>(north-lat)/(north-south)*canvas.height;
      ctx.beginPath();
      const traceRing=ring=>{ring.forEach((p,i)=>{const x=px(p[0]),y=py(p[1]);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);});ctx.closePath();};
      geojson.features.forEach(f=>{
        if((kind==="inundation"||kind==="depth")&&!coastalFeature(f))return;
        const g=f.geometry;if(g.type==="Polygon")g.coordinates.forEach(traceRing);else if(g.type==="MultiPolygon")g.coordinates.forEach(poly=>poly.forEach(traceRing));
      });
      ctx.clip("evenodd");
    }
    for(let y=0;y<H;y++) for(let x=0;x<W;x++){
      const value=Number(terrain[y]?.[x]??0),isWet=wetAt(x,y);
      if(kind==="elevation"){
        const t=Math.max(0,Math.min(1,(value+.5)/19));
        const hue=112-72*t,light=83-28*t;
        const shade=Math.max(-8,Math.min(8,(Number(terrain[y]?.[x-1]??value)-Number(terrain[y]?.[x+1]??value))*5));
        ctx.fillStyle='hsla('+hue+',34%,'+Math.max(25,Math.min(92,light+shade))+'%,.76)';
      } else if(isWet && kind==="inundation") ctx.fillStyle="rgba(20,151,204,.38)";
      else if(isWet && kind==="depth"){
        const depth=Math.max(0,activeLevel-value);
        ctx.fillStyle=depth>.9?"rgba(18,63,155,.88)":depth>.55?"rgba(23,105,207,.82)":depth>.25?"rgba(24,168,207,.78)":"rgba(85,214,212,.76)";
      } else continue;
      ctx.fillRect(x*scale,y*scale,scale+.25,scale+.25);
    }
    return canvas;
  }
  function refreshRaster(state,kind,scenario){
    const group=state.layers[kind];group.clearLayers();
    if(!layerState[kind])return;
    const level=Number(scenario?.scenario_level_m??scenario?.level??activeLevel).toFixed(2);
    const cacheKey=kind+":"+level+":"+(window.CWData?.districts?.length||0);
    let url=rasterCache.get(cacheKey);
    if(!url){
      const canvas=canvasFor(state,kind,scenario);url=canvas.toDataURL("image/png");rasterCache.set(cacheKey,url);
      if(rasterCache.size>12)rasterCache.delete(rasterCache.keys().next().value);
    }
    const image=L.imageOverlay(url,state.overlayBounds,{opacity:1,interactive:false,alt:kind+" simulation layer"});
    group.addLayer(image);
    if(!state.map.hasLayer(group))group.addTo(state.map);
  }
  function drawCoastline(state){
    const group=state.layers.coastline;group.clearLayers();
    if(!layerState.coastline)return;
    const terrain=window.CWData?.terrain||[],W=window.CWData?.W||180,H=window.CWData?.H||108;
    const b=boundsFromGeo(geojson||{features:[]}),west=b[0][1],south=b[0][0],east=b[1][1],north=b[1][0];
    const line=[];
    for(let y=0;y<H;y++){
      let x=0;while(x<W && Number(terrain[y]?.[x]??0)>=0)x++;
      const lon=west+(x/W)*(east-west),lat=north-(y+.5)/H*(north-south);
      line.push([lat,lon]);
    }
    if(line.length)L.polyline(line,{color:"#087e9b",weight:2.5,opacity:.95,dashArray:"5 3",lineCap:"round"}).bindTooltip("Illustrative model shoreline reference").addTo(group);
    if(!state.map.hasLayer(group))group.addTo(state.map);
  }
  function addFacilities(state){
    const group=state.layers.infrastructure;group.clearLayers();
    if(!layerState.infrastructure)return;
    (window.CWData?.facilities||[]).forEach(f=>{
      if(!Number.isFinite(Number(f.lat))||!Number.isFinite(Number(f.lon)))return;
      const marker=L.circleMarker([Number(f.lat),Number(f.lon)],{radius:4.5,color:"#fff",weight:1.2,fillColor:"#a65e3d",fillOpacity:.98});
      marker.bindPopup('<strong>'+escapeHtml(f.name)+'</strong><br><span>'+escapeHtml(String(f.type||"Representative facility").replaceAll("_"," "))+'</span><br><small>Illustrative local asset marker — not a verified live facility location.</small>');
      marker.addTo(group);
    });
    if(!state.map.hasLayer(group))group.addTo(state.map);
  }
  function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
  function attachDistrictEvents(state){
    state.layers.districts.eachLayer(layer=>{
      const p=layer.feature?.properties||{},name=p.dname||p.name||p.dtname||p.district||p.dist||"District";
      const id=districtId(name),d=(window.CWData?.districts||[]).find(x=>x.id===id);
      layer.bindTooltip(name,{sticky:true});
      layer.bindPopup('<strong>'+escapeHtml(name)+'</strong><br>'+((d?.coastal)?"Coastal district":"District")+(d?'<br>Vulnerability: '+d.vulnerability+'/100<br>Reference elevation: '+d.elevation+' m':''));
      layer.on("click",()=>selectDistrict(id,true));
    });
  }
  async function setup(state){
    const [geoResult]=await Promise.allSettled([loadGeoJSON(),window.CWData?.ready||Promise.resolve()]);
    if(geoResult.status==="fulfilled"){
      const data=geoResult.value;state.overlayBounds=boundsFromGeo(data);
      state.layers.districts.addData(data);
      attachDistrictEvents(state);
      const bounds=state.layers.districts.getBounds();
      if(bounds.isValid())state.map.fitBounds(bounds,{padding:[18,18],maxZoom:7});
    } else console.warn("CoastWatch boundaries unavailable:",geoResult.reason);
    state.ready=true;
    if(lastScenario)renderScenario(state,lastScenario);
    else if(window.CWData?.simulate)renderScenario(state,window.CWData.simulate(activeLevel));
    addFacilities(state);drawCoastline(state);
    setTimeout(()=>state.map.invalidateSize(),80);
    return state.map;
  }
  function renderScenario(state,result){
    refreshRaster(state,"elevation",result);
    refreshRaster(state,"inundation",result);
    refreshRaster(state,"depth",result);
    state.layers.districts.bringToFront();
    state.layers.infrastructure.eachLayer(layer=>layer.bringToFront?.());
    state.layers.coastline.eachLayer(layer=>layer.bringToFront?.());
  }
  function init(id,options={}){
    const state=makeMap(id);
    if(options.center)state.map.setView(options.center,options.zoom||7);
    return setup(state);
  }
  function showScenario(value){
    const n=typeof value==="string"?parseFloat(value):Number(value);
    const next=Math.max(.5,Math.min(2,Number.isFinite(n)?n:1));
    if(next===activeLevel&&lastScenario)return Promise.resolve(lastScenario);
    activeLevel=next;
    if(scenarioPromise&&scenarioPromise.level===next)return scenarioPromise;
    const promise=(window.CWData?.loadScenario?window.CWData.loadScenario(next):Promise.resolve(window.CWData.simulate(next)))
      .then(result=>{lastScenario=result;instances.forEach(s=>{if(s.ready)renderScenario(s,result);});return result;})
      .finally(()=>{if(scenarioPromise===promise)scenarioPromise=null;});
    promise.level=next;scenarioPromise=promise;return promise;
  }
  function toggleLayer(key,on){
    if(!(key in layerState))return;
    layerState[key]=!!on;
    instances.forEach(s=>{
      if(!s.ready)return;
      if(key==="infrastructure"){if(on)addFacilities(s);else s.layers.infrastructure.clearLayers();}
      else if(key==="coastline"){if(on)drawCoastline(s);else s.layers.coastline.clearLayers();}
      else if(on)refreshRaster(s,key,lastScenario||window.CWData.simulate(activeLevel));
      else s.layers[key].clearLayers();
    });
  }
  function selectDistrict(id,zoom=true){
    let selectedLayer=null;
    instances.forEach(s=>{
      s.layers.districts.eachLayer(layer=>{
        const p=layer.feature?.properties||{},name=p.dname||p.name||p.dtname||p.district||p.dist||"";
        const match=districtId(name)===id;
        layer.setStyle({color:match?"#e58a35":"#536b78",weight:match?3:1.15,fillColor:match?"#f6c98c":"#d9e3d7",fillOpacity:match?.3:.12});
        if(match)selectedLayer=layer;
      });
      if(zoom&&selectedLayer&&s.ready){s.map.fitBounds(selectedLayer.getBounds(),{padding:[35,35],maxZoom:10});selectedLayer.openPopup();}
    });
    const d=(window.CWData?.districts||[]).find(x=>x.id===id);
    document.dispatchEvent(new CustomEvent("cw:district",{detail:{id,district:d}}));
  }
  function zoomBy(direction){instances.forEach(s=>s.map.setZoom(s.map.getZoom()+(direction>0?1:-1)));}
  function resetZoom(){instances.forEach(s=>{const b=s.layers.districts.getBounds();if(b.isValid())s.map.fitBounds(b,{padding:[18,18],maxZoom:7});else s.map.fitBounds(DEFAULT_BOUNDS);});}
  function getMap(id){return instances.get(id)?.map||instances.values().next().value?.map||null;}
  function getRows(){return window.CWData?.lastDatabaseScenario?.data||window.CWData?.rows(activeLevel)||[];}
  return {init,showScenario,toggleLayer,selectDistrict,zoomBy,resetZoom,getMap,getRows,get layers(){return {...layerState};},get level(){return activeLevel;},districtCount:()=>geojson?.features?.length||0,DISTRICTS:[],COLORS};
})();
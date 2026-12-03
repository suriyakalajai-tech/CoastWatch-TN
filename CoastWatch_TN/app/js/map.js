/* CoastWatch TN — offline 38-district geographic map with interactive local overlays */
const CWMap=(()=>{
 let level=1,selected=null,features=[],view=null,svgEl=null,readyPromise=null,geoBounds=null,wetCellSet=new Set(),lastScenario=null,pendingScenario=null;
 const layers={inundation:true,depth:true,elevation:false,infrastructure:true,coastline:true};
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const norm=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"").replace(/^the/,"");
 const aliases={"nilgiris":"thenilgiris","kanchipuram":"kancheepuram","tirupattur":"tirupathur","villupuram":"viluppuram","thiruvallur":"tiruvallur","thiruvarur":"tiruvarur","tuticorin":"thoothukudi","tiruvallur":"tiruvallur","kanyakumari":"kanniyakumari"};
 const dataDistrict=name=>{let n=norm(name);n=aliases[n]||n;return CWData.districts.find(d=>norm(d.name)===n||d.id===n)||CWData.districts.find(d=>aliases[n]===d.id)||null;};
 const W=900,H=900,projection=([lon,lat])=>[120+(lon-76.05)*142,70+(13.65-lat)*142];
 const pointIn=(p,ring)=>{let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if(((a[1]>p[1])!==(b[1]>p[1]))&&(p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]))inside=!inside;}return inside;};
 const ringsOf=f=>f.geometry.type==="Polygon"?f.geometry.coordinates:f.geometry.coordinates.flat();
 const polysOf=f=>f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
 const pathsOf=f=>polysOf(f).map(poly=>poly.map(r=>r.map(projection)).map(r=>"M"+r.map(p=>p.map(v=>v.toFixed(1)).join(",")).join("L")+"Z").join("")).join("");
 function bounds(f){let xs=[],ys=[];for(const poly of polysOf(f))for(const ring of poly)for(const p of ring){xs.push(p[0]);ys.push(p[1]);}return{minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)};}
 function center(f){const b=bounds(f);return[(b.minX+b.maxX)/2,(b.minY+b.maxY)/2];}
 async function loadGeometry(){
  const r=await fetch("/api/geospatial/boundaries",{headers:{"Accept":"application/geo+json"}});
  if(!r.ok)throw Error("Local SQLite district boundaries unavailable");
  const geo=await r.json();
  features=geo.features.map(f=>{
   // The live TN GeoJSON uses "dname" for district names (not "name").
   // Read it first so labels and district IDs stay unique and match CWData.
   const name=f.properties?.dname||f.properties?.name||f.properties?.dtname||f.properties?.district||f.properties?.dist||("District "+(f.properties?.dtcode??features.length+1));
   const matched=dataDistrict(name);
   // Keep valid boundary polygons visible even when a district label has no exact
   // match in the local scenario table. A single name mismatch must not blank the map.
   const fallbackId=norm(name)||("district"+(features.length+1));
   const d=matched||{id:fallbackId,name,coastal:false,elevation:0,vulnerability:0};
   return{feature:f,name,d,id:d.id||fallbackId,bbox:bounds(f),center:center(f)};
  });
  if(!features.length)throw Error("No district polygons were returned by the boundaries API");
  const all=features.flatMap(f=>polysOf(f.feature).flatMap(poly=>poly[0]));
  geoBounds={minLon:Math.min(...all.map(p=>p[0])),maxLon:Math.max(...all.map(p=>p[0])),minLat:Math.min(...all.map(p=>p[1])),maxLat:Math.max(...all.map(p=>p[1]))};
  if(!(geoBounds.maxLon>geoBounds.minLon&&geoBounds.maxLat>geoBounds.minLat))throw Error("Invalid district boundary extent");
 }
 function geoPath(f){return pathsOf(f.feature);}
 function elevationColor(d){const v=Number(d?.elevation??5);const t=Math.max(0,Math.min(1,(v-1)/18));const hue=112-70*t,light=83-25*t;return "hsl("+hue+" 28% "+light+"%)";}
 function gridRange(f){
  const polys=polysOf(f.feature),pts=polys.flatMap(poly=>poly[0]);
  const minLon=Math.min(...pts.map(p=>p[0])),maxLon=Math.max(...pts.map(p=>p[0]));
  const minLat=Math.min(...pts.map(p=>p[1])),maxLat=Math.max(...pts.map(p=>p[1]));
  const dx=(geoBounds.maxLon-geoBounds.minLon)/CWData.W,dy=(geoBounds.maxLat-geoBounds.minLat)/CWData.H;
  return{dx,dy,x0:Math.max(0,Math.floor((minLon-geoBounds.minLon)/dx)),x1:Math.min(CWData.W-1,Math.ceil((maxLon-geoBounds.minLon)/dx)),y0:Math.max(0,Math.floor((geoBounds.maxLat-maxLat)/dy)),y1:Math.min(CWData.H-1,Math.ceil((geoBounds.maxLat-minLat)/dy))};
 }
 function cellInDistrict(f,lon,lat){
  return polysOf(f.feature).some(poly=>pointIn([lon,lat],poly[0])&&!poly.slice(1).some(h=>pointIn([lon,lat],h)));
 }
 function cellRect(gx,gy,range){
  const lon0=geoBounds.minLon+gx*range.dx,lon1=lon0+range.dx;
  const lat1=geoBounds.maxLat-gy*range.dy,lat0=lat1-range.dy;
  const a=projection([lon0,lat0]),b=projection([lon1,lat1]);
  return{x:a[0],y:b[1],w:Math.max(.35,b[0]-a[0]),h:Math.max(.35,a[1]-b[1])};
 }
 function globalGridRange(){
  const dx=(geoBounds.maxLon-geoBounds.minLon)/CWData.W,dy=(geoBounds.maxLat-geoBounds.minLat)/CWData.H;
  return{dx,dy,x0:0,x1:CWData.W-1,y0:0,y1:CWData.H-1};
 }
 function floodOverlay(){
  if(!layers.inundation&&!layers.depth)return"";
  const terrain=CWData.terrain,range=globalGridRange(),parts=[];
  for(let gy=0;gy<CWData.H;gy++)for(let gx=0;gx<CWData.W;gx++){
   if(!wetCellSet.has(gy*CWData.W+gx))continue;
   const rect=cellRect(gx,gy,range),dep=Math.max(0,level-Number(terrain[gy]?.[gx]||0));
   const col=layers.depth?(dep>.9?"#164b9b":dep>.55?"#1676c3":dep>.25?"#18a8cf":"#55d6d4"):"#269ac3";
   parts.push('<rect x="'+rect.x.toFixed(2)+'" y="'+rect.y.toFixed(2)+'" width="'+rect.w.toFixed(2)+'" height="'+rect.h.toFixed(2)+'" fill="'+col+'"/>');
  }
  return '<g class="cw-flood-cells" clip-path="url(#cw-state-clip)" opacity=".88">'+parts.join("")+'</g>';
 }
 function infraOverlay(f){
  if(!layers.infrastructure)return"";
  const markers=(CWData.facilities||[]).filter(a=>norm(a.district||"")===norm(f.name)||norm(a.district||"")===norm(f.d?.name)).map(a=>{const p=projection([a.lon,a.lat]);return'<rect x="'+(p[0]-2.3)+'" y="'+(p[1]-2.3)+'" width="4.6" height="4.6" rx=".7" fill="#a65e3d" stroke="#fff" stroke-width=".8"><title>'+esc(a.name)+' · illustrative local asset</title></rect>';}).join("");
  return '<g clip-path="url(#clip-'+f.id+')">'+markers+'</g>';
 }
 function terrainOverlay(){
  if(!layers.elevation)return"";
  const terrain=CWData.terrain,range=globalGridRange(),cells=[];
  for(let gy=0;gy<CWData.H;gy++)for(let gx=0;gx<CWData.W;gx++){
   const rect=cellRect(gx,gy,range),value=Number(terrain[gy]?.[gx]??0);
   cells.push('<rect x="'+rect.x.toFixed(2)+'" y="'+rect.y.toFixed(2)+'" width="'+rect.w.toFixed(2)+'" height="'+rect.h.toFixed(2)+'" fill="'+elevationColor({elevation:value})+'"/>');
  }
  return '<g class="cw-elevation-cells" clip-path="url(#cw-state-clip)" opacity=".72">'+cells.join("")+'</g>';
 }
 function coastlineOverlay(){
  if(!layers.coastline)return"";
  const terrain=CWData.terrain,range=globalGridRange(),segments=[];
  for(let gy=0;gy<CWData.H;gy++)for(let gx=0;gx<CWData.W;gx++){
   if(Number(terrain[gy]?.[gx]??50)<0)continue;
   const r=cellRect(gx,gy,range),x=r.x,y=r.y,w=r.w,h=r.h;
   if(Number(terrain[gy]?.[gx-1]??50)<0)segments.push("M"+x.toFixed(2)+" "+y.toFixed(2)+"V"+(y+h).toFixed(2));
   if(Number(terrain[gy]?.[gx+1]??50)<0)segments.push("M"+(x+w).toFixed(2)+" "+y.toFixed(2)+"V"+(y+h).toFixed(2));
   if(Number(terrain[gy-1]?.[gx]??50)<0)segments.push("M"+x.toFixed(2)+" "+y.toFixed(2)+"H"+(x+w).toFixed(2));
   if(Number(terrain[gy+1]?.[gx]??50)<0)segments.push("M"+x.toFixed(2)+" "+(y+h).toFixed(2)+"H"+(x+w).toFixed(2));
  }
  return '<g class="cw-coastline" clip-path="url(#cw-state-clip)"><path d="'+segments.join("")+'" fill="none" stroke="#087e9b" stroke-width="2.1" stroke-linecap="round"/></g>';
 }
 function infrastructureOverlay(){
  if(!layers.infrastructure)return"";
  const markers=(CWData.facilities||[]).map(a=>{const p=projection([a.lon,a.lat]);return'<circle cx="'+p[0].toFixed(2)+'" cy="'+p[1].toFixed(2)+'" r="2.8" fill="#a65e3d" stroke="#fff" stroke-width="1"><title>'+esc(a.name)+' · illustrative local asset</title></circle>';}).join("");
  return '<g clip-path="url(#cw-state-clip)">'+markers+'</g>';
 }
 function districtMarkup(f,path){
  const base=f.d.coastal?"#dce9e4":"#e8eee7",selected=f.id===selectedId();
  return '<path class="cw-district" data-district="'+esc(f.id)+'" d="'+path+'" fill="'+base+'" stroke="'+(selected?"#e58a35":"#fff")+'" stroke-width="'+(selected?3:1.15)+'" stroke-linejoin="round"><title>'+esc(f.name)+'</title></path>';
 }
 function labelsMarkup(f){
  const selected=f.id===selectedId();
  return '<text class="cw-map-label" x="'+f.center[0]+'" y="'+f.center[1]+'" text-anchor="middle" dominant-baseline="middle" font-size="'+(selected?10:8.4)+'" font-weight="'+(selected?850:650)+'" fill="#263a43" stroke="#fff" stroke-width="2.8" paint-order="stroke" pointer-events="none">'+esc(f.name)+'</text>';
 }
 function selectedId(){return selected;}
 function markup(){
  const paths=features.map(geoPath);
  const defs='<defs><clipPath id="cw-state-clip"><path d="'+paths.join("")+'" fill-rule="evenodd" clip-rule="evenodd"/></clipPath><filter id="cw-map-shadow"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#5a6b6c" flood-opacity=".14"/></filter></defs>';
  const state=features.map((f,i)=>districtMarkup(f,paths[i])).join("");
  const overlays=terrainOverlay()+floodOverlay()+coastlineOverlay()+infrastructureOverlay();
  const labels=features.map(labelsMarkup).join("");
  const sea='<rect width="900" height="900" fill="#eaf4f6"/><path d="M650 120 Q690 260 675 420 T700 760" fill="none" stroke="#c8e1e7" stroke-width="2"/><text x="700" y="430" fill="#78a7b4" font-size="16" letter-spacing="3" font-weight="700" transform="rotate(90 700 430)">BAY OF BENGAL</text><text x="85" y="835" fill="#78a7b4" font-size="13" letter-spacing="2">ARABIAN SEA</text>';
  const compass='<g transform="translate(820 105)"><circle r="24" fill="#fff" opacity=".86" stroke="#d3e0e2"/><path d="M0 -16L5 3L0 0L-5 3Z" fill="#1e5267"/><text y="36" text-anchor="middle" font-size="10" fill="#34566a" font-weight="800">N</text></g>';
  const scale='<g transform="translate(65 815)"><path d="M0 0H70M0 -4V4M70 -4V4" stroke="#385563" stroke-width="2"/><text x="35" y="17" text-anchor="middle" font-size="10" fill="#385563">~50 km</text></g>';
  return '<svg class="cw-map-svg cw-state-svg" viewBox="0 0 900 900" role="img" aria-label="Tamil Nadu geographic map showing all 38 districts and local simulation overlays">'+defs+sea+'<g filter="url(#cw-map-shadow)">'+state+'</g>'+overlays+labels+compass+scale+'</svg>';
 }
 function applyView(){if(svgEl&&view)svgEl.setAttribute("viewBox",view.join(" "));}
 function fitState(){view=[0,0,900,900];applyView();}
 function fitDistrict(id){const f=features.find(x=>x.id===id);if(!f)return;const b=f.bbox,pad=Math.max(b.maxX-b.minX,b.maxY-b.minY)*.28+14;let x=b.minX-pad,y=b.minY-pad,w=b.maxX-b.minX+pad*2,h=b.maxY-b.minY+pad*2;const ar=1; if(w>h) y-= (w-h)/2,h=w;else x-=(h-w)/2,w=h;view=[x,y,w,h];applyView();}
 function render(id){
  const el=document.getElementById(id);if(!el)return;
  el.innerHTML='<div class="cw-map-frame">'+markup()+'<div class="cw-map-attribution">District boundaries · bundled 38-district GeoJSON · local terrain simulation</div></div>';
  svgEl=el.querySelector("svg");applyView();
  svgEl.querySelectorAll(".cw-district").forEach(p=>p.addEventListener("click",()=>{if(!el._cwDragged)selectDistrict(p.dataset.district,true);}));
  let drag=null;
  svgEl.addEventListener("pointerdown",e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,view:view.slice()};el._cwDragged=false;svgEl.setPointerCapture(e.pointerId);});
  svgEl.addEventListener("pointermove",e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>4)el._cwDragged=true;if(el._cwDragged){const r=svgEl.getBoundingClientRect(),sx=drag.view[2]/r.width,sy=drag.view[3]/r.height;view=[drag.view[0]-dx*sx,drag.view[1]-dy*sy,drag.view[2],drag.view[3]];applyView();}});
  const endDrag=()=>{drag=null;setTimeout(()=>{el._cwDragged=false;},80);};
  svgEl.addEventListener("pointerup",endDrag);svgEl.addEventListener("pointercancel",endDrag);
  svgEl.addEventListener("wheel",e=>{e.preventDefault();const r=svgEl.getBoundingClientRect(),factor=e.deltaY<0?.86:1.16,px=(e.clientX-r.left)/r.width,py=(e.clientY-r.top)/r.height;const nx=view[0]+view[2]*px,ny=view[1]+view[3]*py;view=[nx-(nx-view[0])*factor,ny-(ny-view[1])*factor,view[2]*factor,view[3]*factor];applyView();},{passive:false});
  el.dataset.mapReady="true";
 }
 function init(id){
  if(!readyPromise)readyPromise=loadGeometry().then(()=>{
   // District boundaries are enough for the first paint; do not hold the map
   // behind the slower terrain/bootstrap and scenario requests.
   render(id);
   pendingScenario=CWData.ready.then(()=>CWData.loadScenario(level)).then(result=>{
    lastScenario=result;wetCellSet=new Set((result.wet_cells||[]).map(c=>c[1]*CWData.W+c[0]));refresh();return result;
   }).catch(err=>{console.error("CoastWatch scenario overlay unavailable:",err);return null;});
   return true;
  });
  return readyPromise.then(()=>{const el=document.getElementById(id);if(el&&el.dataset.mapReady!=="true")render(id);return true;});
 }
 function refresh(){document.querySelectorAll("#fullMap").forEach(el=>{if(el.dataset.mapReady==="true")render(el.id);});}
 function showScenario(v){
  const next=Math.max(.5,Math.min(2,Number(v)||1));
  if(lastScenario&&next===level)return Promise.resolve(lastScenario);
  if(pendingScenario&&next===level)return pendingScenario;
  level=next;
  pendingScenario=CWData.loadScenario(level).then(result=>{
   lastScenario=result;wetCellSet=new Set((result.wet_cells||[]).map(c=>c[1]*CWData.W+c[0]));refresh();return result;
  }).finally(()=>{pendingScenario=null;});
  return pendingScenario;
 }
 function toggleLayer(k,v){if(k in layers){layers[k]=!!v;refresh();}}
 function selectDistrict(id,zoom=true){if(!features.some(f=>f.id===id))return;selected=id;if(zoom)fitDistrict(id);refresh();const d=CWData.districts.find(x=>x.id===id);document.dispatchEvent(new CustomEvent("cw:district",{detail:{id,district:d}}));}
 function zoomBy(d){if(!view)return;const factor=d>0?.84:1.19,cx=view[0]+view[2]/2,cy=view[1]+view[3]/2;view=[cx-view[2]*factor/2,cy-view[3]*factor/2,view[2]*factor,view[3]*factor];applyView();}
 function resetZoom(){fitState();}
 return{init,showScenario,toggleLayer,selectDistrict,zoomBy,resetZoom,getRows:()=>CWData.lastDatabaseScenario?.data||CWData.rows(level),get layers(){return{...layers};},get level(){return level;},districtCount:()=>features.length};
})();
/* CoastWatch TN — offline 38-district geographic map with interactive local overlays */
const CWMap=(()=>{
 let level=1,selected=null,features=[],view=null,svgEl=null,readyPromise=null;
 const layers={inundation:true,depth:true,elevation:false,infrastructure:true,coastline:true};
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const norm=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"").replace(/^the/,"");
 const aliases={"nilgiris":"thenilgiris","kanchipuram":"kancheepuram","tirupattur":"tirupathur","villupuram":"viluppuram","thiruvallur":"tiruvallur","thiruvarur":"tiruvarur","tiruvallur":"tiruvallur","kanyakumari":"kanniyakumari"};
 const dataDistrict=name=>{let n=norm(name);n=aliases[n]||n;return CWData.districts.find(d=>norm(d.name)===n||d.id===n)||CWData.districts.find(d=>aliases[n]===d.id)||null;};
 const W=900,H=900,projection=([lon,lat])=>[120+(lon-76.05)*142,70+(13.65-lat)*142];
 const pointIn=(p,ring)=>{let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if(((a[1]>p[1])!==(b[1]>p[1]))&&(p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]))inside=!inside;}return inside;};
 const ringsOf=f=>f.geometry.type==="Polygon"?f.geometry.coordinates:f.geometry.coordinates.flat();
 const polysOf=f=>f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
 const pathsOf=f=>polysOf(f).map(poly=>poly.map(r=>r.map(projection)).map(r=>"M"+r.map(p=>p.map(v=>v.toFixed(1)).join(",")).join("L")+"Z").join("")).join("");
 function bounds(f){let xs=[],ys=[];for(const poly of polysOf(f))for(const ring of poly)for(const p of ring){xs.push(p[0]);ys.push(p[1]);}return{minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)};}
 function center(f){const b=bounds(f);return[(b.minX+b.maxX)/2,(b.minY+b.maxY)/2];}
 async function loadGeometry(){
  const r=await fetch("/data/tamil-nadu-districts.geojson.gz.b64",{cache:"force-cache"});if(!r.ok)throw Error("Bundled district geometry unavailable");
  const b64=(await r.text()).trim(),bin=atob(b64),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  if(!("DecompressionStream" in window))throw Error("This browser does not support local map compression");
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const geo=JSON.parse(await new Response(stream).text());
  features=geo.features.map(f=>{const name=f.properties?.name||f.properties?.dtname||f.properties?.district;const d=dataDistrict(name);return{feature:f,name,d,id:d?.id||norm(name),bbox:bounds(f),center:center(f)};}).filter(f=>f.d);
  if(features.length!==38)throw Error("Expected 38 district boundaries; loaded "+features.length);
  features.sort((a,b)=>a.name.localeCompare(b.name));
 }
 function geoPath(f){return pathsOf(f.feature);}
 function elevationColor(d){const v=Number(d?.elevation??5);const t=Math.max(0,Math.min(1,(v-1)/18));const hue=112-70*t,light=83-25*t;return "hsl("+hue+" 28% "+light+"%)";}
 function floodOverlay(f){
  if(!f.d.coastal||!layers.inundation)return"";
  const sim=CWData.simulate(level),wet=sim.wet,terrain=CWData.terrain,W=CWData.W,H=CWData.H;
  const rings=polysOf(f.feature),outer=rings[0][0],lons=outer.map(p=>p[0]),lats=outer.map(p=>p[1]);
  const minLon=Math.min(...lons),maxLon=Math.max(...lons),minLat=Math.min(...lats),maxLat=Math.max(...lats);
  const stepX=(maxLon-minLon)/W,stepY=(maxLat-minLat)/H,parts=[];
  for(let gy=0;gy<H;gy++){
   let run=null;
   for(let gx=0;gx<=W;gx++){
    const lon=minLon+(gx+.5)*stepX,lat=minLat+(gy+.5)*stepY;
    const inside=gx<W&&rings.some(poly=>pointIn([lon,lat],poly[0])&&!poly.slice(1).some(h=>pointIn([lon,lat],h)));
    const coastX=132+Math.round(3*Math.sin(gy/12)+2*Math.sin(gy/5));
    const isWet=inside&&gx<coastX&&wet[gy][gx];
    if(isWet&&!run)run={x:gx,depth:Math.max(0,level-terrain[gy][gx])};
    if((!isWet||gx===W)&&run){
     const x0=minLon+run.x*stepX,y0=minLat+gy*stepY,x1=minLon+gx*stepX,y1=y0+stepY;
     const a=projection([x0,y1]),b=projection([x1,y0]),dep=run.depth;
     const col=dep>.9?"#164b9b":dep>.55?"#1676c3":dep>.25?"#18a8cf":"#55d6d4";
     parts.push('<rect x="'+a[0].toFixed(2)+'" y="'+a[1].toFixed(2)+'" width="'+Math.max(.5,b[0]-a[0]).toFixed(2)+'" height="'+Math.max(.5,b[1]-a[1]).toFixed(2)+'" fill="'+(layers.depth?col:"#269ac3")+'" opacity=".88"/>');
     run=null;
    }
   }
  }
  return '<g class="cw-flood-cells" clip-path="url(#clip-'+f.id+')">'+parts.join("")+'</g>';
 }
 function infraOverlay(f){
  if(!layers.infrastructure)return"";
  const [cx,cy]=f.center,b=f.bbox,span=Math.min(b.maxX-b.minX,b.maxY-b.minY),roads=[];
  for(let k=0;k<2;k++){const y=cy+(k-.5)*span*.22;roads.push('<path d="M'+(b.minX+8)+' '+y+' Q'+cx+' '+(y-12)+' '+(b.maxX-8)+' '+(y+10)+'" fill="none" stroke="#f9f2df" stroke-width="2.2" opacity=".95"/><path d="M'+(b.minX+8)+' '+y+' Q'+cx+' '+(y-12)+' '+(b.maxX-8)+' '+(y+10)+'" fill="none" stroke="#9a8969" stroke-width=".65" opacity=".85"/>');}
  const markers=(CWData.facilities||[]).filter(a=>norm(a.district||"")===norm(f.name)||norm(a.district||"")===norm(f.d?.name)).map(a=>{const p=projection([a.lon,a.lat]);return'<rect x="'+(p[0]-2.3)+'" y="'+(p[1]-2.3)+'" width="4.6" height="4.6" rx=".7" fill="#a65e3d" stroke="#fff" stroke-width=".8"><title>'+esc(a.name)+'</title></rect>';}).join("");
  return '<g clip-path="url(#clip-'+f.id+')">'+roads.join("")+markers+'</g>';
 }
 function terrainOverlay(f){
  if(!layers.elevation)return"";
  const [cx,cy]=f.center,b=f.bbox,paths=[];
  for(let k=0;k<5;k++){const y=b.minY+(b.maxY-b.minY)*(k+1)/6;paths.push('<path d="M'+b.minX+' '+(y+Math.sin(k+1)*4)+' Q'+cx+' '+(y-8)+' '+b.maxX+' '+(y+Math.cos(k+2)*4)+'" fill="none" stroke="#697b55" stroke-width="1" opacity=".55"/>');}
  return '<g clip-path="url(#clip-'+f.id+')">'+paths.join("")+'</g>';
 }
 function districtMarkup(f){
  const selected=f.id===selectedId(),d=f.d,base=layers.elevation?elevationColor(d):(d.coastal?"#d5dfd0":"#dfe5d9");
  return '<g class="cw-district-group"><defs><clipPath id="clip-'+f.id+'"><path d="'+geoPath(f)+'"/></clipPath></defs><path class="cw-district" data-district="'+esc(f.id)+'" d="'+geoPath(f)+'" fill="'+base+'" stroke="'+(selected?"#ed8b35":"#ffffff")+'" stroke-width="'+(selected?3.1:1.35)+'" stroke-linejoin="round"><title>'+esc(f.name)+'</title></path>'+terrainOverlay(f)+floodOverlay(f)+infraOverlay(f)+(layers.coastline&&d.coastal?'<path d="'+geoPath(f)+'" fill="none" stroke="#42b9ce" stroke-width="2.1" stroke-dasharray="3 1.8" opacity=".95"/>':"")+'<text class="cw-map-label" x="'+f.center[0]+'" y="'+f.center[1]+'" text-anchor="middle" dominant-baseline="middle" font-size="'+(selected?10:8.4)+'" font-weight="'+(selected?850:650)+'" fill="#263a43" stroke="#f8faf6" stroke-width="2.8" paint-order="stroke" pointer-events="none">'+esc(f.name)+'</text></g>';
 }
 function selectedId(){return selected;}
 function markup(){
  const defs='<defs><linearGradient id="cw-terrain-gradient" x1="100%" y1="0" x2="0%" y2="0%"><stop offset="0%" stop-color="#c6d5a4"/><stop offset="48%" stop-color="#b8b68b"/><stop offset="100%" stop-color="#8f9b78"/></linearGradient><filter id="cw-map-shadow"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#5a6b6c" flood-opacity=".18"/></filter></defs>';
  const state=features.map(districtMarkup).join("");
  const sea='<rect width="900" height="900" fill="#e6f1f3"/><text x="700" y="430" fill="#8aaeb9" font-size="16" letter-spacing="3" font-weight="700" transform="rotate(90 700 430)">BAY OF BENGAL</text><text x="85" y="835" fill="#8aaeb9" font-size="13" letter-spacing="2">ARABIAN SEA</text>';
  const compass='<g transform="translate(820 105)"><circle r="24" fill="#fff" opacity=".86" stroke="#d3e0e2"/><path d="M0 -16L5 3L0 0L-5 3Z" fill="#1e5267"/><text y="36" text-anchor="middle" font-size="10" fill="#34566a" font-weight="800">N</text></g>';
  const scale='<g transform="translate(65 815)"><path d="M0 0H70M0 -4V4M70 -4V4" stroke="#385563" stroke-width="2"/><text x="35" y="17" text-anchor="middle" font-size="10" fill="#385563">~50 km</text></g>';
  return '<svg class="cw-map-svg cw-state-svg" viewBox="0 0 900 900" role="img" aria-label="Tamil Nadu geographic map showing all 38 districts and local simulation overlays">'+defs+sea+'<g filter="url(#cw-map-shadow)">'+state+'</g>'+compass+scale+'</svg>';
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
 function init(id){if(!readyPromise)readyPromise=Promise.all([CWData.ready,loadGeometry()]);return readyPromise.then(()=>{render(id);return true;});}
 function refresh(){document.querySelectorAll("#fullMap").forEach(el=>{if(el.dataset.mapReady==="true")render(el.id);});}
 function showScenario(v){level=Math.max(.5,Math.min(2,Number(v)||1));return Promise.resolve(CWData.simulate(level)).then(()=>{refresh();return CWData.loadScenario(level).catch(()=>null);});}
 function toggleLayer(k,v){if(k in layers){layers[k]=!!v;refresh();}}
 function selectDistrict(id,zoom=true){if(!features.some(f=>f.id===id))return;selected=id;if(zoom)fitDistrict(id);refresh();const d=CWData.districts.find(x=>x.id===id);document.dispatchEvent(new CustomEvent("cw:district",{detail:{id,district:d}}));}
 function zoomBy(d){if(!view)return;const factor=d>0?.84:1.19,cx=view[0]+view[2]/2,cy=view[1]+view[3]/2;view=[cx-view[2]*factor/2,cy-view[3]*factor/2,view[2]*factor,view[3]*factor];applyView();}
 function resetZoom(){fitState();}
 return{init,showScenario,toggleLayer,selectDistrict,zoomBy,resetZoom,getRows:()=>CWData.rows(level),get layers(){return{...layers};},get level(){return level;},get districtCount:()=>features.length};
})();
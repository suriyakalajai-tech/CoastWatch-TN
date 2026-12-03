const CWMap=(()=>{
 let level=1,selected=null,instances=new Map(),layers={inundation:true,depth:true,elevation:false,infrastructure:true,coastline:true},zoom=1,panX=0,panY=0;
 const applyTransform=svg=>{if(svg)svg.style.transform="translate("+panX+"px,"+panY+"px) scale("+zoom+")";};
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const px=(x,y)=>35+y*8.55,py=(x,y)=>24+x*3.25+y*.42;
 const palette=d=>d>.8?"#123f9b":d>.48?"#1769cf":d>.22?"#18a8cf":"#55d6d4";
 function svgMarkup(rows,opts={}) {
  const L=Number(opts.level||rows.level||level)||1,sim=CWData.simulate(L),wet=sim.wet,terrain=CWData.terrain,W=CWData.W,H=CWData.H;
  const max= Math.max(...rows.filter(r=>r.coastal).map(r=>r.affected_km2),1);
  let cells="";
  // Merge adjacent wet cells into continuous horizontal bands before smoothing.
  for(let y=0;y<H;y++){
   let start=-1,last=-1;
   for(let x=0;x<=W;x++){
    const coast=132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5));
    const wetCell=x<W&&x<coast&&wet[y][x];
    if(wetCell){if(start<0)start=x;last=x;}
    else if(start>=0){
     const x1=px(start,y)-.2,y1=py(start,y)-.15,y2=py(last+1,y)+.15,x2=x1+8.8;
     const depth=Math.max(.05,L-Math.min(...terrain[y].slice(start,last+1)));
     cells+='<path d="M'+x1+' '+y1+' L'+x1+' '+y2+' L'+x2+' '+(y2+3.7)+' L'+x2+' '+(y1+3.7)+' Z" fill="'+(layers.depth?palette(depth):"#22b8cf")+'" opacity="'+(layers.depth?.84:.68)+'"/>';
     start=-1;
    }
   }
  }
  let elevationContours="";
  if(layers.elevation){
   for(const threshold of [1,2,3,4,6]){
    const pts=[];
    for(let y=0;y<H;y++){
     let crossing=null;
     for(let x=1;x<W;x++){
      const a=terrain[y][x-1],b=terrain[y][x];
      if((a<=threshold&&b>=threshold)||(a>=threshold&&b<=threshold)){
       const t=(threshold-a)/(b-a||1),cx=x-1+t;
       crossing=[px(cx,y),py(cx,y)];break;
      }
     }
     if(crossing)pts.push(crossing[0]+","+crossing[1]);
    }
    if(pts.length>2)elevationContours+='<path d="M'+pts.join(" L")+'" fill="none" stroke="#6f785c" stroke-width="'+(threshold===1?2.1:1.15)+'" stroke-dasharray="'+(threshold===1?"none":"4 5")+'" opacity="'+(threshold===1?.65:.42)+'"/>';
   }
  }
  let roads="";
  for(let k=0;k<8;k++){const yy=75+k*53;roads+='<path d="M45 '+yy+' Q400 '+(yy-35)+' 960 '+(yy+22)+'" fill="none" stroke="#b5a98c" stroke-width="5" opacity=".7"/><path d="M45 '+yy+' Q400 '+(yy-35)+' 960 '+(yy+22)+'" fill="none" stroke="#f4e9ce" stroke-width="2" opacity=".95"/>';}
  for(let k=0;k<8;k++){const xx=100+k*112;roads+='<path d="M'+xx+' 35 Q'+(xx+35)+' 245 '+(xx+65)+' 445" fill="none" stroke="#c5b99d" stroke-width="3" opacity=".8"/>';}
  let blocks="";
  for(let y=0;y<15;y++)for(let x=0;x<25;x++){const xx=50+x*36+(y%2)*7,yy=50+y*25;if(yy>400)continue;const n=(x*31+y*17)%7;if(n<4)blocks+='<rect x="'+xx+'" y="'+yy+'" width="'+(9+n*2)+'" height="'+(6+n)+'" rx="1" fill="'+(n%2?"#9d9a83":"#b8b39b")+'" opacity=".62"/>';}
  const coastPts=[];for(let y=0;y<=H;y+=2){const x=132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5));coastPts.push(px(x,y)+","+py(x,y));}
  const coastPath="M"+coastPts.join(" L");
  const landPath="M0 0H1000V"+py(0,108)+" L"+coastPts.slice().reverse().join(" L")+" L"+px(0,0)+" "+py(0,0)+"Z";
  const wetOverlay=layers.inundation?'<g filter="url(#soft)">'+cells+'</g><g opacity=".52" filter="url(#edge-soft)">'+cells+'</g>':"";
  const selectedName=selected?((CWData.locations.find(l=>l.id===selected)||{}).district||"Selected coast"):"Select a coastal zone";const pinLoc=CWData.locations.find(l=>l.id===selected)||CWData.locations[1],pinIndex=Math.max(0,CWData.locations.indexOf(pinLoc)),pinY=Math.round((pinIndex+.5)/CWData.locations.length*H),pinX=132+Math.round(3*Math.sin(pinY/12)+2*Math.sin(pinY/5)),pinPx=px(pinX,pinY),pinPy=py(pinX,pinY)-18;
  return '<svg class="cw-map-svg" viewBox="0 0 1000 690" role="img" aria-label="Offline coastal inundation simulation map"><defs><linearGradient id="cw-water" x2="0" y2="1"><stop stop-color="#9ac9d2"/><stop offset="1" stop-color="#507f91"/></linearGradient><linearGradient id="cw-land" x2="0" y2="1"><stop stop-color="#9ca88c"/><stop offset=".7" stop-color="#c1b99b"/><stop offset="1" stop-color="#b7a98b"/></linearGradient><filter id="soft"><feGaussianBlur stdDeviation="3.8"/></filter><filter id="edge-soft"><feGaussianBlur stdDeviation="1.4"/></filter><filter id="terrain-noise"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="11"/><feColorMatrix type="saturate" values="0.25"/></filter><pattern id="terrain-lines" width="45" height="38" patternUnits="userSpaceOnUse"><path d="M0 12Q18 2 45 14M-5 32Q20 20 50 34" fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="1"/></pattern></defs><rect width="1000" height="690" fill="url(#cw-water)"/><path d="'+landPath+'" fill="url(#cw-land)"/><path d="'+landPath+'" fill="url(#terrain-lines)"/><path d="'+landPath+'" fill="#7f8f70" filter="url(#terrain-noise)" opacity=".24"/>'+(layers.elevation?'<g>'+elevationContours+'</g>':'')+(layers.infrastructure?'<g opacity=".35">'+blocks+'</g><g>'+roads+'</g>':'')+(layers.coastline?'<path d="'+coastPath+'" fill="none" stroke="#e8d5a6" stroke-width="15" opacity=".9"/><path d="'+coastPath+'" fill="none" stroke="#f8f0d9" stroke-width="5" opacity=".95"/>':'')+wetOverlay+(layers.coastline?'<path d="'+coastPath+'" fill="none" stroke="#fff" stroke-width="1.2" opacity=".9"/>':'')+'<text x="840" y="620" fill="#e9f5f6" font-size="18" font-weight="700" text-anchor="middle">BAY OF BENGAL</text><text x="48" y="34" fill="#334c3c" font-size="13" font-weight="700">COASTAL PLAIN · LOCAL TERRAIN GRID</text><g class="cw-map-pin" data-zone="'+pinLoc.id+'"><circle cx="'+pinPx+'" cy="'+pinPy+'" r="8" fill="#f9a23b" stroke="#fff" stroke-width="3"/><text x="'+(pinPx+15)+'" y="'+(pinPy-5)+'" fill="#173047" font-size="13" font-weight="700">'+esc(pinLoc.district)+'</text></g><text x="40" y="660" fill="#f2f8f9" font-size="12">SIMULATED INUNDATION · '+L.toFixed(1)+' m WATER LEVEL</text></svg>';
 }
 function render(id){const el=document.getElementById(id);if(!el)return;const sim=CWData.simulate(level),rows=sim.rows;el.innerHTML='<div class="cw-map-frame"><div class="cw-map-zoom" id="'+id+'-zoom"><button data-zoom="in" aria-label="Zoom in">+</button><button data-zoom="out" aria-label="Zoom out">−</button><button data-zoom="reset" aria-label="Reset zoom">⌂</button></div>'+svgMarkup(rows)+'<div class="cw-map-tooltip"><b>'+esc(selected?((CWData.locations.find(l=>l.id===selected)||{}).district||"Selected coast"):"Tamil Nadu coastal plain")+'</b><br>'+level.toFixed(1)+' m scenario · '+sim.totalArea.toFixed(1)+' km² modelled area</div></div>';
  const svg=el.querySelector("svg");applyTransform(svg);
  let drag=null,dragged=false;
  svg.style.touchAction="pan-y";
  svg.addEventListener("pointerdown",e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,px:panX,py:panY};dragged=false;svg.setPointerCapture(e.pointerId);});
  svg.addEventListener("pointermove",e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>4)dragged=true;if(dragged){panX=drag.px+dx;panY=drag.py+dy;applyTransform(svg);}});
  svg.addEventListener("pointerup",()=>{drag=null;});
  svg.addEventListener("pointercancel",()=>{drag=null;});
  svg.addEventListener("wheel",e=>{e.preventDefault();zoom=Math.max(1,Math.min(2.4,zoom+(e.deltaY<0?.12:-.12)));applyTransform(svg);},{passive:false});
  svg.addEventListener("click",e=>{if(dragged){dragged=false;return;}const p=e.target.closest(".cw-map-pin");if(p){selectDistrict(pinLoc.id);return;}const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;const local=point.matrixTransform(svg.getScreenCTM().inverse());const x=local.x,y=local.y;const gy=Math.max(0,Math.min(CWData.H-1,Math.round((x-35)/8.55))),gx=Math.max(0,Math.min(CWData.W-1,Math.round((y-24-gy*.42)/3.25)));const zone=Math.max(0,Math.min(CWData.locations.length-1,Math.floor(gy/CWData.H*CWData.locations.length)));const loc=CWData.locations[zone];selected=loc.id;const tip=el.querySelector(".cw-map-tooltip");tip.innerHTML="<b>"+esc(loc.district)+" · "+esc(loc.name)+"</b><br>Terrain: "+CWData.terrain[gy][gx].toFixed(2)+" m · Scenario: "+level.toFixed(1)+" m<br>"+(sim.wet[gy][gx]?"Model indicates inundation at this grid cell":"Grid cell remains above scenario level");el.dispatchEvent(new CustomEvent("districtselect",{bubbles:true,detail:{district:loc.district,location:loc,wet:sim.wet[gy][gx],elevation:CWData.terrain[gy][gx]}}));});
  el.querySelectorAll("[data-zoom]").forEach(b=>b.addEventListener("click",()=>{zoom=b.dataset.zoom==="in"?Math.min(2.4,zoom+.15):b.dataset.zoom==="out"?Math.max(1,zoom-.15):1;if(b.dataset.zoom==="reset"){panX=0;panY=0;}applyTransform(svg);}));instances.set(id,{el,render:()=>render(id),fitBounds:()=>{zoom=1;panX=0;panY=0;render(id);},setView:()=>{},getCenter:()=>[10.6,78.6],getZoom:()=>zoom});
 }
 function init(id){return CWData.ready.then(()=>{render(id);return instances.get(id);});}
 function showScenario(v){level=Math.max(.1,Math.min(10,parseFloat(String(v).replace(/[^0-9.]/g,""))||1));return CWData.ready.then(()=>{instances.forEach(x=>x.render());return CWData.loadScenario(level).catch(err=>{console.warn("Local scenario persistence unavailable",err);return null;}).then(()=>CWData.simulate(level));});}
 function toggleLayer(k,v){if(k in layers){layers[k]=!!v;instances.forEach(x=>x.render());}}
 function zoomBy(delta){zoom=Math.max(1,Math.min(2.4,zoom+delta));instances.forEach(x=>applyTransform(x.el.querySelector("svg")));}function resetZoom(){zoom=1;panX=0;panY=0;instances.forEach(x=>applyTransform(x.el.querySelector("svg")));}
 function toggleDistricts(v){toggleLayer("coastline",v);}function toggleImpact(v){toggleLayer("inundation",v);}
 function selectDistrict(id){selected=id;instances.forEach(x=>x.render());}
 function getMap(){return instances.values().next().value||null;}
 return{init,showScenario,toggleDistricts,toggleImpact,toggleLayer,zoomBy,resetZoom,getMap,selectDistrict,getRows:()=>CWData.rows(level),render,svgMarkup,get level(){return level;},get layers(){return{...layers};}};
})();
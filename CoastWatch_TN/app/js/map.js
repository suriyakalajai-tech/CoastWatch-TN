/* CoastWatch TN | GIS district choropleth and scenario layer */
const CWMap=(function(){
 let map=null,districtLayer=null,impactLayer=null,activeData=[],activeScenario="1.0m",allFeatures=[],impactVisible=true,geoLayer=null;
 const GEOJSON_URL="https://raw.githubusercontent.com/wmgeolab/geoBoundaries/9469f09/releaseData/gbOpen/IND/ADM2/geoBoundaries-IND-ADM2_simplified.geojson";
 const ALIASES={"kanniyakumari":"kanniyakumari","kanyakumari":"kanniyakumari","viluppuram":"viluppuram","villupuram":"viluppuram","tiruvallur":"tiruvallur","thiruvallur":"tiruvallur","the nilgiris":"nilgiris","thenilgiris":"nilgiris","nilgiris":"nilgiris","kancheepuram":"kancheepuram","kanchipuram":"kancheepuram","thoothukudi":"thoothukudi","tuticorin":"thoothukudi"};
 const norm=s=>{const n=String(s||"").toLowerCase().replace(/^district of /,"").replace(/[^a-z]/g,"");return ALIASES[n]||n};
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const byName=()=>new Map(activeData.map(d=>[norm(d.name),d]));
 function colour(d,max){if(!d||!d.coastal)return "#dce4ec";const p=(Number(d.affected_km2)||0)/(max||1);return p>=.72?"#b9423d":p>=.45?"#df8739":p>=.22?"#d6b84e":"#218b91";}
 function styleFeature(f){const row=byName().get(norm(f.properties?.shapeName));const max=Math.max(1,...activeData.filter(d=>d.coastal).map(d=>Number(d.affected_km2)||0));return{color:"#ffffff",weight:1.15,opacity:.95,fillColor:colour(row,max),fillOpacity:(impactVisible && row && row.coastal) ? 0.78 : 0.08};}
 function popupHtml(f){const name=f.properties?.shapeName||"District";const d=byName().get(norm(name));return "<div class='cw-popup'><b>"+esc(name)+"</b>"+(d?"<br>Scope: "+(d.coastal?"Coastal":"Inland")+"<br>Scenario: "+esc(activeScenario)+"<br>Modelled impact: "+Number(d.affected_km2||0).toFixed(1)+" km²<br>Exposure estimate: "+Number(d.exposed_population||0).toLocaleString()+" people<br>Risk class: "+esc(d.risk_class):"<br>District boundary")+"</div>";}
 async function loadGeometry(){
  const response=await fetch(GEOJSON_URL,{cache:"force-cache"});if(!response.ok)throw new Error("District boundary layer could not be loaded");const geo=await response.json();
  const wanted=new Set(["ariyalur","chengalpattu","chennai","coimbatore","cuddalore","dharmapuri","dindigul","erode","kallakurichi","kancheepuram","kanniyakumari","karur","krishnagiri","madurai","mayiladuthurai","nagapattinam","namakkal","perambalur","pudukkottai","ramanathapuram","ranipet","salem","sivaganga","tenkasi","thanjavur","theni","thoothukudi","tiruchirappalli","tirunelveli","tirupathur","tiruppur","tiruvallur","tiruvannamalai","tiruvarur","vellore","viluppuram","virudhunagar","nilgiris"]);
  allFeatures=geo.features.filter(f=>wanted.has(norm(f.properties?.shapeName)));
  if(!allFeatures.length)throw new Error("Tamil Nadu district geometries were not found in the boundary layer");
 }
 async function init(id,opts={}){
  if(map)map.remove();map=L.map(id,{zoomControl:true}).setView(opts.center||[10.6,78.6],opts.zoom||6);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:18,attribution:"© OpenStreetMap"}).addTo(map);
  districtLayer=L.layerGroup().addTo(map);impactLayer=L.layerGroup().addTo(map);
  try{await loadGeometry();renderDistricts();}catch(e){console.warn(e);const status=document.getElementById("mapStatus");if(status)status.textContent="District boundary layer unavailable";}
  showScenario(activeScenario);return map;
 }
 function renderDistricts(){districtLayer.clearLayers();geoLayer=L.geoJSON({type:"FeatureCollection",features:allFeatures},{style:styleFeature,onEachFeature:(f,l)=>{l.bindPopup(popupHtml(f));l.on({mouseover:e=>e.target.setStyle({weight:2.5,color:"#102b40",fillOpacity:impactVisible ? 0.92 : 0.08}),mouseout:e=>geoLayer.resetStyle(e.target),click:e=>e.target.openPopup()});}});geoLayer.addTo(districtLayer);const status=document.getElementById("mapStatus");if(status)status.textContent=allFeatures.length+" district boundaries loaded";}
 async function showScenario(sc){
  activeScenario=sc;try{const p=await fetch("/api/impact?scenario="+encodeURIComponent(sc)).then(r=>r.json());activeData=p.data||[];renderDistricts();}catch(e){console.error(e);}
 }
 function toggleScenario(sc,on){if(on)showScenario(sc);else if(impactLayer)impactLayer.clearLayers();}
 function toggleDistricts(on){if(!map||!districtLayer)return;if(on)map.addLayer(districtLayer);else map.removeLayer(districtLayer);}
 function toggleImpact(on){impactVisible=!!on;if(geoLayer)geoLayer.setStyle(styleFeature);}
 function getMap(){return map;}
 return{init,showScenario,toggleScenario,toggleDistricts,toggleImpact,getMap};
})();
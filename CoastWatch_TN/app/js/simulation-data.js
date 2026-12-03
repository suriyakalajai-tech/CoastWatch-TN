/* CoastWatch TN — bundled deterministic coastal terrain and scenario engine.
   No remote datasets, map tiles, external APIs, or runtime downloads. */
window.CWData=(()=>{
 const raw=[
 ["Ariyalur",0,0,0,54,8.2],["Chengalpattu",1,42,36000,76,2.8],["Chennai",1,68,92000,88,1.9],["Coimbatore",0,0,0,48,12.4],["Cuddalore",1,57,51000,82,2.3],["Dharmapuri",0,0,0,51,10.8],["Dindigul",0,0,0,49,9.6],["Erode",0,0,0,46,11.2],["Kallakurichi",0,0,0,58,7.1],["Kancheepuram",0,0,0,63,5.4],["Kanniyakumari",1,31,24000,71,3.1],["Karur",0,0,0,44,10.2],["Krishnagiri",0,0,0,52,13.1],["Madurai",0,0,0,55,8.6],["Mayiladuthurai",1,49,39000,79,2.1],["Nagapattinam",1,62,58000,86,1.7],["Namakkal",0,0,0,47,9.8],["Perambalur",0,0,0,50,8.9],["Pudukkottai",1,28,21000,68,3.4],["Ramanathapuram",1,53,47000,84,1.8],["Ranipet",0,0,0,59,5.8],["Salem",0,0,0,50,10.1],["Sivaganga",0,0,0,56,7.2],["Tenkasi",0,0,0,62,6.7],["Thanjavur",1,37,32000,73,2.6],["Theni",0,0,0,57,11.4],["Thoothukudi",1,59,54000,85,1.6],["Tiruchirappalli",0,0,0,53,8.4],["Tirunelveli",1,34,27000,72,2.9],["Tirupathur",0,0,0,55,9.2],["Tiruppur",0,0,0,48,10.6],["Tiruvallur",1,45,41000,80,2.2],["Tiruvannamalai",0,0,0,57,7.6],["Tiruvarur",1,33,29000,74,2.4],["Vellore",0,0,0,56,8.7],["Viluppuram",1,39,34000,77,2.5],["Virudhunagar",0,0,0,52,8.1],["The Nilgiris",0,0,0,45,18.5]
 ];
 const districts=raw.map((r,i)=>({id:r[0].toLowerCase().replace(/[^a-z]/g,""),name:r[0],coastal:!!r[1],baseArea:r[2],basePop:r[3],vulnerability:r[4],elevation:r[5],facilities:Math.max(1,Math.round(r[2]/8)),risk:r[4]>=82?"Very High":r[4]>=72?"High":r[4]>=58?"Moderate":"Low"}));
 const coastal=districts.filter(d=>d.coastal),W=180,H=108,cellKm2=.0125,seed=(x,y)=>{let n=(x*374761393+y*668265263+1442695041)>>>0;n=(n^(n>>>13))*1274126177>>>0;return((n^(n>>>16))>>>0)/4294967295;};
 // Local terrain grid: low coastal plain, shallow drainage corridors, and inland rises.
 let terrain=Array.from({length:H},(_,y)=>Array.from({length:W},(_,x)=>{
   const coastX=132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5));
   if(x>=coastX)return -0.35;
   const inland=coastX-x,noise=(seed(x,y)-.5)*.55;
   const channelA=Math.abs(y-(26+0.34*x+7*Math.sin(x/15)))<2.3;
   const channelB=Math.abs(y-(77-0.22*x+5*Math.sin(x/13)))<1.8;
   const basin=Math.abs(y-(53+10*Math.sin(x/22)))<5&&x>74;
   return Math.max(.04,inland*.047+noise+(channelA||channelB?-.62:0)+(basin?-.42:0)+.12*Math.sin(y/8));
 }));
 const locations=[
 ["tiruvallur","Pulicat Coast","Tiruvallur",13.4167,80.3167],["chennai","Chennai Coast","Chennai",13.0827,80.2707],["chengalpattu","Mahabalipuram Coast","Chengalpattu",12.6269,80.1927],["viluppuram","Marakkanam Coast","Viluppuram",12.193,79.948],["cuddalore","Cuddalore Coast","Cuddalore",11.748,79.7714],["mayiladuthurai","Poompuhar Coast","Mayiladuthurai",11.143,79.854],["nagapattinam","Nagapattinam Coast","Nagapattinam",10.7672,79.8449],["tiruvarur","Muthupet Coast","Tiruvarur",10.395,79.5],["thanjavur","Sethubavachatram Coast","Thanjavur",10.35,79.3],["pudukkottai","Manamelkudi Coast","Pudukkottai",10.033,79.23],["ramanathapuram","Rameswaram Coast","Ramanathapuram",9.2881,79.3129],["thoothukudi","Thoothukudi Coast","Thoothukudi",8.7642,78.1348],["tirunelveli","Koodankulam Coast","Tirunelveli",8.17,77.71],["kanniyakumari","Kanyakumari Coast","Kanniyakumari",8.0883,77.5385]
 ].map(a=>({id:a[0],name:a[1],district:a[2],lat:a[3],lon:a[4]}));
 const facilities=locations.flatMap((l,i)=>["hospital","school","shelter","fire_station","clinic"].map((type,j)=>({id:l.id+"-"+j,name:[l.district+" District Hospital",l.district+" Government School",l.district+" Coastal Shelter",l.district+" Fire & Rescue",l.district+" Primary Clinic"][j],type,lat:l.lat+(j-2)*.012,lon:l.lon+(j-2)*.014,zone:i})));
 const cache=new Map();
 function simulate(level){
   level=Math.max(.1,Math.min(10,Number(level)||1));const key=level.toFixed(2);if(cache.has(key))return cache.get(key);
   const wet=Array.from({length:H},()=>Array(W).fill(false)),queue=[];
   for(let y=0;y<H;y++){const coastX=132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5));for(let x=coastX;x<W;x++)wet[y][x]=true;const sx=coastX-1;if(sx>=0&&terrain[y][sx]<=level){wet[y][sx]=true;queue.push([sx,y]);}}
   let head=0;while(head<queue.length){const [x,y]=queue[head++];for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){if(nx<0||nx>=W||ny<0||ny>=H||wet[ny][nx])continue;if(terrain[ny][nx]<=level){wet[ny][nx]=true;queue.push([nx,ny]);}}}
   const counts=Array(coastal.length).fill(0);let landWet=0;
   for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(wet[y][x]&&x<132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5))){landWet++;counts[Math.min(coastal.length-1,Math.floor(y/H*coastal.length))]++;}
   const baseCounts=simulateBaseCounts();
   const rows=districts.map(d=>{if(!d.coastal)return{id:d.id,name:d.name,coastal:false,affected_km2:0,exposed_population:0,facilities_at_risk:0,vulnerability_score:d.vulnerability,mean_elevation_m:d.elevation,risk_class:"Outside coastal study",status:"Outside coastal study",data_type:"local simulation"};const i=coastal.indexOf(d),ratio=counts[i]/Math.max(1,baseCounts[i]),area=+(d.baseArea*ratio).toFixed(1),pop=Math.round(d.basePop*ratio),fac=Math.min(d.facilities,Math.round(d.facilities*ratio));return{id:d.id,name:d.name,coastal:true,affected_km2:area,exposed_population:pop,facilities_at_risk:fac,vulnerability_score:d.vulnerability,mean_elevation_m:d.elevation,risk_class:d.risk,status:area>55?"High exposure":area>25?"Moderate exposure":"Lower exposure",data_type:"local simulation"};});
   const out={level,wet,rows,totalArea:+rows.reduce((a,r)=>a+r.affected_km2,0).toFixed(1),population:rows.reduce((a,r)=>a+r.exposed_population,0),facilities:rows.reduce((a,r)=>a+r.facilities_at_risk,0),landWetCells:landWet};cache.set(key,out);return out;
 }
 let baseCounts=null;function simulateBaseCounts(){if(baseCounts)return baseCounts;const wet=Array.from({length:H},()=>Array(W).fill(false)),q=[];for(let y=0;y<H;y++){const coastX=132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5));for(let x=coastX;x<W;x++)wet[y][x]=true;const sx=coastX-1;if(sx>=0&&terrain[y][sx]<=1){wet[y][sx]=true;q.push([sx,y]);}}let h=0;while(h<q.length){const[x,y]=q[h++];for(const[nx,ny]of[[x-1,y],[x+1,y],[x,y-1],[x,y+1]])if(nx>=0&&nx<W&&ny>=0&&ny<H&&!wet[ny][nx]&&terrain[ny][nx]<=1){wet[ny][nx]=true;q.push([nx,ny]);}}baseCounts=Array(coastal.length).fill(0);for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(wet[y][x]&&x<132+Math.round(3*Math.sin(y/12)+2*Math.sin(y/5)))baseCounts[Math.min(coastal.length-1,Math.floor(y/H*coastal.length))]++;return baseCounts;}
 function rows(level){const key=(Number(level)||1).toFixed(2),cached=scenarioCache.get(key);const out=(cached?.data||simulate(level).rows).map(r=>({...r}));out.level=Number(level)||1;return out;}
 function conditions(id){const i=Math.max(0,locations.findIndex(x=>x.id===id)),seedN=i+1,loc=locations[i]||locations[1],temp=28.4+(seedN%5)*.7,wind=11+(seedN*3)%13,wave=+(0.6+(seedN%7)*.17).toFixed(2),hours=Array.from({length:24},(_,h)=>({hour:String(h).padStart(2,"0")+":00",wave:+Math.max(.2,wave+Math.sin(h/3)*.22).toFixed(2),wind:+Math.max(4,wind+Math.cos(h/4)*3).toFixed(1)}));return{loc,temp,wind,wave,humidity:66+(seedN*7)%22,rain:+(seedN%4*.4).toFixed(1),hours,pressure:1007+(seedN%7),gust:wind+7,period:6+(seedN%5)*.7,direction:90+(seedN*17)%100,sst:27.5+(seedN%4)*.6,seaLevel:+(-.04+(seedN%6)*.04).toFixed(2),current:+(.3+(seedN%8)*.11).toFixed(1),currentDirection:70+(seedN*13)%110,elevation:+(1.4+(seedN*1.31)%6.5).toFixed(1)};}
 function facilityRows(id,category){const loc=locations.find(x=>x.id===id)||locations[1],i=locations.indexOf(loc);return facilities.filter(f=>f.zone===i&&(!category||category==="all"||f.type===category));}
 let lastDatabaseScenario=null,activeScenarioRequest=null;
 const scenarioCache=new Map();
 const loadScenario=level=>{
   const numeric=Number(level),key=numeric.toFixed(2);
   if(scenarioCache.has(key))return Promise.resolve(scenarioCache.get(key));
   if(activeScenarioRequest)activeScenarioRequest.abort();
   const controller=new AbortController();activeScenarioRequest=controller;
   return fetch("/api/impact?scenario=custom&level="+encodeURIComponent(numeric),{
     headers:{"Accept":"application/json"},signal:controller.signal
   }).then(r=>{if(!r.ok)throw new Error("Scenario calculation failed ("+r.status+")");return r.json();})
    .then(result=>{scenarioCache.set(key,result);lastDatabaseScenario=result;return result;})
    .finally(()=>{if(activeScenarioRequest===controller)activeScenarioRequest=null;});
 };
 const ready=fetch("/api/geospatial/bootstrap",{headers:{"Accept":"application/json"}}).then(r=>{if(!r.ok)throw new Error("Local geospatial database unavailable");return r.json();}).then(data=>{
   const fromDb=data.districts.map(d=>({id:d.district_id,name:d.name,coastal:!!d.coastal,baseArea:d.base_area_km2,basePop:d.base_population,vulnerability:d.vulnerability_score,elevation:d.reference_elevation_m,facilities:data.facilities.filter(a=>a.district_id===d.district_id).length,risk:d.vulnerability_score>=82?"Very High":d.vulnerability_score>=72?"High":d.vulnerability_score>=58?"Moderate":"Low"}));
   districts.splice(0,districts.length,...fromDb);coastal.splice(0,coastal.length,...fromDb.filter(d=>d.coastal));
   locations.splice(0,locations.length,...data.locations.map(l=>({id:l.location_id,name:l.name,district:fromDb.find(d=>d.id===l.district_id)?.name||l.district_id,lat:l.latitude,lon:l.longitude})));
   facilities.splice(0,facilities.length,...data.facilities.map((f,i)=>({id:f.asset_id,name:f.name,type:f.asset_type,lat:f.latitude,lon:f.longitude,zone:locations.findIndex(l=>l.id===f.district_id)})));
   const grid=Array.from({length:H},()=>Array(W).fill(0));data.terrain.cells.forEach(c=>{grid[c.cell_y][c.cell_x]=c.elevation_m;});terrain=grid;cache.clear();baseCounts=null;
   return{database:data.database,districtCount:districts.length,terrainCells:data.terrain.cells.length,facilityCount:facilities.length};
 }).catch(err=>{console.error(err);return{database:"bundled fallback",error:String(err)};});
 return{districts,coastal,locations,facilities,get terrain(){return terrain;},W,H,cellKm2,simulate,rows,conditions,facilityRows,ready,loadScenario,get lastDatabaseScenario(){return lastDatabaseScenario;}};
})();
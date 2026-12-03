/* CoastWatch lightweight responsive SVG charts. Supports line, bar and doughnut. */
window.Chart=class{
 constructor(target,cfg={}){if(target&&target.tagName==="CANVAS"){const host=document.createElement("div");host.id=target.id;host.className="cw-chart-host";host.style.cssText=target.style.cssText;target.replaceWith(host);this.el=host;}else this.el=target;this.cfg=cfg;this.render();}
 destroy(){if(this.el)this.el.replaceChildren();}
 esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
 render(){
  if(!this.el)return;
  const c=this.cfg||{},labels=c.data?.labels||[],sets=c.data?.datasets||[],type=c.type||"bar";
  const palette=["#0b8798","#e09a38","#b94b49","#6976bf","#55a27a","#9a75b5"];
  const color=(s,i)=>s.borderColor||s.backgroundColor||palette[i%palette.length];
  const legend='<div class="cw-chart-legend">'+sets.map((s,i)=>'<span><i style="background:'+color(s,i)+'"></i>'+this.esc(s.label||"Series "+(i+1))+'</span>').join("")+'</div>';
  if(type==="doughnut"){
   const vals=sets[0]?.data||[],sum=vals.reduce((a,b)=>a+Math.max(0,Number(b)||0),0)||1;let angle=-90;
   const paths=vals.map((v,i)=>{const n=Math.max(0,Number(v)||0),s=angle,d=n/sum*360;angle+=d;const p=x=>x*Math.PI/180,x1=100+78*Math.cos(p(s)),y1=100+78*Math.sin(p(s)),x2=100+78*Math.cos(p(angle)),y2=100+78*Math.sin(p(angle));return '<path d="M100 100 L'+x1+' '+y1+' A78 78 0 '+(d>180?1:0)+' 1 '+x2+' '+y2+' Z" fill="'+palette[i%palette.length]+'"><title>'+this.esc(labels[i])+': '+n+'</title></path>';}).join("");
   this.el.innerHTML='<div class="cw-chart-wrap cw-chart-doughnut">'+ '<svg viewBox="0 0 200 200" role="img" aria-label="Doughnut chart">'+paths+'<circle cx="100" cy="100" r="45" fill="var(--bg-card)"/><text x="100" y="96" text-anchor="middle" fill="var(--text-muted)" font-size="10">TOTAL</text><text x="100" y="115" text-anchor="middle" fill="var(--text)" font-size="16" font-weight="700">'+sum.toFixed(0)+'</text></svg><div class="cw-chart-legend">'+labels.map((l,i)=>'<span><i style="background:'+palette[i%palette.length]+'"></i>'+this.esc(l)+'</span>').join("")+'</div></div>';return;
  }
  const horizontal=c.options?.indexAxis==="y",W=900,H=horizontal?Math.max(240,labels.length*28+55):330;
  const left=horizontal?170:48,right=18,top=14,bottom=horizontal?18:76,plotW=W-left-right,plotH=H-top-bottom;
  const values=sets.flatMap(s=>(s.data||[]).map(v=>Math.max(0,Number(v)||0))),max=Math.max(1,...values),grid=Array.from({length:5},(_,i)=>{const y=top+plotH*i/4;return '<line x1="'+left+'" y1="'+y+'" x2="'+(W-right)+'" y2="'+y+'" stroke="var(--border)" stroke-dasharray="3 4"/><text x="'+(left-8)+'" y="'+(y+4)+'" text-anchor="end" fill="var(--text-muted)" font-size="10">'+(max*(1-i/4)).toPrecision(2)+'</text>';}).join("");
  let marks="";
  if(type==="line"){
   const n=Math.max(1,labels.length-1);
   sets.forEach((s,j)=>{const data=s.data||[],seriesMax=Math.max(1,...data.map(v=>Math.max(0,Number(v)||0))),pts=data.map((v,i)=>[left+(labels.length<=1?plotW/2:i*plotW/n),top+plotH-(Math.max(0,Number(v)||0)/seriesMax)*plotH]);if(!pts.length)return;marks+='<polyline fill="none" stroke="'+color(s,j)+'" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="'+pts.map(p=>p.join(",")).join(" ")+'"/>';pts.forEach((p,i)=>{marks+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="3.5" fill="'+color(s,j)+'"><title>'+this.esc(labels[i])+': '+(Number(data[i])||0)+'</title></circle>';});});
   labels.forEach((l,i)=>{if(i%Math.max(1,Math.ceil(labels.length/12))===0)marks+='<text x="'+(left+i*plotW/Math.max(1,labels.length-1))+'" y="'+(H-12)+'" text-anchor="middle" fill="var(--text-muted)" font-size="10">'+this.esc(l)+'</text>';});
  }else if(horizontal){
   labels.forEach((l,i)=>{const groupH=plotH/Math.max(1,labels.length),barH=Math.min(13,(groupH-5)/Math.max(1,sets.length));sets.forEach((s,j)=>{const v=Math.max(0,Number(s.data?.[i])||0),w=v/max*plotW,y=top+i*groupH+j*(barH+2);marks+='<rect x="'+left+'" y="'+y+'" width="'+w+'" height="'+barH+'" rx="3" fill="'+color(s,j)+'"><title>'+this.esc(l)+': '+v+'</title></rect>';});marks+='<text x="'+(left-9)+'" y="'+(top+(i+.5)*groupH+4)+'" text-anchor="end" fill="var(--text-muted)" font-size="11">'+this.esc(String(l).slice(0,24))+'</text>';});
  }else{
   const groupW=plotW/Math.max(1,labels.length),barW=Math.max(3,Math.min(24,groupW*.72/Math.max(1,sets.length)));
   labels.forEach((l,i)=>{sets.forEach((s,j)=>{const v=Math.max(0,Number(s.data?.[i])||0),h=v/max*plotH,x=left+i*groupW+(groupW-sets.length*barW)/2+j*barW,y=top+plotH-h;marks+='<rect x="'+x+'" y="'+y+'" width="'+Math.max(1,barW-2)+'" height="'+h+'" rx="2" fill="'+color(s,j)+'"><title>'+this.esc(l)+': '+v+'</title></rect>';});const x=left+(i+.5)*groupW;marks+='<text x="'+x+'" y="'+(H-18)+'" text-anchor="end" transform="rotate(-35 '+x+' '+(H-18)+')" fill="var(--text-muted)" font-size="10">'+this.esc(String(l).slice(0,15))+'</text>';});
  }
  this.el.innerHTML='<div class="cw-chart-wrap">'+legend+'<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="xMidYMid meet" role="img" aria-label="'+this.esc(type)+' chart">'+grid+marks+'</svg></div>';
 }
};
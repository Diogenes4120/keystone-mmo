const $ = id => document.getElementById(id)
const {w,h,provinces,perimeter,outlines} = atlas
const regions = ['Western','Central','Eastern']
const standingsByCounty=regionalStandings(atlas)
const royal=p=>standingsByCounty.get(p.name).rank===1
const crownCounties=provinces.filter(royal)
const titlePositions = [[155,533],[374,290],[592,221]]
const alternateTitles = [[171,450],[367,170],[562,310]]
const resources = freightGoods
const baseRate = 10, bonus = 0.5
const production = hourlyRates
const sorted = [...provinces].sort((a,b)=>a.name.localeCompare(b.name))
const stage=$('stage'),map=$('map'),label=$('label'),hover=$('hover')
const defaultProvince=provinces.find(p=>p.name==='Centre')
let selected=defaultProvince
let scale=1,zoom=1,dx=0,dy=0,cx,cy,leftEdge,bottomEdge
const range = (n,min,max)=>Math.max(min,Math.min(n,max))
const repeat = (n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
function draw(){
 const colors=['#bc6934','#588638','#327f9e']
 map.setAttribute('viewBox','0 0 '+w+' '+h)
 map.setAttribute('width',w)
 map.setAttribute('height',h)
 map.innerHTML=`
 <defs>
 <path id="land" d="${perimeter}"/><clipPath id="clip"><use href="#land"/></clipPath>
 <filter id="lift" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="12" stdDeviation="13" flood-color="#051218" flood-opacity=".84"/></filter>
 <filter id="light" x="-60%" y="-60%" width="220%" height="220%"><feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="#ffc628" flood-opacity=".95"/></filter>
 </defs>
 <g pointer-events="none" stroke-linejoin="round">
 <g fill="none" stroke="#93cdc3">
 ${[14,23,34,48,66].map((n,i)=>`<use href="#land" stroke-width="${n}" opacity="${.26-i*.04}" />`).join('')}
 </g>
 <use href="#land" fill="#172824" stroke="#081915" stroke-width="7" transform="translate(0 5)" filter="url(#lift)"/>
 <use href="#land" fill="#755337" stroke="#946f45" stroke-width="5" transform="translate(0 4)"/>
 <use href="#land" stroke="#efd699" stroke-width="6"/>
 <g clip-path="url(#clip)" style="isolation:isolate">
 ${outlines.map((d,i)=>`<path d="${d}" fill="${colors[i]}" stroke="${colors[i]}" stroke-width="2"/>`).join('')}
 <image href="terrain.webp" width="${w}" height="${h}" preserveAspectRatio="none" style="mix-blend-mode:luminosity;opacity:.65"/>
 ${provinces.map((p,i)=>`<path d="${p.d}" fill="${i%3?'#18231d':'#fff2bf'}" opacity="${.015+(i*13%7)*.017}" stroke="#fff0c4" stroke-opacity=".95" stroke-width="5"/>`).join('')}
 </g>
 </g>
 <g id="areas">
 ${provinces.map((p,i)=>`<path class="province" data-id="${i}" role="button" tabindex="-1" aria-label="${p.name}, ${regions[p.region]} region${royal(p)?', King holding':''}" fill="transparent" d="${p.d}"/>`).join('')}
 </g>
 <g pointer-events="none">
 ${outlines.map(d=>`<path d="${d}" fill="none" stroke="#ffedb7" stroke-width="1.9" stroke-linejoin="round"/>`).join('')}
 <path id="picked" filter="url(#light)"/>
 <g id="crowns" fill="#ffda79" stroke="#372310" stroke-linejoin="round" stroke-width="1.4">
 ${crownCounties.map(p=>`<g><path d="M-11 -5L-5 0L0 -8L5 0L11 -5L8 5H-8Z M-8 6H8V9H-8Z"/><path fill="#8b381b" stroke="none" d="M0 -3L2 0L0 3L-2 0Z"/></g>`).join('')}
 </g>
 <g id="titles" font-family="Cinzel,serif" font-size="26" letter-spacing="4" fill="#fff7df" text-anchor="middle" style="paint-order:stroke;stroke:#19160990;stroke-width:3.4;stroke-linejoin:round;filter:drop-shadow(0px 2px 2px #0a150fd9)">
 ${titlePositions.map(([x,y],i)=>`<text transform="translate(${x} ${y})">${regions[i].toUpperCase()}</text>`).join('')}
 </g>
 <g id="names" fill="white" font-family="Source,serif" font-size="13" text-anchor="middle" style="paint-order:stroke;stroke:#081715ee;stroke-width:2;stroke-linejoin:round">
 ${provinces.map((p,i)=>`<text x="${p.x}" y="${p.y+4}" data-n="${i}">${p.name}</text>`).join('')}
 </g>
 </g>`
 $('rose').innerHTML=`<g stroke="currentColor">
 <circle r="56" fill="none" stroke-width=".65"/><circle r="50" fill="none" stroke-width=".55"/>
 ${repeat(64,i=>`<path transform="rotate(${i*5.625})" d="M0 -56v${i%4?3:9}" stroke-width=".7"/>`)}
 ${repeat(16,i=>{let size=i%2?36:i%4?49:70,base=i%2?4:i%4?6:8;return `<g transform="rotate(${i*22.5})" stroke-width=".85"><path d="M0 -${size}L${base} 0H0Z" fill="#102b36"/><path d="M0 -${size}L-${base} 0H0Z" fill="currentColor"/></g>`})}
 <circle r="7" fill="#152c34"/><circle r="4" fill="currentColor"/></g>
 ${['N','E','S','W'].map((s,i)=>`<text fill="currentColor" font-size="16" font-family="Cinzel" text-anchor="middle" transform="rotate(${i*90}) translate(0 -80) rotate(${-i*90})" y="6">${s}</text>`).join('')}`
}
function select(p,ensure=false){
 selected=p
 cityPanel.select(p.name)
 shippingPanel.select(p.name)
 const i=provinces.indexOf(p)
 $('picked').setAttribute('d',p.d)
 for(const node of $('areas').children){
  const active=Number(node.dataset.id)===i
  node.setAttribute('aria-pressed',active)
  node.setAttribute('tabindex',active?0:-1)
 }
 $('name').textContent=p.name
 label.textContent=(royal(p)?'♛ ':'')+p.name
 rulerPanel.decorate(label,p)
 $('name').classList.toggle('long',p.name.length>=9)
 $('region').textContent=regions[p.region]+' · '+(shippingPanel.coastal(p.name)?'Coastal':'Landlocked')
 const style=document.querySelector('.landscape').style
 style.setProperty('--scene-y',['0%','50%','100%'][p.region])
 style.setProperty('--scene-x',['67%','26%','51%'][p.region])
 $('rates').innerHTML=production(p).map((value,j)=>`<div class="row${p.region===j?' bonus':''}">
 <div class="item ${resources[j].toLowerCase()}" aria-hidden="true"></div><div class="amount"><div class="rowtext"><span>${resources[j]}${j===p.region?`<small>+${bonus*100}%</small>`:''}</span><strong>${value}</strong></div>
 <div class="bar"><div style="width:${value/(baseRate*(1+bonus))*100}%"></div></div></div></div>`).join('')
 townHall.select(p)
 clearHover()
 if(ensure && zoom>1){dx=(w/2-p.x)*scale*zoom;dy=(h/2-p.y)*scale*zoom}
 render()
}
function resize(){
 const panel=document.querySelector('.detail').getBoundingClientRect()
 const stacked=panel.width>stage.clientWidth*.9
 leftEdge=stacked?0:panel.right+15
 bottomEdge=stacked?panel.top-stage.getBoundingClientRect().top:stage.clientHeight
 const available=stage.clientWidth-leftEdge
 const foot=stacked?48:stage.clientHeight<550?28:stage.clientHeight<746?70:99
 const head=stacked?14:26
 cx=leftEdge+available*.49
 cy=(bottomEdge-foot+head)/2
 scale=Math.min((available-(stacked?35:60))/w,(bottomEdge-foot-head-12)/h)
 scale=Math.max(.15,scale)
 fit()
}
function render(){
 const k=scale*zoom
 dx=range(dx,-Math.max(0,k*w/2-28),Math.max(0,k*w/2-60))
 dy=range(dy,-Math.max(0,k*h/2-28),Math.max(0,k*h/2-60))
 const ox=cx+dx-w*k/2,oy=cy+dy-h*k/2
 map.setAttribute('width',w*k)
 map.setAttribute('height',h*k)
 map.style.transform='translate('+ox+'px,'+oy+'px)'
 $('rose').style.opacity=zoom>1.3?0:.76
 const x=ox+selected.x*k,y=oy+selected.y*k
 
 label.style.top=(y-17)+'px'
 label.hidden=x<leftEdge||x>stage.clientWidth||y<0||y>bottomEdge
 const margin=label.offsetWidth/2+6
 const labelX=range(x,leftEdge+margin-4,stage.clientWidth-margin)
 label.style.left=labelX+'px'
 label.style.setProperty('--offset',(x-labelX)+'px')
 label.classList.toggle('under',y<label.offsetHeight+25)
 Array.from($('crowns').children).forEach((el,i)=>{
  const seat=crownCounties[i]
  el.setAttribute('transform','translate('+seat.x+' '+(seat.y-(zoom>1.7?17/k:0))+') scale('+(range(k*1.35,.76,1.16)/k)+')')
  el.style.display=seat===selected?'none':''
 })
 $('titles').style.display=zoom>1.7?'none':''
 const titles=$('titles').children
 titlePositions.forEach(([tx,ty],i)=>{
  const overlaps=([ax,ay])=>{
   const dist=(selected.y-ay)*k
   const under=label.classList.contains('under')
   return Math.abs(ox+ax*k-labelX)<83*k+label.offsetWidth/2 &&
     dist>(under?-67:-13)-4*k && dist<(under?13:67)+18*k
  }
  const pos=overlaps([tx,ty]) ? alternateTitles[i] : [tx,ty]
  titles[i].setAttribute('transform','translate('+pos.join(' ')+')')
  titles[i].style.opacity=overlaps(pos)?'0':'1'
 })
 $('names').style.display=zoom>1.7?'':'none'
 if(zoom>1.7){
  const size=range(16/k,5,14)
  $('names').setAttribute('font-size',size)
  $('names').style.strokeWidth=size*.15
  const occupied=[{x:selected.x,y:selected.y,width:12/k},{x:selected.x,y:selected.y-30/k,width:(label.offsetWidth/2+6)/k,tall:true}]
  Array.from($('names').children).forEach((el,i)=>{
   const p=provinces[i],width=p.name.length*.29*size+3
   el.setAttribute("y",p.y+size*.31)
   const collision=occupied.some(q=>Math.abs(q.x-p.x)<width+q.width&&Math.abs(q.y-p.y)<(q.tall?26/k:size*1.3))
   el.style.display=p===selected||collision?'none':''
   if(!collision&&p!==selected) occupied.push({...p,width})
  })
 }
 shippingPanel.rescale(k)
 $('zoomOut').disabled=zoom<=1
 $('zoomIn').disabled=zoom>=6
}
function fit(){zoom=1;dx=dy=0;clearHover();render()}
function magnify(f,x,y){
 const follow=x===undefined&&f>1&&zoom===1
 x??=cx;y??=cy
 const next=range(zoom*f,1,6)
 if(next<=1.001)return fit()
 const ratio=next/zoom
 dx=(dx+cx-x)*ratio+x-cx
 dy=(dy+cy-y)*ratio+y-cy
 zoom=next
 if(follow){dx=(w/2-selected.x)*scale*zoom;dy=(h/2-selected.y)*scale*zoom}
 clearHover();render()
}
$('zoomIn').onclick=()=>magnify(1.45)
$('zoomOut').onclick=()=>magnify(1/1.45)
$('reset').onclick=fit
function goHome(){
 const county=baseCounty(playerCard.homeCounty())
 fit()
 select(provinces.find(p=>p.name===county)??defaultProvince)
}
$('home').onclick=goHome
function enterCounty(p){
 if(!p)return
 select(p,true)
 holdingsPanel.open(p)
}
$('name').onclick=()=>enterCounty(selected)
function cycle(step){select(sorted[(sorted.indexOf(selected)+step+sorted.length)%sorted.length],true)}
$('prev').onclick=()=>cycle(-1)
$('nextBtn').onclick=()=>cycle(1)
let over=null
function clearHover(){hover.hidden=true;over?.classList.remove('over');over=null}
const pointers=new Map()
let press,dragged=false
const gap=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)}
function point(e){return {x:e.clientX,y:e.clientY-stage.getBoundingClientRect().top}}
stage.onpointerdown=e=>{
 if(e.button!==0)return
 clearHover()
 const pt=point(e)
 pointers.set(e.pointerId,pt)
 if(pointers.size===1){press={...pt,target:e.target.closest('.province')};dragged=false}else dragged=true
 stage.setPointerCapture(e.pointerId)
}
stage.onpointermove=e=>{
 const pt=point(e),prev=pointers.get(e.pointerId)
 if(!prev){
  if(e.pointerType!=='mouse'||pointers.size)return
  const target=e.target.closest('.province')
  if(over!==target)clearHover()
  if(!target||provinces[target.dataset.id]===selected)return
  over=target
  over.classList.add('over')
  hover.hidden=false
  const q=provinces[target.dataset.id]
  hover.textContent=q.name+(royal(q)?' · King’s seat':'')
  rulerPanel.decorate(hover,q)
  const edge=hover.offsetWidth/2+5
  hover.style.left=range(pt.x,edge,stage.clientWidth-edge)+'px'
  hover.style.top=(pt.y<hover.offsetHeight+20?pt.y+hover.offsetHeight+16:pt.y-14)+'px'
  return
 }
 if(pointers.size===2){
  const before=gap()
  pointers.set(e.pointerId,pt)
  const [a,b]=pointers.values()
  if(before) magnify(gap()/before,(a.x+b.x)/2,(a.y+b.y)/2)
 }else{
  pointers.set(e.pointerId,pt)
  if(Math.hypot(pt.x-press.x,pt.y-press.y)>5)dragged=true
  if(dragged&&zoom>1){dx+=pt.x-prev.x;dy+=pt.y-prev.y;stage.classList.add('drag');render()}
 }
}
stage.onpointerleave=clearHover
stage.onlostpointercapture=stage.onpointercancel=stage.onpointerup=e=>{
 if(!pointers.delete(e.pointerId))return
 if(!dragged&&e.type==='pointerup'&&press?.target)select(provinces[press.target.dataset.id])
 if(!pointers.size)stage.classList.remove('drag')
}
stage.addEventListener('wheel',e=>{e.preventDefault();const pt=point(e);magnify(Math.exp(-range(e.deltaY,-190,190)*.002),pt.x,pt.y)},{passive:false})
map.addEventListener('click',e=>{if(e.detail===0&&e.target.dataset.id)select(provinces[e.target.dataset.id])})
map.addEventListener('keydown',e=>{
 if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){
 e.preventDefault();cycle(['ArrowRight','ArrowDown'].includes(e.key)?1:-1);$('areas').children[provinces.indexOf(selected)].focus({preventScroll:true})
 } else if(e.key===' '||e.key==='Enter'){e.preventDefault();select(provinces[e.target.dataset.id],true)}
})
const search=$('search'),list=$('results')
let matches=[],index=0
function closeSearch(){list.hidden=true;search.setAttribute('aria-expanded','false');search.removeAttribute('aria-activedescendant');search.value='';search.blur()}
function choose(i){if(matches[i]){closeSearch();select(matches[i],true)}}
function showSearch(){
 matches=sorted.filter(p=>p.name.toLowerCase().includes(search.value.toLowerCase().trim()))
 list.innerHTML=matches.map((p,i)=>`<div id="opt${i}" role="option" data-idx="${i}">${royal(p)?'♛ ':''}${p.name}<small>${regions[p.region]}</small></div>`).join('')||'<div>No matching province</div>'
 list.hidden=false;search.setAttribute('aria-expanded','true');list.scrollTop=0;highlight(0)
}
function highlight(i){
 index=i
 if(!matches.length){search.removeAttribute('aria-activedescendant');return}
 Array.from(list.children).forEach((el,j)=>el.setAttribute('aria-selected',j===i))
 search.setAttribute('aria-activedescendant','opt'+i)
 list.children[i].scrollIntoView({block:'nearest'})
}
search.oninput=search.onfocus=showSearch
list.onmousedown=e=>e.preventDefault()
list.onclick=e=>choose(e.target.closest('[role=option]')?.dataset.idx)
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search'))closeSearch()})
search.onkeydown=e=>{
 if(e.key==='Tab'||e.key==='Escape')closeSearch()
 if(e.key==='Enter')choose(index)
 if(['ArrowDown','ArrowUp'].includes(e.key)&&matches.length){e.preventDefault();highlight((index+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length)}
}
document.addEventListener('keydown',e=>{if(e.target===search||document.querySelector("dialog[open]"))return
 if(e.key==='/'){e.preventDefault();search.focus()}
 if(e.key==='+'||e.key==='=')magnify(1.45)
 if(e.key==='-')magnify(1/1.45)
 if(e.key==='Escape')fit()
})
draw()
resize()
select(selected)
new ResizeObserver(resize).observe(stage)

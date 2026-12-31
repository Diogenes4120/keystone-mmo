function fortSupplyNotice(fort){
  if(!fort?.shortages?.length)return ''
  const types=[]
  if(shortFor('infantry',fort.shortages))types.push('soldiers')
  if(shortFor('cannons',fort.shortages))types.push('cannons')
  return 'Short on '+fort.shortages.join(' and ')+'. Local '+types.join(' and ')+' defend at 75% strength until resupplied.'
}
// Siege and guild orders use the same one-for-one escort rule.
function escortChoice(prefix,src,kind,n,busy){
  const box=document.getElementById(prefix+'Cover'),select=document.getElementById(prefix+'Escort')
  box.hidden=kind!=='cannons'
  if(box.hidden){select.disabled=true;return {ok:true,escort:null}}
  const prior=select.value
  const available=Object.keys(combatTypes).filter(k=>!isShip(k)&&k!=='cannons'&&src?.troops[k])
  available.sort((a,b)=>src.troops[b]-src.troops[a])
  select.replaceChildren(...available.map(k=>new Option(combatTypes[k].name+' ('+src.troops[k]+' ready)',k)))
  if(available.includes(prior))select.value=prior
  if(!available.length)select.add(new Option('No escorts in the field',''))
  select.disabled=busy||!available.length
  return {ok:!!src&&escortReady(src.troops,select.value,n),escort:select.value}
}

const guardPanel=(()=>{
  const el=id=>document.getElementById(id),dialog=el('guard'),amount=el('guardCount')
  const send=el('guardSend'),feedback=el('guardFeedback')
  const types=Object.keys(combatTypes)
  let data,county,kind=types[0],station=true,busy=false
  const city=()=>data?.cities.find(c=>c.mine&&c.county===county)
  const rows=new Map()
  for(const k of types){
    const btn=document.createElement('button')
    btn.className='guardLine'
    btn.innerHTML='<span><i class="armyArt art-'+k+'"></i>'+combatTypes[k].name+'</span><b></b><b></b><b></b>'
    btn.onclick=()=>{
      const c=city()
      kind=k
      setMode(!c.castle.stationed[k]||!!(c.troops[k]&&freeSlots(c.castle,k)))
    }
    el('guardUnits').append(btn)
    rows.set(k,btn)
  }
  function setMode(next){
    station=next
    amount.value=1
    feedback.textContent=''
    paint()
  }
  function quote(){
    const c=city()
    if(!c)return
    const fort=c.castle,n=amount.valueAsNumber
    const max=station?Math.min(c.troops[kind],freeSlots(fort,kind)):fort.stationed[kind]
    const valid=Number.isInteger(n)&&n>=1&&n<=max
    amount.max=String(max)
    amount.disabled=el('guardMax').disabled=busy||!max
    send.disabled=busy||!valid
    send.textContent=busy?'Saving…':station?'Station':'Withdraw'
    if(feedback.textContent)return
    const delta=n*fortStats(kind,true).defense*(shortFor(kind,fort.shortages) ? .75 : 1)*(station?1:-1)
    feedback.textContent=!max?station?
      (isShip(kind)?(!fort.shipFree?'All ship berths are occupied or reserved.':'Build a warship in City Center or wait for its return.'):!fort.free?'No free slots. Withdraw a unit or upgrade your castle.':'No field troops of this type. Train more or wait for their return.'):
      'None of your troops of this type are stationed here.':
      !valid?'Enter a quantity from 1 to '+max+'.':
      'Fort defense   '+fort.defense+' → '+Math.floor((fort.base+delta)*fort.multiplier)+'   ·   '+max+' available'
  }
  function paint(){
    if(!dialog.open)return
    const c=city()
    if(!c){dialog.close();return}
    const f=c.castle
    el('guardCity').textContent=c.name+' · Level '+f.level
    el('guardSlots').textContent=f.occupied+' / '+f.capacity
    el('guardBerths').hidden=!f.shipCapacity
    el('guardBerths').textContent='Ship berths · '+f.shipCount+' / '+f.shipCapacity+(f.shipIncoming?' · '+f.shipIncoming+' incoming':'')+' · +1 every 5 fort levels'
    el('guardPower').textContent=f.defense.toLocaleString()
    el('guardSupply').textContent=fortSupplyNotice(f)
    el('guardSupply').hidden=!el('guardSupply').textContent
    el('guardBoost').textContent=f.multiplier===2?'2×':'1× · Breached'
    const allies=el('guardAllies')
    allies.hidden=!f.guests&&!f.incoming
    allies.textContent='Allies · '+f.guests+' stationed · '+f.incoming+' inbound · '+f.free+' slots free'
    for(const [k,btn] of rows){
      btn.hidden=isShip(k)&&!f.shipCapacity
      btn.setAttribute('aria-pressed',String(k===kind))
      btn.disabled=busy
      const cells=btn.querySelectorAll('b')
      cells[0].textContent=c.troops[k]
      cells[1].textContent=f.stationed[k]
      cells[2].textContent=f.deployed[k]
      btn.setAttribute('aria-label',combatTypes[k].name+', '+c.troops[k]+' field, '+f.stationed[k]+' in fort, '+f.deployed[k]+' away')
    }
    const unit=combatTypes[kind],stats=fortStats(kind,true)
    if(shortFor(kind,f.shortages))stats.defense*=.75
    el('guardStats').innerHTML='<span>Field <b>'+unit.attack+' ATK · '+unit.defense+' DEF</b></span>'+
      '<span>Fort <b>'+stats.attack+' ATK · '+stats.defense+' DEF</b></span>'+
      (kind==='cannons'?'<small>Each field cannon needs one escort. Each stationed cannon gives '+stats.defense*f.multiplier+' defense here.</small>':'')
    el('toField').textContent=isShip(kind)?'Withdraw to port':'Withdraw to field'
    el('toFort').setAttribute('aria-pressed',String(station))
    el('toField').setAttribute('aria-pressed',String(!station))
    el('closeGuard').disabled=el('toField').disabled=el('toFort').disabled=busy
    quote()
  }
  el('toFort').onclick=()=>setMode(true)
  el('toField').onclick=()=>setMode(false)
  el('guardMax').onclick=()=>{amount.value=amount.max;amount.oninput()}
  amount.oninput=()=>{feedback.textContent='';quote()}
  el('closeGuard').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  el('transfer').onsubmit=async e=>{
    e.preventDefault()
    if(busy||send.disabled)return
    const quantity=amount.valueAsNumber
    busy=true
    paint()
    const answer=await shippingPanel.upgrade({county,kind,quantity,id:crypto.randomUUID(),garrison:station?'station':'withdraw'})
    busy=false
    if(answer?.ok){
      feedback.textContent=(station?'Stationed ':'Withdrew ')+quantity+' · '+combatTypes[kind].name+' · '+city().castle.defense+' defense'
      amount.value=1
    }else{
      feedback.textContent=answer?.error||'Check your roster before retrying.'
      shippingPanel.refresh()
    }
    paint()
  }
  return {sync(next){data=next;paint()},open(name){
    county=name
    const c=city()
    if(!c)return
    kind=types.find(k=>c.troops[k]&&freeSlots(c.castle,k))||types.find(k=>c.castle.stationed[k])||types[0]
    dialog.showModal()
    setMode(!c.castle.stationed[kind]||!!(c.troops[kind]&&freeSlots(c.castle,kind)))
    dialog.scrollTop=0
    shippingPanel.refresh()
  }}
})()

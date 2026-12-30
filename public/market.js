const marketPanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('market'),city=el('tradeCity'),goods=el('offerGood'),vehicle=el('offerVehicle')
  const qty=el('offerQty'),price=el('offerPrice'),form=el('offerForm'),list=el('lots')
  const filter=el('filterGood'),status=el('marketFeedback'),tabs=[el('browseLots'),el('sellLots'),el('myLots'),el('tradeRoutes')]
  let data,tab=0,busy=false
  const fmt=n=>n.toLocaleString('en-US')
  const owned=()=>data?.cities.filter(c=>c.mine)||[]
  const here=()=>owned().find(c=>c.county===city.value)
  const count=(v,n)=>n+' '+v+(n===1?'':'s')
  const fleets=(v,n)=>count(v,convoySize(v,n))
  const timer=s=>(s>=60?Math.floor(s/60)+'m ':'')+s%60+'s'
  const node=(tag,text,cls='')=>{
    const n=document.createElement(tag)
    n.textContent=text
    n.className=cls
    return n
  }
  for(const good of freightGoods){
    goods.add(new Option(good,good))
    filter.add(new Option(good,good))
  }
  function capacity(c){
    const v=vehicle.value
    return Math.min(c.stock[goods.value],c.availableFleet[v]*shippingPanel.vehicles[v].capacity,1000000)
  }
  function quote(){
    const c=here()
    if(!c)return
    const n=qty.valueAsNumber,p=price.valueAsNumber,v=vehicle.value,max=capacity(c)
    const valid=n>=1&&n<=max&&Number.isInteger(n)&&Number.isInteger(p)&&p>=1&&p<=1000000
    qty.max=Math.max(1,max)
    el('postOffer').disabled=busy||!valid
    el('offerQuote').textContent=fmt(c.stock[goods.value])+' '+goods.value+' in stock · Max '+fmt(max)+' to sell. '+
      (!max?'Choose goods and transport with available capacity.':!valid?'Enter a valid quantity and total price.':
      'Reserves '+fleets(v,n)+' · '+(p/n).toLocaleString('en-US',{maximumSignificantDigits:4})+' Gold per unit.')
  }
  function offerRow(lot,c){
    const size=convoySize(lot.vehicle,lot.amount)
    const article=node('article','','lot')
    const icon=node('i','','item '+lot.good.toLowerCase())
    const desc=node('div','')
    const label=node('b',fmt(lot.amount)+' '+lot.good)
    label.append(node('strong',' · '+fmt(lot.price)+' Gold'))
    desc.append(label,node('small',lot.name+' · '+lot.county))
    const action=node('button',lot.mine?'Cancel':'Accept',lot.mine?'':'goldBtn')
    const time=c&&!lot.mine?shippingPanel.marketTime(lot,c):0
    const reason=lot.mine?'':!c?'Found a city first':!time?'Requires a different coastal county':
      c.availableFleet[lot.vehicle]<size?'Not enough free '+lot.vehicle+'s':
      c.treasury.balance<lot.price?'Need '+fmt(lot.price-c.treasury.balance)+' more Gold':
      c.storehouse.capacity-c.stock[lot.good]-c.reserved[lot.good]<lot.amount?'Not enough storage':''
    desc.append(node('small',fleets(lot.vehicle,lot.amount)+(lot.mine?' reserved':time?' · '+timer(time)+' to delivery':'')+
      ' · '+(lot.price/lot.amount).toLocaleString('en-US',{maximumSignificantDigits:4})+' Gold/unit'))
    if(reason)desc.append(node('small',reason,'lotWarning'))
    action.disabled=busy||!!reason
    action.setAttribute('aria-label',action.textContent+' '+lot.amount+' '+lot.good+' for '+lot.price+' Gold')
    action.onclick=()=>order({market:lot.mine?'cancel':'accept',county:lot.mine?lot.county:c.county,id:lot.id},
      lot.mine?'Offer canceled. Goods and transport released.':'Purchased '+lot.amount+' '+lot.good+' for '+lot.price+' Gold. Choose an escort below.')
    article.append(icon,desc,action)
    return article
  }
  const board=el('routeBoard')
  let tickRoutes=[]
  setInterval(()=>{if(dialog.open&&tab===3)for(const tick of tickRoutes)tick()},1000)
  function showRoutes(c){
    // Keep the editor mounted while a quantity is being typed.
    const signature=JSON.stringify([c?.county,c?.convoys,c?.troops,c?.availableFleet,c?.stock,c?.reserved,c?.storehouse,c?.upkeep,c?.rates,c?.bonus,busy])
    if(board.dataset.state===signature){for(const tick of tickRoutes)tick();return}
    board.dataset.state=signature
    tickRoutes=[]
    const routes=c?.convoys||[],sight=c?lookout(c):0
    const top=node('div','','routeHeading')
    top.append(node('b','Convoy watch'),node('span','Scouting '+sight+'/10'))
    const children=[top]
    for(const role of ['escort','raid']){
      const guard=role==='escort'
      const rows=routes.filter(s=>s.role===role)
      children.push(node('h4',(guard?'Your trade & guild':'Spotted by scouts')+' · '+rows.length))
      if(!rows.length)children.push(node('p',!c?'Select a city to manage routes.':guard?'No shipments to escort. Buy goods or send a delivery from Transport.':
        !sight?'Keep a scout in your field reserve to find rival shipments.':'No rival shipments in range. Check back while other cities trade.','routeEmpty'))
      for(const s of rows)children.push(routeRow(c,s))
    }
    // Preserve the active controls during background refreshes.
    const focus=board.contains(document.activeElement)?document.activeElement:null
    const pos=board.scrollTop
    board.replaceChildren(...children)
    board.scrollTop=pos
    if(focus?.isConnected)focus.focus({preventScroll:true})
  }
  function routeRow(c,s){
    const raid=s.role==='raid',sea=s.vehicle==='caravel',net=shippingPanel.net
    const rowKey=c.county+'/'+s.id+'/'+s.role
    const old=Array.from(board.querySelectorAll('article')).find(r=>r.dataset.key===rowKey)
    const row=old||node('article','','convoy')
    row.dataset.key=rowKey
    const head=node('div','','routeTop'),pic=node('img',''),summary=node('div',''),eta=node('strong','')
    pic.src=s.vehicle+'.webp'
    pic.alt=sea?'Caravel':'Wagon'
    summary.append(node('b',s.origin+' → '+s.destination),node('small',s.fromName+' → '+s.toName))
    head.append(pic,summary,eta)
    const meta=node('div','','routeMeta')
    meta.append(node('i','','item '+s.good.toLowerCase()),node('b',fmt(s.amount)+' '+s.good),node('span',
      (s.guard===null?'Escort unknown':s.guard+' defense')+(s.engaged?' · Under attack':s.posted?' · '+s.posted+' sent':raid?'':s.own?' · Yours':' · Guild')))
    const hint=node('p','','routeHint')
    const controls=node('div','','routeControls')
    const unit=old?.querySelector('select')||node('select',''),qty=old?.querySelector('input')||node('input','')
    const go=old?.querySelector('button')||node('button',raid?'Raid':'Escort','goldBtn')
    unit.setAttribute('aria-label','Unit for '+s.destination)
    qty.setAttribute('aria-label','Quantity for '+s.destination)
    qty.type='number'
    qty.inputMode='numeric'
    qty.min=1
    if(!old)qty.value=1
    const kinds=Object.keys(combatTypes).filter(k=>convoyUnit(k,s.vehicle)&&c.troops[k]>0)
    kinds.sort((a,b)=>raid?combatTypes[b].speed-combatTypes[a].speed:convoyPower(b,s.role)-convoyPower(a,s.role))
    if(!kinds.length){
      hint.textContent=sea?'Build a warship at a coastal Dockyard or withdraw one from the fort.':'Train field troops or withdraw soldiers from the fort. Cannons cannot join convoy duty.'
    }else{
      const selected=unit.value
      const roster=kinds.map(k=>k+':'+c.troops[k]).join(',')
      if(unit.dataset.roster!==roster){
        unit.replaceChildren(...kinds.map(k=>new Option(combatTypes[k].name+' · '+c.troops[k],k)))
        unit.dataset.roster=roster
      }
      if(kinds.includes(selected))unit.value=selected
      controls.append(unit,qty,go)
    }
    const load=raid?raidCapacity(c,s,net):0
    function quote(){
      const left=Math.max(0,Math.ceil(s.arrival-shippingPanel.now()))
      eta.textContent=left?timer(left):'Arrived'
      if(!kinds.length)return
      const k=unit.value,n=qty.valueAsNumber
      const march=convoyMarch(net,c,s,k)
      const power=convoyPower(k,s.role)*n
      qty.max=c.troops[k]
      const warning=!left?'Delivery complete.':!Number.isInteger(n)||n<1||n>c.troops[k]?'Choose 1–'+c.troops[k]+' units.':
        march===null||march>=left?'Too far to reach before delivery. Select a closer city or faster unit.':
        raid&&!load?'Free up '+s.vehicle+' capacity and space for '+s.good+'.':supplyWarning(c,k)
      const reach=march?' · '+timer(march)+' to reach':''
      hint.textContent=warning||(raid?power+' attack · Up to '+load+' goods · '+fleets(s.vehicle,load)+(s.guard!==null&&s.guard>=2*power?' · Wipeout risk':s.guard!==null&&s.guard>=power?' · Outmatched':''):'+'+power+' defense · Guards stay until the return trip ends')+reach
      go.disabled=busy||!!warning
      unit.disabled=qty.disabled=busy
    }
    go.onclick=()=>{quote();if(!go.disabled)order({convoy:s.role,shipment:s.id,county:c.county,kind:unit.value,quantity:qty.valueAsNumber,id:crypto.randomUUID()},
      (raid?'Raid launched.':'Escort dispatched.')+' Track the return at the Mayor’s Desk under Marches.')}
    unit.onchange=()=>{qty.value=1;quote()}
    qty.oninput=quote
    row.replaceChildren(head,meta,controls,hint)
    tickRoutes.push(quote)
    quote()
    return row
  }
  function paint(prefer=city.value){
    if(!dialog.open)return
    const cities=owned()
    city.replaceChildren(...cities.map(c=>new Option(c.name+' · '+c.county,c.county)))
    if(cities.some(c=>c.county===prefer))city.value=prefer
    if(!cities.length)city.add(new Option(data?'No city founded':'Loading…',''))
    const c=here()
    el('tradeStock').textContent=c?fmt(c.treasury.balance)+' Gold  ·  '+count('wagon',c.availableFleet.wagon)+' and '+count('caravel',c.availableFleet.caravel)+' free':data?'Found a city to start trading.':'Loading market…'
    tabs.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(tab===i)))
    city.disabled=busy||!c
    el('reloadMarket').disabled=busy
    el('sellLots').disabled=!c
    form.hidden=tab!==1||!c
    list.hidden=tab===1||tab===3
    board.hidden=tab!==3
    el('lotFilter').hidden=tab!==0
    if(tab===3){
      showRoutes(c)
      el('marketRule').textContent='Rangers and Light Scout Cavalry reveal escort strength. One raid per trip can take up to half the cargo. Beat the escort at delivery to win. Defense twice your attack wipes out your raiders.'
      return
    }
    if(!form.hidden){
      vehicle.options[1].disabled=!shippingPanel.coastal(c.county)
      if(vehicle.selectedOptions[0]?.disabled)vehicle.value='wagon'
      for(const field of [goods,qty,price,vehicle])field.disabled=busy
      quote()
    }else{
      const offers=(data?.offers||[]).filter(m=>tab===2?m.mine:!m.mine&&(!filter.value||filter.value===m.good))
      offers.sort((a,b)=>a.good.localeCompare(b.good)||a.price/a.amount-b.price/b.amount)
      el('lotCount').textContent=offers.length+(offers.length===1?' offer':' offers')
      list.replaceChildren(...offers.map(m=>offerRow(m,c)))
      if(!offers.length)list.append(node('p',!data?'Loading offers…':tab===2?'You have no open offers.':filter.value?'No offers for '+filter.value+'.':'No goods for sale yet. Post the first offer.','marketEmpty'))
    }
    el('marketRule').textContent=tab===0?'Accept buys the full lot. The seller receives all Gold on delivery. Raiders can steal up to half the cargo. Send guards from Routes.':
      'Offers reserve goods and transport. A siege can loot unsold goods and cancel affected listings. Both cities need matching capacity. Caravels require two different coastal counties.'
  }
  async function order(payload,notice){
    if(busy)return
    busy=true
    status.textContent='Submitting…'
    paint()
    const response=await shippingPanel.upgrade(payload)
    busy=false
    if(response?.ok){
      if(payload.market==='post')tab=2
      if(payload.market==='accept')tab=3
      status.textContent=notice
    }else{
      status.textContent=response?.error||'Refresh the market to check this order.'
      shippingPanel.refresh()
    }
    paint()
    status.scrollIntoView({block:'nearest'})
  }
  form.onsubmit=e=>{
    e.preventDefault()
    if(!here()||el('postOffer').disabled)return
    order({market:'post',county:city.value,good:goods.value,vehicle:vehicle.value,amount:qty.valueAsNumber,price:price.valueAsNumber,id:crypto.randomUUID()},'Offer posted. The lot and transport are reserved.')
  }
  form.oninput=quote
  for(const input of [city,filter])input.onchange=()=>{status.textContent='';paint()}
  tabs.forEach((btn,i)=>btn.onclick=()=>{if(!busy){tab=i;status.textContent='';paint();shippingPanel.refresh()}})
  el('reloadMarket').onclick=()=>{status.textContent='';shippingPanel.refresh()}
  el('closeMarket').onclick=()=>dialog.close()
  el('marketTab').onclick=()=>{
    dialog.showModal()
    tab=0
    filter.value=''
    status.textContent=''
    paint(shippingPanel.county())
    shippingPanel.refresh()
  }
  function openRoutes(county){
    dialog.showModal()
    tab=3
    status.textContent=''
    paint(county)
    shippingPanel.refresh()
  }
  return {openRoutes,sync(next){data=next;paint()}}
})()

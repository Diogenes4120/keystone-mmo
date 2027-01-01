const marketPanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('market'),city=el('tradeCity'),picker=cargoPicker(el('offerGoods')),vehicle=el('offerVehicle')
  const price=el('offerPrice'),form=el('offerForm'),list=el('lots')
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
  for(const good of freightGoods)filter.add(new Option(good,good))
  function quote(){
    const c=here()
    if(!c)return
    const {amount,cargo,summary,error}=picker.quote(c,vehicle.value,busy)
    const p=price.valueAsNumber
    const priced=Number.isSafeInteger(p)&&p>=1&&p<=1000000
    el('postOffer').disabled=busy||!!error||!priced
    el('offerQuote').textContent=summary+'\n'+(error||(!priced?'Enter a whole Gold price for the lot.':
      fmt(p)+' Gold total · '+(p/amount).toLocaleString('en-US',{maximumSignificantDigits:4})+' Gold per unit on average'))
    return cargo
  }
  function offerRow(lot,c){
    const size=convoySize(lot.vehicle,lot.amount)
    const article=node('article','','lot')
    const items=cargoLines(lot.good,lot.amount),labelText=cargoText(items)
    const desc=node('div','')
    for(const [g,n] of items){
      const line=node('b','','lotLine')
      line.append(node('i','','item '+g.toLowerCase()),node('span',fmt(n)+' '+g))
      desc.append(line)
    }
    desc.append(node('strong',fmt(lot.price)+' Gold total'),node('small',lot.name+' · '+lot.county))
    const action=node('button',lot.mine?'Cancel':'Accept',lot.mine?'':'goldBtn')
    const time=c&&!lot.mine?shippingPanel.marketTime(lot,c):0
    const reason=lot.mine?'':!c?'Found a city first':!time?'Requires a different coastal county':
      c.availableFleet[lot.vehicle]<size?'Not enough free '+lot.vehicle+'s':
      c.treasury.balance<lot.price?'Need '+fmt(lot.price-c.treasury.balance)+' more Gold':
      items.some(([g,n])=>c.storehouse.capacity-c.stock[g]-c.reserved[g]<n)?'Not enough storage':''
    desc.append(node('small',fleets(lot.vehicle,lot.amount)+(lot.mine?' reserved':time?' · '+timer(time)+' to delivery':'')+
      ' · '+(lot.price/lot.amount).toLocaleString('en-US',{maximumSignificantDigits:4})+' Gold/unit'+(items.length>1?' avg.':'')))
    if(reason)desc.append(node('small',reason,'lotWarning'))
    action.disabled=busy||!!reason
    action.setAttribute('aria-label',action.textContent+' '+labelText+' for '+lot.price+' Gold')
    action.onclick=()=>order({market:lot.mine?'cancel':'accept',county:lot.mine?lot.county:c.county,id:lot.id},
      lot.mine?'Offer canceled. Goods and transport released.':'Purchased '+labelText+' for '+lot.price+' Gold. Choose an escort below.')
    article.append(desc,action)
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
    for(const [g,n] of cargoLines(s.good,s.amount))meta.append(node('i','','item '+g.toLowerCase()),node('b',fmt(n)+' '+g))
    meta.append(node('span',
      (s.guard===null?'Escort unknown':s.guard+' defense')+(s.engaged?' · Under attack':s.posted?' · '+s.posted+' sent':raid?'':s.own?' · Yours':' · Guild')))
    const hint=node('p','','routeHint')
    const controls=old?.querySelector('.patrol')||node('details','','patrol')
    if(!old){
      const roster=node('div','')
      const kinds=Object.keys(combatTypes).filter(k=>convoyUnit(k,s.vehicle))
      controls.picker=forcePicker(roster,kinds)
      controls.append(node('summary',raid?'Choose raiders':'Choose escorts'),roster)
    }
    const picker=controls.picker
    picker.sync(c,busy)
    const go=node('button',raid?'Raid':'Escort','goldBtn')
    const load=raid?raidCapacity(c,s,net):0
    function quote(){
      const left=Math.max(0,Math.ceil(s.arrival-shippingPanel.now()))
      eta.textContent=left?timer(left):'Arrived'
      const {error,seconds:march,power,quantity}=patrolPlan(picker.read(),c,net,s)
      const warning=!left?'Delivery complete.':error||(march>=left?'Too far to reach before delivery. Select a closer city or faster units.':
        raid&&!load?'Free up '+s.vehicle+' capacity and storage for the loot.':'')
      const reach=march?' · '+timer(march)+' to reach':''
      hint.textContent=warning||(raid?power+' attack · Up to '+load+' goods · '+fleets(s.vehicle,load)+(s.guard!==null&&s.guard>=2*power?' · Wipeout risk':s.guard!==null&&s.guard>=power?' · Outmatched':''):'+'+power+' defense · Guards stay until the return trip ends')+reach
      go.disabled=busy||!!warning
      go.textContent=(raid?'Raid':'Escort')+(quantity?' · '+quantity:'')
    }
    go.onclick=async()=>{
      quote()
      if(go.disabled)return
      const ok=await order({convoy:s.role,shipment:s.id,county:c.county,units:picker.read(),id:crypto.randomUUID()},
        (raid?'Raid launched.':'Escort dispatched.')+' Track the return at the Mayor’s Desk under Marches.')
      if(ok){picker.reset();controls.open=false;controls.oninput()}
    }
    controls.oninput=quote
    const line=node('div','','routeControls')
    line.append(hint,go)
    row.replaceChildren(head,meta,controls,line)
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
      for(const field of [price,vehicle])field.disabled=busy
      quote()
    }else{
      const offers=(data?.offers||[]).filter(m=>tab===2?m.mine:!m.mine&&(!filter.value||cargoLines(m.good,m.amount).some(([g])=>g===filter.value)))
      offers.sort((a,b)=>cargoLines(a.good,a.amount)[0][0].localeCompare(cargoLines(b.good,b.amount)[0][0])||a.price/a.amount-b.price/b.amount)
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
      if(payload.market==='post'){picker.reset();tab=2}
      if(payload.market==='accept')tab=3
      status.textContent=notice
    }else{
      status.textContent=response?.error||'Refresh the market to check this order.'
      shippingPanel.refresh()
    }
    paint()
    status.scrollIntoView({block:'nearest'})
    return response?.ok
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const cargo=quote()
    if(!cargo||el('postOffer').disabled)return
    order({market:'post',county:city.value,cargo,vehicle:vehicle.value,price:price.valueAsNumber,id:crypto.randomUUID()},'Offer posted. The lot and transport are reserved.')
  }
  form.oninput=quote
  for(const input of [city,filter])input.onchange=()=>{if(input===city)picker.reset();status.textContent='';paint()}
  tabs.forEach((btn,i)=>btn.onclick=()=>{if(!busy){tab=i;status.textContent='';paint();shippingPanel.refresh()}})
  el('reloadMarket').onclick=()=>{status.textContent='';shippingPanel.refresh()}
  el('closeMarket').onclick=()=>dialog.close()
  el('marketTab').onclick=()=>{
    picker.reset()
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

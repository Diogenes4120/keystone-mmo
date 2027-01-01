const shippingPanel = (() => {
  const el=id=>document.getElementById(id)
  const net=createTravel(atlas),coastal=net.isCoastal
  const dialog=el('shipping'),form=el('cargo'),dest=el('destination'),picker=cargoPicker(el('shipGoods'))
  const send=el('dispatch'),message=el('shipMessage')
  let county,mode='wagon',data,busy=false,serial=0,delay=0,scale=1,icons=[],nextRefresh=0,retryAfter=0
  const now=()=>Date.now()/1000+delay
  const own=()=>data?.cities.find(c=>c.mine&&c.county===county)
  const key=c=>c.county+'|'+c.slot
  const pair=()=>localPair(data?.cities,county)
  let localDestination=''
  const target=()=>data?.cities.find(c=>key(c)===dest.value)
  const active=t=>t.homeAt>now()
  const phase=t=>!active(t)?'Delivered':now()<t.arrival?time(t.arrival-now())+' to delivery':time(t.homeAt-now())+' to home'
  const progress=t=>(now()-t.departure)/(t.homeAt-t.departure)
  const relevant=t=>(t.origin===county&&t.outgoing)||(t.destination===county&&t.incoming)
  function availability(vehicle){
    const underway=data?.trips.filter(t=>((t.outgoing&&t.origin===county)||(t.price&&t.incoming&&t.destination===county))&&t.vehicle===vehicle&&active(t))||[]
    const total=own()?.fleet[vehicle]??0
    return {total,ready:own()?.availableFleet[vehicle]??0,first:underway.sort((a,b)=>a.homeAt-b.homeAt)[0]}
  }
  function time(seconds){
    const s=Math.max(0,Math.ceil(seconds))
    return (s>=60?Math.floor(s/60)+'m ':'')+s%60+'s'
  }
  function options(select,items){
    const old=select.value
    select.replaceChildren(...items.map(([id,title])=>new Option(title,id)))
    if(items.some(([id])=>id===old))select.value=old
  }
  function select(name){
    county=name
    el('transportIcon').src=coastal(name)?'caravel.webp':'wagon.webp'
    el('speedBonus').textContent=coastal(name)?'+10% sea speed':'+10% land speed'
    badge()
  }
  function badge(){
    const count=data?.trips.filter(t=>relevant(t)&&active(t)).length
    const button=el('transport')
    if(count)button.dataset.active=count
    else delete button.dataset.active
  }
  function localTarget(holdings){
    return holdings?key(county===holdings.city.county?holdings.count:holdings.city):''
  }
  function chooseLocal(from,to){
    if(localDestination===key(to)&&county===from.county)return
    county=from.county
    mode='wagon'
    localDestination=key(to)
    picker.reset()
    message.textContent=''
    paint()
  }
  el('toCount').onclick=()=>{const p=pair();if(p&&!busy)chooseLocal(p.city,p.count)}
  el('toCity').onclick=()=>{const p=pair();if(p&&!busy)chooseLocal(p.count,p.city)}
  function showDirection(){
    el('toCount').setAttribute('aria-pressed',String(!!localDestination&&!seatRole(county)))
    el('toCity').setAttribute('aria-pressed',String(!!localDestination&&seatRole(county)==='Count'))
  }
  function estimate(){
    const current=own(), to=target()
    const local=!!localDestination&&to?.mine
    const route=to&&net.route(county,to.county,mode,current?.bonus)
    const {ready,first}=availability(mode)
    const {cargo,summary,error}=picker.quote(current,mode,busy,to)
    if(local&&route)el('terrain').textContent='Local wagon · '+time(route.seconds)+' to delivery · '+time(2*route.seconds)+' round trip'
    el('loadLimit').textContent=summary
    el('duration').textContent=error||(local?'To '+(to.role?'your Count seat':to.name):route?time(route.seconds)+' to delivery · '+time(2*route.seconds)+' round trip':'')
    send.textContent=busy?'Sending…':!ready&&first?'Next '+mode+' ready in '+time(first.homeAt-now()):!ready?'Reserved for trade or raids':local?'Transfer by wagon':'Send cargo'
    send.disabled=busy||!ready||!route||!!error
    return cargo
  }
  function paint(){
    badge()
    if(!dialog.open)return
    const city=own(),sea=coastal(county),holdings=pair()
    el('localTransfer').hidden=!holdings
    el('toCount').disabled=el('toCity').disabled=busy
    if(localDestination&&!holdings){
      picker.reset()
      dest.value=''
      el('shipPrompt').hidden=false
      el('shipPrompt').textContent='Your holdings changed. Reopen Transport to choose a destination.'
      el('portTitle').textContent=''
      el('terrain').textContent=''
      el('shipments').replaceChildren()
      el('wagon').disabled=el('caravel').disabled=true
      form.hidden=true
      return
    }
    const heading=city?city.name+' · ':''
    el('portTitle').textContent=holdings?'From '+heading+baseCounty(county)+' County':heading+county+(seatRole(county)?'':' County')
    for(const v of Object.keys(net.vehicles)){
      el(v).setAttribute('aria-pressed',String(v===mode))
      el(v).disabled=busy||(v==='caravel'&&!sea)
      const {ready,total}=availability(v)
      el(v).querySelector('small').textContent=v==='caravel'&&!sea?'Coastal only':
        (city?ready+'/'+total+' ready\n':'')+net.vehicles[v].capacity+' units'
    }
    el('terrain').textContent=!sea?'Landlocked · Wagons travel 10% faster.':mode==='caravel'?'Coastal · Caravels sail 10% faster to other coastal counties.':'Coastal · Wagons travel at normal speed. Caravels get +10%.'
    if(city?.bonus&&mode==='wagon')el('terrain').textContent+=' Title · +'+(city.bonus*100)+'% land speed.'
    showDirection()
    const destinations=(data?.cities||[]).filter(c=>c.county!==county&&(mode==='wagon'||baseCounty(c.county)!==baseCounty(county)&&coastal(c.county)))
    const home=data?.cities.find(c=>c.mine&&!c.role)
    const allow=!!city&&destinations.length>0
    el('shipPrompt').textContent=!data?'Loading cities…':!city?'Build a city in this county to send goods.':!destinations.length?
        (mode==='caravel'?'A caravel needs a city in another coastal county.':'No other holdings are available for delivery yet.'):''
    el('shipPrompt').hidden=allow
    el('buildFirst').hidden=!data||!!city||!!home||data.cities.filter(c=>c.county===county).length===5
    if(data&&!city&&el('buildFirst').hidden)el('shipPrompt').textContent=home?'Select your city in '+home.county+' County to send goods.':'This county is full. Choose a county with a vacant holding.'
    form.hidden=!allow
    if(allow){
      options(dest,destinations.sort((a,b)=>b.mine-a.mine).map(c=>[key(c),c.name+' · '+c.county+(c.mine?' (yours)':' #'+c.slot)]))
      if(localDestination)dest.value=localDestination
      estimate()
    }
    const history=el('shipments')
    history.replaceChildren()
    const items=data?.trips.filter(relevant)||[]
    for(const t of [...items.filter(active),...items.filter(t=>!active(t)).slice(0,3)]){
      const row=document.createElement('div')
      row.className='trip'
      row.innerHTML='<div><span></span><b></b></div><p></p><progress max="1"></progress>'
      row.querySelector('span').textContent=convoySize(t.vehicle,t.amount)+' × '+net.vehicles[t.vehicle].name+' · '+cargoText(cargoDelivered(t.good,t.amount,t.stolen))+(t.stolen?' · '+t.stolen+' stolen':'')+(t.price?' · '+t.price+' Gold':'')
      row.querySelector('p').textContent=t.origin===county&&t.outgoing?'To '+t.toName+' · '+t.destination:'From '+t.fromName+' · '+t.origin
      row.querySelector('b').textContent=phase(t)
      row.querySelector('progress').hidden=!active(t)
      row.querySelector('progress').value=progress(t)
      history.append(row)
    }
  }

  function drawTrips(){
    el('journeys')?.remove()
    const ns='http://www.w3.org/2000/svg',group=document.createElementNS(ns,'g')
    group.id='journeys'
    group.setAttribute('pointer-events','none')
    el('map').append(group)
    icons=[]
    for(const t of data.trips.filter(active)){
      const route=net.route(t.origin,t.destination,t.vehicle)
      if(!route||baseCounty(t.origin)===baseCounty(t.destination))continue
      const path=document.createElementNS(ns,'path')
      path.setAttribute('d','M'+route.points.join(' L'))
      const icon=document.createElementNS(ns,'image')
      icon.setAttribute('href',t.vehicle+'.webp')
      group.append(path,icon)
      icons.push({path,icon,t,length:path.getTotalLength()})
    }
    move()
  }
  function move(){
    for(const {path,icon,t,length} of icons){
      const fraction=Math.max(0,1-Math.abs(1-2*progress(t)))
      const point=path.getPointAtLength(fraction*length), size=34/scale
      icon.setAttribute('width',size)
      icon.setAttribute('height',size)
      icon.setAttribute('x',point.x-size/2)
      icon.setAttribute('y',point.y-size/2)
    }
  }
  async function refresh(order,upgrade=false){
    if(busy)return
    const spying=!!order?.spy
    const token=++serial
    if(order){
      busy=true
      for(const elem of [dest,el('closeShipping')])elem.disabled=true
      message.textContent=''
      paint()
    }
    try{
      const response=await keystoneAccount.request(upgrade?'/api/town-hall':'/api/transport',order?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(order)}:{cache:'no-store'})
      const result=await response.json()
      if(token!==serial)return
      if(result.needsProfile)playerCard.open()
      if(result.cities){
        data=result
        cityPanel.sync(data.cities)
        delay=result.now-Date.now()/1000
        playerCard.sync(data.cities)
        realmChat.sync(data.community)
        rulerPanel.sync(data.community?.rulers)
        councilPanel.sync(data)
        townHall.sync(data.cities)
        spyPanel.sync(data)
        siegePanel.sync(data.cities)
        guardPanel.sync(data)
        guildPanel.sync(data)
        holdingsPanel.sync(data)
        marketPanel.sync(data)
        drawTrips()
        if(!order&&message.dataset.failed==='1')message.textContent=''
        message.dataset.failed='0'
      }
      if(upgrade||spying)return response.ok?{ok:true,battle:result.battle}:{error:result.error}
      if(!response.ok){
        spyPanel.unavailable()
        message.textContent=result.error||'Could not load transport.'
        message.dataset.failed='1'
        if(response.status===401){data=null;townHall.sync(null);spyPanel.sync(null);guildPanel.sync(null);guardPanel.sync(null);holdingsPanel.sync(null)}
      }else if(order){
        message.textContent=cargoText(Object.entries(order.cargo))+' sent to '+(data.cities.find(c=>c.county===order.destination&&c.slot===order.recipient)?.name||order.destination)+'.'
        picker.reset()
      }
    }catch{
      if(token!==serial)return
      if(spying)return {error:'Could not confirm the mission. Reopen Spy to check.'}
      if(order?.council==='world')return {error:'Could not confirm delivery. Check World Chat before resending.'}
      if(order?.market)return {error:'Could not confirm your order. Refresh the market before retrying.'}
      if(upgrade)return {error:'Could not confirm your order. Reopen City Center to check.'}
      spyPanel.unavailable()
      townHall.unavailable()
      message.dataset.failed='1'
      message.textContent=order?'Could not confirm dispatch. Reopen Transport to check.':'Could not refresh transport. Reopen to retry.'
    }finally{
      if(token===serial){
        nextRefresh=Date.now()+(data?.cities.some(c=>c.mine)||el('market').open||el('world').open?5000:30000)
        busy=false
        for(const elem of [dest,el('closeShipping')])elem.disabled=false
        paint()
        if(!data)el('shipPrompt').textContent=''
      }
    }
  }
  el('transport').onclick=()=>{
    const holdings=pair()
    localDestination=localTarget(holdings)
    dest.value=''
    mode=!holdings&&coastal(county)?'caravel':'wagon'
    if(data&&!data.cities.some(c=>baseCounty(c.county)!==baseCounty(county)&&coastal(c.county)))mode='wagon'
    message.textContent=''
    picker.reset()
    dialog.showModal()
    paint()
    refresh()
  }
  dialog.addEventListener('close',()=>{if(seatRole(county))select(baseCounty(county))})
  el('manageConvoys').onclick=()=>{const current=county;dialog.close();marketPanel.openRoutes(current)}
  el('closeShipping').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  el('buildFirst').onclick=()=>{dialog.close();el('cityButton').click()}
  for(const v of Object.keys(net.vehicles))el(v).onclick=()=>{
    if(mode!==v){
      mode=v
      localDestination=v==='wagon'?localTarget(pair()):''
      picker.reset()
    }
    message.textContent=''
    paint()
  }
  dest.onchange=()=>{
    localDestination=pair()&&target()?.mine?dest.value:''
    paint()
  }
  form.oninput=()=>{message.textContent='';estimate()}
  form.onsubmit=e=>{
    e.preventDefault()
    if(form.hidden)return
    const cargo=estimate()
    if(send.disabled)return
    const to=target()
    refresh({id:crypto.randomUUID(),origin:county,destination:to.county,recipient:to.slot,
      cargo,vehicle:mode,ownTransfer:!!to.mine})
  }
  window.addEventListener('pageshow',()=>refresh())
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
  setInterval(()=>{
    if(document.hidden||busy||!data)return
    const finished=data.cities.some(c=>c.incoming?.some(w=>w.arrival<=now())||c.mine&&Object.values(c.pending).some(end=>end<=now()))
    const changed=t=>[t.arrival,t.homeAt].some(end=>end>data.now&&end<=now())
    if((finished||data.trips.some(changed))&&Date.now()>=retryAfter){
      retryAfter=Date.now()+4500
      refresh()
    }else if(Date.now()>=nextRefresh&&(dialog.open||el('world').open||el('countyMap').open||el('guild').open||el('market').open||data.cities.some(c=>c.mine)))refresh()
    if(data.trips.some(active)){
      move()
      if(dialog.open&&data.trips.some(relevant)){
        const entries=[...el('shipments').children]
        const trips=data.trips.filter(t=>relevant(t)&&active(t))
        trips.forEach((t,i)=>{
          if(!entries[i])return
          entries[i].querySelector('b').textContent=phase(t)
          entries[i].querySelector('progress').value=progress(t)
        })
        if(!form.hidden)estimate()
      }
    }
  },1000)
  return {net,marketTime:(lot,city)=>marketRoute(net,lot.county,city.county,lot.vehicle,lot.bonus,city.bonus),openEstate(key){county=key;el('transport').click()},select,coastal,now,neighbors:net.neighbors,spy:order=>refresh(order),plan:(from,to,kind)=>spyPlan(net,from,to,kind,data?.cities.find(c=>c.mine&&c.county===from)?.bonus),county:()=>county,vehicles:net.vehicles,refresh:()=>refresh(),upgrade:order=>refresh(order,true),rescale(k){scale=k;move()}}
})()

const mayorsDesk=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('desk'),city=el('deskCity'),day=el('deskDay'),content=el('deskContent')
  const tabs=[...el('deskTabs').children]
  let state,report,tab=0,serial=0,followToday=true
  const fmt=n=>n.toLocaleString('en-US')
  const composition=m=>m.units?Object.entries(m.units).map(([k,n])=>fmt(n)+' '+unitName(k,n)).join(' · '):
    fmt(m.quantity)+' '+(m.kind==='guild'?'guild troops':unitName(m.kind,m.quantity))
  const unitName=(kind,n)=>n===1?({cannons:'Cannon',rangers:'Ranger',dragoons:'Dragoon'}[kind]||combatTypes[kind].name):
    ({frigate:'Frigates',lineShip:'Ships of the Line'}[kind]||combatTypes[kind].name)
  const localTime=t=>new Date(t*1000).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})
  const html=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const icon=g=>'<i class="item '+g.toLowerCase()+'" aria-hidden="true"></i>'
  const empty=message=>'<p class="deskEmpty">'+message+'</p>'
  function heading(title,subtitle){
    return '<div class="deskHeading"><h3>'+title+'</h3><span>'+subtitle+'</span></div>'
  }
  function production(){
    const total=Object.values(report.output).reduce((a,b)=>a+b,0)
    const used=freightGoods.filter(g=>report.upkeep[g]>0)
    const expense=used.length?heading('Army upkeep','Supplies used')+
      '<div class="productionGrid">'+used.map(g=>'<div>'+icon(g)+g+'<b>−'+fmt(report.upkeep[g])+'</b></div>').join('')+
      '</div><p class="deskNote">Includes this city’s garrison, field reserve and troops away on missions.</p>':''
    const shortage=report.day===report.today?fortSupplyNotice(state?.cities.find(c=>c.mine&&c.county===report.county)?.castle):''
    const {earned,spent,balance}=report.gold
    const t=report.tax
    const levies=t&&(t.paidRate||t.receivedRate||t.Count||t.King||t.received)?
      '<p class="deskNote">Included in totals · Count −'+fmt(t.Count)+' · King −'+fmt(t.King)+' · Taxes collected +'+fmt(t.received)+' Gold'+
      (report.day===report.today?'<br>Current levies · '+fmt(t.paidRate)+' paid / '+fmt(t.receivedRate)+' received per hour':'')+'</p>':''
    return '<div class="goldReport"><div><i class="coin" aria-hidden="true"></i><b>Gold treasury</b><strong>'+fmt(balance)+' Gold</strong></div>'+
      '<div><span>Earned <b>+'+fmt(earned)+'</b></span><span>Spent <b>'+fmt(spent)+'</b></span></div></div>'+
      levies+(shortage?'<p class="deskNote">'+html(shortage)+'</p>':'')+
      heading('Daily production',fmt(total)+' units')+
      '<div class="productionGrid">'+freightGoods.map(g=>'<div>'+icon(g)+g+'<b>+'+fmt(report.output[g])+'</b></div>').join('')+
      '</div><p class="deskNote">Goods produced locally before spending or shipping. Imports are listed under Trade.</p>'+expense
  }
  function trade(){
    return [true,false].map(incoming=>{
      const rows=report.shipments.filter(m=>incoming?m.destination===report.county&&m.recipient===report.slot:m.origin===report.county&&m.sender===report.slot)
      const total=rows.reduce((a,m)=>a+(incoming&&m.arrival>report.now?0:m.amount-(incoming?m.stolen:0)),0)
      const title=incoming?'Inbound':'Outbound'
      return heading(title,fmt(total)+(incoming?' received':' sent'))+
        (rows.length?rows.sort((a,b)=>incoming?b.arrival-a.arrival:b.departure-a.departure).map(m=>{
          const endpoint=incoming?'From '+m.fromName+' · '+m.origin:'To '+m.toName+' · '+m.destination
          const time=m.arrival>report.now?'In transit · ETA '+localTime(m.arrival):
            incoming?'Arrived '+localTime(m.arrival):'Sent '+localTime(m.departure)+' · Delivered'
          return '<div class="tradeItem">'+icon(cargoLines(m.good,m.amount)[0][0])+'<div><b>'+html(cargoText(cargoDelivered(m.good,m.amount,incoming?m.stolen:0)))+(m.stolen?' · '+fmt(m.stolen)+' stolen':'')+(m.price?' · '+fmt(m.price)+' Gold':'')+'</b><small>'+html(endpoint)+'</small></div><div>'+convoySize(m.vehicle,m.amount)+' × '+shippingPanel.vehicles[m.vehicle].name+'<small>'+time+'</small></div></div>'
        }).join(''):empty('No '+title.toLowerCase()+' shipments.'))
    }).join('')
  }
  function file(m,i){
    const r=m.report
    return '<details class="fieldReport" '+(i===0?'open':'')+'><summary>'+html(m.toName)+' · '+m.destination+'<small>'+localTime(m.returned)+(m.practice?' · Practice':'')+' · '+(m.detected?'Detected':'Unseen')+'</small></summary>'+
      '<div class="intelBody"><p>'+combatTypes[m.kind].name+' · Observed '+localTime(m.observed)+' ET</p>'+
      '<b>'+fmt(r.total)+' in garrison'+(r.defense===undefined?'':' · '+fmt(r.defense)+' defense')+' · '+(r.barracks?'Barracks built':'No Barracks')+'</b>'+
      (r.castle?'<p>Star Castle · Lv. '+r.castle.level+' · '+r.castle.hp+' / '+r.castle.maxHp+' HP · '+(r.castle.hp?'2× defense':'Breached')+'</p>':'')+
      (r.troops?'<div class="intelGrid">'+Object.entries(r.troops).map(([k,v])=>'<span>'+combatTypes[k].name+' <strong>'+fmt(v)+'</strong></span>').join('')+'</div>':'')+
      (r.storehouse?'<p>Storehouse · Lv. '+r.storehouse.level+' · '+fmt(r.storehouse.capacity)+' per good</p>':'')+
      (r.stock?'<h4>Supplies'+(r.levels?' and production buildings':'')+'</h4><div class="intelGrid">'+freightGoods.map((g,j)=>'<span>'+g+' <strong>'+fmt(r.stock[g])+'</strong>'+(r.levels?'<small>'+facilities[j].name+' · Lv. '+r.levels[g]+'</small>':'')+'</span>').join('')+'</div>':'')+'</div></details>'
  }
  function spies(){
    const away=state.intel.active.filter(m=>m.origin===report.county)
    return '<div class="deskHeading"><h3>Spy reports</h3><button id="deskSpy">Send spy ›</button></div>'+
      (report.day===report.today?away.map(m=>'<p class="spyTrip">'+html(m.toName)+' · Expected home '+localTime(m.returned)+' ET</p>').join(''):'')+
      (report.reports.length?report.reports.map(file).join(''):empty('No spies returned on this date.'))+
      heading('Detection alerts',report.alerts.length+' detected')+
      (report.alerts.length?report.alerts.map(m=>'<div class="spyTrip"><span>Spy from '+html(m.fromName)+' · '+m.origin+'</span><b>'+localTime(m.observed)+'</b></div>').join(''):empty('No spies detected in this city.'))
  }
  function clock(value){
    const t=Math.max(0,Math.ceil(value))
    return (t>=3600?Math.floor(t/3600)+'h ':'')+(t>=60?Math.floor(t/60)%60+'m ':'')+t%60+'s'
  }
  const missionNames={siege:'Siege',loot:'Loot',raid:'Trade raid',escort:'Convoy escort',spy:'Spy',defend:'Reinforcements',rally:'Guild siege',assemble:'Rally',wagon:'Wagon',caravel:'Caravel'}
  let dispatching=false,feedback=''
  const source=()=>state?.cities.find(c=>c.mine&&c.county===report?.county)
  function supplyCards(){
    const c=source(),orders=c?.supplies
    if(report.day!==report.today||!orders?.length)return ''
    return heading('Field supplies',c.availableFleet.wagon+(c.availableFleet.wagon===1?' wagon ready':' wagons ready'))+
      '<p class="deskNote">Marching troops carry 2m 30s of supplies. Allied defenders carry 6 hours on station. Send both rations and ammunition to prevent strength dropping as low as 50%.</p>'+
      '<div id="supplyFeedback" role="status">'+html(feedback)+'</div>'+
      orders.map(o=>{
        const kit=fieldSupply(o.quantity,o.escort,shippingPanel.now()-o.start,o.guard,o.delivered)
        const strength=fieldSupply(o.quantity,o.escort,o.deadline-o.start,o.guard,o.delivered)
        const cargo=['Grain','Iron'].map(g=>{
          const left=o.need-o.delivered[g]-o.pending[g]
          const amount=Math.min(left,c.stock[g],shippingPanel.net.vehicles.wagon.capacity*c.availableFleet.wagon)
          const late=shippingPanel.now()+o.seconds>o.deadline
          const status=!left?o.pending[g]?o.pending[g]+' in transit':'Supplied':late?'Too late':!c.availableFleet.wagon?'No free wagon':!amount?'Out of stock':'Send '+amount+' '+g
          return '<button data-load="'+g+'" data-order="'+o.mission+'" data-amount="'+amount+'" '+(dispatching||late||!amount?'disabled':'')+'><span>'+(g==='Grain'?'Rations':'Ammo')+' · '+o.delivered[g]+'/'+o.need+'</span><span>'+status+'</span></button>'
        }).join('')
        return '<article class="supplyCard"><div class="supplyHead"><b>'+composition(o)+(o.escort?' + escorts':'')+' · '+html(o.destination)+'</b><strong>'+Math.floor(kit.scale*100)+'% now</strong></div>'+
          '<progress max="1" value="'+kit.scale+'"></progress><small>'+Math.floor(strength.scale*100)+'% at '+(o.guard?'end of duty':'impact')+' with delivered supplies'+(o.need?' · Wagon ETA '+clock(o.seconds):' · Fully equipped')+'</small>'+
          (o.need?cargo:'')+'</article>'
      }).join('')+'<button id="supplyRoutes">Escort or intercept wagons ›</button>'
  }
  content.addEventListener('click',async e=>{
    if(e.target.closest('#supplyRoutes'))return marketPanel.openRoutes(report.county)
    const b=e.target.closest('[data-load]')
    if(!b||b.disabled||dispatching)return
    const {order,load,amount}=b.dataset
    const county=report.county
    dispatching=true
    feedback='Dispatching…'
    render()
    const res=await shippingPanel.upgrade({id:crypto.randomUUID(),county,supply:order,good:load,amount:Number(amount)})
    dispatching=false
    feedback=res?.ok?amount+' '+load+' dispatched.':res?.error||'Check your latest marches.'
    if(dialog.open&&report?.county===county)render()
  })
  function movements(){
    const rows=report.movements
    return supplyCards()+heading('Marches & caravans',rows.length+' active')+
      (rows.length?rows.map((m,i)=>{
        const group=m.good?html(cargoText(cargoLines(m.good,m.amount))):composition(m)+(m.vehicles?' + '+m.vehicles+' × '+m.vehicle:'')+(m.escort?' + '+(m.cover??m.quantity)+' escorts':'')
        const leg=['siege','loot','rally'].includes(m.type)?'Impact '+localTime(m.arrival)+' ET · '+clock(m.arrival-m.start)+' out':['raid','escort'].includes(m.type)?'Convoy duty':m.type==='assemble'?'Awaiting launch':m.arrival===m.start?'Already stationed':clock(m.arrival-m.start)+' one way'
        return '<article class="marchCard" data-trip="'+i+'"><div><b>'+(m.good?convoySize(m.type,m.amount)+' × ':'')+missionNames[m.type]+' · '+html(m.name)+'</b><strong></strong></div>'+
          '<small>'+group+' → '+html(m.destination)+'</small><progress max="1"></progress>'+
          '<div><span>'+leg+'</span><span>'+(m.type==='assemble'?'Expires':'Due home')+' '+localTime(m.homeAt)+' ET</span></div></article>'
      }).join(''):'<p class="deskEmpty">'+(report.day===report.today?'No active marches or caravans.':'Select today for live marches.')+'</p>')+
      '<p class="deskNote">Times are estimates. Cargo arrives on the outward leg. Only returning units bring reports.</p>'
  }
  let refreshing=false
  function tick(){
    if(!dialog.open||!report||!followToday)return
    const now=shippingPanel.now()
    for(const row of content.querySelectorAll('[data-trip]')){
      const m=report.movements[row.dataset.trip]
      const state=m.type==='assemble'?'Expires':m.type==='defend'&&now>=m.leaveAt?'Returning':
        now<m.arrival?(['siege','loot','rally'].includes(m.type)?'Impact in '+clock(m.arrival-now):'Outbound'):m.type==='defend'?'On guard':'Return leg'
      row.querySelector('strong').textContent=state+' · '+clock(m.homeAt-now)+(m.type==='assemble'?'':' to home')
      row.querySelector('progress').value=(now-m.start)/(m.homeAt-m.start)
    }
    if(!refreshing&&report.movements.some(m=>m.homeAt<=now)){
      refreshing=true
      load(true).finally(()=>{refreshing=false})
    }
  }
  setInterval(tick,1000)
  function battles(){
    const rows=report.battles
    return heading('Battle reports',rows.length+' recorded')+(rows.length?rows.map((m,i)=>{
      if(m.action==='raid'||m.action==='escort'){
        const result=m.amount?html(cargoText(cargoShare(m.good,m.amount)))+(m.action==='raid'?' recovered':' lost'):'Raid repelled'
        return '<details class="fieldReport" '+(i?'':'open')+'><summary>'+missionNames[m.action]+' · '+html(m.origin)+' → '+html(m.destination)+'<small>'+localTime(m.returned)+' · '+result+'</small></summary><div class="intelBody">'+composition(m)+' · '+fmt(m.attack)+' attack vs. '+fmt(m.defense)+' escort defense</div></details>'
      }
      const title=(m.outgoing?'Attack on '+html(m.toName):'Defense against '+html(m.fromName))
      const lossList=side=>Object.entries(m.outcome.losses[side]).map(([kind,n])=>fmt(n)+' '+unitName(kind,n)).join(', ')||'None'
      const details=m.outcome?'<div class="battleLoss"><b>Attacker losses · '+lossList('attack')+'</b><b>Defender losses · '+lossList('defense')+'</b><span>'+fmt(m.outcome.survivors)+(m.outcome.survivors===1?' attacker':' attackers')+' survived · Carry limit '+fmt(m.outcome.capacity)+'</span></div>':''
      const result=m.outcome?.blocked?'Walls repaired before impact':m.haul?(m.action==='siege'?'Breach · ':'')+Object.entries(m.haul).map(([g,n])=>fmt(n)+' '+g).join(', ')+' looted':m.prize?(m.outgoing?'Title won':'Rival won the title'):!m.damage&&m.attack<=m.defense?'Attack repelled':m.action==='loot'?
        (m.amount?fmt(m.amount)+' '+m.good+' looted':'No supplies taken'):
        (m.hp?fmt(m.damage)+' wall damage':'Star Castle destroyed')+' · No loot'
      return '<details class="fieldReport" '+(i?'':'open')+'><summary>'+title+'<small>'+localTime(m.returned)+' · '+result+'</small></summary>'+
        '<div class="intelBody"><p>'+composition(m)+(m.escort?' + '+fmt(m.quantity)+' '+combatTypes[m.escort].name:'')+' · '+fmt(m.attack)+' attack vs. '+fmt(m.defense)+' defense</p>'+
        '<b>'+fmt(m.hp)+' wall HP remaining</b>'+details+(m.prize?'<p>'+html(m.prize)+'</p>':'')+(m.outgoing?'<p>Troops '+(m.returned>report.now?'return':'returned')+' at '+localTime(m.returned)+' ET</p>':'')+'</div></details>'
    }).join(''):empty('No battles on this date.'))
  }
  function render(){
    tabs.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===tab)))
    if(!report)return
    content.innerHTML=[production,trade,spies,battles,movements][tab]()+
      '<div class="deskStamp">'+(report.day===report.today?'Today through '+localTime(report.now):'Full day')+' · Eastern time</div>'
    tick()
    if(el('deskSpy'))el('deskSpy').onclick=()=>{dialog.close();spyPanel.open(null,city.value)}
  }
  async function load(quiet=false){
    const token=++serial
    if(!city.value){
      report=null
      content.innerHTML=empty(state?'Build a city to receive daily reports here.':'Loading your cities…')
      return
    }
    if(!quiet){
      report=null
      content.textContent='Loading reports…'
    }
    try{
      const params=new URLSearchParams({desk:city.value})
      if(!followToday&&day.value)params.set('day',day.value)
      const res=await keystoneAccount.request('/api/transport?'+params,{cache:'no-store'})
      const data=await res.json()
      if(token!==serial||!dialog.open)return
      if(!res.ok)throw new Error(data.error)
      const expanded=quiet?[...content.querySelectorAll('details')].map(d=>d.open):[]
      report=data
      followToday=data.day===data.today
      day.value=data.day
      day.min=data.first
      day.max=data.today
      el('dayBack').disabled=data.day<=data.first
      el('dayNext').disabled=data.day>=data.today
      render()
      if(quiet&&expanded.length===content.querySelectorAll('details').length)content.querySelectorAll('details').forEach((d,i)=>d.open=expanded[i])
      if(tab===2)markSeen()
    }catch(e){
      if(token!==serial)return
      report=null
      content.textContent=e.message||'Could not load reports. Reopen the desk to try again.'
    }
  }
  function populate(preferred,home){
    // The profile can arrive before the full list of holdings on login.
    const owned=state?state.cities.filter(c=>c.mine):home?[home]:[]
    city.replaceChildren(...owned.map(c=>new Option(c.name+' · '+c.county,c.county)))
    if(owned.some(c=>c.county===preferred))city.value=preferred
    el('deskTabs').hidden=dialog.querySelector('.deskTools').hidden=!owned.length
  }
  function open(i=0,preferred=shippingPanel.county(),date='',home){
    tab=i
    feedback=''
    followToday=!date
    day.value=date
    report=null
    populate(preferred,home)
    dialog.showModal()
    dialog.scrollTop=0
    render()
    load()
    if(!home)shippingPanel.refresh()
  }
  function markSeen(){
    if(!report)return
    try{
      for(const m of unreadEntries())if(m.county===report.county&&m.day===report.day)localStorage.setItem(m.key,'1')
    }catch{}
    badge()
  }
  function unreadEntries(){
    const records=[
      ...(state?.intel.reports||[]).map(m=>({county:m.origin,at:m.returned,key:'keystone.report.'+m.id})),
      ...(state?.intel.alerts||[]).map(m=>({county:m.destination,at:m.observed,key:'keystone.alert.'+m.destination+'.'+m.origin+'.'+m.observed}))
    ]
    try{
      return records.filter(m=>!localStorage.getItem(m.key)).sort((a,b)=>b.at-a.at).map(m=>({
        ...m,day:new Date(m.at*1000).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
      }))
    }catch{return []}
  }
  const alarms=el('siegeWarnings')
  const threats=()=>state?.cities.flatMap(city=>(city.incoming||[]).map(w=>({...w,city}))).sort((a,b)=>a.arrival-b.arrival)||[]
  function countdown(){
    if(!dialog.open)return
    for(const timer of alarms.querySelectorAll('[data-impact]')){
      const left=Number(timer.dataset.impact)-shippingPanel.now()
      timer.textContent=left>0?'Impact in '+clock(left):'Resolving…'
    }
  }
  function showWarnings(){
    const alerts=threats()
    const mayor=el('mayor')
    mayor.classList.toggle('threat',alerts.length>0)
    mayor.setAttribute('aria-label',alerts.length?'Mayor’s Desk · '+alerts.length+' incoming attack'+(alerts.length===1?'':'s'):'Mayor’s Desk')
    alarms.hidden=!alerts.length
    const key=JSON.stringify(alerts.map(({city,...w})=>[city.name,city.slot,city.mine,w]))
    if(key===alarms.dataset.key)return
    alarms.dataset.key=key
    alarms.replaceChildren(...alerts.map(w=>{
      const article=document.createElement('article')
      const size=w.tier===3?w.size+(w.size===1?' attacker':' attackers'):w.tier?'Up to '+w.size+' attackers':'Force size unknown'
      const units=w.kinds?.map((k,i)=>(w.counts?w.counts[i]+' ':'')+(w.counts?unitName(k,w.counts[i]):combatTypes[k].name)).join(', ')
      article.innerHTML='<div><b>'+(w.city.mine?'Incoming attack':'Guild under attack')+' · '+html(w.city.name)+'</b><strong data-impact="'+w.arrival+'"></strong></div>'+
        '<p>'+html(w.fromName)+' · '+html(w.origin)+' → '+html(w.county)+'</p>'+
        '<p>'+size+(w.attack?' · '+(w.tier===3?'':'Up to ')+fmt(w.attack)+' attack':'')+(units?' · '+units:'')+'</p>'+
        '<button>'+(w.city.mine?'Manage garrison':'Send reinforcements')+' ›</button>'
      article.querySelector('button').onclick=()=>{
        dialog.close()
        if(w.city.mine)guardPanel.open(w.county)
        else guildPanel.open('defend',w.city)
      }
      return article
    }))
    countdown()
  }
  setInterval(countdown,500)
  dialog.addEventListener('toggle',countdown)
  function badge(){
    showWarnings()
    const unread=unreadEntries().length>0
    el('mayor').classList.toggle('unread',unread)
    el('mayor').title=threats().length?'Incoming attack · Open the Mayor’s Desk':unread?'New spy reports at the Mayor’s Desk':'Mayor’s Desk'
  }
  tabs.forEach((btn,i)=>btn.onclick=()=>{
    tab=i
    if(tab===4&&!followToday){followToday=true;load();return}
    render()
    if(tab===2)markSeen()
  })
  city.onchange=()=>{followToday=true;load()}
  day.onchange=()=>{followToday=!day.value||day.value===day.max;load()}
  el('dayBack').onclick=()=>{day.stepDown();day.onchange()}
  el('dayNext').onclick=()=>{day.stepUp();day.onchange()}
  el('mayor').onclick=()=>{
    const next=threats()[0]
    if(next)return open(4,next.city.mine?next.county:shippingPanel.county())
    const newest=unreadEntries()[0]
    const marching=state?.cities.filter(c=>c.mine&&(c.castle.away||state.trips.some(t=>((t.origin===c.county&&t.outgoing)||(t.price&&t.destination===c.county&&t.incoming))&&t.homeAt>shippingPanel.now())))
    const home=marching?.find(c=>c.county===shippingPanel.county())||marching?.[0]
    if(home)open(4,home.county)
    else if(newest)open(2,newest.county,newest.day)
    else open()
  }
  el('deskClose').onclick=()=>dialog.close()
  return {open,openHome(home){open(0,home.county,'',home)},unavailable(){
    if(dialog.open&&!state)content.textContent='Cannot load your cities. Close and reopen the desk to retry.'
  },sync(next){
    state=next
    badge()
    if(!dialog.open)return
    const old=city.value
    populate(old||shippingPanel.county())
    if(!old||city.value!==old||report&&followToday)load(!!report&&city.value===old)
  }}
})()

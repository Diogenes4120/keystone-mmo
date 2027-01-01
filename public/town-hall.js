const townHall=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('hall'),list=el('buildingList'),upgrade=el('upgradeButton')
  const feedback=el('hallFeedback')
  const compact=matchMedia('(max-width:700px)')
  const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:2})
  const img=i=>((i%4)*100/3)+'% '+(i>3?100:0)+'%'
  const item=name=>name==='Gold'?'<i class="coin" aria-hidden="true"></i>':'<i class="item '+name.toLowerCase()+'" aria-hidden="true"></i>'
  let province,rows,selected=0,saving=false,failed=false
  const owner=()=>rows?.find(c=>c.county===province.name&&c.mine)
  const full=()=>rows?.filter(c=>c.county===province.name).length>=5
  const store='Storehouse'
  const balance=(city,key)=>key==='Gold'?city.treasury.balance:city.stock[key]
  const priced=(materials,level)=>level>=levelCap?[]:[{name:'Gold',amount:goldFee(level)},...materials]
  const shortfall=(city,cost)=>city?cost.filter(c=>c.amount>balance(city,c.name)):[]
  const isFull=(city,g)=>city&&city.stock[g]+city.reserved[g]>=city.storehouse.capacity
  const signed=n=>(n>0?'+':'')+fmt(n)
  const breakdown=el('productionDetail')
  let scope='both'
  function showRates(city,count){
    const combined=count&&scope==='both'
    const current=count&&scope==='seat'?count:city
    el('rateScope').hidden=!count
    for(const button of el('rateScope').children)button.setAttribute('aria-pressed',String(button.dataset.scope===scope))
    el('productionCity').textContent=combined?city.name+' + Count seat · '+city.county:current.name+' · '+current.county
    el('rateFirst').textContent=combined?'City net':'Gross'
    el('rateSecond').textContent=combined?'Count net':'Upkeep'
    const netCell=b=>'<td class="'+(b.rate<0?'deficit':'')+'">'+signed(b.rate)+(b.full?' <small>Full</small>':'')+'</td>'
    el('netRows').innerHTML=freightGoods.map(g=>{
      const b=countyBalance(current,combined?count:null,g)
      const details=combined?netCell(b.home)+netCell(b.seat):
        '<td>'+fmt(b.gross)+'</td><td>'+(b.upkeep?'−'+fmt(b.upkeep):'—')+'</td>'
      return '<tr><th scope="row">'+item(g)+g+'</th>'+details+netCell(b)+'</tr>'
    }).join('')
  }
  for(const button of el('rateScope').children)button.onclick=()=>{
    scope=button.dataset.scope
    resourceRates()
  }
  el('netInfo').onclick=()=>{
    scope='both'
    if(owner()){breakdown.showModal();resourceRates()}
  }
  function resourceRates(){
    if(!province)return
    const county=baseCounty(province.name),pair=localPair(rows,county)
    const city=pair?.city||rows?.find(c=>c.mine&&c.county===county),count=pair?.count
    const base=hourlyRates(province)
    el('resourceScope').textContent=count?'City + Count seat':'Resources'
    const badge=el('mapGold')
    badge.hidden=!city
    badge.textContent=city?fmt(city.treasury.balance)+' Gold':''
    el('openHall').hidden=!city
    el('openHall').title=city?'City Center · Town Hall Lv. '+city.treasury.level+' · +'+fmt(city.treasury.rate)+' Gold/h':'View buildings'
    el('rateTitle').hidden=!!city
    el('netInfo').hidden=!city
    if(breakdown.open)city?showRates(city,count):breakdown.close()
    const balances=freightGoods.map((g,i)=>city?countyBalance(city,count,g):{rate:base[i]})
    const max=Math.max(1,...balances.map(b=>Math.abs(b.rate)))
    Array.from(el('rates').children).forEach((row,i)=>{
      const {rate,gross,upkeep,full}=balances[i],good=freightGoods[i]
      const output=row.querySelector('strong')
      output.textContent=full?'0 · Full':city?signed(rate):fmt(rate)
      row.classList.toggle('deficit',rate<0)
      row.title=count?'City '+signed(balances[i].home.rate)+'/h · Count seat '+signed(balances[i].seat.rate)+'/h':city?fmt(city.stock[good])+' '+good+' in storage · '+fmt(gross)+' produced − '+fmt(upkeep)+' upkeep per hour'+(full?' · Storage full':''):''
      row.querySelector('.bar div').style.width=Math.abs(rate)/max*100+'%'
    })
  }
  const cards=new Map()
  function duration(n){
    const s=Math.ceil(n)
    if(s<=0)return 'Finishing…'
    return [s>=3600?Math.floor(s/3600)+'h':'',s>=60?Math.floor(s/60)%60+'m':'',s%60?s%60+'s':''].filter(Boolean).join(' ')
  }
  function view(id){
    const city=owner()
    if(isShip(id)){
      const ship=warships[id],cost=berthCost(id),missing=shortfall(city,cost)
      const end=city?.pending.navy
      return {ship,key:id,name:ship.name,cost,end,seconds:buildDuration(id,city),action:'Build',missing,
        info:(city?.troops[id]||0)+' ready · '+(city?.castle.stationed[id]||0)+' in fort',
        canStart:city&&!end&&!missing.length&&city.civic.free>=crewSize(id)}
    }
    if(id===watchName){
      const level=city?.watchtower??1,skill=city?watchSkill(city):0,rate=warningSeconds(level,skill)
      const cost=priced(watchCost(level),level),missing=shortfall(city,cost)
      const end=city?.pending[id],max=level===levelCap
      return {watch:true,key:id,name:id,level,rate,skill,next:rate+5,cost,end,max,
        seconds:upgradeSeconds(level),action:'Upgrade',missing,canStart:city&&!max&&!end&&!missing.length,
        info:'Lv. '+level+' · '+duration(rate)+' warning'}
    }
    if(id===townHallName){
      const level=city?.treasury.level??1,rate=city?.treasury.rate??goldRate(level)
      const cost=priced(hallCost(level),level),missing=shortfall(city,cost)
      const end=city?.pending[id],max=level===levelCap
      return {hall:true,key:id,name:id,level,rate,next:goldRate(level+1)*(1+.05*(city?.civic.research.Commerce||0)),cost,end,max,
        seconds:upgradeSeconds(level),action:'Upgrade',missing,canStart:city&&!max&&!end&&!missing.length,
        info:'Lv. '+level+' · '+fmt(rate)+' Gold/h'}
    }
    if(id===store||id===castleName){
      const fort=id===castleName,building=fort?city?.castle:city?.storehouse
      const level=building?.level??1,capacity=fort?garrisonLimit:storageCapacity
      const rate=capacity(level),cost=priced(fort?castleCost(level):storehouseCost(level),level)
      const missing=shortfall(city,cost)
      const end=city?.pending[id],max=level===levelCap,broken=fort&&building?.hp===0
      return {storage:!fort,fort,key:id,name:id,level,rate,next:capacity(level+1),cost,end,max,broken,
        seconds:upgradeSeconds(level),action:'Upgrade',missing,canStart:city&&!max&&!end&&!missing.length&&!broken,
        info:'Lv. '+level+' · '+(fort?(broken?'Breached':fmt(building?.hp??wallStrength(level))+' HP'):fmt(rate)+' per good · '+fmt(safeCapacity(rate))+' safe')}
    }
    const yard=workshops[id],key=yard?id:freightGoods[id]
    const level=city?.levels[key]??1,base=hourlyRates(province)[id]
    const cost=yard?yard.cost:priced(buildingCost(id,level),level)
    const missing=shortfall(city,cost)
    const end=city?.pending[key]
    const max=!yard&&level===levelCap
    const name=yard?yard.name:facilities[id].name
    const quantity=city?.fleet[key]??1
    const gross=yard?null:(city?.rates[key]??buildingRate(base,level))
    const balance=!yard&&city?hourlyBalance(city,key):null
    const rate=balance?.net??gross
    const info=yard?quantity+' '+key+(quantity===1?'':'s')+' in fleet':'Lv. '+level+' · '+(balance?.full?'0 '+key+'/h · Full':signed(rate)+' '+key+'/h net')
    const seconds=yard?yard.seconds:upgradeSeconds(level)
    const action=yard?'Build '+key:'Upgrade'
    const canStart=city&&!missing.length&&!max&&!end
    return {yard,key,name,level,rate,info,seconds,action,max,end,cost,missing,canStart,
      balance,next:yard?null:buildingRate(gross,2)-(balance?.upkeep||0)}
  }
  function art(node,id){
    node.classList.toggle('watchArt',id===watchName)
    node.classList.toggle('navalArt',isShip(id))
    node.classList.toggle('hallArt',id===townHallName)
    node.classList.toggle('castleArt',id===castleName)
    node.classList.toggle('storeArt',id===store)
    node.classList.toggle('yardArt',!!workshops[id])
    if(isShip(id)){node.style.backgroundPosition=id==='frigate'?'left bottom':'right bottom';return}
    if(id===watchName||id===townHallName||id===store||id===castleName){node.style.backgroundPosition=id===townHallName?'72% center':'center';return}
    node.style.backgroundPosition=workshops[id]?(id==='wagon'?'0%':'100%')+' 50%':img(id)
  }
  function actionText(v,large=false){
    if(v.broken&&!v.end)return '<b>Repair required ›</b>'
    if(v.max)return 'Level 50 · Max'
    if(saving&&(v.ship||v.yard||v.storage||v.fort||v.watch||v.hall?selected:freightGoods[selected])===v.key)return 'Starting…'
    if(v.end)return '<b>'+(v.ship?(owner()?.shipbuilding===v.key?'Under construction':'Dockyard busy'):v.yard?'Building '+v.key:'Upgrading to Lv. '+(v.level+1))+'</b><small data-finish="'+v.end+'">'+duration(v.end-shippingPanel.now())+'</small>'
    const price=v.cost.map(c=>'<span class="pricePart">'+fmt(c.amount)+' '+c.name+'</span>').join('<span class="priceDot"> · </span>')
    const label=large&&v.ship?'Build '+v.name:large&&!v.yard?'Upgrade to Lv. '+(v.level+1):v.action
    return '<b>'+label+' · '+duration(v.seconds)+'</b><small>'+price+'</small>'
  }
  function storedGoods(city){
    return freightGoods.map(g=>{
      const capacity=city.storehouse.capacity,qty=city.stock[g],held=city.listed[g],incoming=city.reserved[g]-held
      const used=Math.min(100,100*qty/capacity),allocated=Math.min(100,100*(qty+held+incoming)/capacity)
      return '<div class="bin'+(isFull(city,g)?' filled':'')+'"><div>'+item(g)+'<span>'+g+'</span><b>'+fmt(qty)+'</b></div>'+
        '<div class="fill"><i style="width:'+allocated+'%"></i><b style="width:'+used+'%"></b></div>'+
        (city.upkeep[g]?'<small class="binUpkeep">Upkeep −'+fmt(city.upkeep[g])+'/h</small>':'')+
        '<small>'+fmt(Math.min(qty+held,safeCapacity(capacity)))+' safe · '+fmt(Math.max(0,qty+held-safeCapacity(capacity)))+' exposed</small>'+
        (held?'<small>'+fmt(held)+' on market</small>':'')+
        (incoming?'<small>'+fmt(incoming)+' space reserved</small>':isFull(city,g)?'<small>Full</small>':'')+'</div>'
    }).join('')
  }
  function showFort(city){
    const c=city?.castle??{hp:100,maxHp:100,occupied:0,home:0,away:0,base:0,multiplier:2,defense:0}
    el('wallState').textContent=c.hp?'Loot protected':'Breached · Surplus exposed'
    el('wallState').classList.toggle('breach',!c.hp)
    el('wallHealth').textContent=fmt(c.hp)+' / '+fmt(c.maxHp)+' HP'
    el('wallFill').style.width=(c.hp/c.maxHp*100)+'%'
    el('wallBonus').textContent=fmt(c.base)+' × '+c.multiplier+(c.base*c.multiplier===c.defense?' = ':' ≈ ')+fmt(c.defense)
    el('wallSupply').textContent=fortSupplyNotice(c)
    el('wallSupply').hidden=!el('wallSupply').textContent
    el('wallRoster').textContent=c.home+' ready · '+c.occupied+' in fort · '+c.away+' away'+(c.incoming?' · '+c.incoming+' inbound':'')
    if(c.shipCapacity)el('wallRoster').textContent+= ' · Ships '+c.shipCount+'/'+c.shipCapacity+' berthed'
    if(city?.pending.sortie)el('wallRoster').insertAdjacentHTML('beforeend',' · Return in <span data-finish="'+city.pending.sortie+'">'+duration(city.pending.sortie-shippingPanel.now())+'</span>')
    const repair=el('repairCastle'),cost=repairCost(c)
    repair.hidden=c.hp===c.maxHp
    repair.disabled=saving||!city||cost.some(m=>city.stock[m.name]<m.amount)
    repair.textContent='Repair · '+cost.map(m=>m.amount+' '+m.name).join(' · ')
    el('fortActions').hidden=!city
    el('openGuard').disabled=saving
    el('openSiege').disabled=saving
  }
  el('openGuard').onclick=()=>guardPanel.open(province.name)
  el('openSiege').onclick=()=>siegePanel.open(null,province.name)
  el('repairCastle').onclick=()=>submit({castle:'repair',id:crypto.randomUUID()})
  function detail(){
    const v=view(selected),city=owner()
    const paid=v.end&&(!v.ship||city.shipbuilding===v.key)
    art(el('buildingArt'),selected)
    el('buildingTitle').textContent=v.name
    el('buildingLevel').textContent=v.ship||v.yard?v.info:'Level '+v.level+' of '+levelCap
    el('buildingPanel').classList.toggle('storage',!!v.storage)
    el('buildingPanel').classList.toggle('fort',!!v.fort)
    el('castleStats').hidden=!v.fort
    if(v.fort)showFort(city)
    el('bins').hidden=!v.storage||!city
    if(v.storage&&city)el('bins').innerHTML=storedGoods(city)
    el('netNote')?.remove()
    el('outputLine').innerHTML=v.watch?
      '<span>Warning time</span><b>'+duration(v.rate)+(v.max?'':' <span class="advance">→</span> '+duration(v.next))+'</b>':v.ship?
      '<span>Attack · Fort defense</span><b>'+v.ship.attack+' · '+v.ship.fortDefense+'</b>':v.fort?
      '<span>Garrison slots</span><b>'+fmt(city?.castle.occupied??0)+' / '+fmt(v.rate)+(v.max?'':' <span class="advance">→</span> '+fmt(v.next))+'</b>':v.storage?
      '<span>Per good · '+fmt(safeCapacity(v.rate))+' safe</span><b>'+fmt(v.rate)+(v.max?'':' <span class="advance">→</span> '+fmt(v.next))+'</b>':v.yard?
      '<span><img width="40" alt="" src="'+v.key+'.webp">'+shippingPanel.vehicles[v.key].name+'</span><b>'+shippingPanel.vehicles[v.key].capacity+' units per trip</b>':
      '<span>'+item(v.hall?'Gold':v.key)+(v.hall?'Gold':v.key)+' per hour</span><b>'+fmt(v.rate)+(v.max?'':' <span class="advance">→</span> '+fmt(v.next))+'</b>'
    if(v.balance){
      const {gross,upkeep,full}=v.balance
      el('outputLine').insertAdjacentHTML('afterend','<p id="netNote">'+fmt(gross)+' produced − '+fmt(upkeep)+' upkeep'+(full?' · Full, storing 0/h':'')+'</p>')
    }
    el('construction').innerHTML=v.max?'<p>Maximum level reached.</p>':
      '<div class="hallSub"><h4>'+(paid?'Paid':v.ship||v.yard?'Build cost':'Upgrade cost')+'</h4><span>In stock / '+(paid?'Paid':'Needed')+'</span></div>'+
      v.cost.map(c=>{
        const available=balance(city,c.name)
        const lack=!paid&&available<c.amount
        return '<div class="material"><span>'+item(c.name)+c.name+'</span><span><b class="'+(lack?'missing':'')+'">'+fmt(available)+'</b> / '+fmt(c.amount)+'</span></div>'
      }).join('')
    if(v.watch)el('construction').insertAdjacentHTML('afterbegin','<div class="watchDetail"><b>'+watchDetails[intelligenceTier(v.level,v.skill)]+'</b><p>Scouting '+v.skill+'/10 adds '+(v.skill*4)+'s. Keep scouts in the field reserve or garrison for earlier, more precise warnings.</p><p>Each upgrade adds 5s, up to the full march. The Mayor’s Desk alerts you and your guild.</p></div>')
    upgrade.disabled=saving||(city?!v.canStart:full()||(!rows&&!failed))
    upgrade.innerHTML=!rows?(failed?'Retry':'Loading…'):!city?(full()?'County full':'Build city'):actionText(v,true)
    upgrade.classList.toggle('working',!!v.end)
    if(!feedback.dataset.message){
      feedback.textContent=!city?'Build a city here to start producing goods.':
        v.ship?'Crew '+crewSize(v.key)+' · '+city.civic.free+' people available · Speed '+v.ship.speed+' · +'+v.ship.wall+' wall damage. Uses one ship berth when stationed.'+(v.end?' Building '+warships[city.shipbuilding].name+'.':v.missing.length?' Need '+v.missing.map(c=>fmt(c.amount-balance(city,c.name))+' '+c.name).join(' and ')+'.':''):
        v.broken?'Repair the walls to restore protection and double defense.':
        v.fort&&v.end?'The new slots and stronger walls unlock together.':
        v.storage&&v.end?'Extra space opens when construction finishes.':
        v.end?(v.yard?'Your '+v.key+' will be available in Transport.':'Current production continues until the upgrade finishes.'):
        v.missing.length?'Need '+v.missing.map(c=>fmt(c.amount-balance(city,c.name))+' more '+c.name).join(' and ')+'.':
        v.fort?'+25 slots and +50 HP per level. From level 6, walls resist attacks without artillery.':
        v.watch?'Only troops inside the fort at impact defend your city.':
        v.hall?'+50 population per upgrade. Gold has no storage limit.':
        v.storage?'10% of capacity per good is safe from siege. Unsold goods can be looted.':
        v.yard?'Use your fleet in Transport.':isFull(city,v.key)?'Full · Spend or ship '+v.key+' or upgrade the Storehouse.':
        fmt(city.stock[v.key])+' / '+fmt(city.storehouse.capacity)+' '+v.key+' in stock'
    }
  }
  const army=createBarracks({el,owner,full,duration,fmt,item,submit,isSaving:()=>saving,refreshHall:paint})
  function paint(){
    if(!dialog.open||!province)return
    const city=owner()
    if(!city){dialog.close();return}
    councilPanel.holding(city)
    const gold=el('goldBalance')
    gold.hidden=!city
    if(city){
      gold.querySelector('b').textContent=fmt(city.treasury.balance)+' Gold'
      gold.querySelector('span').textContent='+'+fmt(city.treasury.rate+(city.tax?.receivedRate||0)-(city.tax?.paidRate||0))+'/h'
    }
    el('hallLocation').textContent=(city?city.name+' · ':'')+province.name+(province.seat?'':' County')
    el('hallPreview').textContent=city?.bonus?'Realm bonus · '+(city.bonus===0.05?'Free cannon upkeep · +5% land speed':'Half cannon upkeep · +2.5% land speed'):city?'Choose a building to see its output and upgrade costs.':
      failed?'City data unavailable. Reopen to retry.':!rows?'Loading city…':full()?'This county is full.':'Build a city to unlock these buildings. Select one for details.'
    army.sync(rows,failed)
    if(army.isOpen())return
    el('navalSection').hidden=!shippingPanel.coastal(province.name)
    for(const [id,row] of cards){
      row.hidden=(id==='caravel'||isShip(id))&&!shippingPanel.coastal(province.name)
      if(row.hidden)continue
      const v=view(id),inspect=row.firstElementChild,quick=row.lastElementChild
      row.classList.toggle('chosen',id===selected)
      inspect.setAttribute('aria-pressed',String(id===selected))
      inspect.setAttribute('aria-label',v.name+', '+v.info+', view details')
      inspect.querySelector('.bLevel').textContent=v.info
      quick.classList.toggle('unavailable',!v.canStart)
      quick.classList.toggle('working',!!v.end)
      quick.innerHTML='<span class="actionContext">'+v.name+' · </span>'+actionText(v)
      quick.title=v.canStart?v.action+' · '+v.name:'View '+v.name+' details'
      if(!v.canStart)quick.insertAdjacentHTML('beforeend','<span class="actionContext"> · view details</span>')
      quick.disabled=inspect.disabled=saving
    }
    detail()
  }
  function clearMessage(){
    el('hallNotice').textContent=feedback.textContent=''
    delete feedback.dataset.message
  }
  function inspectBuilding(id){
    selected=id
    clearMessage()
    dialog.classList.add('showDetail')
    paint()
    el('buildingPanel').scrollTop=0
    if(compact.matches){dialog.scrollTop=0;el('hallBack').focus({preventScroll:true})}
  }
  for(const id of [townHallName,store,castleName,watchName,...Object.keys(workshops),...Object.keys(warships),...facilities.keys()]){
    const row=document.createElement('div')
    row.className='facility'
    row.innerHTML='<button class="inspect"><span aria-hidden="true" class="buildingArt"></span><span class="bInfo"><b class="bName"></b><span class="bLevel"></span></span></button><button class="quick"></button>'
    row.querySelector('.bName').textContent=id===watchName||id===townHallName||id===store||id===castleName?id:(warships[id]||workshops[id]||facilities[id]).name
    art(row.querySelector('.buildingArt'),id)
    row.firstElementChild.onclick=()=>inspectBuilding(id)
    row.lastElementChild.onclick=()=>view(id).canStart?start(id):inspectBuilding(id)
    cards.set(id,row)
    const group=id===watchName?el('watchList'):isShip(id)?el('navalList'):id===townHallName?el('treasuryList'):id===castleName?el('castleList'):id===store?el('storageList'):workshops[id]?el('yardList'):list
    group.append(row)
  }
  function openCenter(){
    if(!owner()||dialog.open)return
    army.reset()
    selected=townHallName
    clearMessage()
    dialog.classList.remove('showDetail')
    dialog.showModal()
    dialog.scrollTop=el('buildingPanel').scrollTop=list.parentElement.scrollTop=0
    paint()
    shippingPanel.refresh()
  }
  el('openHall').onclick=openCenter
  el('hallBack').onclick=()=>{
    dialog.classList.remove('showDetail')
    cards.get(selected).firstElementChild.focus()
  }
  el('closeHall').onclick=()=>dialog.close()
  dialog.oncancel=e=>{
    if(saving)e.preventDefault()
    else if(army.isOpen()){e.preventDefault();el('armyBack').click()}
  }
  async function start(id){
    const v=view(id)
    if(saving||!v.canStart)return
    selected=id
    const payload=v.ship?{warship:id,id:crypto.randomUUID()}:v.yard?{vehicle:id,id:crypto.randomUUID()}:{level:v.level,good:v.key}
    await submit(payload)
  }
  async function submit(payload){
    if(saving)return
    saving=true
    el('hallBack').disabled=el('closeHall').disabled=true
    clearMessage()
    paint()
    const answer=await shippingPanel.upgrade({county:province.name,...payload})
    saving=false
    el('hallBack').disabled=el('closeHall').disabled=false
    if(!answer?.ok&&!payload.military){
      feedback.dataset.message='error'
      el('hallNotice').textContent=feedback.textContent=answer?.error||'Could not start. Try again.'
    }
    paint()
    return answer
  }
  upgrade.onclick=()=>{
    if(!rows){shippingPanel.refresh();return}
    if(!owner()){dialog.close();el('cityButton').click();return}
    start(selected)
  }
  setInterval(()=>{
    if(dialog.open&&!document.hidden)for(const timer of dialog.querySelectorAll('[data-finish]')){
      timer.textContent=duration(Number(timer.dataset.finish)-shippingPanel.now())
    }
  },500)
  dialog.addEventListener('close',()=>{
    if(!province?.seat)return
    province=atlas.provinces.find(p=>p.name===baseCounty(province.name))
    resourceRates()
  })
  return {
    openEstate(p,key){
      if(dialog.open||!rows?.some(c=>c.mine&&c.county===key))return
      province={...p,name:key,seat:seatRole(key)}
      openCenter()
    },
    select(p){province=p;resourceRates()},
    sync(cities){rows=cities;failed=!cities;resourceRates();paint()},
    unavailable(){failed=true;paint()}
  }
})()

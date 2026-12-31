const siegePanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('siege'),home=el('siegeHome'),target=el('siegeTarget'),unit=el('siegeUnit')
  const qty=el('siegeQty'),good=el('lootGood'),go=el('battleGo'),result=el('battleResult')
  const key=c=>c.county+'/'+c.slot
  let cities=[],busy=false,requested,holding=''
  const source=()=>cities.find(c=>c.mine&&c.county===home.value)
  const enemy=()=>cities.find(c=>!c.mine&&!c.ally&&key(c)===target.value)
  for(const g of freightGoods)good.add(new Option(g,g))
  function choices(select,items,value,empty){
    if(!items.length)items=[[empty,'']]
    select.replaceChildren(...items.map(([label,id])=>new Option(label,id)))
    if(items.some(([,id])=>id===value))select.value=value
  }
  function sync(rows,from){
    cities=rows
    if(!dialog.open)return
    if(holding&&!rows.some(c=>c.county===holding)){
      const role=seatRole(holding)
      cities=[...rows,{county:holding,slot:1,role,name:estateName(role),vacant:true}]
    }
    const title=c=>c.name+' · '+c.county
    const owned=rows.filter(c=>c.mine)
    const ready=owned.find(c=>c.castle.home)
    choices(home,owned.map(c=>[title(c),c.county]),from||home.value||ready?.county,'No city founded')
    const rivals=cities.filter(c=>!c.mine&&!c.ally&&(!holding||c.county===holding))
    choices(target,rivals.map(c=>[title(c),key(c)]),requested||target.value,holding?'Holding unavailable':'No rival cities')
    if(target.value===requested)requested=null
    units()
  }
  function units(){
    const src=source()
    const available=Object.keys(combatTypes).filter(k=>src?.troops[k]&&(!isShip(k)||shippingPanel.coastal(enemy()?.county)))
    choices(unit,available.map(k=>[combatTypes[k].name+' ('+src.troops[k]+')',k]),unit.value,'No troops home')
    quote()
  }
  function quote(){
    const src=source(),dst=enemy(),n=qty.valueAsNumber,kind=unit.value
    const plan=src&&dst&&kind&&shippingPanel.plan(src.county,dst.county,kind)
    const claim=dst?.role?dst.county:''
    el('siegeTitle').textContent=claim?baseCounty(claim)+' · '+dst.role:'Star Castle'
    const restriction=councilPanel.titleRule(claim)
    const rules=el('titleRules')
    rules.hidden=!claim
    if(claim){
      const {guards}=neutralFort(dst.role)
      const status=dst.vacant?'Neutral guard starts with '+guards.infantry+' infantry and '+guards.cannons+' cannons. Losses persist. ':'Held by '+dst.ruler+'. '
      rules.textContent=restriction||status+'Break the walls and defeat the garrison to become '+dst.role+' on return.'+councilPanel.crownNotice(claim)
    }
    const loot=!claim&&!!dst?.breached,available=src?.troops[kind]||0
    const valid=!!plan&&Number.isInteger(n)&&n>0&&n<=available
    const full=loot&&src&&freightGoods.every(g=>src.stock[g]+src.reserved[g]>=src.storehouse.capacity)
    qty.max=String(available)
    el('lootLabel').hidden=!!claim
    for(const node of [home,target,unit,qty,good,el('closeSiege')])node.disabled=busy
    home.disabled=busy||!src
    target.disabled=busy||!dst||!!holding
    unit.disabled=qty.disabled=busy||!available
    const cover=escortChoice('siege',src,kind,n,busy)
    const warning=councilPanel.block(dst)||supplyWarning(src,kind)
    go.disabled=busy||!!restriction||!!warning||!valid||full||!cover.ok
    const supply=valid&&!isShip(kind)?fieldSupply(n,cover.escort,plan.seconds+siegeSetup):null
    const strength=valid?Math.floor(n*fieldPower(kind,cover.escort)*(supply?.scale??1)+1e-9):0
    const seconds=plan?siegeSetup+2*plan.seconds:0
    const time=(seconds>=60?Math.floor(seconds/60)+'m ':'')+seconds%60+'s'
    go.textContent=busy?'Sending…':(claim?'Attack '+dst.role+' holding':loot?'Loot city':'Siege castle')+(valid&&cover.ok?' · '+strength+' attack':'')
    el('battleRule').textContent=!src?'Build a city first.':!dst?holding?'You or a guild ally hold this estate.':'No rival cities are available.':
      !available?'Train troops, withdraw defenders or select a coastal city for warships.':
      full?'Your Storehouse is full.':!valid?'Choose up to '+available+' troops.':
      warning?warning:!cover.ok?'Each cannon needs one non-cannon field escort. Choose enough escorts or send fewer guns.':
      (claim?'The castle doubles garrison defense.':(loot?'Walls down. Beat the garrison to loot.':'Break the walls and beat the garrison to loot automatically.')+
      ' Carry up to '+armyCapacity([{kind,quantity:n,escort:cover.escort}])+' goods, starting with '+good.value+'. The first 10% of each bin’s capacity stays safe.')+
      (supply?.scale<1?' Long march. Strength at impact is '+Math.floor(supply.scale*100)+'% without resupply. Send Grain and Iron from Marches after dispatch.':'')+
      (!loot?' A breach requires at least 20% more attack than defense.':'')+
      (!loot&&combatTypes[kind].wall?' Up to '+combatTypes[kind].wall*n+' wall damage. Stronger garrisons limit damage and prevent a breach.':!loot?' Forts above level 5 resist assaults without artillery.':'')+
      (cover.escort?' Includes '+n+' '+combatTypes[cover.escort].name+' as escorts.':'')+
      ' Impact in '+(plan.seconds+siegeSetup)+'s including '+siegeSetup+'s setup · Home in '+time+'. Defenses are checked at impact. Only survivors carry loot and reports.'
  }
  function open(preferred,from,estate=''){
    holding=estate
    qty.value=1
    el('trackArmy').hidden=true
    result.textContent=''
    requested=preferred?key(preferred):null
    home.value=''
    dialog.showModal()
    sync(cities.filter(c=>!c.vacant),from)
    shippingPanel.refresh()
  }
  for(const node of [home,target,unit,good,qty,el('siegeEscort')])node.oninput=()=>{
    result.textContent=''
    if(node===target)requested=null
    if(node===home||node===unit)qty.value=1
    if(node===home||node===target)units()
    else quote()
  }
  el('closeSiege').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  el('battleForm').onsubmit=async e=>{
    e.preventDefault()
    if(go.disabled)return
    const src=source(),dst=enemy(),sentShip=isShip(unit.value)
    busy=true
    result.textContent=''
    quote()
    const answer=await shippingPanel.upgrade({county:src.county,id:crypto.randomUUID(),castle:dst.breached?'loot':'siege',
      destination:dst.county,target:dst.slot,kind:unit.value,escort:el('siegeEscort').value,quantity:qty.valueAsNumber,good:good.value})
    busy=false
    const b=answer?.battle
    if(!b){
      result.textContent=answer?.error||'Check the Mayor’s Desk before retrying.'
      shippingPanel.refresh()
    }else{
      const track=el('trackArmy')
      track.hidden=sentShip
      track.onclick=()=>{dialog.close();mayorsDesk.open(4,src.county)}
      result.textContent='Army dispatched. Track impact and return at the Mayor’s Desk under Marches.'
      qty.value=1
    }
    quote()
  }
  return {sync,open}
})()

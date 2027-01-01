const siegePanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('siege'),home=el('siegeHome'),target=el('siegeTarget'),order=el('siegeOrder')
  const picker=forcePicker(order),good=el('lootGood'),go=el('battleGo'),result=el('battleResult')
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
    const previous=home.value
    const owned=rows.filter(c=>c.mine)
    const ready=owned.find(c=>c.castle.home)
    choices(home,owned.map(c=>[title(c),c.county]),from||home.value||ready?.county,'No city founded')
    const rivals=cities.filter(c=>!c.mine&&!c.ally&&(!holding||c.county===holding))
    choices(target,rivals.map(c=>[title(c),key(c)]),requested||target.value,holding?'Holding unavailable':'No rival cities')
    if(target.value===requested)requested=null
    if(previous!==home.value)picker.reset()
    quote()
  }
  function quote(){
    const src=source(),dst=enemy(),counts=picker.read()
    const ready=src&&dst
    picker.sync(src,busy,k=>!isShip(k)||(ready&&shippingPanel.coastal(src.county)&&shippingPanel.coastal(dst.county)))
    const plan=ready?assaultPlan(counts,src,shippingPanel.net,src.county,dst.county):null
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
    const loot=!claim&&!!dst?.breached
    const full=loot&&src&&freightGoods.every(g=>src.stock[g]+src.reserved[g]>=src.storehouse.capacity)
    el('lootLabel').hidden=!!claim
    good.disabled=el('closeSiege').disabled=busy
    home.disabled=busy||!src
    target.disabled=busy||!dst||!!holding
    const warning=!src?'Build a city first.':!dst?holding?'You or a guild ally hold this estate.':'No rival cities are available.':
      restriction||councilPanel.block(dst)||(full?'Your Storehouse is full.':plan.error)
    go.disabled=busy||!!warning
    go.textContent=busy?'Sending…':claim?'Attack '+dst.role+' holding':loot?'Loot city':'Siege castle'
    const total=el('forceTotal'),rule=el('battleRule')
    total.hidden=!plan||!!plan.error
    rule.hidden=!!result.textContent&&!Object.keys(counts).length
    if(warning){rule.textContent=warning;return}
    const impact=plan.seconds+siegeSetup,seconds=impact+plan.seconds
    const scale=plan.land?fieldSupply(plan.land,null,impact).scale:1
    const force=plan.units.map(u=>({...u,scale:isShip(u.kind)?1:scale}))
    const {attack}=siegePower(force,0,0)
    const time=s=>(s>=60?Math.floor(s/60)+'m ':'')+s%60+'s'
    total.textContent=plan.quantity+(plan.quantity===1?' unit':' units')+' · '+attack+' attack'+(claim?'':' · '+armyCapacity(force)+' capacity')+
      '\nImpact in '+time(impact)+' · Home in '+time(seconds)
    const damage=force.reduce((n,u)=>n+Math.floor((combatTypes[u.kind].wall||0)*u.quantity*u.scale),0)
    rule.textContent=(counts.cannons?'One selected soldier escorts each cannon. ':'')+
      (claim?'The castle doubles garrison defense.':(loot?'Walls down. Beat the garrison to loot.':'Break the walls and beat the garrison to loot automatically.')+
      ' Take '+good.value+' first. The first 10% of each bin’s capacity stays safe.')+
      (scale<1?' Long march. Land strength at impact is '+Math.floor(scale*100)+'% without resupply. Send Grain and Iron from Marches after dispatch.':'')+
      (!loot?' A breach requires at least 20% more attack than defense.':'')+
      (!loot&&damage?' Up to '+damage+' artillery damage.':!loot?' Forts above level 5 resist assaults without artillery.':'')+
      ' Only survivors carry loot and reports.'
  }
  function open(preferred,from,estate=''){
    holding=estate
    picker.reset()
    el('trackArmy').hidden=true
    result.textContent=''
    requested=preferred?key(preferred):null
    home.value=''
    dialog.showModal()
    dialog.scrollTop=0
    sync(cities.filter(c=>!c.vacant),from)
    shippingPanel.refresh()
  }
  for(const node of [home,target,order,good])node.oninput=()=>{
    result.textContent=''
    el('trackArmy').hidden=true
    if(node===target)requested=null
    if(node===home)picker.reset()
    quote()
  }
  el('closeSiege').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  el('battleForm').onsubmit=async e=>{
    e.preventDefault()
    quote()
    if(go.disabled)return
    const src=source(),dst=enemy(),units=picker.read()
    busy=true
    result.textContent=''
    quote()
    const answer=await shippingPanel.upgrade({county:src.county,id:crypto.randomUUID(),castle:dst.breached&&!dst.role?'loot':'siege',
      destination:dst.county,target:dst.slot,units,good:good.value})
    busy=false
    const b=answer?.battle
    if(!b){
      result.textContent=answer?.error||'Check the Mayor’s Desk before retrying.'
      shippingPanel.refresh()
    }else{
      const track=el('trackArmy')
      track.hidden=Object.keys(units).every(isShip)
      track.onclick=()=>{dialog.close();mayorsDesk.open(4,src.county)}
      result.textContent='Army dispatched. Track impact and return at the Mayor’s Desk under Marches.'
      picker.reset()
    }
    quote()
    result.scrollIntoView({block:'nearest'})
  }
  return {sync,open}
})()

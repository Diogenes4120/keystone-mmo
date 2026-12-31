function createBarracks({el,owner,full,duration,fmt,item,submit,isSaving,refreshHall}){
  const hall=el('hall'),army=el('army'),form=el('trainingForm'),count=el('recruits')
  const quick=el('barracksAction'),train=el('train'),back=el('armyBack')
  const types=Object.keys(troopTypes),buttons=new Map()
  let selected=types[0],error='',loaded=false,failed=false
  const isOpen=()=>!army.hidden
  const total=city=>types.reduce((n,k)=>n+(city?.troops[k]||0),0)
  const priceText=price=>price.map(c=>fmt(c.amount)+' '+c.name).join(' · ')
  const limit=(city,plan)=>Math.min(plan===barracksPlan?100:Math.floor((city?.civic.free||0)/crewSize(selected)),100,...plan.cost.map(c=>Math.floor((city?.stock[c.name]||0)/c.amount)))
  const timer=end=>'<span data-finish="'+end+'">'+duration(end-shippingPanel.now())+'</span>'
  const buildLabel='<b>Build · '+duration(barracksPlan.seconds)+'</b><small>'+priceText(barracksPlan.cost)+'</small>'
  function reset(){
    army.hidden=true
    hall.classList.remove('military')
    el('hallHeading').textContent='City Center'
    error=''
  }
  function open(){
    selected=owner()?.training?.kind||types[0]
    count.value=1
    error=''
    army.hidden=false
    hall.classList.add('military')
    el('hallHeading').textContent='Barracks'
    paint()
    hall.scrollTop=army.scrollTop=0
    back.focus({preventScroll:true})
  }
  back.onclick=()=>{
    reset()
    refreshHall()
    el('openBarracks').focus()
  }
  el('openBarracks').onclick=open
  quick.onclick=()=>{
    const city=owner()
    open()
    if(city&&!city.barracks&&!city.pending.barracks&&limit(city,barracksPlan))order()
  }

  for(const type of types){
    const u=troopTypes[type],button=document.createElement('button')
    button.innerHTML='<span class="armyArt art-'+type+'" aria-hidden="true"></span>'+
      '<span class="unitText"><b>'+u.name+'</b><small>'+u.role+'</small></span>'+
      '<span class="shortName">'+u.short+'</span><strong></strong>'
    button.onclick=()=>{
      selected=type
      count.value=1
      error=''
      paint()
    }
    buttons.set(type,button)
    el('troopList').append(button)
  }

  function profile(city){
    const u=troopTypes[selected]
    for(const [type,btn] of buttons){
      const qty=city?.troops[type]||0
      btn.querySelector('strong').textContent=fmt(qty)
      btn.setAttribute('aria-label',troopTypes[type].name+', '+fmt(qty)+' in field reserve')
      btn.setAttribute('aria-pressed',String(type===selected))
      btn.disabled=isSaving()
    }
    el('soldier').className='armyArt art-'+selected
    el('unitName').textContent=u.name
    el('unitRole').textContent=u.role+' · '+duration(buildDuration(selected,city))+' each'
    el('unitOwned').textContent=fmt(city?.troops[selected]||0)+' field · '+fmt(city?.castle.stationed[selected]||0)+' in fort'
    el('ratings').innerHTML=['Attack','Defense','Speed','Scouting'].map(label=>{
      const value=u[label.toLowerCase()],scale=label==='Attack'?16:10
      return '<div><span>'+label+'</span><b>'+value+'<small>/'+scale+'</small></b><i style="--score:'+value*100/scale+'%"></i></div>'
    }).join('')
    el('strength').textContent=u.strength
    el('weakness').textContent=u.weakness
    if(selected==='cannons')el('strength').textContent='Field · '+u.attack+' attack, 0 defense, up to +'+u.wall+' wall damage. Fort · 0 attack, '+u.fortDefense+' defense before bonuses.'
  }

  function supplyQuote(city,n,active){
    const box=el('supplyQuote')
    const waiting=active?.kind===selected
    // When viewing a live order, only add the unfinished units to the forecast.
    const extra=waiting?active.quantity-active.completed:n
    const demand=unitUpkeep(selected,extra,(city?.bonus||0)*20)
    const goods=Object.keys(demand)
    const forecast=city&&goods.map(g=>city.rates[g]-city.upkeep[g]-demand[g])
    const deficit=forecast?.some(v=>v<0)
    const projected=city?.barracks&&(!active||waiting)
    const line=(label,values)=>'<div><b>'+label+'</b>'+goods.map((g,i)=>
      '<span'+(values[i]<0?' class="drain"':'')+'>'+item(g)+fmt(values[i])+' '+g+'</span>').join('')+'</div>'
    box.innerHTML=line(waiting?'Pending /h':'Upkeep /h',Object.values(demand))+
      (projected?line('New net /h',forecast):'')
    const warning=supplyWarning(city,selected)
    if(warning||projected&&deficit)box.innerHTML+='<small>'+(warning||'Upkeep will draw from storage. If supplies run out, affected missions pause and local defenders lose 25% strength.')+'</small>'
  }
  function quote(){
    const city=owner(),built=city?.barracks,end=city?.pending.barracks,active=city?.training
    const plan=built?troopTypes[selected]:barracksPlan
    const busy=isSaving()
    const valid=!built||(Number.isInteger(count.valueAsNumber)&&count.valueAsNumber>=1&&count.valueAsNumber<=100)
    const n=built&&valid?count.valueAsNumber:1
    const price=militaryPrice(plan,n),max=limit(city,plan)
    supplyQuote(city,n,active)
    const missing=price.filter(c=>city&&city.stock[c.name]<c.amount)
    el('batch').hidden=!built||!!active
    count.disabled=busy||!!active||!built
    el('less').disabled=busy||n<=1
    el('more').disabled=busy||n>=100
    el('maxTroops').disabled=busy||max<1
    const cost=el('unitCost')
    cost.hidden=!!active||!!end
    cost.innerHTML='<span>'+(city?'In stock':'Barracks cost')+'</span>'+price.map(c=>
      '<span>'+item(c.name)+(city?fmt(city.stock[c.name]):fmt(c.amount))+' '+c.name+'</span>').join('')
    train.disabled=busy||built&&n*crewSize(selected)>city.civic.free||!!active||!!end||!valid||!!missing.length||(!city&&(full()||(!loaded&&!failed)))
    train.classList.toggle('inProgress',!!end||!!active)
    let message=''
    if(busy)train.textContent='Starting…'
    else if(!loaded)train.textContent=failed?'Retry':'Loading…'
    else if(!city){
      train.textContent=full()?'County full':'Build city'
      message='Found a city here to build a Barracks.'
    }else if(end){
      train.innerHTML='<b>Building Barracks · '+timer(end)+'</b>'
      message='Training unlocks when construction finishes.'
    }else if(active){
      train.innerHTML='<b>'+troopTypes[active.kind].name+' · '+active.completed+' of '+active.quantity+' trained</b>'+
        '<small>Next recruit in '+timer(city.pending.recruit)+' · Done in '+timer(active.finish)+'</small>'
      message='One group trains at a time in each city.'
    }else if(!valid){
      train.textContent='Train troops'
      message='Enter a whole number from 1 to 100.'
    }else{
      train.innerHTML=built?'<b>Train '+n+' · '+duration(buildDuration(selected,city)*n)+'</b><small>'+priceText(price)+'</small>':
        '<b>Build Barracks · '+duration(plan.seconds)+'</b><small>'+priceText(price)+'</small>'
      message=missing.length?'Need '+missing.map(c=>fmt(c.amount-city.stock[c.name])+' more '+c.name).join(' and ')+'.':
        built?'This city supplies its troops at home and away.':'Build once to unlock all six troop types.'
    }
    el('armyStatus').textContent=error||(built&&!active?city.civic.free+' people free · '+n*crewSize(selected)+' needed · '+(n*crewSize(selected)>city.civic.free?'Reassign workers or upgrade Town Hall.':message):message)
    el('armyStatus').classList.toggle('short',!!error||!!missing.length&&!end&&!active)
  }
  function paint(){
    const city=owner(),end=city?.pending.barracks,active=city?.training
    el('barracksLevel').textContent=city?.barracks?fmt(total(city))+' in field reserve':end?'Under construction':'Train six troop types'
    el('openBarracks').disabled=quick.disabled=back.disabled=isSaving()
    quick.classList.toggle('working',!!end||!!active)
    quick.classList.toggle('unavailable',!city?.barracks&&!limit(city,barracksPlan))
    quick.innerHTML=end?'<b>Building</b>'+timer(end):
      active?'<b>Training · '+active.completed+'/'+active.quantity+'</b>'+timer(active.finish):
      city?.barracks?'<b>Train troops ›</b>':buildLabel
    if(!isOpen())return
    el('armyTotal').textContent=city?.barracks?fmt(city.castle.occupied)+' / '+fmt(city.castle.capacity)+' slots · '+city.castle.away+' away':end?'Under construction':'Troop preview'
    profile(city)
    quote()
  }
  async function order(){
    if(isSaving()||train.disabled)return
    if(!loaded){shippingPanel.refresh();return}
    if(!owner()){hall.close();el('cityButton').click();return}
    const built=owner().barracks
    error=''
    const answer=await submit({military:built?selected:'barracks',quantity:built?count.valueAsNumber:1,id:crypto.randomUUID()})
    if(!answer?.ok)error=answer?.error||'Could not confirm this order. Check the Barracks.'
    else count.value=1
    paint()
  }
  count.oninput=()=>{error='';quote()}
  function setCount(n){
    count.value=Math.max(1,Math.min(Number(count.max),n))
    count.oninput()
  }
  el('more').onclick=()=>setCount((count.valueAsNumber||0)+1)
  el('less').onclick=()=>setCount((count.valueAsNumber||1)-1)
  el('maxTroops').onclick=()=>setCount(limit(owner(),troopTypes[selected]))
  form.onsubmit=e=>{e.preventDefault();order()}
  return {isOpen,reset,sync(rows,unavailable){loaded=!!rows;failed=unavailable;paint()}}
}

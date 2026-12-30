const spyPanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('spyDialog'),from=el('spyFrom'),to=el('spyTo'),unit=el('spyUnit')
  const launch=el('spyLaunch'),feedback=el('spyFeedback'),preview=el('spyPreview')
  let data,busy=false,failed=false,requested,initial=false
  const key=c=>c.county+'|'+c.slot
  const label=c=>c.name+' · '+c.county
  const cities=()=>data?.cities||[]
  const origin=()=>cities().find(c=>c.mine&&c.county===from.value)
  const target=()=>cities().find(c=>key(c)===to.value)
  const ready=c=>Object.keys(troopTypes).some(k=>troopTypes[k].scouting&&c.troops[k]>0)
  const available=()=>Object.keys(troopTypes).sort((a,b)=>troopTypes[b].scouting-troopTypes[a].scouting)
  const seconds=n=>{
    const s=Math.max(0,Math.ceil(n))
    return (s>=60?Math.floor(s/60)+'m ':'')+s%60+'s'
  }
  function options(select,items,chosen,empty){
    const rows=items.length?items:[['',empty]]
    select.replaceChildren(...rows.map(([id,name])=>new Option(name,id)))
    if(rows.some(([id])=>id===chosen))select.value=chosen
    select.disabled=busy||!items.length
  }
  function choose(){
    const local=shippingPanel.county()
    const mine=cities().filter(c=>c.mine).sort((a,b)=>Number(ready(b))-Number(ready(a))||Number(b.county===local)-Number(a.county===local))
    const dest=requested&&cities().find(c=>key(c)===requested)
    const preferred=mine.find(c=>!dest||key(c)!==requested)
    options(from,mine.map(c=>[c.county,label(c)]),initial?preferred?.county:from.value,'No city founded')
    const src=origin()
    const others=cities().filter(c=>src&&key(c)!==key(src)).sort((a,b)=>a.mine-b.mine||Number(b.county===local)-Number(a.county===local))
    options(to,others.map(c=>[key(c),label(c)+(c.mine?' · Practice':' #'+c.slot)]),initial?requested:to.value,'No other cities')
    const kinds=available().filter(k=>troopTypes[k].scouting>0&&src?.troops[k]>0)
    options(unit,kinds.map(k=>[k,troopTypes[k].name+' · '+src.troops[k]+' ready']),initial?'':unit.value,'No troops at home')
    if(data)initial=false
    estimate()
  }
  function estimate(){
    const src=origin(),dst=target(),u=troopTypes[unit.value]
    const plan=src&&dst&&u?shippingPanel.plan(src.county,dst.county,unit.value):null
    const warning=councilPanel.block(dst)||supplyWarning(src,unit.value)
    launch.disabled=busy||!!warning||!plan
    launch.textContent=busy?'Sending…':!plan?'Send spy':(dst.mine?'Start practice':'Send spy')+' · '+seconds(plan.seconds*2)+' round trip'
    if(!plan){
      const msg=!data?(failed?'Could not load your cities. Reopen Spy to retry.':'Loading cities…'):
        !src?'Build a city to send your first spy.':!dst?'You need another city to scout. You can practice between two of your own cities.':
        'Train troops at City Center → Barracks, or wait for a spy to return.'
      preview.textContent=msg
      return
    }
    if(warning){preview.textContent=warning;return}
    const reveal=['Garrison size, Star Castle and Barracks']
    if(u.scouting>=4)reveal.push('troop types and defense')
    if(u.scouting>=8)reveal.push('resource stocks')
    if(u.scouting>=10)reveal.push('building levels')
    preview.innerHTML='<div class="spyProfile"><span class="armyArt art-'+unit.value+'"></span><div><b>'+u.name+'</b><small>Speed '+u.speed+'/10 · Scouting '+u.scouting+'/10</small></div></div>'+
      '<div class="spyStats"><span>One way <b>'+seconds(plan.seconds)+'</b></span><span>Detection risk <b>'+plan.risk+'%</b></span></div>'+
      '<p><b>Report</b> · '+reveal.join(', ')+'.</p><small>'+(dst.mine?'Practice in your own city. Detection is simulated.':'If detected, the mayor learns who sent the spy. A detected spy dies if scouts are stationed there.')+' Only returning spies bring reports.</small>'
  }
  function ongoing(){
    const box=el('spyOutgoing')
    box.replaceChildren()
    for(const m of data?.intel.active||[]){
      const line=document.createElement('div')
      line.className='spyTrip'
      const text=document.createElement('span'),timer=document.createElement('b')
      text.textContent=troopTypes[m.kind].name+' · '+m.fromName+' → '+m.toName
      timer.dataset.eta=m.returned
      timer.dataset.seen=m.observed
      line.append(text,timer)
      box.append(line)
    }
    tick()
  }
  function tick(){
    if(!dialog.open)return
    const now=shippingPanel.now()
    for(const node of dialog.querySelectorAll('[data-eta]')){
      node.textContent=now<node.dataset.seen?'Outbound · '+seconds(node.dataset.seen-now):
        now<node.dataset.eta?'Due home in '+seconds(node.dataset.eta-now):'Due home'
    }
  }
  function open(city=null,source=''){
    requested=city?key(city):null
    initial=true
    feedback.textContent=''
    dialog.showModal()
    choose()
    if(source&&cities().some(c=>c.mine&&c.county===source)){from.value=source;choose()}
    ongoing()
    dialog.scrollTop=0
    shippingPanel.refresh()
  }
  el('spyButton').onclick=()=>open()
  el('spyClose').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  el('spyHistoryTab').onclick=()=>{dialog.close();mayorsDesk.open(2,from.value)}
  from.onchange=()=>{feedback.textContent='';choose()}
  to.onchange=unit.onchange=()=>{feedback.textContent='';estimate()}
  el('spyForm').onsubmit=async e=>{
    e.preventDefault()
    if(launch.disabled||busy)return
    const dst=target(),src=origin(),spy=unit.value
    busy=true
    el('spyClose').disabled=el('spyHistoryTab').disabled=true
    feedback.textContent=''
    choose()
    const answer=await shippingPanel.spy({id:crypto.randomUUID(),origin:src.county,destination:dst.county,target:dst.slot,spy})
    busy=false
    el('spyClose').disabled=el('spyHistoryTab').disabled=false
    feedback.textContent=answer?.ok?'Spy sent. If the spy returns, check the Mayor’s Desk in '+src.name+'.':answer?.error||'Could not start this mission.'
    choose()
    ongoing()
  }
  setInterval(tick,1000)
  return {open,unavailable(){failed=true;mayorsDesk.unavailable();if(dialog.open)estimate()},sync(next){
    const back=data?.intel.active.find(m=>next?.intel.reports.some(r=>r.id===m.id))
    data=next
    failed=!data
    mayorsDesk.sync(data)
    el('spyButton').classList.toggle('onMission',!!data?.intel.active.length)
    if(dialog.open){
      if(back)feedback.textContent='Report received from '+back.toName+'. Open Spy reports to read it.'
      choose()
      ongoing()
    }
  }}
})()

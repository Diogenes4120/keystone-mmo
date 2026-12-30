const rankings=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('standings'),list=el('rankList'),badge=el('siteRank')
  let rows,selected,spotlight,category='world',updated=0,busy=false,failed=false
  const labels={
    world:['World rank','One point for each player you outrank in each of the four categories. Tied scores share a rank.','pts'],
    economy:['Strongest economy','Combined hourly production capacity across all cities, including regional, building, workforce and research bonuses.','/h'],
    army:['Largest army','Your troops and warships, including units in forts and on missions. Allied guests count for their owner.','units'],
    trade:['Most profitable trader','Estimated margin on deliveries to other players. Regional specialties are worth 2 points locally and 3 elsewhere. Profit equals destination value minus origin value. These points measure routes. Market sales pay actual Gold on delivery.','est. pts'],
    battles:['Most battles won','Wins include sieges, loot, convoy raids and successful defenses. Every contributing player earns a win on a successful guild siege.','wins']
  }
  const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
  const owner=key=>key&&rows?.find(r=>r.sites.includes(key))
  function updateBadge(){
    badge.hidden=!selected
    const entry=owner(selected)
    badge.textContent=entry?'World rank #'+entry.ranks.world+' ›':failed?'Rank unavailable · Retry':'World rank …'
    badge.title=entry?'View standings for '+entry.name:'Open leaderboard'
  }
  function render(){
    updateBadge()
    if(!dialog.open)return
    const [title,rule,unit]=labels[category]
    const me=rows?.find(r=>r.mine)
    const marked=owner(spotlight)
    el('rankMetric').textContent=title
    el('rankRule').textContent=rule
    el('rankCount').textContent=rows?rows.length+' player'+(rows.length===1?'':'s')+' · All provinces':'All provinces'
    el('myRank').textContent=me?'Your rank #'+me.ranks[category]:''
    el('rankRefresh').disabled=busy
    for(const btn of el('rankOptions').children)btn.setAttribute('aria-pressed',String(btn.dataset.sort===category))
    list.replaceChildren()
    if(failed)list.append(node('p','Could not refresh standings. Try again.'))
    if(!rows?.length){
      if(!failed)list.append(node('p',busy?'Loading standings…':'Found a city to become the first ranked player.'))
      return
    }
    const entries=[...rows].sort((a,b)=>a.ranks[category]-b.ranks[category]||a.name.localeCompare(b.name))
    for(const entry of entries){
      const row=document.createElement('details'),head=document.createElement('summary')
      const rank=entry.ranks[category]
      row.className='standing'+(entry.mine?' ownRank':'')
      row.open=entry===marked
      const name=node('div','')
      name.append(node('b',entry.name+(entry.mine?' · You':'')),node('small',entry.county+' #'+entry.slot+' · '+entry.sites.length+(entry.sites.length===1?' city':' cities')))
      const score=node('strong',entry[category].toLocaleString('en-US',{maximumFractionDigits:2}))
      score.append(node('small',unit))
      const place=node('span','#'+rank)
      place.className='place place'+rank
      head.append(place,name,score)
      const breakdown=node('div','')
      breakdown.className='scoreGrid'
      for(const [id,title] of [['economy','Economy /h'],['army','Army'],['trade','Est. profit'],['battles','Wins']]){
        const item=node('div',title)
        item.append(node('b',entry[id].toLocaleString('en-US')),node('small','Rank #'+entry.ranks[id]))
        breakdown.append(item)
      }
      const profile=node('button','View player profile')
      profile.className='rankProfile'
      profile.onclick=()=>playerCard.open(entry.sites[0],entry)
      row.append(head,breakdown,profile)
      list.append(row)
    }
    if(marked)list.querySelector('[open]')?.scrollIntoView({block:'nearest'})
  }
  async function refresh(){
    if(busy)return
    busy=true
    failed=false
    render()
    try{
      const response=await keystoneAccount.request('/api/transport?rankings=1',{cache:'no-store'})
      if(!response.ok)throw Error()
      rows=(await response.json()).entries
      updated=Date.now()
    }catch{failed=true}
    finally{busy=false;render()}
  }
  function open(key){
    spotlight=key
    category='world'
    dialog.showModal()
    list.scrollTop=0
    refresh()
    render()
  }
  for(const button of el('rankOptions').children)button.onclick=()=>{
    category=button.dataset.sort
    list.scrollTop=0
    render()
  }
  el('rankTab').onclick=()=>open(null)
  badge.onclick=()=>open(selected)
  el('rankClose').onclick=()=>dialog.close()
  el('rankRefresh').onclick=refresh
  return {focusCity(city){
    selected=city?city.county+'/'+city.slot:null
    updateBadge()
    if(selected&&(!owner(selected)||Date.now()-updated>15000))refresh()
  }}
})()

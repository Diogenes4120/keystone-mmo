const guildPanel=(()=>{
  const el=id=>document.getElementById(id),dialog=el('guild')
  const from=el('guildFrom'),to=el('guildTo'),kind=el('guildType'),qty=el('guildCount')
  const message=el('guildResult'),send=el('sendParty')
  let state,mode='defend',specified='',busy=false
  const key=c=>c.county+'/'+c.slot
  const label=c=>c.name+' · '+c.county+' #'+c.slot
  const cities=()=>state?.cities||[]
  const source=()=>cities().find(c=>c.mine&&key(c)===from.value)
  const target=()=>cities().find(c=>key(c)===to.value)
  const orders=()=>state?.guild?.orders||[]
  const leader=()=>orders().find(d=>d.id===d.rally&&!d.returned&&d.destination===target()?.county&&d.target===target()?.slot)
  const element=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node}
  const button=(label,action)=>{
    const btn=element('button',label)
    btn.type='button'
    btn.disabled=busy
    btn.onclick=action
    return btn
  }
  function choices(node,items,empty,selected=node.value){
    node.replaceChildren(...(items.length?items:[[empty,'']]).map(([name,value])=>new Option(name,value)))
    if(items.some(([,id])=>id===selected))node.value=selected
    node.disabled=busy||!items.length
  }
  function troops(){
    const c=source()
    choices(kind,Object.keys(combatTypes).filter(k=>c?.troops[k]&&(!isShip(k)||shippingPanel.coastal(target()?.county)))
      .map(k=>[combatTypes[k].name+' ('+c.troops[k]+')',k]),'None ready')
    quote()
  }
  function quote(){
    const c=source(),dst=target(),defend=mode==='defend',type=combatTypes[kind.value]
    const available=c?.troops[kind.value]||0,n=qty.valueAsNumber
    qty.max=String(available)
    qty.disabled=busy||!available
    const valid=n>0&&n<=available&&Number.isInteger(n)
    const cover=escortChoice('guild',c,kind.value,n,busy)
    const size=n*(cover.escort?2:1)
    const march=defend&&c&&dst&&type?shippingPanel.plan(c.county,dst.county,kind.value).seconds:0
    const siege=leader()
    const restriction=!defend&&!siege&&councilPanel.titleRule(dst?.county)
    const warning=!defend&&councilPanel.block(dst)||supplyWarning(c,kind.value)
    send.disabled=busy||!!restriction||!!warning||!valid||!dst||!cover.ok
    send.textContent=defend?'Send defenders':siege?'Join siege':'Start rally'
    el('orderSummary').textContent=!c?'Build a city before sending troops.':
      !dst?defend?'You need another guild member with a city to defend.':'No rival cities with intact walls are available.':
      restriction?restriction:!available?'Train '+(defend?'defenders':'troops')+', withdraw them from the fort or wait for their return.':
      !valid?'Choose up to '+available+' troops.':
      warning?warning:!cover.ok?'Each cannon needs one non-cannon field escort. Select enough escorts or send fewer guns.':
      defend?'Arrives in '+march+'s. Adds '+(n*(fortStats(kind.value).defense+(cover.escort?fortStats(cover.escort).defense:0))*(dst.breached?1:2))+' defense on arrival. Reserves '+size+(isShip(kind.value)?' ship berth':' slot')+(size===1?'':'s')+' for 24 hours or until recalled.'+(isShip(kind.value)?'':' Field supplies last 6 hours on guard. Resupply from the Mayor’s Desk under Marches.'):
      (n*fieldPower(kind.value,cover.escort))+' attack'+(type.wall?' + '+(type.wall*n)+' direct wall damage':'')+'. '+
      'A breach requires at least 20% more attack than defense. Check Marches for resupply after launch. '+
      (dst.role?'The rally leader can win the '+dst.role+' estate. ':'The leader receives the loot. ')+(siege?'The leader launches the siege. You can recall troops before launch.':'Guild members have 30 minutes to join. Launch from Active orders before time runs out.')+
      (!siege?councilPanel.crownNotice(dst.county):'')
  }
  function choose(){
    const defend=mode==='defend'
    el('defendMode').setAttribute('aria-pressed',String(defend))
    el('rallyMode').setAttribute('aria-pressed',String(!defend))
    el('guildDestLabel').firstElementChild.textContent=defend?'Allied city':'Rival city'
    const own=cities().filter(c=>c.mine).sort((a,b)=>Number(!!b.castle.home)-Number(!!a.castle.home))
    const valid=cities().filter(c=>!c.mine&&(defend?c.ally:!c.ally&&!c.breached))
    choices(from,own.map(c=>[label(c),key(c)]),'No home city')
    choices(to,valid.map(c=>[label(c),key(c)]),defend?'No allied cities':'No siege targets',specified||to.value)
    if(specified===to.value)specified=''
    troops()
  }
  function selectMode(next,city){
    mode=next
    specified=city?key(city):''
    qty.value=1
    message.textContent=''
    if(state?.guild)choose()
  }
  function board(){
    const box=el('guildOrders')
    box.replaceChildren()
    if(!orders().length)box.append(element('p','No active orders.'))
    for(const row of orders()){
      if(row.rally&&row.id!==row.rally)continue
      const team=row.rally?orders().filter(d=>d.rally===row.id):[row]
      const card=element('article','')
      const name=row.toName+' · '+row.destination
      const arrival=row.returned?row.impact??(row.launched+row.returned)/2:row.arrives
      const returning=row.returned?state.now>=arrival:state.now>=row.expires,outbound=!returning&&arrival>state.now
      const heading=returning?'Returning from ':outbound?'Marching to ':row.rally?'Siege of ':'Defending '
      card.append(element('b',heading+name))
      if(row.rally){
        const force=team.reduce((sum,u)=>sum+u.quantity*fieldPower(u.kind,u.escort),0)
        const guns=team.reduce((sum,u)=>sum+u.quantity*(combatTypes[u.kind].wall||0),0)
        card.append(element('small',force+' attack'+(guns?' + up to '+guns+' wall damage':'')+(seatRole(row.destination)?'':' · Carry '+armyCapacity(team))+' · Led by '+row.fromName))
      }
      const eta=element('small','')
      eta.dataset.ends=returning?row.homeAt:outbound?arrival:row.expires
      card.append(eta)
      for(const d of team){
        const line=element('div','')
        line.append(element('span',d.quantity+' '+(d.kind==='cannons'&&d.quantity===1?'Cannon':combatTypes[d.kind].name)+(d.escort?' + '+(d.cover??d.quantity)+' '+combatTypes[d.escort].name:'')+' · '+d.fromName+(d.mine?' (you)':'')))
        if((d.mine||d.host)&&!returning&&!row.returned){
          const cancel=d.id===d.rally
          line.append(button(cancel?'Cancel rally':d.host?'Release':'Recall',()=>post({guild:'recall',id:d.id},cancel?'Rally canceled.':row.rally?'Troops released.':'Troops heading home.')))
        }
        card.append(line)
      }
      if(row.rally&&!row.returned){
        const actions=element('div','')
        const dst=cities().find(c=>c.county===row.destination&&c.slot===row.target)
        if(dst&&!dst.breached&&!dst.ally){
          actions.append(button('Add troops',()=>{selectMode('rally',dst);el('guildForm').scrollIntoView({block:'nearest'})}))
          if(row.mine&&councilPanel.titleRule(dst.county))actions.append(element('small',councilPanel.titleRule(dst.county)))
          else if(row.mine){
            const notice=councilPanel.crownNotice(dst.county)
            if(notice)actions.append(element('small',notice))
            actions.append(button('Launch siege',()=>post({castle:'siege',rally:row.id,county:row.origin,destination:row.destination,target:row.target})))
          }
        }else actions.append(element('small','Target unavailable. Recall your troops.'))
        card.append(actions)
      }
      box.append(card)
    }
    tick()
    el('guildRoster').replaceChildren(...cities().filter(c=>c.ally||c.mine).map(c=>button(label(c)+(c.mine?' · You':' · Defend ›'),()=>{
      if(!c.mine){selectMode('defend',c);el('guildForm').scrollIntoView({block:'nearest'})}
      else{dialog.close();enterCounty(atlas.provinces.find(p=>p.name===baseCounty(c.county)))}
    })))
  }
  function tick(){
    if(!dialog.open)return
    for(const line of dialog.querySelectorAll('[data-ends]')){
      const t=Math.ceil(Number(line.dataset.ends)-shippingPanel.now())
      line.textContent=t<=0?'Updating…':(t>=3600?Math.floor(t/3600)+'h ':'')+(t>=60?Math.floor(t/60)%60+'m ':'')+t%60+'s left'
    }
  }
  function paint(){
    if(!dialog.open)return
    const guild=state?.guild
    el('guildTitle').textContent=guild?.name||'Guild'
    el('membership').hidden=!!guild
    el('company').hidden=el('guildBoard').hidden=!guild
    for(const btn of dialog.querySelectorAll('button,input'))btn.disabled=busy
    if(!guild)return
    el('members').textContent=guild.members+' member'+(guild.members===1?'':'s')
    el('shareCode').textContent='Copy code · '+guild.code
    choose()
    board()
  }
  async function post(order,notice){
    if(busy)return
    busy=true
    message.textContent=''
    paint()
    const answer=await shippingPanel.upgrade({id:crypto.randomUUID(),...order})
    busy=false
    const b=answer?.battle
    if(answer?.ok){
      message.textContent=b?'Siege launched. Track the march at the Mayor’s Desk. Only survivors bring reports.':notice
      qty.value=1
      if(order.guild==='leave'){el('guildCode').value='';el('guildName').value=''}
    }else{
      message.textContent=answer?.error||'Could not confirm this order. Check Active orders.'
      shippingPanel.refresh()
    }
    paint()
    if(answer?.ok&&['create','join'].includes(order.guild))dialog.scrollTop=0
    else message.scrollIntoView({block:'nearest'})
  }
  function open(next='defend',city){
    selectMode(next,city)
    dialog.showModal()
    dialog.scrollTop=0
    paint()
    shippingPanel.refresh()
  }
  from.onchange=()=>{qty.value=1;troops()}
  kind.onchange=()=>{qty.value=1;quote()}
  to.onchange=()=>{specified='';troops()}
  qty.oninput=el('guildEscort').onchange=quote
  el('guildTab').onclick=()=>open()
  el('closeGuild').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  el('createGuild').onsubmit=e=>{e.preventDefault();post({guild:'create',name:el('guildName').value},'Guild created. Share your invitation code.')}
  el('joinGuild').onsubmit=e=>{e.preventDefault();post({guild:'join',code:el('guildCode').value},'Joined the guild.')}
  el('leaveGuild').onclick=()=>{if(confirm('Leave this guild? If you are the last member, the invitation code will expire.'))post({guild:'leave'},'You left the guild.')}
  el('shareCode').onclick=async()=>{
    const code=state.guild.code
    try{await navigator.clipboard.writeText(code);message.textContent='Invitation code copied.'}
    catch{message.textContent='Invitation code · '+code}
  }
  el('syncGuild').onclick=()=>shippingPanel.refresh()
  el('defendMode').onclick=()=>selectMode('defend')
  el('rallyMode').onclick=()=>selectMode('rally')
  el('guildForm').onsubmit=e=>{
    e.preventDefault()
    if(send.disabled)return
    const dst=target()
    post({guild:mode,county:source().county,destination:dst.county,target:dst.slot,kind:kind.value,escort:el('guildEscort').value,
      quantity:qty.valueAsNumber,rally:leader()?.id},mode==='defend'?'Defenders dispatched. They begin defending on arrival.':'Troops committed. See Active orders to launch or recall.')
  }
  setInterval(tick,1000)
  return {open,sync(next){state=next;paint()}}
})()

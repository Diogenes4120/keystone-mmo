const councilPanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('council'),body=el('civBody'),result=el('civResult')
  const labels={workers:'Population',academy:'Research Academy',hospital:'Hospital',letters:'Messages',pacts:'Diplomacy',bank:'Guild treasury',chat:'Guild chat',history:'Trade history'}
  const names={neutral:'Neutral',war:'At war',alliance:'Alliance',nap:'Nonaggression pact',truce:'Peace treaty',peace:'Peace treaty'}
  const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:2})
  const time=t=>new Date(1000*t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
  const length=t=>[t>=3600?Math.floor(t/3600)+'h':'',t>=60?Math.floor(t/60)%60+'m':'',t%60?t%60+'s':''].filter(Boolean).join(' ')
  const timer=t=>`<span data-until="${t}"></span>`
  const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const button=(label,action,arg='',off=false)=>`<button data-do="${action}" data-arg="${esc(arg)}" ${off?'disabled':''}>${esc(label)}</button>`
  const select=(id,label,options,value)=>`<label>${label}<select id="${id}">${options.map(([key,name])=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`
  const row=(title,caption,action='')=>`<div class="civRow"><div><b>${esc(title)}</b><small>${caption}</small></div>${action}</div>`
  const sum=o=>Object.values(o).reduce((n,v)=>n+v,0)
  let data,page='',cityKey,contact,resource='',busy=false,confirming=false,last=''
  let workerStep=1
  const community=()=>data?.community
  const people=()=>community()?.people||[]
  const city=()=>data?.cities.find(c=>c.mine&&c.county===cityKey)
  const person=k=>people().find(p=>p.key===k)
  const unseen=p=>community().mail.filter(m=>m.from===p.key&&m.unread).length
  const clock=()=>dialog.querySelectorAll('[data-until]').forEach(n=>n.textContent=length(Math.max(0,Math.ceil(n.dataset.until-shippingPanel.now())))||'Finishing…')
  setInterval(()=>{if(dialog.open)clock()},1000)
  function block(target){
    if(target?.mine)return ''
    if(community()?.shield)return 'Beginner protection active. Open Diplomacy to end it early.'
    if(target?.protectedUntil)return 'Under beginner protection until '+time(target.protectedUntil)+'.'
    if(['alliance','nap','truce'].includes(target?.relation))return names[target.relation]+' in effect.'
    return ''
  }
  function holding(c){
    el('civicList').hidden=!c
    if(!c)return
    cityKey=c.county
    const v=c.civic
    el('civFree').textContent=fmt(v.free)+' of '+fmt(v.total)+' free · Manage workers ›'
    el('civRank').textContent=v.studying?'Studying '+v.studying.subject:sum(v.research)+' / '+researchLimit(c.treasury.level)+' ranks · Research ›'
    el('civBeds').textContent='Lv. '+v.hospital+' · '+sum(v.wounded)+' wounded · '+(v.treating?'Treating':'Manage ›')
    el('shieldOpen').hidden=!c.protectedUntil
    el('shieldOpen').textContent='Protected until '+time(c.protectedUntil)+' ›'
  }
  function cityOffice(c){
    const v=c.civic
    if(page==='workers'){
      const assigned=v.military+v.employed
      return `<div class="civStat"><b>${v.free} available</b>${assigned} / ${v.total} people assigned</div>
        <div class="civBar"><i style="width:${100*v.employed/v.total}%"></i><i style="width:${100*v.military/v.total}%"></i></div>
        <small>${v.employed} workers · ${v.military} military, including orders</small>
        <p>Buildings produce without workers. Assign up to ${workerLimit} workers per good to increase production. Each Town Hall upgrade adds 50 people.</p>
        <div class="workerSteps" role="group" aria-label="Workers per adjustment">Adjust by
          ${[1,10,50,workerLimit].map(n=>`<button data-do="step" data-arg="${n}" aria-pressed="${n===workerStep}">${n===workerLimit?'Max':n}</button>`).join('')}
        </div>`+
        freightGoods.map(g=>{
          const n=v.workers[g]
          return row(g,fmt(hourlyBalance(c,g).rate)+'/h net · '+c.levels[g]+' base'+(c.pending[g]?' + 1 reserved':''),
            `<div class="civStep">${button('−','less',g,!n)}<strong>+${n}</strong>${button('+','more',g,n>=workerLimit||!v.free)}</div>`)
        }).join('')
    }
    if(page==='academy'){
      const cap=researchLimit(c.treasury.level),used=sum(v.research),q=v.studying
      return `<div class="civStat"><b>${used} / ${cap} ranks</b>${fmt(c.treasury.balance)} Gold</div>
        <p>Choose a specialty for this city. Each field has five permanent ranks. Every two Town Hall upgrades unlock another rank to spend, up to 25.</p>`+
        (q?row('In study',q.subject+' · Rank '+q.amount,timer(q.finish)):'')+
        Object.entries(researchFields).map(([k,detail])=>{
          const rank=v.research[k],price=researchPrice(rank)
          if(k==='Naval'&&!c.castle.shipCapacity)return row(k,'Available in coastal cities')
          return row(k+' · '+rank+'/5',detail,rank===5?'<strong>Mastered</strong>':button('Study · '+price.gold+' Gold · '+length(price.seconds),'research',k,!!q||used>=cap||price.gold>c.treasury.balance))
        }).join('')
    }
    const h=v.hospital,cost=hospitalCost(h),q=v.treating
    return row('Hospital · Level '+h,carePercent(h)+'% recovery · '+fmt(c.treasury.balance)+' Gold',
      c.pending.Hospital?timer(c.pending.Hospital):h===levelCap?'Max level':button('Upgrade · '+length(upgradeSeconds(h)),'upgrade','',goldFee(h)>c.treasury.balance||cost.some(x=>x.amount>c.stock[x.name])))+
      (cost.length&&!c.pending.Hospital?`<small>Next level · ${goldFee(h)} Gold · ${cost.map(x=>x.amount+' '+x.name).join(' · ')} · +1% recovery</small>`:'')+
      `<p>Recover a share of land soldiers lost in castle battles. Fractions carry over by troop type. Wiped attacking armies, cannons and ships cannot be recovered.</p>
      <h3>Infirmary · ${sum(v.wounded)} wounded</h3><p>1 Gold, one free person and 30 seconds per soldier. Treated troops return to the field reserve.</p>`+
      (q?row('In treatment',q.amount+' '+troopTypes[q.subject].name,timer(q.finish)):'')+
      (sum(v.wounded)?Object.entries(v.wounded).filter(([,n])=>n).map(([k,n])=>{
        const max=Math.min(n,c.treasury.balance,v.free)
        return row(troopTypes[k].name,n+' wounded · '+v.free+' people free',button('Treat '+max+' · '+max+' Gold','heal',k,!!q||!max))
      }).join(''):'<p>No soldiers awaiting treatment.</p>')
  }
  function picker(){
    const others=people().filter(p=>!p.mine)
    if(!others.length)return '<p>Other mayors will appear here when they found a city.</p>'
    if(!others.some(p=>p.key===contact))contact=others.find(p=>page==='letters'?unseen(p):p.proposal&&!p.outgoing)?.key||others[0].key
    return select('civContact','Player · home city',others.map(p=>[p.key,p.name+' · '+p.county+' #'+p.key.split('/').pop()+(unseen(p)?' · '+unseen(p)+' unread':'')+(p.proposal&&!p.outgoing?' · Proposal':'')]),contact)
  }
  function pacts(m){
    const shield=row('Beginner protection',m.shield?'Ends '+time(m.shield)+' · '+timer(m.shield):'Inactive · New players receive 72 hours from their first city.',m.shield?button(confirming?'Confirm permanent end':'End early',confirming?'release':'confirm'):'')
    const choose=picker(),p=person(contact)
    let html=shield+'<p>Protection blocks hostile missions both ways. Treaties affect new orders. Troops already marching complete their orders.</p>'+choose
    if(!p)return html
    const offer=(s,k)=>button(s,'diplomacy',k)
    html+=row(names[p.status],(p.guildmate?'Guild member · ':'')+(p.expires?'Until '+time(p.expires):p.shield?'Protected until '+time(p.shield):'Diplomatic standing'),button('Message','letters'))
    if(p.proposal)html+=row(names[p.proposal],p.outgoing?'Waiting for a reply':'Incoming proposal',p.outgoing?offer('Withdraw','cancel'):offer('Accept','accept')+offer('Decline','decline'))
    else if(p.status==='war')html+=offer('Offer peace · 24h truce','peace')
    else if(p.status==='alliance')html+=offer('End alliance · 24h truce','end')
    else if(p.status==='neutral')html+='<div class="civActions">'+offer('Offer alliance','alliance')+offer('Offer pact · 72h','nap')+(!p.guildmate&&!p.shield&&!m.shield?offer('Declare war','war'):'')+'</div>'
    return html+'<p>Allies can escort each other’s convoys. Alliances, pacts and truces block attacks, raids and spying. War marks a rival for both players until peace is accepted.</p>'
  }
  function messages(m){
    const group=page==='chat',choose=group?'':picker()
    if(!group&&!person(contact))return choose
    const letters=m.mail.filter(l=>group?l.guild:!l.guild&&(l.to===contact||l.from===contact))
    return choose+`<div class="civThread">${letters.length?letters.reverse().map(l=>{
      const p=person(l.from)
      return `<div class="civLetter ${p?.mine?'sent':''}"><small>${esc(p?.mine?'You':p?.name)} · ${time(l.sent)}</small>${esc(l.body)}</div>`
    }).join(''):'<p>No messages yet.</p>'}</div>
      <textarea id="civMessage" maxlength="500" rows="3" aria-label="Write a message" placeholder="Write to ${group?'your guild':esc(person(contact).name)}…"></textarea>
      <div class="civActions">${button(group?'Send to guild':'Send privately',group?'chat':'letter')}${letters.some(l=>l.unread)?button('Mark read','read'):''}${!group?button('Diplomacy','pacts'):''}</div>`
  }
  function bank(m){
    const choices=rows=>rows.map(c=>[c.county+'/'+c.slot,c.name+' · '+c.county+(c.mine?' · '+fmt(c.treasury.balance)+' Gold':'')])
    return `<div class="civStat"><b>${fmt(m.bank)} Gold</b>${m.treasurer?'Treasurer':'Member'}</div>
      <p>Pool Gold for supplies, fortifications or campaigns. The longest-serving member can issue grants to guild cities.</p>
      <div class="civPair"><label>Gold<input id="civGold" inputmode="numeric" type="number" min="1" value="1"></label>
      <label>Purpose<input id="civNote" maxlength="80" placeholder="Fort repairs"></label></div>`+
      row('Deposit',select('civSource','From your city',choices(data.cities.filter(c=>c.mine))),button('Deposit','deposit'))+
      (m.treasurer?row('Grant',select('civDest','To member city',choices(data.cities.filter(c=>c.mine||c.ally))),button('Send grant','grant','',!m.bank)):'')+
      '<h3>Recent transactions</h3>'+(m.ledger.map(l=>row(l.note,esc(l.by)+' · '+esc(l.city)+' · '+time(l.at),(l.gold>0?'+':'')+fmt(l.gold)+' Gold')).join('')||'<p>No transactions yet.</p>')
  }
  function history(m){
    const records=m.prices.filter(p=>!resource||resource===p.good),total=k=>records.reduce((a,p)=>a+p[k],0)
    return select('civGood','Market goods',[['','All resources'],...[...freightGoods,'Mixed lots'].map(g=>[g,g])],resource)+
      `<div class="civStat"><b>${fmt(total('sales')-total('purchases'))} Gold net</b>${fmt(total('sales'))} sold · ${fmt(total('purchases'))} spent</div>
      <small>Your settled sales minus purchases, before production costs. Excludes pending deliveries.</small>
      <h3>Market average · all deliveries</h3>`+(records.map(p=>row(p.good,fmt(p.volume)+' units',fmt(p.value/p.volume)+' Gold / unit')).join('')||'<p>No completed trades yet.</p>')+
      '<h3>Recent trades</h3>'+m.history.filter(h=>!resource||resource===(h.good.startsWith('{')?'Mixed lots':h.good)).map(h=>row((h.sale?'Sold · ':h.purchase?'Bought · ':'')+cargoText(cargoLines(h.good,h.amount)),time(h.arrival)+' · '+fmt(h.price/h.amount)+(h.good.startsWith('{')?' avg.':' each')+(h.stolen?' · '+h.stolen+' stolen':''),fmt(h.price)+' Gold')).join('')
  }
  function paint(reset=false){
    if(!dialog.open)return
    const m=community(),c=city(),local=['workers','academy','hospital'].includes(page),group=['chat','bank'].includes(page)
    el('civTitle').textContent=labels[page]
    el('civPlace').textContent=local&&c?c.name+' · '+c.county:group?data?.guild?.name||'Guild':page==='history'?'Marketplace':'Mayor’s Desk'
    const html=!m?'Loading…':page==='history'?history(m):!people().some(p=>p.mine)?'<p>Found a city to get started.</p>':
      group&&!data.guild?'<p>Join a guild first.</p>':local?c?cityOffice(c):'Choose a city.':page==='bank'?bank(m):page==='pacts'?pacts(m):messages(m)
    if(!reset&&html===last)return
    const active=document.activeElement
    const cursor=active?.tagName==='TEXTAREA'||active?.id==='civNote'?[active.selectionStart,active.selectionEnd]:null
    const fields=[...body.querySelectorAll('input,textarea,#civSource,#civDest')].map(n=>[n.id,n.value])
    const focus=document.activeElement?.id,scroll=body.scrollTop
    last=html;body.innerHTML=html
    if(!reset)for(const [id,value] of fields)if(el(id))el(id).value=value
    if(!reset&&focus&&body.contains(el(focus))){
      el(focus).focus({preventScroll:true})
      if(cursor)el(focus).setSelectionRange(...cursor)
    }
    body.scrollTop=reset?0:scroll
    const feed=body.querySelector('.civThread')
    if(feed)feed.scrollTop=feed.scrollHeight
    clock()
  }
  function open(name,key){
    workerStep=1
    page=name;contact=key;confirming=false;resource=''
    result.textContent=''
    if(!dialog.open)dialog.showModal()
    paint(true)
    if(!data)shippingPanel.refresh()
  }
  body.onchange=e=>{
    if(e.target.id==='civContact')contact=e.target.value
    else if(e.target.id==='civGood')resource=e.target.value
    else return
    result.textContent='';paint(true)
  }
  body.onclick=async e=>{
    const b=e.target.closest('[data-do]')
    if(!b||busy)return
    const {do:act,arg}=b.dataset,c=city()
    if(['letters','pacts'].includes(act))return open(act,contact)
    if(act==='confirm'){confirming=true;return paint()}
    let order={id:crypto.randomUUID(),county:cityKey,council:act,contact,subject:arg}
    if(act==='step'){workerStep=Number(arg);result.textContent='';return paint()}
    if(act==='more'||act==='less'){
      const n=c.civic.workers[arg]
      const amount=act==='more'?Math.min(workerLimit,n+workerStep,n+c.civic.free):Math.max(0,n-workerStep)
      Object.assign(order,{council:'workers',amount})
    }
    if(act==='upgrade')order={county:cityKey,good:'Hospital',level:c.civic.hospital}
    if(act==='heal')order.amount=Math.min(c.civic.wounded[arg],c.treasury.balance,c.civic.free)
    if(act==='diplomacy')order.order=arg
    if(act==='chat'||act==='letter')order.message=el('civMessage').value
    if(act==='deposit'||act==='grant'){
      const [county,slot]=el(act==='grant'?'civDest':'civSource').value.split('/')
      Object.assign(order,{county,slot:Number(slot),amount:el('civGold').valueAsNumber,note:el('civNote').value})
    }
    busy=true;result.textContent='Saving…';body.inert=true
    const response=await shippingPanel.upgrade(order)
    busy=false;body.inert=false
    if(!response?.ok){result.textContent=response?.error||'Please try again.';return}
    if(order.message&&el('civMessage'))el('civMessage').value=''
    if(order.note&&el('civNote'))el('civNote').value=''
    confirming=false
    result.textContent=order.council==='workers'?arg+' · '+order.amount+' extra worker'+(order.amount===1?'':'s'):({release:'Beginner protection ended.',upgrade:'Hospital upgrade started.',research:'Research started.',heal:'Treatment started.',read:'Marked as read.',letter:'Message sent.',chat:'Sent to guild.',diplomacy:'Diplomacy updated.',deposit:'Gold deposited.',grant:'Grant delivered.'})[act]
    paint()
  }
  for(const b of document.querySelectorAll('[data-office]'))b.onclick=()=>open(b.dataset.office)
  el('civClose').onclick=()=>dialog.close()
  function sync(snapshot){
    data=snapshot
    const m=community()
    if(!m)return
    const unread=m.mail.filter(l=>l.unread).length,requests=people().filter(p=>p.proposal&&!p.outgoing).length
    el('lettersOpen').textContent='Messages'+(unread?' · '+unread:'')
    el('pactsOpen').textContent='Diplomacy'+(requests?' · '+requests:m.shield?' · Protected':'')
    el('mayor').classList.toggle('civAlert',!!(unread+requests))
    el('bankOpen').textContent='Treasury · '+fmt(m.bank)+' Gold'
    paint()
  }
  const holds=role=>data?.cities.some(c=>c.mine&&c.role===role)
  function titleRule(seat){
    if(seatRole(seat)==='King'&&data?.now<data?.royalOpens)
      return 'Protected for 30 days · Sieges open '+new Date(data.royalOpens*1000).toLocaleString()
    const home=data?.cities.find(c=>c.mine&&!c.role)
    const age=home?.founded==null?0:data.now-home.founded
    const reason=titleRestriction(atlas,people().find(p=>p.mine)?.county,seat,holds('King'),age)
    return reason&&home?.founded&&age<titleWait?reason+' Opens '+time(home.founded+titleWait)+'.':reason
  }
  const crownNotice=seat=>seatRole(seat)==='King'&&holds('Count')?' Winning the crown releases your Count estate.':''
  return {sync,open,holding,block,titleRule,crownNotice}
})()

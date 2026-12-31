const holdingsPanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('countyMap'),field=el('country'),canvas=el('landArt')
  let data,p,layout,picked
  const assets=['valley','grove'].map(name=>{
    const img=new Image()
    img.onload=landscape
    img.src=name+'.webp'
    return img
  })
  function landscape(){
    if(!dialog.open||!layout)return
    const [grass,trees]=assets
    const ctx=canvas.getContext('2d'),W=field.clientWidth,H=field.clientHeight
    if(!W||!H)return
    const ratio=Math.min(2,window.devicePixelRatio||1)
    canvas.width=W*ratio
    canvas.height=H*ratio
    ctx.scale(ratio,ratio)
    const rand=countyRandom(p.name+' terrain')
    const size=Math.max(W,H)*(1+.23*rand())
    ctx.save()
    ctx.translate(W/2,H/2)
    ctx.rotate(Math.floor(rand()*4)*Math.PI/2)
    ctx.scale(rand()<.5?-1:1,1)
    ctx.filter=['sepia(26%) saturate(1.24)','hue-rotate(10deg)','hue-rotate(20deg) saturate(.82)'][p.region]
    if(grass.naturalWidth)ctx.drawImage(grass,-size/2,-size/2,size,size)
    ctx.restore()
    const coords=a=>[a.x*W/100,a.y*H/100]
    if(trees.naturalWidth)for(let n=0;n<42;n++){
      const x=rand()*W,y=rand()*H,l=(.045+rand()*.125)*Math.min(W,H)
      if([...layout.sites,...layout.estates].some(a=>Math.hypot(a.x*W/100-x,a.y*H/100-y)<l*.72+W*.05))continue
      ctx.save()
      ctx.translate(x,y)
      ctx.scale(rand()<.5?-1:1,1)
      ctx.drawImage(trees,-l/2,-l/2,l,l)
      ctx.restore()
    }
    const paths=new Path2D()
    function road(a,b,exit){
      const [x,y]=coords(a),[tx,ty]=coords(b)
      const u=tx-x,v=ty-y,d=(rand()-.5)*.77
      paths.moveTo(x,y)
      paths.bezierCurveTo(x+u*.38-v*d,y+v*.38+u*d,tx-u*.44+v*d*.58,ty-v*.44-u*d*.58,tx,ty)
      if(exit)paths.lineTo(tx+(b.x===98?30:b.x===2?-30:0),ty+(b.y===5?-H*.1:b.y===95?H*.1:0))
    }
    for(const [a,b] of layout.branches)road(a,b)
    for(const gate of layout.roads)road(gate.via,gate,true)
    ctx.lineJoin=ctx.lineCap='round'
    const width=Math.min(14,Math.max(7,W/64))
    for(const [color,weight] of [['#38230b44',1.45],['#614623bb',1.16],['#b39056',1],['#dfbd7b',.76],['#bd905b',.37],['#d7b16b',.19]]){
      ctx.lineWidth=width*weight
      ctx.strokeStyle=color
      ctx.stroke(paths)
    }
    for(let i=0;i<21000;i++){
      ctx.fillStyle=i%2?'#ffe4a524':'#2c280c29'
      ctx.fillRect(rand()*W,rand()*H,rand()*2,1)
    }
    const shadow=ctx.createRadialGradient(W/2,H/2,H*.29,W/2,H/2,Math.hypot(W,H)/2)
    shadow.addColorStop(0,'#22180900')
    shadow.addColorStop(1,'#08180996')
    ctx.fillStyle=shadow
    ctx.fillRect(0,0,W,H)
  }
  const control=(label,handler)=>{
    const btn=document.createElement('button')
    btn.type='button'
    btn.textContent=label
    btn.onclick=handler
    return btn
  }
  const place=(btn,a)=>{
    btn.style.left=a.x+'%'
    btn.style.top=a.y+'%'
  }
  function paint(){
    if(!dialog.open)return
    const guest=!data&&!keystoneAccount.active
    const rows=data?.cities.filter(c=>c.county===p.name)||[]
    const own=rows.find(c=>c.mine)
    if(!picked&&own)picked=own.slot
    el('countyMeta').textContent=['Western','Central','Eastern'][p.region]+(data?' · '+rows.length+' of 5 settled':guest?' · Guest view':' · Loading holdings')
    const list=el('holdings')
    for(const a of layout.sites){
      const c=rows.find(v=>v.slot===a.slot)
      let btn=list.querySelector('[data-slot="'+a.slot+'"]')
      if(!btn){
        btn=control('',()=>{picked=a.slot;paint()})
        btn.dataset.slot=a.slot
        btn.innerHTML='<i></i><span></span>'
        place(btn,a)
        list.append(btn)
      }
      const status=guest?'Holding':!data?'Loading':!c?'Vacant':c.mine?'Your city':c.ally?'Ally':'Rival'
      btn.className=!c?'empty':c.mine?'owned':c.ally?'friend':'rival'
      btn.setAttribute('aria-pressed',String(a.slot===picked))
      btn.setAttribute('aria-label','Holding '+a.slot+' · '+(c?c.name+' · ':'')+status)
      btn.lastElementChild.textContent=c?(c.mine?'★ ':'')+c.name:status+' '+a.slot
      btn.disabled=!data
    }
    for(const seat of layout.estates){
      let btn=list.querySelector('[data-seat="'+seat.role+'"]')
      if(!btn){
        btn=control('',()=>{picked=seat.role;paint()})
        btn.dataset.seat=seat.role
        btn.className='estate '+seat.role.toLowerCase()+'Seat'
        btn.innerHTML='<i></i><span>'+seat.role+'</span>'
        btn.setAttribute('aria-label',seat.role+' holding · '+p.name+' County')
        place(btn,seat)
        list.append(btn)
      }
      const mine=data?.cities.some(c=>c.mine&&c.county===estateKey(p.name,seat.role))
      btn.lastElementChild.textContent=(mine?'★ ':'')+seat.role
      btn.setAttribute('aria-pressed',String(seat.role===picked))
    }
    const estate=layout.estates.some(a=>a.role===picked)?estateKey(p.name,picked):null
    const target=estate?data?.cities.find(c=>c.county===estate):rows.find(c=>c.slot===picked)
    const actions=el('siteActions')
    actions.replaceChildren()
    const add=(name,fn)=>actions.append(control(name,fn))
    let title='Choose a holding',note='Follow a named road to enter the next county.'
    if(estate){
      const {king}=layout.standing
      const region=['Western','Central','Eastern'][p.region]
      title=picked==='Count'?'Count of '+p.name:'King of the '+region+' Region'
      const {guards}=neutralFort(picked)
      const status=guest?'Sign in to see the ruler':!data?'Loading…':target?.mine?'Your estate':target?'Held by '+target.ruler:'Vacant · Starts with '+(guards.infantry+guards.cannons)+' neutral guards'
      note=status+' · '+(picked==='Count'?'Half cannon upkeep · +2.5% land speed':'Free cannon upkeep · +5% land speed')
      if(target?.mine){
        add('City Center',()=>townHall.openEstate(p,estate))
        add('Garrison',()=>guardPanel.open(estate))
        add('Transport',()=>shippingPanel.openEstate(estate))
        add('Mayor’s Desk',()=>mayorsDesk.open(0,estate))
      }else if(target?.ally)add('Defend',()=>guildPanel.open('defend',target))
      else if(data){
        const restriction=councilPanel.titleRule(estate)
        if(restriction)note=(target?'Held by '+target.ruler:'Vacant')+' · '+restriction
        else add('Attack holding',()=>siegePanel.open(target,null,estate))
        if(target){
          add('Spy',()=>spyPanel.open(target))
          const rally=data.guild?.orders.find(o=>o.id===o.rally&&!o.returned&&o.destination===estate)
          if(!restriction||rally)add('Rally',()=>guildPanel.open('rally',target))
        }
      }
      if(!target)add('View yields',showYields)
      if(!target?.mine&&picked==='Count')add('King · '+king,()=>{
        if(king!==p.name)enterCounty(atlas.provinces.find(q=>q.name===king))
        picked='King'
        paint()
      })
      else if(!target?.mine)add('Count · '+p.name,()=>{picked='Count';paint()})
    }else if(guest){
      title='Explore '+p.name+' County'
      note='Sign in with a verified email to see holdings and found a city.'
      add('View yields',showYields)
    }else if(!data){
      title='Loading holdings…'
      note='Waiting for the latest city information.'
      add('Refresh',()=>shippingPanel.refresh())
    }else if(picked){
      title=target?.name||'Vacant holding '+picked
      if(!target){
        const home=data.cities.find(c=>c.mine&&!c.role)
        note=home?'Your city is in '+home.county+' County. You can hold one city and one title.':'Choose carefully. You can found only one city in the realm.'
        if(!home)add('Build city',()=>cityPanel.build(picked))
        else add('My holding',()=>{
          if(!own)enterCounty(atlas.provinces.find(q=>q.name===home.county))
          picked=home.slot
          paint()
        })
      }else if(target.mine){
        const c=target.castle
        note='Your city · '+c.hp+'/'+c.maxHp+' HP · '+c.defense+' defense'
        add('City Center',()=>el('openHall').click())
        add('Garrison',()=>guardPanel.open(p.name))
        add('Transport',()=>el('transport').click())
      }else if(target.ally){
        note='Guild ally · '+(target.breached?'Walls destroyed':'Castle standing')
        add('Defend',()=>guildPanel.open('defend',target))
      }else{
        note='Rival city · '+(target.breached?'Open to loot':'Protected by Star Castle')
        add('Spy',()=>spyPanel.open(target))
        add(target.breached?'Loot':'Attack',()=>siegePanel.open(target))
        if(!target.breached)add('Rally',()=>guildPanel.open('rally',target))
      }
    }
    if((estate||target)&&!target?.mine&&data){
      const reason=councilPanel.block(target)
      if(reason&&!target?.ally){
        for(const b of actions.children)if(['Attack','Attack holding','Spy','Loot','Rally'].includes(b.textContent))b.remove()
        if(!estate||!councilPanel.titleRule(estate))note=reason
      }else if(target?.relation==='war')note='At war · '+note
      if(target)add('Message',()=>councilPanel.open('letters',target.contact))
      if(target||reason)add('Diplomacy',()=>councilPanel.open('pacts',target?.contact))
    }
    if(target?.contact){
      if(target.displayName)note=target.displayName+' · '+note
      add('Profile',()=>playerCard.open(target.contact))
    }
    if(guest)add('Sign up or log in',()=>playerCard.open())
    rankings.focusCity(target)
    el('siteTitle').textContent=title
    el('siteNote').textContent=note
  }
  function showYields(){
    const {total,rank}=layout.standing
    el('yieldTitle').textContent=p.name+' County'
    el('yieldMeta').textContent='#'+rank+' in the '+['Western','Central','Eastern'][p.region]+' region · '+total+' goods/h'
    const rates=hourlyRates(p)
    el('yieldLines').innerHTML=freightGoods.map((g,i)=>{
      const local=Math.round(rates[i]/(p.region===i?1.5:1)*10)
      const shift=local-100
      return '<div><span><i class="item '+g.toLowerCase()+'"></i>'+g+'</span>'+
        '<span class="'+(shift>0?'higher':shift<0?'lower':'')+'">'+(shift>0?'+':'')+shift+'%</span>'+
        '<span>'+(p.region===i?'+50%':'—')+'</span><b>'+rates[i]+'</b></div>'
    }).join('')
    el('yieldSheet').showModal()
  }
  el('closeYields').onclick=()=>el('yieldSheet').close()
  function open(province){
    p=province
    layout=countyLayout(atlas,shippingPanel,p)
    picked=layout.standing.rank===1?'King':null
    el('countyTitle').textContent=p.name+' County'
    el('holdings').replaceChildren()
    el('exits').replaceChildren(...layout.roads.map(a=>{
      const arrow=a.x===2?'←':a.x===98?'→':a.y===5?'↑':'↓'
      const btn=control(arrow+' '+a.name,()=>enterCounty(atlas.provinces.find(q=>q.name===a.name)))
      btn.setAttribute('aria-label','Road to '+a.name+' County')
      place(btn,a)
      if(a.name.length>=11)btn.classList.add('wideSign')
      if(a.x===2||a.x===98)btn.classList.add(a.x===2?'leftGate':'rightGate')
      return btn
    }))
    if(!dialog.open)dialog.showModal()
    dialog.scrollTop=0
    landscape()
    paint()
    shippingPanel.refresh()
  }
  el('mapBack').onclick=()=>dialog.close()
  el('mapGuild').onclick=()=>guildPanel.open()
  new ResizeObserver(landscape).observe(field)
  return {open,sync(next){data=next;paint()}}
})()

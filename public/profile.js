const playerCard=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('playerDialog'),tab=el('profileTab'),form=el('playerForm')
  const save=el('saveProfile'),input=el('portraitFile'),feedback=el('profileFeedback')
  const name=el('profileName'),bio=el('profileBio')
  const endpoint='/api/profile'
  let homeCounty,current,portrait,requestId=0,uploadId=0,saving=false,preparing=false
  function show(mode,heading,kicker='Keystone'){
    for(const section of ['playerWelcome','playerView','playerForm'])el(section).hidden=section!==mode
    el('playerTitle').textContent=heading
    el('playerKicker').textContent=kicker
    el('playerLogout').hidden=!current?.mine||!keystoneAccount.active
    el('profileRetry').hidden=true
    feedback.textContent=''
    if(!dialog.open)dialog.showModal()
    dialog.scrollTop=0
    if(mode==='playerWelcome')keystoneAccount.welcome()
  }
  function setUser(p){
    homeCounty=p?.home?.county
    tab.querySelector('img').src=p?.portrait||'crest.svg'
    const label=p?p.registered?'Profile':p.home?'Profile':'Sign up':'Log in'
    tab.querySelector('span').textContent=label
    tab.title=p?.registered?p.name+' · Player profile':label
    tab.setAttribute('aria-label',p?.registered?'Player profile · '+p.name:label)
  }
  async function load(key){
    const r=await keystoneAccount.request(endpoint+(key?'?home='+encodeURIComponent(key):''),{cache:'no-store'})
    if(r.status===401)return null
    if(!r.ok)throw Error('Could not open the profile.')
    return r.json()
  }
  function photo(value){
    portrait=value
    el('playerPreview').src=value||'crest.svg'
    el('removePhoto').hidden=!value
  }
  function edit(){
    const p=current
    if(!p?.mine)return
    show('playerForm',p.registered?'Edit profile':p.home?'Create your profile':'Join the realm',keystoneAccount.active?'Email verified':'Keystone')
    name.value=p.name
    bio.value=p.bio
    input.value=''
    save.textContent=p.registered?'Save changes':'Create profile'
    el('cancelProfile').hidden=!p.registered&&!p.home
    photo(p.portrait)
    preparing=false
    save.disabled=false
  }
  function info(title,detail){
    const row=document.createElement('div'),b=document.createElement('b'),span=document.createElement('span')
    b.textContent=title;span.textContent=detail;row.append(b,span)
    return row
  }
  const panel=document.createElement('section')
  el('profileTitles').after(panel)
  panel.style.cssText='margin:12px 0;padding:12px;border:1px solid #aa8f60;border-radius:8px'
  async function vacationPanel(p){
    panel.hidden=true
    if(!p.mine||!p.home)return
    const url='/api/vacation'
    try{
      const r=await keystoneAccount.request(url,{cache:'no-store'})
      if(!r.ok||current!==p)return
      const {vacation}=await r.json()
      if(current!==p)return
      const button=document.createElement('button')
      button.className='mainAction'
      const locked=vacation&&Date.now()<vacation.unlock*1000
      button.textContent=vacation?'Return to play':'Start vacation'
      button.disabled=!!locked
      const rules='Your holdings are protected from attack and inactivity removal. Production, upkeep, trade and orders stop. Open listings close. You can return after 7 days. Vacation ends automatically after 90 days. Attacks and production resume then. After 30 more inactive days your town is removed.'
      panel.replaceChildren(info(vacation?'Vacation active':'Vacation mode',vacation?
        rules+' Earliest return '+new Date(vacation.unlock*1000).toLocaleString()+'. Automatic return '+new Date(vacation.expires*1000).toLocaleString()+'.':
        'After 30 inactive days outside vacation your town is removed and your seat released. Your account stays. Vacation rules — '+rules+' Finish all orders and trips first.'),button)
      panel.hidden=false
      button.onclick=async()=>{
        if(!confirm(vacation?'Return now and lose attack protection?':rules+' Start vacation?'))return
        button.disabled=true
        try{
          const response=await keystoneAccount.request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:vacation?'end':'start'})})
          if(response.ok)return location.reload()
          feedback.textContent=(await response.json()).error
        }catch{feedback.textContent='Could not confirm vacation status. Reopen your profile.'}
        button.disabled=false
      }
    }catch{if(current===p)feedback.textContent='Vacation status unavailable.'}
  }
  async function view(p,entry){
    current=p
    if(p.mine)setUser(p)
    vacationPanel(p)
    show('playerView',p.mine?'My profile':'Player profile')
    el('playerPhoto').src=p.portrait||'crest.svg'
    el('playerName').textContent=p.name||('Mayor of '+p.home.name)
    el('playerGuild').textContent=p.guild||'Independent mayor'
    el('playerJoined').textContent=p.joined?'Joined '+new Date(p.joined*1000).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):''
    el('playerBio').textContent=p.bio
    el('playerBio').hidden=!p.bio
    el('profileHome').replaceChildren(info('Home city',p.home?p.home.name+' · '+p.home.county:'No city founded'))
    const seats=el('profileTitles')
    seats.replaceChildren()
    for(const t of p.titles){
      const region=['Western','Central','Eastern'][atlas.provinces.find(v=>v.name===t.county)?.region]
      seats.append(info(t.role,t.role==='King'?region+' Region · '+t.county:t.county+' County'))
    }
    el('profileEdit').hidden=!p.mine
    el('profileEdit').textContent=p.registered?'Edit profile':'Create profile'
    el('profileLetter').hidden=el('profilePact').hidden=p.mine||!homeCounty
    const scores=el('profileScores')
    const renderScore=r=>scores.replaceChildren(info('World rank',r?'#'+r.ranks.world:'Unranked'),info('Holdings',p.holdings),info('Battles won',r?.battles??0))
    if(p.home&&!entry)scores.replaceChildren(info('World rank','…'),info('Holdings',p.holdings),info('Battles won','…'))
    else renderScore(entry)
    if(!entry&&p.home){
      try{
        const r=await keystoneAccount.request('/api/transport?rankings=1',{cache:'no-store'})
        const data=await r.json()
        if(current===p)renderScore(data.entries.find(x=>x.sites.includes(p.home.key)))
      }catch{if(current===p)scores.replaceChildren(info('Holdings',p.holdings))}
    }
  }
  async function open(key,entry){
    if(saving)return
    const id=++requestId
    current=null
    show(null,'Player profile')
    feedback.textContent='Opening profile…'
    try{
      const p=await load(key)
      if(id!==requestId||!dialog.open)return
      if(!p){setUser(null);show('playerWelcome','Welcome to Keystone');return}
      current=p
      if(p.mine)setUser(p)
      if(p.mine&&!p.registered)edit()
      else view(p,entry)
    }catch{
      if(id!==requestId)return
      feedback.textContent='Profile unavailable. Try again in a moment.'
      el('profileRetry').hidden=false
      el('profileRetry').onclick=()=>open(key,entry)
    }
  }
  function close(){if(!saving)dialog.close()}
  tab.onclick=()=>open()
  el('playerClose').onclick=close
  el('cancelProfile').onclick=()=>{uploadId++;if(current.registered)view(current);else close()}
  el('profileEdit').onclick=edit
  el('profileLetter').onclick=()=>{const key=current.home.key;close();councilPanel.open('letters',key)}
  el('profilePact').onclick=()=>{const key=current.home.key;close();councilPanel.open('pacts',key)}
  dialog.oncancel=e=>{if(saving)e.preventDefault()}
  dialog.onclose=()=>{requestId++;uploadId++}
  el('removePhoto').onclick=()=>{uploadId++;input.value='';photo(null);preparing=false;save.disabled=false;feedback.textContent=''}
  input.onchange=async()=>{
    const file=input.files[0]
    if(!file)return
    const id=++uploadId
    preparing=true;save.disabled=true
    feedback.textContent='Preparing portrait…'
    const url=URL.createObjectURL(file)
    try{
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error()
      const img=new Image()
      img.src=url
      await img.decode()
      if(id!==uploadId)return
      const w=img.naturalWidth,h=img.naturalHeight,side=Math.min(w,h)
      if(!side||w*h>50000000)throw Error()
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=192
      const ctx=canvas.getContext('2d',{alpha:false})
      ctx.fillStyle='#16303c';ctx.fillRect(0,0,192,192)
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,192,192)
      photo(canvas.toDataURL('image/jpeg',.86))
      feedback.textContent='Portrait ready. Save your profile to apply it.'
    }catch{if(id===uploadId)feedback.textContent='Choose a JPG, PNG or WebP image up to 8 MB.'}
    finally{
      URL.revokeObjectURL(url)
      if(id===uploadId){preparing=false;save.disabled=false;input.value=''}
    }
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(!current?.mine||preparing||saving)return
    const update={name:name.value.trim(),bio:bio.value.trim(),portrait,revision:current.revision}
    saving=true
    for(const n of form.elements)n.disabled=true
    feedback.textContent='Saving…'
    try{
      const r=await keystoneAccount.request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(update)})
      const data=await r.json()
      if(!r.ok){feedback.textContent=data.error||'Could not save.';return}
      const created=!current.registered
      view(data)
      feedback.textContent=created&&!data.home?'Welcome! Close your profile and choose an empty holding to found your city.':'Profile saved.'
      shippingPanel.refresh()
    }catch{feedback.textContent='Could not confirm your changes. Reopen your profile to check.'}
    finally{saving=false;for(const n of form.elements)n.disabled=false}
  }
  async function start({persisted}){
    const id=requestId
    try{
      await keystoneAccount.ready
      const p=await load()
      if(id!==requestId)return
      setUser(p)
      if(document.querySelector('dialog[open]'))return
      if(!p){current=null;show('playerWelcome','Welcome to Keystone')}
      else if(!p.home&&!p.registered){current=p;edit()}
      else if(p.home&&!persisted){
        goHome()
        mayorsDesk.openHome(p.home)
      }
    }catch{tab.title='Open player profile';if(id===requestId)open()}
  }
  window.addEventListener('pageshow',start)
  return {open,homeCounty:()=>homeCounty,sync(cities){
    // A first city can be founded after the profile has loaded.
    if(!cities.some(c=>c.mine&&c.county===homeCounty))
      homeCounty=cities.find(c=>c.mine&&!c.role)?.county
  }}
})()

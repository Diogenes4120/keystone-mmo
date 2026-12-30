const realmChat=(()=>{
  const el=id=>document.getElementById(id)
  const tab=el('worldTab'),dialog=el('world'),feed=el('realmLog'),latest=el('realmLatest')
  const form=el('realmForm'),field=el('realmInput'),send=el('realmSend'),status=el('realmStatus')
  const all=el('realmAll'),news=el('realmNews'),toast=el('realmAlert')
  const stamp=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
  const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
  let people=new Map(),me,items=[],notices=false,posting=false,received=null,seen=0,key='',timeout
  const atBottom=()=>feed.scrollHeight-feed.scrollTop-feed.clientHeight<32
  const newest=()=>items.at(-1)?.seq||0
  const person=item=>people.get(item.from)
  const title=item=>item.kind==='welcome'?'New arrival':item.role==='King'?'New King':'New Count'
  function announcement(item){
    const who=person(item)?.displayName||'The mayor of '+(person(item)?.name||'an unknown city')
    if(item.kind==='welcome')return who+' has entered the realm in '+item.county+' County.'
    return item.role==='King'?who+' has claimed the throne of the '+item.region+' Region in '+item.county+' County.':
      who+' has taken the Count seat of '+item.county+' County.'
  }
  function badge(){
    const unread=items.filter(i=>i.seq>seen&&(i.kind!=='chat'||!person(i)?.mine)).length
    tab.querySelector('i').hidden=!unread
    tab.setAttribute('aria-label','World Chat'+(unread?' · '+unread+' unread':''))
  }
  function read(){
    latest.hidden=true
    if(!notices&&!document.hidden){
      seen=newest()
      try{localStorage.setItem(key,String(seen))}catch{}
      badge()
    }
  }
  function bottom(){feed.scrollTop=feed.scrollHeight;read()}
  function hideToast(){
    clearTimeout(timeout)
    if(toast.hidePopover&&toast.matches(':popover-open'))toast.hidePopover()
    toast.hidden=true
  }
  function alertPlayers(entries){
    if(!entries.length||dialog.open||document.hidden)return
    hideToast()
    const event=entries.findLast(i=>i.kind==='title')||entries.at(-1)
    toast.querySelector('b').textContent=title(event)+(entries.length>1?' · '+(entries.length-1)+' more in World Chat':'')
    toast.querySelector('span').textContent=announcement(event)
    toast.hidden=false
    toast.showPopover?.()
    timeout=setTimeout(hideToast,6500)
  }
  function makeRow(item){
    const p=person(item),line=document.createElement('article'),head=document.createElement('div')
    line.dataset.seq=item.seq
    const when=node('time',stamp.format(item.sent*1000))
    when.dateTime=new Date(item.sent*1000).toISOString()
    if(item.kind==='chat'){
      line.className=p?.mine?'realmPost mine':'realmPost'
      const author=node('button',p?.name||'Mayor')
      author.className='worldAuthor'
      author.onclick=()=>playerCard.open(item.from)
      head.append(author,node('small',(p?.county||'')+(p?.mine?' · You':'')),when)
      line.append(head,node('p',item.body))
    }else{
      line.className='realmEvent '+(item.role||'welcome')
      const crest=document.createElement('img')
      crest.alt='';crest.src='crest.svg'
      const author=node('button',title(item))
      author.className='worldAuthor'
      author.title='View player profile'
      author.onclick=()=>playerCard.open(item.from)
      head.append(author,when)
      line.append(crest,head,node('p',announcement(item)))
    }
    return line
  }
  function render(reset=false){
    if(!dialog.open)return
    const follow=reset||atBottom()
    const list=items.filter(i=>!notices||i.kind!=='chat')
    if(reset)feed.replaceChildren()
    if(!list.length){
      const empty=node('p',received===null?'Loading the realm…':notices?'New arrivals and changes of ruler will appear here.':'No messages yet. Welcome to the realm!')
      empty.className='realmEmpty'
      feed.replaceChildren(empty)
    }else{
      const keep=new Set(list.map(i=>i.seq))
      for(const child of [...feed.children])if(!keep.has(Number(child.dataset.seq)))child.remove()
      const last=Number(feed.lastElementChild?.dataset.seq||0)
      for(const item of list)if(item.seq>last)feed.append(makeRow(item))
    }
    if(follow)bottom()
    else latest.hidden=false
  }
  function filter(showNews){
    notices=showNews
    news.setAttribute('aria-pressed',String(notices))
    all.setAttribute('aria-pressed',String(!notices))
    form.hidden=notices
    latest.hidden=true
    render(true)
  }
  function compose(){
    field.disabled=!me||posting
    send.disabled=field.disabled||!field.value.trim()
    el('realmAs').textContent=me?'Posting as '+me.name+' · Visible to everyone':'Found your first city to participate in World Chat.'
  }
  function sync(community){
    if(!community?.world)return
    people=new Map(community.people.map(p=>[p.key,p]))
    me=community.people.find(p=>p.mine)
    items=community.world
    if(received===null){
      key='keystone.world.'+(me?.key||'visitor')
      let saved=null
      try{saved=localStorage.getItem(key)}catch{}
      seen=saved===null?newest():Number(saved)||0
      received=seen
      try{received=Math.max(seen,Number(localStorage.getItem(key+'.last'))||0)}catch{}
      if(saved===null)try{localStorage.setItem(key,String(seen))}catch{}
    }
    const ownKey='keystone.world.'+(me?.key||'visitor')
    if(ownKey!==key){
      key=ownKey
      try{localStorage.setItem(key,String(seen))}catch{}
    }
    const fresh=items.filter(i=>i.seq>received&&i.kind!=='chat')
    const changed=received!==newest()
    received=newest()
    if(!document.hidden&&changed){
      try{localStorage.setItem(key+'.last',String(received))}catch{}
    }
    compose()
    badge()
    if(dialog.open&&(changed||!feed.querySelector('article')))render()
    alertPlayers(fresh)
  }
  tab.onclick=async()=>{
    status.textContent=''
    hideToast()
    dialog.showModal()
    filter(false)
    compose()
    await shippingPanel.refresh()
    if(received===null)status.textContent='Unable to load World Chat. Close and reopen to retry.'
  }
  el('worldClose').onclick=()=>dialog.close()
  all.onclick=()=>filter(false)
  news.onclick=()=>filter(true)
  latest.onclick=bottom
  feed.onscroll=()=>{if(dialog.open&&atBottom())read()}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&dialog.open&&atBottom())read()})
  field.oninput=()=>{status.textContent='';compose()}
  field.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!send.disabled)form.requestSubmit()}
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(send.disabled)return
    posting=true;compose();status.textContent='Sending…'
    const response=await shippingPanel.upgrade({council:'world',id:crypto.randomUUID(),message:field.value.trim()})
    posting=false
    if(response?.ok){field.value='';status.textContent='';bottom()}
    else status.textContent=response?.error||'Please try again.'
    compose()
    if(dialog.open&&!notices)field.focus({preventScroll:true})
  }
  return {sync}
})()

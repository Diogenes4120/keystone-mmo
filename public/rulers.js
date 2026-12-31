const rulerPanel=(()=>{
  const el=id=>document.getElementById(id)
  const dialog=el('rulers'),county=el('royalCounty'),list=el('reignList')
  let history=[],current=new Map(),signature=''
  const node=(tag,value)=>{
    const n=document.createElement(tag)
    n.textContent=value
    return n
  }
  const date=s=>new Date(s*1000).toLocaleString([],{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})
  const duration=s=>s>=86400?Math.floor(s/86400)+'d '+Math.floor(s%86400/3600)+'h':s>=3600?Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m':s>=60?Math.floor(s/60)+'m':Math.max(0,Math.floor(s))+'s'
  function names(p){
    const local=current.get(estateKey(p.name,'Count')),king=current.get(estateKey(standingsByCounty.get(p.name).king,'King'))
    return [local&&'Count · '+(local.guild||local.name),king&&'King · '+(king.guild||king.name)].filter(Boolean)
  }
  function decorate(label,p){
    for(const text of names(p))label.append(node('small',text))
  }
  function paint(){
    const p=provinces.find(p=>p.name===county.value)
    if(!p)return
    const king=standingsByCounty.get(p.name).king
    list.replaceChildren()
    for(const [seat,name,rate] of [[estateKey(p.name,'Count'),'Count of '+p.name,'2% county'],[estateKey(king,'King'),'King of the '+regions[p.region]+' Region','1% regional']]){
      const card=node('section',''),ruler=current.get(seat)
      card.append(node('h3',name),node('small',baseCounty(seat)+' County · '+rate+' levy'))
      const line=node('div','')
      line.append(node('b',ruler?.name||'Vacant'),node('span',ruler?ruler.guild||'Independent':'Neutral guard'))
      card.append(line)
      const terms=history.filter(r=>r.seat===seat)
      if(!terms.length)card.append(node('p','No recorded reigns.'))
      for(const r of terms){
        const row=node('p','')
        row.append(node('b',(r.end?r.name:'Current reign')+' · '+duration((r.end||shippingPanel.now())-r.start)),
          node('small',date(r.start)+' – '+(r.end?date(r.end):'present')))
        card.append(row)
      }
      list.append(card)
    }
  }
  function sync(rows){
    const next=JSON.stringify(rows||[])
    if(next!==signature){
      history=rows||[]
      current=new Map(history.filter(r=>!r.end).map(r=>[r.seat,r]))
      signature=next
      el('rulerButton').hidden=!rows
      label.textContent=(royal(selected)?'♛ ':'')+selected.name
      decorate(label,selected)
      render()
    }
    if(dialog.open)paint()
  }
  el('rulerButton').onclick=()=>{
    county.replaceChildren(...sorted.map(p=>new Option(p.name+' County',p.name)))
    county.value=selected.name
    paint()
    dialog.showModal()
    dialog.scrollTop=0
  }
  county.onchange=paint
  el('closeRulers').onclick=()=>dialog.close()
  return {sync,decorate}
})()

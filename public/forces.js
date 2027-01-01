// Keep inputs mounted while the realm refreshes, including partially typed amounts.
function forcePicker(root,kinds=Object.keys(combatTypes)){
  root.classList.add('forcePicker')
  root.setAttribute('role','group')
  root.setAttribute('aria-label','Choose units and amounts')
  const rows=kinds.map(kind=>{
    const name=combatTypes[kind].name
    const row=document.createElement('div')
    row.className='forceRow'
    row.dataset.kind=kind
    row.innerHTML='<label><input type="checkbox"><i class="armyArt art-'+kind+'" aria-hidden="true"></i>'+
      '<span><b>'+name+'</b><small></small></span></label>'+
      '<input type="number" inputmode="numeric" min="1" step="1" placeholder="–" required disabled aria-label="'+name+' quantity">'
    const [check,amount]=row.querySelectorAll('input')
    check.setAttribute('aria-label',name)
    check.oninput=()=>{
      amount.disabled=!check.checked
      amount.value=check.checked?'1':''
      if(check.checked){amount.focus({preventScroll:true});amount.select()}
    }
    root.append(row)
    return {row,kind,check,amount,status:row.querySelector('small')}
  })
  function reset(){
    for(const {check,amount} of rows){
      check.checked=false
      amount.value=''
      amount.disabled=true
    }
  }
  function sync(city,busy,allowed=()=>true){
    for(const {row,kind,check,amount,status} of rows){
      const ready=city?.troops[kind]||0,fort=city?.castle.stationed[kind]||0,away=city?.castle.deployed[kind]||0
      const legal=allowed(kind)
      const unavailable=!legal||!ready
      status.textContent=!legal?'Coastal route only':ready+' ready'+(fort?' · '+fort+' in fort':'')+(away?' · '+away+' away':'')
      row.classList.toggle('unavailable',unavailable)
      check.disabled=busy||(unavailable&&!check.checked)
      amount.disabled=busy||!check.checked||unavailable
      amount.max=ready
    }
  }
  function read(){
    return Object.fromEntries(rows.filter(r=>r.check.checked).map(r=>[r.kind,r.amount.valueAsNumber]))
  }
  return {reset,sync,read}
}

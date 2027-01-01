// Keep inputs mounted while the realm refreshes, including partially typed amounts.
function quantityPicker(root,kinds,cargo){
  root.classList.add('forcePicker')
  root.setAttribute('role','group')
  root.setAttribute('aria-label',cargo?'Choose goods and amounts':'Choose units and amounts')
  const rows=kinds.map(kind=>{
    const name=cargo?kind:combatTypes[kind].name
    const icon=cargo?'item '+kind.toLowerCase():'armyArt art-'+kind
    const row=document.createElement('div')
    row.className='forceRow'
    row.dataset.kind=kind
    row.innerHTML='<label><input type="checkbox"><i class="'+icon+'" aria-hidden="true"></i>'+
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
      const ready=(cargo?city?.stock[kind]:city?.troops[kind])||0
      const legal=allowed(kind)
      const unavailable=!legal||!ready
      if(cargo)status.textContent=ready.toLocaleString('en-US')+' in stock'
      else{
        const fort=city?.castle.stationed[kind]||0,away=city?.castle.deployed[kind]||0
        status.textContent=!legal?'Coastal route only':ready+' ready'+(fort?' · '+fort+' in fort':'')+(away?' · '+away+' away':'')
      }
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

function forcePicker(root,kinds=Object.keys(combatTypes)){
  return quantityPicker(root,kinds,false)
}
function cargoPicker(root){
  const picker=quantityPicker(root,freightGoods,true)
  function quote(city,vehicle,busy,to){
    picker.sync(city,busy)
    const cargo=picker.read(),items=Object.entries(cargo)
    const capacity=city.availableFleet[vehicle]*freightVehicles[vehicle].capacity
    const valid=items.every(([,n])=>Number.isSafeInteger(n)&&n>0)
    const amount=valid?items.reduce((sum,[,n])=>sum+n,0):0
    const short=items.find(([g,n])=>n>city.stock[g])
    const full=to?.mine&&items.find(([g,n])=>n>to.storehouse.capacity-to.stock[g]-to.reserved[g])
    const error=!items.length?'Select goods to load.':!valid?'Enter a whole quantity for each selection.':
      short?'Only '+city.stock[short[0]]+' '+short[0]+' in stock.':
      full?'Not enough room for '+full[0]+' at the destination.':
      amount>capacity?'Need '+(convoySize(vehicle,amount)-city.availableFleet[vehicle])+' more '+vehicle+(convoySize(vehicle,amount)-city.availableFleet[vehicle]===1?'':'s')+'.':
      amount>1000000?'Choose up to 1,000,000 units.':''
    const count=convoySize(vehicle,amount)
    const summary=amount.toLocaleString('en-US')+' / '+capacity.toLocaleString('en-US')+' units'+
      (count?' · '+count+' '+vehicle+(count===1?'':'s'):'')
    return {amount,cargo,summary,error}
  }
  return {...picker,quote}
}
function cargoText(lines){
  return lines.filter(([,n])=>n).map(([g,n])=>n.toLocaleString('en-US')+' '+g).join(' · ')||'0 units'
}

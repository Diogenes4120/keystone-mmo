const cityPanel = (() => {
  const el = id => document.getElementById(id)
  const button = el('cityButton'), dialog = el('cityDialog'), form = el('cityForm')
  const input = el('cityName'), submit = el('foundCity'), error = el('cityError')
  let chosen,county, cities = null, saving = false, version = 0
  const here = () => (cities || []).filter(c => c.county === county)
  const home = () => cities?.find(c => c.mine&&!seatRole(c.county))
  const canBuild = () => cities && !home() && here().length < 5 && !here().some(c => c.slot===chosen)

  function paint() {
    const rows = here(), own = rows.find(c => c.mine)
    const count = cities ? rows.length + '/5 cities' : ''
    const action = 'View province'
    el('cityAction').textContent = action
    el('cityIcon').setAttribute('href', '#mapicon')
    el('occupancy').textContent = count
    button.title = 'View all holdings in ' + county + ' County'+(own?' · '+own.name:'')
    if (!dialog.open) return
    el('cityTitle').textContent = home() ? 'Your city' : rows.length === 5 ? 'County full' : 'Build city'
    el('cityLocation').textContent = county + ' County' + (chosen?' · Holding '+chosen:count ? ' · ' + count : '')
    if(cities&&!canBuild()&&!saving)error.textContent=home()?'Your city is in '+home().county+' County. Each player can found only one city.':'That holding is no longer available. Choose an empty plot.'
    el('cityFields').hidden = !!cities && !canBuild()
    submit.hidden = !!cities && !canBuild()
    submit.disabled = !canBuild() || saving || !input.value.trim()
    submit.textContent = saving ? 'Building…' : 'Build city'
  }

  async function refresh() {
    if (saving) return
    const token = ++version
    try {
      const response = await keystoneAccount.request('/api/cities',{cache:'no-store'})
      const data = await response.json()
      if (!response.ok || !Array.isArray(data.cities)) throw new Error(data.error)
      if (version !== token) return
      cities = data.cities
      error.textContent = ''
      paint()
    } catch (e) {
      if (token !== version) return
      cities = null
      error.textContent = /^(Sign in|Log in)/.test(e.message) ? e.message : 'Could not load cities. Close and reopen to retry.'
      paint()
    }
  }

  button.onclick = () => enterCounty(atlas.provinces.find(p=>p.name===county))
  function build(slot){
    chosen=slot
    form.reset()
    error.textContent = ''
    dialog.showModal()
    paint()
    if (!el('cityFields').hidden) input.focus()
    refresh()
  }
  el('dismissCity').onclick = () => { if (!saving) dialog.close() }
  dialog.onclose = () => {if(!saving)shippingPanel.refresh()}
  dialog.oncancel = event => { if (saving) event.preventDefault() }
  input.oninput = () => { submit.disabled = !canBuild() || saving || !input.value.trim() }
  form.onsubmit = async event => {
    event.preventDefault()
    if (!canBuild() || saving || !input.value.trim()) return
    ++version
    saving = true
    error.textContent = ''
    input.readOnly = true
    el('dismissCity').disabled = true
    paint()
    try {
      const response = await keystoneAccount.request('/api/cities',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({county,slot:chosen,name:input.value.trim()})
      })
      const data = await response.json()
      if (data.needsProfile) { playerCard.open(); return }
      if (Array.isArray(data.cities)) cities = data.cities
      if (response.status === 201 && here().some(c => c.mine)) {dialog.close()}
      else error.textContent = data.error || 'Could not build your city. Try again.'
    } catch {
      error.textContent = 'Could not confirm your city. Close and reopen to check.'
    } finally {
      saving = false
      input.readOnly = false
      el('dismissCity').disabled = false
      paint()
    }
  }
  window.addEventListener('pageshow',refresh)
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) refresh() })
  return {
    build,select(name){chosen=undefined;county = name; paint()},
    sync(rows){
      if(saving || dialog.open)return
      ++version
      cities = rows
      paint()
    }
  }
})()

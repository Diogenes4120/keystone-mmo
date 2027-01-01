export const levelCap=50
export const townHallName='Town Hall'
// Replay gold earned before the increase at its original rate.
export const goldBoostStart=Date.parse('2027-01-01T04:57:00Z')/1000
export const goldRate=(level,time=Infinity)=>buildingRate(time<goldBoostStart?10:13,level)
export const goldFee=level=>level>=levelCap?0:Math.ceil(2*1.15**(level-1))
export function hallCost(level){
  if(level>=levelCap)return []
  return (level>=10?['Clay','Lumber']:['Stone','Lumber']).map((name,i)=>({name,amount:Math.ceil((i?6:8)*1.15**(level-1))}))
}
export const facilities=[
  {name:'Ironworks',materials:['Stone','Coal']},
  {name:'Sawmill',materials:['Iron','Grain']},
  {name:'Fishery',materials:['Lumber','Wool']},
  {name:'Coal mine',materials:['Lumber','Fish']},
  {name:'Quarry',materials:['Iron','Wool']},
  {name:'Clay pit',materials:['Stone','Fish']},
  {name:'Grain farm',materials:['Clay','Coal']},
  {name:'Sheep farm',materials:['Clay','Grain']},
]
export function buildingRate(base,level){
  return base*1.05**(level-1)
}
export function buildingCost(i,level){
  if(level>=levelCap)return []
  return facilities[i].materials.map((name,j)=>({name,amount:Math.ceil((j?4:6)*1.15**(level-1))}))
}

export function upgradeSeconds(level){
  return Math.ceil(30*1.15**(level-1))
}

export const workshops={
  wagon:{name:'Stable',seconds:30,cost:[{name:'Lumber',amount:6},{name:'Iron',amount:3}]},
  caravel:{name:'Dockyard',seconds:60,cost:[{name:'Lumber',amount:10},{name:'Wool',amount:6}]}
}

export const barracksPlan={
  seconds:45,cost:[{name:'Lumber',amount:6},{name:'Stone',amount:6}]
}
export const troopTypes={
  infantry:{
    name:'Musket Infantry',short:'Infantry',role:'Line defense',
    strength:'Strong defense and the lowest training cost.',
    weakness:'Slow march and little scouting ability.',
    attack:5,defense:9,speed:2,scouting:1,seconds:15,
    cost:[{name:'Iron',amount:1},{name:'Grain',amount:1}]
  },
  cavalry:{
    name:'Cavalry',short:'Cavalry',role:'Heavy assault',
    strength:'Highest cavalry attack and a fast march.',
    weakness:'Needs plenty of grain and time to train.',
    attack:10,defense:5,speed:8,scouting:3,seconds:45,
    cost:[{name:'Iron',amount:3},{name:'Grain',amount:5}]
  },
  dragoons:{
    name:'Dragoons',short:'Dragoons',role:'Mounted infantry',
    strength:'Better defense than Cavalry with a strong attack.',
    weakness:'Less striking power and speed than Cavalry.',
    attack:7,defense:7,speed:6,scouting:4,seconds:30,
    cost:[{name:'Iron',amount:2},{name:'Grain',amount:3}]
  },
  scouts:{
    name:'Light Scout Cavalry',short:'Scouts',role:'Reconnaissance',
    strength:'Fastest unit and best scouts. Requires no iron.',
    weakness:'Low attack and defense.',
    attack:2,defense:2,speed:10,scouting:10,seconds:20,
    cost:[{name:'Wool',amount:1},{name:'Grain',amount:3}]
  },
  cannons:{
    name:'Cannons',short:'Guns',role:'Siege artillery',
    strength:'Highest attack. Each cannon also deals up to 8 direct wall damage.',
    weakness:'Needs two crew and a separate escort per gun on the road. Cannot scout.',
    attack:16,defense:0,fortDefense:16,speed:1,scouting:0,wall:8,seconds:60,
    cost:[{name:'Iron',amount:16},{name:'Lumber',amount:10},{name:'Coal',amount:8}]
  },
  rangers:{
    name:'Rangers',short:'Rangers',role:'Frontier skirmishers',
    strength:'Hometown bonus: 8 defense in their own fort, 4 when reinforcing allies. Strong scouting.',
    weakness:'Slower than mounted troops. No hometown bonus in the field.',
    attack:8,defense:4,homeBonus:4,speed:5,scouting:8,seconds:35,
    cost:[{name:'Iron',amount:2},{name:'Wool',amount:2}]
  }
}
export const warships={
  frigate:{name:'Frigate',attack:52,defense:0,fortDefense:40,speed:7,wall:10,scouting:0,seconds:900,gold:180,iron:80,lumber:120,coal:40},
  lineShip:{name:'Ship of the Line',attack:105,defense:0,fortDefense:95,speed:3,wall:30,scouting:0,seconds:1800,gold:420,iron:180,lumber:230,coal:90}
}
export const combatTypes={...troopTypes,...warships}
export const isShip=k=>Object.hasOwn(warships,k)
export const shipLimit=level=>1+Math.floor(level/5)
export const freeSlots=(fort,k)=>isShip(k)?fort.shipFree:fort.free
export const berthCost=kind=>['Gold','Iron','Lumber','Coal'].map(name=>({name,amount:warships[kind][name.toLowerCase()]}))
// Hourly supply demand is based on completed units, including those away.
export function unitUpkeep(kind,count=1,discount=0){
  const guns=count*(1-discount)
  return kind==='cannons'?{Iron:guns,Lumber:guns}:{Fish:count/10,Grain:count/10}
}
export function supplyWarning(city,kind){
  if(!city||!kind||isShip(kind))return ''
  // Cannons also require food for their field escorts.
  const goods=kind==='cannons'?['Iron','Lumber','Fish','Grain']:['Fish','Grain']
  const missing=goods.filter(g=>city.upkeep[g]>city.rates[g]&&city.stock[g]===0)
  return missing.length?'Resupply '+missing.join(' and ')+' or raise production to send this force.':''
}
export function militaryPrice(plan,quantity){
  return plan.cost.map(({name,amount})=>({name,amount:amount*quantity}))
}

// Scouts use the same roads and inland bonus as freight. Nearby city slots
// in one county have a short local ride instead of a zero-length route.
export function spyPlan(travel,origin,destination,kind,landBonus=0){
  if(typeof kind!=='string'||!Object.hasOwn(combatTypes,kind))return null
  if(isShip(kind)){
    if(!travel.isCoastal(origin)||!travel.isCoastal(destination))return null
    const sea=origin.split(' · ')[0]===destination.split(' · ')[0]?{length:40}:travel.route(origin,destination,'caravel')
    return sea?{seconds:Math.max(5,Math.ceil(sea.length/(warships[kind].speed*1.1))),scouting:0}:null
  }
  const road=origin===destination?{length:40,boost:!travel.isCoastal(origin)}:travel.route(origin,destination,'wagon')
  if(!road)return null
  const {speed,scouting}=troopTypes[kind]
  const seconds=Math.max(5,Math.ceil(road.length/(speed*(road.boost?1.1:1)*(1+landBonus))))
  return {seconds,risk:55-5*scouting,scouting}
}

export function storageCapacity(level){
  return Math.round(250*1.15**(level-1))
}
export function storehouseCost(level){
  if(level>=levelCap)return []
  return ['Lumber','Stone'].map((name,i)=>({name,amount:Math.ceil((i?6:8)*1.15**(level-1))}))
}

export const castleName='Star Castle'
export const garrisonLimit=level=>25*level
export const wallStrength=level=>100+50*(level-1)
export function castleCost(level){
  if(level>=levelCap)return []
  return (level>=10?['Stone','Coal']:['Stone','Lumber']).map((name,i)=>({name,amount:Math.ceil((i?6:10)*1.15**(level-1))}))
}
export function repairCost(castle){
  const missing=castle.maxHp-castle.hp
  return [{name:'Stone',amount:Math.ceil(missing/20)},{name:'Lumber',amount:Math.ceil(missing/40)}]
}
export function fortStats(kind,home=false){
  const unit=combatTypes[kind]
  return {attack:0,defense:(unit.fortDefense??unit.defense)+(home?unit.homeBonus||0:0)}
}
export function escortReady(troops,kind,quantity){
  return typeof kind==='string'&&Object.hasOwn(troopTypes,kind)&&kind!=='cannons'&&troops[kind]>=quantity
}
export function fieldPower(kind,escort){
  return combatTypes[kind].attack+(escort?troopTypes[escort].attack:0)
}
// Only the home roster relies on this fort's supplies. Allied reinforcements
// draw upkeep from their own cities and ships have no land upkeep.
export function fortShortages(stock,rates,upkeep){
  return ['Fish','Grain','Iron','Lumber'].filter(g=>stock[g]===0&&upkeep[g]>rates[g])
}
export function shortFor(kind,shortages=[]){
  if(isShip(kind))return false
  const inputs=kind==='cannons'?['Iron','Lumber']:['Fish','Grain']
  return inputs.some(g=>shortages.includes(g))
}
export function garrisonDefense(troops,intact,shortages=[],local=troops){
  const base=Object.entries(troops).reduce((v,[kind,n])=>{
    const penalty=shortFor(kind,shortages)?(local[kind]||0)*.25:0
    const home=local[kind]||0
    return v+(home-penalty)*fortStats(kind,true).defense+(n-home)*fortStats(kind).defense
  },0)
  const multiplier=intact?2:1
  return {base,multiplier,defense:Math.floor(multiplier*base)}
}

// Neutral guards belong to a vacant seat and never join a player's roster.
export function neutralFort(role,hp,remaining,estate){
  const level=role==='King'?4:1
  const guards=remaining??{infantry:level*20,cannons:level*5}
  const castle=estate?.castle??{level,hp:hp??wallStrength(level),defense:0,stationed:{}}
  const militia=garrisonDefense(guards,castle.hp>0)
  return {version:estate?.version,guards,castle:{...castle,defense:castle.defense+militia.defense},alliedUnits:estate?.alliedUnits??[]}
}

export function siegePower(contingents,defense,hp,level=1){
  const power=d=>Math.floor(fieldPower(d.kind,d.escort)*d.quantity*(d.scale??1)+1e-9)
  const attack=contingents.reduce((n,d)=>n+power(d),0)
  const artillery=contingents.reduce((n,d)=>n+Math.floor((combatTypes[d.kind].wall||0)*d.quantity*(d.scale??1)),0)
  // Resolve the whole rally together. An outmatched force can soften the
  // fort with guns, but the defending line must fall to open the breach.
  if(attack<=defense){
    const limit=defense?Math.floor(wallStrength(level)*.7*attack/defense):0
    return {attack,damage:Math.max(0,Math.min(hp-1,artillery,limit))}
  }
  // Heavy masonry resists assault without artillery. Weight the penalty by
  // attack share so adding a single gun cannot bypass it for an entire rally.
  const light=contingents.reduce((n,d)=>n+(combatTypes[d.kind].wall?0:power(d)),0)
  const resistance=Math.min(.5,Math.max(0,level-5)*.025)
  const assault=Math.floor((attack-defense)*(1-resistance*light/attack)+1e-9)
  // Damage can accumulate, but breaking the final point against a
  // standing garrison requires a 20% advantage even with massed guns.
  const limit=hp>0&&attack*5<defense*6?hp-1:hp
  return {attack,damage:Math.min(limit,assault+artillery)}
}

// Safe storage is measured in whole units per resource, even when nearly empty.
export const safeCapacity=cap=>Math.ceil(cap/10)
export const carryPerUnit={infantry:2,cavalry:4,dragoons:4,scouts:1,rangers:2,cannons:0,frigate:20,lineShip:40}
export const armyCapacity=units=>units.reduce((n,u)=>n+u.quantity*(carryPerUnit[u.kind]+(u.escort?carryPerUnit[u.escort]:0)),0)

export function lookout(city){
  let sight=0
  for(const [k,u] of Object.entries(troopTypes)){
    if(city.troops[k]>0)sight=Math.max(sight,u.scouting)
  }
  return sight
}
export function convoyPower(kind,role){
  const u=combatTypes[kind]
  if(role==='raid')return u.attack
  return isShip(kind)?u.fortDefense:kind==='dragoons'?2*u.defense:u.defense
}
export const convoyUnit=(k,vehicle)=>Object.hasOwn(combatTypes,k)&&k!=='cannons'&&isShip(k)===(vehicle==='caravel')

// The last approach to the destination is the interception point.
// Merchants can send guards with the convoy or meet it at their own gates.
export function convoyMarch(net,city,s,k){
  if(!convoyUnit(k,s.vehicle))return null
  if(s.role==='escort'&&(city.county===s.origin||city.county===s.destination))return 0
  return spyPlan(net,city.county,s.destination,k,city.bonus)?.seconds??null
}
export function cargoLines(good,amount){
  return good.startsWith('{')?Object.entries(JSON.parse(good)):[[good,amount]]
}
// Divide stolen goods proportionally. Round cumulative totals so both sides
// agree on every last unit, even with eight different goods in a small load.
export function cargoShare(good,take){
  if(!good.startsWith('{'))return [[good,take]]
  const all=cargoLines(good),total=all.reduce((s,[,n])=>s+n,0)
  let running=0,assigned=0
  return all.map(([g,n])=>{
    running+=n
    const next=Math.round(running*take/total),share=next-assigned
    assigned=next
    return [g,share]
  })
}
export function cargoDelivered(good,amount,stolen=0){
  const lost=new Map(cargoShare(good,stolen))
  return cargoLines(good,amount).map(([g,n])=>[g,n-lost.get(g)])
}
export function raidCapacity(city,s,net){
  const v=s.vehicle,room=g=>city.storehouse.capacity-city.stock[g]-city.reserved[g]
  let take=Math.min(s.relief&&s.amount===1?1:Math.floor(s.amount/2),city.availableFleet[v]*net.vehicles[v].capacity)
  for(const [g,n] of cargoShare(s.good,take)){
    if(n>room(g)){
      const original=cargoLines(s.good,s.amount).find(([name])=>name===g)[1]
      take=Math.min(take,Math.floor(room(g)*s.amount/original))
    }
  }
  // A smaller load can move the rounding remainder to another bin.
  if(take>0&&cargoShare(s.good,take).some(([g,n])=>n>room(g)))
    for(const [g,n] of cargoLines(s.good,s.amount))take=Math.min(take,Math.floor(room(g)*s.amount/n))
  return Math.max(0,take)
}

export const watchName='Watchtower'
export const siegeSetup=60
export const watchCost=level=>level>=levelCap?[]:(level>=10?['Iron','Clay']:['Lumber','Stone']).map((name,i)=>({name,amount:Math.ceil((i?5:7)*1.15**(level-1))}))
export const warningSeconds=(level,skill=0)=>25+5*(level-1)+skill*4
export const watchSkill=city=>Math.max(lookout(city),...Object.keys(troopTypes).map(k=>city.castle.stationed[k]?troopTypes[k].scouting:0))
export const intelligenceTier=(level,skill)=>Math.min(3,Math.floor(((level-1)+skill*2)/8))
export const watchDetails=['Approach and arrival time','Estimated force size','Unit types and estimated strength','Exact force and attack']

// Civilian assignments and research belong to a holding, including estates.
export const populationLimit=level=>120+50*(level-1)
export const crewSize=k=>k==='cannons'?2:k==='lineShip'?10:k==='frigate'?5:1
export const researchFields={
  Agriculture:'Fish and Grain production +5% per rank',
  Industry:'Other goods production +5% per rank',
  Commerce:'Town Hall Gold income +5% per rank',
  Military:'Troop training time −5% per rank',
  Naval:'Warship construction time −5% per rank'
}
export const researchPrice=rank=>({gold:Math.ceil(5*1.8**rank),seconds:Math.ceil(60*1.5**rank)})
export const researchLimit=level=>Math.min(25,5+Math.floor((level-1)/2))
export const carePercent=level=>24+level
export const hospitalCost=level=>level>=levelCap?[]:(level>=10?['Wool','Fish']:['Lumber','Stone']).map((name,i)=>({name,amount:Math.ceil((i?4:6)*1.15**(level-1))}))
export const workerLimit=500
export const buildDuration=(k,city)=>Math.round(combatTypes[k].seconds*(1-.05*(city?.civic?.research[isShip(k)?'Naval':'Military']||0)))

// A field kit is included in normal upkeep. Grain and Iron top up
// separate reserves. Extra goods can cover at most the rest of the mission.
export const fieldDuration=150,guardDuration=6*3600
export function fieldSupply(quantity,escort,elapsed,guard=false,delivered={}){
  const span=guard?guardDuration:fieldDuration
  const batch=Math.max(2,Math.ceil(quantity*(escort?2:1)/25))
  const load=g=>Math.max(0,delivered[g]||0)
  const endurance=span*(1+Math.min(load('Grain'),load('Iron'))/batch)
  const scale=Math.max(.5,1-Math.max(0,elapsed-endurance)/(2*span))
  return {span,batch,endurance,scale}
}
export function supplyRoad(net,origin,destination,bonus,guard){
  const road=net.route(origin,destination,'wagon',bonus)
  const seconds=road?.seconds??Math.ceil(40/(net.vehicles.wagon.speed*(net.isCoastal(origin)?1:1.1)*(1+bonus)))
  // An attacking column picks up supplies at a forward depot a quarter of
  // the way along its road. Reinforcements take delivery at the allied fort.
  return guard?seconds:Math.max(15,Math.ceil(seconds/4))
}

// A manifest counts every selected unit exactly once, including gun escorts.
export function forceRoster(party){
  const counts={}
  for(const {kind,quantity,escort} of party){
    counts[kind]=(counts[kind]||0)+quantity
    if(escort)counts[escort]=(counts[escort]||0)+quantity
  }
  return counts
}
export function planForce(counts,city,route,assault=false){
  if(!counts||typeof counts!=='object'||Array.isArray(counts)||!Object.keys(counts).length)
    return {error:'Select at least one unit type.'}
  if(Object.keys(counts).some(k=>!Object.hasOwn(combatTypes,k)))return {error:'Unknown unit type.'}
  const units=[]
  let quantity=0,land=0,seconds=0,guns=counts.cannons??0
  // Fixed order makes escort assignment and combat independent of click order.
  for(const kind of Object.keys(combatTypes)){
    if(!Object.hasOwn(counts,kind))continue
    const n=counts[kind],ready=city.troops[kind]||0
    if(!Number.isSafeInteger(n)||n<1||n>ready)
      return {error:combatTypes[kind].name+' · '+(ready?'Enter 1–'+ready+'.':'No units in the field reserve.')}
    const march=route(kind)
    if(march==null)return {error:'No route for '+combatTypes[kind].name+'.'}
    const warning=supplyWarning(city,kind)
    if(warning)return {error:warning}
    seconds=Math.max(seconds,march)
    quantity+=n
    if(!isShip(kind))land+=n
    if(assault&&kind==='cannons')continue
    const cover=assault&&!isShip(kind)?Math.min(n,guns):0
    if(cover){
      units.push({kind:'cannons',quantity:cover,escort:kind})
      guns-=cover
    }
    if(n>cover)units.push({kind,quantity:n-cover,escort:null})
  }
  if(assault&&guns)return {error:'Select '+guns+' more land '+(guns===1?'soldier':'soldiers')+' or fewer cannons. Each gun needs one escort.'}
  return {units,quantity,land,seconds}
}
export function assaultPlan(counts,city,travel,origin,destination){
  return planForce(counts,city,k=>spyPlan(travel,origin,destination,k,city.bonus)?.seconds,true)
}
export function patrolPlan(counts,city,travel,shipment){
  const plan=planForce(counts,city,k=>convoyMarch(travel,city,shipment,k))
  if(!plan.error)plan.power=plan.units.reduce((sum,u)=>sum+convoyPower(u.kind,shipment.role)*u.quantity,0)
  return plan
}

// Use the same hourly demand as the inventory replay. A full bin still
// supplies troops directly, and negative rates always show the shortfall.
export function hourlyBalance(city,good,gross=city.rates[good]){
  const upkeep=city.upkeep[good]||0
  const net=gross-upkeep
  const full=net>0&&city.stock[good]+city.reserved[good]>=city.storehouse.capacity
  return {gross,upkeep,net,full,rate:full?0:net}
}

// Each holding pays its own upkeep and has its own storage limit. Combine
// only the actual changes in stock, before rounding for display.
export function countyBalance(city,count,good){
  const home=hourlyBalance(city,good)
  if(!count)return home
  const seat=hourlyBalance(count,good)
  return {home,seat,rate:home.rate+seat.rate,full:home.full&&seat.full}
}

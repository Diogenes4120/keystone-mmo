import {taxSources,taxes} from './reigns.mjs'
import {fights,stolen} from './convoy-sql.mjs'
import {atlas} from '../shared/map.mjs'
import {createTravel,convoySize,freightGoods,hourlyRates,cityProvinces,titleBonus,seatRole} from '../shared/routes.mjs'
import {cargoLines,cargoShare,cargoDelivered,fieldSupply,populationLimit,carePercent,crewSize,researchFields,watchName,townHallName,goldBoostStart,goldRate,buildingRate,storageCapacity,castleName,wallStrength,garrisonLimit,garrisonDefense,fortShortages,combatTypes,shipLimit,isShip,unitUpkeep} from '../shared/buildings.mjs'

const workerBonus=.002
export const productionFactor=(good,civic,bonus=workerBonus)=>civic?1+bonus*civic.workers[good]+.05*civic.research[['Grain','Fish'].includes(good)?'Agriculture':'Industry']:1

const {isCoastal}=createTravel(atlas)
const provinces=cityProvinces(atlas)
const purchases=['civic_orders','battle_losses','convoy_orders','upgrades','vehicle_builds','military_orders','garrison_moves','naval_orders','market_offers']
const matching=(table,alias)=>`FROM ${table} WHERE county=${alias}.county AND slot=${alias}.slot`
const outbound=alias=>`FROM shipments WHERE origin=${alias}.county AND sender=${alias}.slot`
const inbound=alias=>`FROM shipments WHERE destination=${alias}.county AND recipient=${alias}.slot`

const spies=alias=>`FROM spy_missions WHERE origin=${alias}.county AND sender=${alias}.slot`
const engagements=alias=>`FROM castle_events WHERE ((origin=${alias}.county AND sender=${alias}.slot)
 OR (destination=${alias}.county AND target=${alias}.slot))`

const duties=alias=>`FROM deployments d LEFT JOIN castle_events battle ON battle.rally=d.rally
 WHERE (d.origin=${alias}.county AND d.sender=${alias}.slot) OR (d.destination=${alias}.county AND d.target=${alias}.slot)`

// Count orders plus each one-way change (recall or launch). The exact number of source rows is checked
// in the INSERT so two concurrent orders cannot spend the same stock or space.
export function versionGuard(alias){
  const sources=['FROM retired_towns WHERE seat IS NOT NULL','FROM castle_events WHERE awarded=1',matching('market_offers',alias)+' AND canceled IS NOT NULL',...purchases.map(t=>matching(t,alias)),outbound(alias),inbound(alias),spies(alias),engagements(alias),engagements(alias)+' AND impact IS NOT NULL AND settled=1']
  return '('+sources.map(source=>'(SELECT count(*) '+source+')').join('+')+
    '+(SELECT count(*)+count(d.recalled)+count(battle.rally) '+duties(alias)+'))=?'
}

// Keep historical events on the server. Shipments reserve their space at
// departure, and the cargo itself becomes usable only on arrival.
export const archiveSql=`json_object('county',c.county,'slot',c.slot,'founded',c.founded,'since',c.storage_since,'upkeepSince',c.upkeep_since,'yieldsSince',c.yields_since,'goldSince',c.gold_since,'workersSince',c.workers_since,
 'breaks',json((SELECT json_group_array(json_array(started,ended)) FROM holidays WHERE county=c.county AND slot=c.slot)),
 'owner',c.player,'subjects',${taxSources},'titles',json((SELECT json_group_array(json_array(returned,prize,commander)) FROM
     (SELECT returned,prize,commander FROM (SELECT returned,prize,commander,rowid AS seq FROM castle_events WHERE awarded=1
      UNION ALL SELECT ended,seat,'retired:'||id,900000000+id FROM retired_towns WHERE seat IS NOT NULL) ORDER BY returned,seq))),
 'civil',json((SELECT json_group_array(json_array(action,subject,amount,gold,started,finish)) ${matching('civic_orders','c')})),
 'orders', json((SELECT json_group_array(json_array(started,first_material,first_amount,second_material,second_amount,
                   built,good,level,gold_cost)) ${matching('upgrades','c')})),
 'vehicles', json((SELECT json_group_array(json_array(started,first_material,first_amount,second_material,second_amount,
                   finish,vehicle)) ${matching('vehicle_builds','c')})),
 'navy', json((SELECT json_group_array(json_array(kind,started,finish,gold,iron,lumber,coal)) ${matching('naval_orders','c')})),
 'offers', json((SELECT json_group_array(json_array(m.posted,m.good,m.amount,m.vehicle,m.canceled,s.departure))
    FROM market_offers m LEFT JOIN shipments s ON s.id='m:'||m.id WHERE m.county=c.county AND m.slot=c.slot)),
 'moves', json((SELECT json_group_array(json_array(happened,kind,change)) ${matching('garrison_moves','c')})),
 'spies', json((SELECT json_group_array(json_array(kind,departed,returned,wiped)) ${spies('c')})),
 'losses', json((SELECT json_group_array(json_array(effective,side,kind,quantity,
   side='attack' AND EXISTS(SELECT 1 FROM castle_events b WHERE b.id=battle_losses.event AND (b.wiped=1 OR
    (battle_losses.duty IS NOT NULL AND NOT EXISTS(SELECT 1 FROM json_each(b.outcome,'$.returning') alive WHERE alive.value=battle_losses.duty)))))) ${matching('battle_losses','c')})),
 'duties', json((SELECT json_group_array(json_array(d.origin=c.county AND d.sender=c.slot,d.kind,d.quantity,
    d.started,d.expires,d.recalled,battle.returned,d.rally IS NOT NULL,d.escort,d.march,battle.wiped AND battle.impact IS NULL,
    d.id,d.origin,d.sender,json((SELECT json_group_array(json_array(effective,kind,quantity)) FROM battle_losses WHERE duty=d.id)))) ${duties('c')})),
 'engagements', json((SELECT json_group_array(json_array(rowid,happened,action,origin=c.county AND sender=c.slot,kind,quantity,returned,hp,good,amount,stone,lumber,rally,escort,wiped,haul,impact,settled,CASE WHEN kind='mixed' AND origin=c.county AND sender=c.slot THEN force END)) ${engagements('c')})),
 'training', json((SELECT json_group_array(json_array(started,first_material,first_amount,second_material,second_amount,finish,kind,quantity,seconds,coal))
                   ${matching('military_orders','c')})),
 'sent', json((SELECT json_group_array(json_array(s.departure,s.good,s.amount,s.vehicle,coalesce(s.home_at,s.arrival),m.price,s.arrival))
    FROM shipments s LEFT JOIN market_offers m ON s.id='m:'||m.id AND m.id=substr(s.id,3) WHERE s.origin=c.county AND s.sender=c.slot)),
 'relief',json((SELECT json_group_array(json_array(substr(s.id,5,36),s.arrival,s.good,s.amount-(${stolen})))
    FROM shipments s LEFT JOIN ${fights} f ON f.shipment=s.id WHERE s.destination=c.county AND s.recipient=0 AND s.id LIKE 's:d:%')),
 'patrols', json((SELECT json_group_array(json_array(o.action,o.started,o.returned,o.kind,o.quantity,s.vehicle,
   o.vehicles,s.good,o.cargo,s.arrival,${stolen},f.guard>=2*f.offense))
   FROM convoy_orders o JOIN shipments s ON s.id=o.shipment LEFT JOIN ${fights} f ON f.shipment=s.id
   WHERE o.county=c.county AND o.slot=c.slot)),
 'received', json((SELECT json_group_array(json_array(s.departure,s.good,s.amount,s.arrival,s.vehicle,s.home_at,m.price,${stolen}))
    FROM shipments s LEFT JOIN market_offers m ON s.id='m:'||m.id AND m.id=substr(s.id,3) LEFT JOIN ${fights} f ON f.shipment=s.id WHERE s.destination=c.county AND s.recipient=c.slot)))`

const goods=value=>Object.fromEntries(freightGoods.map(k=>[k,value]))
export function inventory(archive,now,{excludeOrdersAtBoundary=false}={}){
  const log=JSON.parse(archive)
  const province=provinces.get(log.county)
  const changeAt=log.yieldsSince??now
  const current=hourlyRates(province)
  // Replay past output at the rates actually in force. Existing upgrades
  // multiply the new local base only after this economy change.
  let base=changeAt>(log.founded??now)?freightGoods.map((_,i)=>province.region===i?15:10):current
  const stock=goods(10),reserved=goods(0),output=goods(0),levels=goods(1),fraction=goods(0)
  const upkeep=goods(0),spent=goods(0)
  const rates=Object.fromEntries(freightGoods.map((g,i)=>[g,base[i]]))
  // The treasury is separate from freight and has no warehouse limit.
  let at=log.founded??now
  const treasury={level:1,rate:goldRate(1,at),minted:0,sales:0,spent:0}
  const civic={workers:goods(0),hospital:1,wounded:{},research:Object.fromEntries(Object.keys(researchFields).map(k=>[k,0]))}
  const injuryPoints={}
  // Earlier production and spending must replay at the original worker rate.
  const workersSince=log.workersSince??log.founded??now
  let bonusPerWorker=workersSince>(log.founded??now) ? .02 : workerBonus
  function recalculate(){
    freightGoods.forEach((g,i)=>{rates[g]=buildingRate(base[i],levels[g])*productionFactor(g,civic,bonusPerWorker)})
    treasury.rate=goldRate(treasury.level,at)*(1+.05*civic.research.Commerce)
  }
  let watchtower=1
  const storehouse={level:1,capacity:storageCapacity(1)}
  const castle={level:1,hp:wallStrength(1),maxHp:wallStrength(1),occupied:0,away:0}
  const emptyRoster=()=>Object.fromEntries(Object.keys(combatTypes).map(k=>[k,0]))
  const troops=emptyRoster(),stationed=emptyRoster(),away=emptyRoster(),guests=emptyRoster()
  const total=roster=>Object.values(roster).reduce((n,q)=>n+q,0)
  function deployed(kind,n,escort){
    away[kind]+=n
    if(escort)away[escort]+=n
  }
  let barracks=false,training
  const coastal=isCoastal(log.county)
  const pending={},fleet={wagon:1,caravel:coastal?1:0},events=[]
  const busyFleet={wagon:0,caravel:0},listed=goods(0)
  let shipbuilding=null
  const goldStart=Math.max(at,log.goldSince??at)
  if(at<goldBoostStart&&goldBoostStart<=now)events.push({time:goldBoostStart,apply:recalculate})
  if(workersSince>at&&workersSince<=now)events.push({time:workersSince,apply:()=>{
    bonusPerWorker=workerBonus
    recalculate()
  }})
  if(changeAt>at&&changeAt<=now)events.push({time:changeAt,apply:()=>{
    base=current
    recalculate()
  }})
  // Replay historical upkeep with the owner and strongest title at that time.
  const holders=new Map(),hiddenLoot=goods(0)
  let bonus=0,guns=0
  function gunBill(){
    upkeep.Iron=upkeep.Lumber=guns*(1-bonus*20)
  }
  for(const [time,seat,owner] of log.titles){
    if(time>now)continue
    events.push({time,apply:()=>{
      // Winning a crown relinquishes the prior estate permanently. Replay
      // that transition at its original time, even if the crown later falls.
      for(const [place,who] of holders)if(who===owner)holders.delete(place)
      holders.set(seat,owner)
      const ruler=province.seat?holders.get(log.county):log.owner
      bonus=0
      for(const [place,who] of holders)if(who===ruler)bonus=Math.max(bonus,titleBonus(seatRole(place)))
      if(seat===log.county)castle.hp=castle.maxHp
      gunBill()
    }})
  }
  function loss(time,kind,n,escort){
    if(time>now)return
    troops[kind]-=n
    if(isShip(kind))return
    if(escort)troops[escort]-=n
    events.push({time,apply:()=>{
      if(kind==='cannons'){guns-=n;gunBill()}
      if(kind!=='cannons'||escort)upkeep.Fish=upkeep.Grain=Math.round(upkeep.Fish*10-n)/10
    }})
  }
  const since=log.since??at
  if(since>at&&since<=now)events.push({time:since})
  for(const [time,a,x,b,y,finish,key,level,fee=0] of [...log.orders,...log.vehicles]){
    if(time>now||(excludeOrdersAtBoundary&&time===now))continue
    events.push({time,pay:()=>{stock[a]-=x;stock[b]-=y;treasury.spent+=fee}})
    if(!key)continue
    if(finish>now)pending[key]=finish
    else events.push({time:finish,apply:()=>{
      if(key===townHallName){
        treasury.level=level
        recalculate()
      }else if(key==='Hospital'){
        civic.hospital=level
      }else if(key===watchName){
        watchtower=level
      }else if(key===castleName){
        const max=wallStrength(level)
        if(castle.hp>0)castle.hp+=max-castle.maxHp
        castle.level=level
        castle.maxHp=max
      }else if(key==='Storehouse'){
        storehouse.level=level
        storehouse.capacity=storageCapacity(level)
      }else if(level){
        levels[key]=level
        recalculate()
      }else fleet[key]++
    }})
  }
  for(const [time,a,x,b,y,finish,kind,quantity,seconds,coal=0] of log.training){
    if(time>now)continue
    events.push({time,pay:()=>{stock[a]-=x;stock[b]-=y;stock.Coal-=coal}})
    if(kind==='barracks'){
      if(finish<=now)barracks=true
      else pending.barracks=finish
      continue
    }
    const completed=Math.min(quantity,Math.floor((now-time)/seconds))
    troops[kind]+=completed
    // The home city supplies each unit from its individual completion time.
    // Older armies are enrolled together at rollout, without back charges.
    const first=log.upkeepSince??now
    const existing=Math.min(completed,Math.max(0,Math.floor((first-time)/seconds)))
    function enlist(time,count){
      if(time>now)return
      events.push({time,apply:()=>{
        if(kind==='cannons'){guns+=count;gunBill();return}
        for(const [g,rate] of Object.entries(unitUpkeep(kind,count)))
          upkeep[g]=Math.round((upkeep[g]+rate)*10)/10
      }})
    }
    if(existing)enlist(first,existing)
    for(let i=existing+1;i<=completed;i++)enlist(time+i*seconds,1)
    if(completed<quantity){
      training={kind,finish,quantity,completed}
      pending.recruit=time+(completed+1)*seconds
    }
  }
  for(const [kind,time,finish,gold,iron,lumber,coal=0] of log.navy){
    if(time>now||(excludeOrdersAtBoundary&&time===now))continue
    events.push({time,pay:()=>{stock.Iron-=iron;stock.Lumber-=lumber;stock.Coal-=coal;treasury.spent+=gold}})
    if(finish<=now)troops[kind]++
    else{pending.navy=finish;shipbuilding=kind}
  }
  for(const [kind,departed,returned,wiped] of log.spies){
    if(wiped)loss(returned,kind,1)
    if(departed<=now&&returned>now){
      deployed(kind,1)
      pending.spy=Math.min(pending.spy??Infinity,returned)
    }
  }
  for(const [time,kind,change] of log.moves)if(time<=now)stationed[kind]+=change

  for(const [action,subject,amount,gold,time,finish] of log.civil||[]){
    if(time>now||(excludeOrdersAtBoundary&&time===now))continue
    if(gold>0)treasury.spent+=gold
    if(gold<0)treasury.sales-=gold
    if(action==='workers')events.push({time,apply(){civic.workers[subject]=amount;recalculate()}})
    if(action==='research'){
      if(finish>now){pending.research=finish;civic.studying={subject,amount,finish}}
      else events.push({time:finish,apply(){civic.research[subject]=amount;recalculate()}})
    }
    if(action==='heal'){
      injuryPoints[subject]=(injuryPoints[subject]||0)-100*amount
      if(finish>now){pending.heal=finish;civic.treating={subject,amount,finish}}
      else{
        troops[subject]+=amount
        events.push({time:finish,apply(){upkeep.Fish=upkeep.Grain=Math.round(upkeep.Fish*10+amount)/10}})
      }
    }
  }
  for(const [time,side,kind,n,wiped] of log.losses){
    if(time>now)continue
    loss(time,kind,n)
    if(!wiped&&!isShip(kind)&&kind!=='cannons')events.push({time,apply(){
      injuryPoints[kind]=(injuryPoints[kind]||0)+carePercent(civic.hospital)*n
    }})
    if(side==='local')stationed[kind]-=n
  }
  const alliedUnits=[]
  const weakened=emptyRoster()
  // A defense order reserves beds, but adds no defense until arrival.
  // A recall during the outbound march retraces only the ground covered.
  let changes=0,incoming=0,shipIncoming=0
  for(const [outgoing,kind,n,started,expires,recalled,returned,rally,escort,march,wiped,duty,county,slot,dead] of log.duties){
    changes+=1+Number(recalled!==null)+Number(returned!==null)
    if(started>now||(!outgoing&&rally))continue
    const end=recalled??returned??expires
    const homeAt=end+Math.min(march,end-started)
    const arrives=started+march
    const remaining=k=>n-dead.reduce((sum,[time,type,count])=>sum+(time<=now&&type===k?count:0),0)
    const live=remaining(kind),cover=escort?remaining(escort):0
    if(outgoing){
      if(rally&&wiped&&recalled===null)loss(homeAt,kind,n,escort)
      if(homeAt<=now)continue
      deployed(kind,live)
      if(cover)deployed(escort,cover)
    }else{
      if(end<=now)continue
      if(now<arrives){if(isShip(kind))shipIncoming+=n;else incoming+=n*(escort?2:1)}
      else{
        if(!isShip(kind)){
          const delivered={Grain:0,Iron:0}
          for(const [id,time,g,units] of log.relief||[])if(id===duty&&time<=now)delivered[g]+=units
          const {scale}=fieldSupply(n,escort,now-arrives,true,delivered)
          weakened[kind]+=live*(1-scale)
          if(escort)weakened[escort]+=cover*(1-scale)
        }
        guests[kind]+=live
        if(escort)guests[escort]+=cover
        if(live)alliedUnits.push({county,slot,kind,quantity:live,duty,side:'ally'})
        if(cover)alliedUnits.push({county,slot,kind:escort,quantity:cover,duty,side:'ally'})
      }
    }
    const next=now<Math.min(arrives,end)?arrives:now<end?end:homeAt
    pending.guild=Math.min(pending.guild??Infinity,next)
  }
  for(const [,time,action,outgoing,kind,n,returned,hp,g,amount,stone,lumber,rally,escort,wiped,haul,impact,settled,force] of log.engagements.sort((a,b)=>a[0]-b[0])){
    if(time>now)continue
    if(impact!==null&&settled)changes++
    const atImpact=impact??time
    const cargo=settled&&atImpact<=now&&haul?Object.entries(JSON.parse(haul)):amount?[[g,amount]]:[]
    if(action==='repair'){
      events.push({time,apply:()=>{stock.Stone-=stone;stock.Lumber-=lumber;castle.hp=hp}})
    }else if(outgoing){
      if(impact===null&&wiped&&!rally)loss(returned,kind,n,escort)
      if(!rally&&returned>now){
        if(force)for(const u of JSON.parse(force))deployed(u.kind,u.quantity,u.escort)
        else deployed(kind,n,escort)
        pending.sortie=Math.min(pending.sortie??Infinity,returned)
      }
      for(const [g,amount] of cargo){
        if(returned>now)hiddenLoot[g]+=amount
        events.push({time:atImpact,apply:()=>{reserved[g]+=amount}})
        if(returned<=now)events.push({time:returned,apply:()=>{reserved[g]-=amount;stock[g]+=amount}})
      }
    }else{
      if(settled&&atImpact<=now)events.push({time:atImpact,apply:()=>{castle.hp=hp;for(const [key,n] of cargo)stock[key]-=n}})
    }
  }
  // Open lots remain inside the Storehouse, unavailable for other orders
  // or upkeep. On dispatch they leave storage exactly once.
  for(const [time,g,n,vehicle,canceled,sold] of log.offers){
    if(time>now)continue
    const items=cargoLines(g,n)
    events.push({time,apply:()=>{for(const [key,q] of items){stock[key]-=q;reserved[key]+=q}}})
    const release=canceled??sold
    if(release!==null&&release<=now){
      events.push({time:release,apply:()=>{for(const [key,q] of items){reserved[key]-=q;if(canceled!==null)stock[key]+=q}}})
    }else{
      for(const [key,q] of items)listed[key]+=q
      busyFleet[vehicle]+=convoySize(vehicle,n)
    }
  }
  for(const [time,g,n,vehicle,homeAt,price,arrival] of log.sent){
    if(time>now)continue
    if(homeAt>now)busyFleet[vehicle]+=convoySize(vehicle,n)
    if(price){
      if(arrival<now||arrival===now&&!excludeOrdersAtBoundary)treasury.sales+=price
    }else events.push({time,pay:()=>{for(const [key,q] of cargoLines(g,n))stock[key]-=q}})
  }
  for(const [action,time,returned,kind,n,v,vehicles,g,space,arrival,taken,wiped] of log.patrols){
    if(time>now)continue
    const patrol=Object.entries(kind.startsWith('{')?JSON.parse(kind):{[kind]:n})
    if(returned>now){
      for(const [k,count] of patrol)deployed(k,count)
      busyFleet[v]+=vehicles
      pending.convoy=Math.min(pending.convoy??Infinity,returned)
    }
    if(action!=='raid')continue
    if(wiped)for(const [k,count] of patrol)loss(returned,k,count)
    // Commit the maximum possible load until the raiders return. No early
    // disclosure of the result, even through warehouse production limits.
    const shares=cargoShare(g,space)
    events.push({time,apply:()=>{for(const [key,q] of shares)reserved[key]+=q}})
    if(returned<=now)events.push({time:returned,apply:()=>{
      for(const [key,q] of shares)reserved[key]-=q
      for(const [key,q] of cargoShare(g,taken))stock[key]+=q
    }})
  }
  for(const [time,g,amount,arrival,vehicle,homeAt,price,stolen] of log.received){
    if(time>now)continue
    if(price){
      if(homeAt>now)busyFleet[vehicle]+=convoySize(vehicle,amount)
      if(time<now||!excludeOrdersAtBoundary)treasury.spent+=price
    }
    const items=cargoLines(g,amount)
    events.push({time,apply:()=>{for(const [key,q] of items)reserved[key]+=q}})
    if(arrival<=now)events.push({time:arrival,apply:()=>{
      for(const [key,q] of items)reserved[key]-=q
      for(const [key,q] of cargoDelivered(g,amount,stolen))stock[key]+=q
    }})
  }
  let paused=false
  for(const [start,end] of log.breaks||[]){
    if(start<=now)events.push({time:start,apply(){paused=true}})
    if(end!=null&&end<=now)events.push({time:end,apply(){paused=false}})
  }
  function grow(until){
    if(paused){at=until;return}
    if(until<=at)return
    const hours=(until-at)/3600
    treasury.minted+=treasury.rate*Math.max(0,until-Math.max(at,goldStart))/3600
    for(const g of freightGoods){
      // Supply the army directly from production, then use existing stock.
      // Unused output can only fill unreserved space. Carry partial units
      // across events, but never carry unpaid supply into a future interval.
      const balance=stock[g]+fraction[g]
      const demand=upkeep[g]*hours
      const room=at<since?Infinity:Math.max(0,storehouse.capacity-reserved[g]-balance+demand)
      const made=Math.min(rates[g]*hours,room)
      const paid=Math.min(balance+made,demand)
      const next=Math.max(0,balance+made-paid)
      stock[g]=Math.floor(next+1e-9)
      fraction[g]=Math.max(0,next-stock[g])
      output[g]+=made
      spent[g]+=paid
    }
    at=until
  }
  for(const e of events.sort((a,b)=>a.time-b.time)){
    grow(e.time)
    e.apply?.()
    e.pay?.()
  }
  grow(now)
  for(const g of freightGoods)output[g]=Math.floor(output[g]+1e-9)
  for(const [kind,points] of Object.entries(injuryPoints))civic.wounded[kind]=Math.max(0,Math.floor(points/100))
  civic.total=populationLimit(treasury.level)
  civic.employed=total(civic.workers)
  civic.military=(training?(training.quantity-training.completed)*crewSize(training.kind):0)+(shipbuilding?crewSize(shipbuilding):0)+(civic.treating?.amount||0)
  for(const [kind,n] of Object.entries(troops))civic.military+=crewSize(kind)*n
  civic.free=Math.max(0,civic.total-civic.employed-civic.military)
  const version=(log.civil?.length||0)+log.losses.length+log.patrols.length+log.navy.length+log.offers.length+log.offers.filter(o=>o[4]!==null).length+log.titles.length+log.orders.length+log.vehicles.length+log.training.length+log.sent.length+log.received.length+log.spies.length+log.engagements.length+log.moves.length+changes
  const defenders=emptyRoster()
  for(const kind of Object.keys(troops)){
    troops[kind]-=away[kind]+stationed[kind]
    defenders[kind]=stationed[kind]+guests[kind]
  }
  castle.capacity=garrisonLimit(castle.level)
  castle.stationed=stationed
  castle.reinforcements=guests
  castle.deployed=away
  castle.away=total(away)
  castle.home=total(troops)
  castle.guests=total(guests)
  castle.incoming=incoming
  castle.shipCapacity=coastal?shipLimit(castle.level):0
  castle.shipCount=defenders.frigate+defenders.lineShip
  castle.shipIncoming=shipIncoming
  castle.shipFree=Math.max(0,castle.shipCapacity-castle.shipCount-shipIncoming)
  castle.occupied=total(defenders)-castle.shipCount
  castle.free=Math.max(0,castle.capacity-castle.occupied-incoming)
  castle.shortages=fortShortages(stock,rates,upkeep)
  const effective=Object.fromEntries(Object.keys(defenders).map(k=>[k,defenders[k]-weakened[k]]))
  Object.assign(castle,garrisonDefense(effective,castle.hp>0,castle.shortages,stationed))
  treasury.minted=Math.floor(treasury.minted+1e-9)
  treasury.tax=taxes(log,now)
  treasury.spent+=treasury.tax.Count+treasury.tax.King
  treasury.minted+=treasury.tax.received
  treasury.balance=(now>=goldStart?10:0)+treasury.minted+treasury.sales-treasury.spent
  const availableFleet={wagon:fleet.wagon-busyFleet.wagon,caravel:fleet.caravel-busyFleet.caravel}
  if(paused){treasury.rate=0;for(const g of freightGoods)rates[g]=upkeep[g]=0}
  return {civic,version,slot:log.slot,alliedUnits,watchtower,treasury,availableFleet,listed,shipbuilding,bonus,hiddenLoot,output,upkeep,spent,stock,reserved,storehouse,rates,levels,pending,fleet,castle,troops,defenders,barracks,training}
}

export const cityArchive=`SELECT ${archiveSql} AS archive FROM cities c WHERE c.county=? AND c.player=?`
export async function balancesFor(db,player,county,now,destination=null,target=null){
  const reads=[db.prepare(cityArchive).bind(county,player)]
  if(destination)reads.push(db.prepare(`SELECT ${archiveSql} AS archive FROM cities c WHERE c.county=? AND c.slot=?`).bind(destination,target))
  return (await db.batch(reads)).map(r=>r.results[0]?inventory(r.results[0].archive,now):null)
}
export function spendingVersion(state,items){
  return state&&items.every(i=>i.amount<=state.stock[i.name])?state.version:-1
}
export function roomFor(state,good,amount){
  return state&&state.storehouse.capacity-state.stock[good]-state.reserved[good]>=amount
}

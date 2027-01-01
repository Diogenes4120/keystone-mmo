import {forceRoster,fieldSupply,supplyRoad,isShip} from '../shared/buildings.mjs'
import {fights,stolen} from './convoy-sql.mjs'
import {balancesFor,versionGuard} from './storage.mjs'

// Recipient zero is a field delivery, never a city slot. Its shipment ID
// names a siege (a), rally detachment (r) or allied garrison order (d).
export const fieldLoads=`SELECT substr(s.id,3,38) AS mission,s.good,s.arrival,s.amount,${stolen} AS taken
  FROM shipments s LEFT JOIN ${fights} f ON f.shipment=s.id WHERE s.recipient=0`
const missions=`SELECT 'a:'||id AS mission,kind,quantity,escort,destination,happened AS start,impact AS deadline,0 AS guard,CASE WHEN kind='mixed' THEN force END AS roster
 FROM castle_events WHERE origin=? AND sender=? AND commander=? AND rally IS NULL AND impact>? AND settled=0
 UNION ALL SELECT (CASE WHEN d.rally IS NULL THEN 'd:' ELSE 'r:' END)||d.id,d.kind,d.quantity,d.escort,d.destination,
 COALESCE(e.happened,d.started+d.march),COALESCE(e.impact,d.expires),d.rally IS NULL,NULL
 FROM deployments d LEFT JOIN castle_events e ON e.rally=d.rally
 WHERE d.origin=? AND d.sender=? AND d.commander=? AND d.recalled IS NULL
 AND (d.rally IS NULL OR e.settled=0) AND COALESCE(e.impact,d.expires)>?
 AND d.quantity*(1+(d.escort IS NOT NULL))>COALESCE((SELECT sum(quantity) FROM battle_losses WHERE duty=d.id),0)`

export async function supplyOrders(db,city,player,now,travel){
  const {county,slot,bonus}=city,args=[county,slot,player,now]
  const {results}=await db.prepare(missions).bind(...args,...args).all()
  const orders=results.filter(o=>{
    if(o.roster){
      o.units=forceRoster(JSON.parse(o.roster).filter(u=>!isShip(u.kind)))
      o.quantity=Object.values(o.units).reduce((sum,n)=>sum+n,0)
    }
    delete o.roster
    return o.quantity&&!isShip(o.kind)
  })
  if(!orders.length)return []
  const loads=(await db.prepare(fieldLoads+' AND s.origin=? AND s.sender=? AND s.merchant=? AND s.home_at>?').bind(county,slot,player,now-2*86400).all()).results
  for(const o of orders){
    const delivered={Grain:0,Iron:0},pending={Grain:0,Iron:0}
    for(const s of loads)if(s.mission===o.mission){
      if(s.arrival<=now)delivered[s.good]+=s.amount-s.taken
      else pending[s.good]+=s.amount
    }
    const kit=fieldSupply(o.quantity,o.escort,o.deadline-o.start,o.guard,delivered)
    const need=Math.ceil(Math.max(0,o.deadline-o.start-kit.span)*kit.batch/kit.span)
    Object.assign(o,{delivered,pending,need,seconds:supplyRoad(travel,county,o.destination,bonus,o.guard)})
  }
  return orders
}

export async function resupply(db,player,body,now,travel,counties){
  const {county,id,supply,good,amount}=body
  if(!counties.has(county)||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)||
    !['Iron','Grain'].includes(good)||!Number.isSafeInteger(amount)||amount<1)
    return {error:'Choose a field force, cargo and quantity.'}
  const [src]=await balancesFor(db,player,county,now)
  const o=src&&(await supplyOrders(db,{...src,county},player,now,travel)).find(m=>m.mission===supply)
  if(!o||now+o.seconds>o.deadline)return {error:'That force is unavailable or the wagon would arrive too late.'}
  if(amount>o.need-o.delivered[good]-o.pending[good])return {error:'This exceeds what the force can use.'}
  if(amount>src.stock[good]||amount>src.availableFleet.wagon*travel.vehicles.wagon.capacity)
    return {error:'Check your stock and free wagons.'}
  const statement=db.prepare(`INSERT INTO shipments
    (id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival,home_at,merchant,customer)
    SELECT ?,c.county,c.slot,?,0,'wagon',?,?,?,?,?,c.player,c.player FROM cities c
    WHERE c.county=? AND c.player=? AND ${versionGuard('c')} ON CONFLICT DO NOTHING`)
    .bind('s:'+supply+':'+id,o.destination,good,amount,now,now+o.seconds,now+2*o.seconds,county,player,src.version)
  return {statement,conflict:'Wagons or supplies changed. Refresh your marches.'}
}

export async function suppliedForce(db,event){
  const party=JSON.parse(event.force)
  // One delivery feeds the whole land force. Guild detachments have separate orders.
  const land=event.kind==='mixed'?party.reduce((sum,u)=>sum+(isShip(u.kind)?0:u.quantity*(u.escort?2:1)),0):0
  if(!party.some(u=>!isShip(u.kind)&&fieldSupply(u.quantity,u.escort,event.impact-event.happened).scale<1))return party
  const loads=(await db.prepare(fieldLoads+' AND s.destination=? AND s.arrival BETWEEN ? AND ?').bind(event.destination,event.happened,event.impact).all()).results
  for(const unit of party){
    if(isShip(unit.kind))continue
    const key=unit.duty?'r:'+unit.duty:'a:'+event.id
    const delivered={Grain:0,Iron:0}
    for(const s of loads)if(s.mission===key)delivered[s.good]+=s.amount-s.taken
    unit.scale=fieldSupply(land||unit.quantity,land?null:unit.escort,event.impact-event.happened,false,delivered).scale
  }
  return party
}

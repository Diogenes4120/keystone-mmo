import {freightGoods,seatRole} from '../shared/routes.mjs'
import {safeCapacity,carryPerUnit,neutralFort,siegePower,watchSkill,warningSeconds,intelligenceTier} from '../shared/buildings.mjs'
import {inventory,archiveSql,versionGuard} from './storage.mjs'
import {suppliedForce} from './supplies.mjs'
import {settleTitles} from './titles.mjs'

const total=units=>units.reduce((sum,u)=>sum+u.quantity,0)
function groups(party){
  return party.flatMap(({escort,...u})=>escort?[{...u,escort,side:'attack'},{...u,kind:escort,side:'attack'}]:[{...u,side:'attack'}])
}

// Round once per army, then distribute losses by largest remainder. Splitting
// one force into many one-unit detachments cannot remove all casualties.
function attrition(units,rate){
  const losses=units.map(u=>({...u,quantity:Math.floor(u.quantity*rate)}))
  const extras=Math.round(total(units)*rate)-total(losses)
  const order=units.map((u,i)=>({i,remainder:u.quantity*rate-losses[i].quantity}))
    .sort((a,b)=>b.remainder-a.remainder)
  for(const {i} of order.slice(0,extras))losses[i].quantity++
  return losses
}

export function fight(e,src,dst){
  const party=e.party??JSON.parse(e.force)
  const attackers=groups(party)
  const defenders=Object.entries(dst.castle.stationed).filter(([,n])=>n)
    .map(([kind,quantity])=>({county:e.destination,slot:e.target,side:'local',kind,quantity,duty:null}))
    .concat(dst.alliedUnits)
    .concat(Object.entries(dst.guards||{}).filter(([,n])=>n).map(([kind,quantity])=>({kind,quantity,side:'neutral'})))
  const {defense,hp:before}=dst.castle
  // A repaired wall stops a follow-up looting party. An earlier breach
  // removes the multiplier for any army reaching the same target later.
  const blocked=e.action==='loot'&&before>0
  const {attack,damage:potential}=siegePower(party,defense,before,dst.castle.level)
  const title=seatRole(e.destination)
  const damage=blocked?0:potential
  const hp=before-damage
  const attackLoss=attrition(attackers,blocked?0:Math.min(1,defense/(2*attack)))
  const defenseLoss=attrition(defenders,blocked||!defense?0:Math.min(1,attack/(defense*(before?3:2))))
  // Gun crews depend on surviving escorts. Guns without cover are abandoned.
  for(let i=0;i<attackers.length;i++){
    if(attackers[i].kind==='cannons'){
      const guard=attackers[i].escort
      if(guard)attackLoss[i].quantity=Math.max(attackLoss[i].quantity,attackLoss[i+1].quantity)
      else attackLoss[i].quantity=attackers[i].quantity
    }
  }
  const survivors=attackers.map((u,i)=>({...u,quantity:u.quantity-attackLoss[i].quantity})).filter(u=>u.quantity)
  const wiped=!survivors.length
  const won=!blocked&&!hp&&!wiped&&attack>defense
  const capacity=survivors.reduce((sum,u)=>sum+u.quantity*carryPerUnit[u.kind],0)
  const manifest={}
  if(won&&!title){
    const safe=safeCapacity(dst.storehouse.capacity)
    const available=g=>Math.max(0,dst.stock[g]+dst.listed[g]-safe)
    let remaining=capacity
    const priority=freightGoods.slice().sort((a,b)=>Number(b===e.good)-Number(a===e.good)||available(b)-available(a))
    for(const g of priority){
      const room=src.storehouse.capacity-src.stock[g]-src.reserved[g]
      const take=Math.min(remaining,room,available(g))
      if(take>0){manifest[g]=take;remaining-=take}
      if(!remaining)break
    }
  }
  // Only player losses enter the battle_losses trigger. Neutral attrition
  // stays in the seat history, even after a player captures this holding.
  const neutral=defenseLoss.filter(u=>u.side==='neutral'&&u.quantity)
  const outcome={blocked,capacity,attackLost:total(attackLoss),defenseLost:total(defenseLoss),
    survivors:total(survivors),returning:survivors.map(u=>u.duty),
    fallen:[...attackLoss,...defenseLoss].filter(u=>u.quantity&&u.side!=='neutral')}
  if(dst.guards){
    outcome.guards={...dst.guards}
    outcome.guardLosses=neutral
    for(const u of neutral)outcome.guards[u.kind]-=u.quantity
  }
  return {attack,hp,damage,defense,wiped,prize:title&&won?e.destination:null,outcome,
    haul:Object.keys(manifest).length?JSON.stringify(manifest):null}
}

const snapshot=`SELECT c.player,${archiveSql} AS archive FROM cities c WHERE c.county=? AND c.slot=?`
const check=alias=>`EXISTS(SELECT 1 FROM cities ${alias} WHERE ${alias}.county=? AND ${alias}.slot=? AND ${versionGuard(alias)})`
// Process the earliest outstanding impact before any new order. Offline time,
// simultaneous landings and retries all follow the same clock and tie-break.
export async function settleBattles(db,now){
  let conflicts=0
  for(;;){
    const {results:[e]}=await db.prepare(`SELECT * FROM castle_events WHERE settled=0 AND impact<=?
      ORDER BY impact,rowid LIMIT 1`).bind(now).all()
    if(!e)break
    await settleTitles(db,e.impact)
    const [a,d]=await db.batch([db.prepare(snapshot).bind(e.origin,e.sender),db.prepare(snapshot).bind(e.destination,e.target)])
    const src=inventory(a.results[0].archive,e.impact)
    const vacant=!d.results.length
    let dst=vacant?null:inventory(d.results[0].archive,e.impact)
    if(vacant||!d.results[0].player){
      // A relinquished estate starts a fresh watch. Count only attrition
      // since its latest transfer and retain the physical castle if built.
      const {results:[last]}=await db.prepare(`SELECT hp,CASE WHEN awarded=0 THEN json_extract(outcome,'$.guards') END AS guards
        FROM castle_events WHERE destination=? AND target=1 AND settled=1
        ORDER BY COALESCE(impact,happened) DESC,rowid DESC LIMIT 1`).bind(e.destination).all()
      dst=neutralFort(seatRole(e.destination),last?.hp,last?.guards?JSON.parse(last.guards):null,dst)
    }
    e.party=await suppliedForce(db,e)
    const r=fight(e,src,dst)
    const query=`UPDATE castle_events SET attack=?,defense=?,hp=?,damage=?,wiped=?,prize=?,haul=?,outcome=?,settled=1
      WHERE id=? AND settled=0 AND ${check('src')} AND ${vacant?'NOT EXISTS(SELECT 1 FROM cities WHERE county=?)':check('dst')}`
    const resolve=db.prepare(query).bind(r.attack,r.defense,r.hp,r.damage,Number(r.wiped),r.prize,r.haul,JSON.stringify(r.outcome),
      e.id,e.origin,e.sender,src.version,e.destination,...(vacant?[]:[e.target,dst.version]))
    // The single-good trigger cannot see inside a bundled lot. Cancel the
    // entire unsold bundle atomically if the successful impact took any part.
    const result=!r.haul?await resolve.run():(await db.batch([resolve,db.prepare(`UPDATE market_offers AS m SET canceled=?
      WHERE m.county=? AND m.slot=? AND m.canceled IS NULL AND m.posted<=? AND substr(m.good,1,1)='{'
      AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||m.id)
      AND EXISTS(SELECT 1 FROM castle_events e,json_each(e.haul) h
        WHERE e.id=? AND e.settled=1 AND h.value>0 AND json_extract(m.good,'$.'||h.key)>0)`)
      .bind(e.impact,e.destination,e.target,e.impact,e.id)]))[0]
    if(result.meta.changes)conflicts=0
    else if(++conflicts>=5)throw Error('The siege state changed repeatedly. Please refresh.')
  }
  await settleTitles(db,now)
}

export const incomingSql=`SELECT e.destination,e.target,e.impact,e.origin,e.force,e.attack,s.name AS fromName
  FROM castle_events e JOIN cities s ON s.county=e.origin AND s.slot=e.sender
  JOIN cities dst ON dst.county=e.destination AND dst.slot=e.target
  WHERE e.settled=0 AND (dst.player=? OR EXISTS(
    SELECT 1 FROM guild_members a JOIN guild_members b ON a.code=b.code
    WHERE a.player=? AND b.player=dst.player)) ORDER BY e.impact,e.rowid`
export function warnings(rows,city,now){
  const skill=watchSkill(city),level=city.watchtower
  const tier=intelligenceTier(level,skill)
  const incoming=[]
  for(const e of rows){
    if(e.destination!==city.county||e.target!==city.slot||e.impact<=now||e.impact-now>warningSeconds(level,skill))continue
    const warning={arrival:e.impact,county:e.destination,origin:e.origin,fromName:e.fromName,tier}
    const force=groups(JSON.parse(e.force))
    if(tier>=1)warning.size=tier===3?total(force):Math.max(5,Math.ceil(total(force)/5)*5)
    if(tier>=2){
      warning.attack=tier===3?e.attack:Math.ceil(e.attack/10)*10
      warning.kinds=[...new Set(force.map(u=>u.kind))]
      if(tier===3)warning.counts=warning.kinds.map(k=>total(force.filter(u=>u.kind===k)))
    }
    incoming.push(warning)
  }
  return incoming
}

import {challengeRestriction} from './titles.mjs'
import {canFight} from './pacts.mjs'
import {freightGoods} from '../shared/routes.mjs'
import {guildReads} from './guild.mjs'
import {assaultPlan,siegeSetup,neutralFort,repairCost,spyPlan,combatTypes,supplyWarning,siegePower,escortReady} from '../shared/buildings.mjs'
import {archiveSql,inventory,balancesFor,versionGuard} from './storage.mjs'

// Lock the marching party at departure. The target is sampled again at impact.
// A single event records troop commitments and both sides of any transfer.
// Vacant estates have real walls, but no player, income or place in the
// rankings. Their siege history belongs to the physical estate until taken.
const emptySeat="(SELECT ? AS county,1 AS slot,'' AS player)"
const stillVacant=`NOT EXISTS(SELECT 1 FROM cities WHERE county=dst.county)
 AND (SELECT count(*) FROM castle_events WHERE destination=dst.county AND target=1)=?`
const record=(vacant,now)=>`INSERT INTO castle_events
 (id,action,origin,sender,destination,target,happened,returned,kind,quantity,attack,defense,hp,damage,good,amount,stone,lumber,rally,escort,wiped,prize,haul,commander,defender,impact,settled,force)
 SELECT ?,?,src.county,src.slot,dst.county,dst.slot,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,src.player,dst.player,?,?,?
 FROM cities src JOIN ${vacant?emptySeat:'cities'} dst ON
 ((?='repair' AND dst.county=src.county AND dst.slot=src.slot)
 OR (?<>'repair' AND dst.county=? AND dst.slot=? AND dst.player<>src.player
   AND ${canFight('src.player','dst.player',now)}
   AND NOT EXISTS(SELECT 1 FROM deployments p WHERE p.rally=? AND p.recalled IS NULL
     AND NOT ${canFight('p.commander','dst.player',now)})
   AND NOT EXISTS(SELECT 1 FROM guild_members a JOIN guild_members b ON b.code=a.code
     WHERE a.player=src.player AND b.player=dst.player)))
 WHERE src.county=? AND src.player=? AND ${versionGuard('src')} AND ${vacant?stillVacant:versionGuard('dst')}
 AND NOT EXISTS(SELECT 1 FROM castle_events WHERE awarded=0 AND (prize=? OR (settled=0 AND destination=?)))
 ON CONFLICT DO NOTHING`

export async function castleAction(db,player,body,now,travel,counties){
  const {id,county,castle:action}=body
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||!counties.has(county)||!['repair','siege','loot'].includes(action))
    return {error:'Invalid castle order.'}
  const repair=action==='repair',loot=action==='loot'
  const destination=repair?null:body.destination,target=repair?null:body.target
  const rally=action==='siege'?body.rally??null:null
  if(rally!==null&&(typeof rally!=='string'||!/^[0-9a-f-]{36}$/i.test(rally)))return {error:'Invalid rally.'}
  const manifest=body.units!==undefined
  if(manifest&&(repair||body.rally!=null||body.kind!==undefined||body.quantity!==undefined||body.escort!==undefined))
    return {error:'Choose one marching force.'}
  let kind=repair?'':rally?'guild':manifest?'mixed':body.kind,quantity=repair||rally?0:body.quantity
  const escort=kind==='cannons'?body.escort:null
  const good=!repair&&freightGoods.includes(body.good)?body.good:''
  if(!repair&&(!counties.has(destination)||!Number.isInteger(target)||target<1||target>5||
      (!rally&&!manifest&&(typeof kind!=='string'||!Object.hasOwn(combatTypes,kind)||!Number.isInteger(quantity)||quantity<1))||
      (loot&&!freightGoods.includes(good))))return {error:'Check the target, troop type and quantity.'}
  // Never let callers attach a title to an attack on a different city.
  const title=!repair&&counties.get(destination).seat?destination:null
  if((body.prize!=null&&body.prize!==title)||(title&&(target!==1||action!=='siege')))
    return {error:'Attack the Count or King holding itself to win its title.'}
  if(title){
    const error=await challengeRestriction(db,player,title,now)
    if(error)return {error}
  }
  const [src,other]=await balancesFor(db,player,county,now,destination,target)
  const vacant=!!title&&!other
  let dst=repair?src:other
  if(!src||(!dst&&!vacant))return {error:'Choose an available city.'}
  if(vacant){
    const {results:[wall]}=await db.prepare(`SELECT count(*) AS version,min(hp) AS hp
      FROM castle_events WHERE destination=? AND target=1`).bind(title).all()
    dst={version:wall.version,castle:{hp:wall.hp??neutralFort(counties.get(title).seat).castle.hp,defense:0}}
  }
  let impact=null,force=null
  let hp=dst.castle.hp,attack=0,returned=now,stone=0,lumber=0
  if(repair){
    if(hp===dst.castle.maxHp)return {error:'The walls are already at full strength.'}
    const [a,b]=repairCost(dst.castle)
    stone=a.amount
    lumber=b.amount
    if(src.stock.Stone<stone||src.stock.Lumber<lumber)return {error:'Not enough Stone or Lumber to repair the walls.'}
    hp=dst.castle.maxHp
  }else{
    if(!rally&&!manifest&&quantity>src.troops[kind])return {error:'You need more field troops. Withdraw troops from the fortress first.'}
    if(kind==='cannons'&&!escortReady(src.troops,escort,quantity))return {error:'Choose one available field escort per cannon.'}
    const warning=!rally&&!manifest&&supplyWarning(src,kind)
    if(warning)return {error:warning}
    if(loot&&hp>0)return {error:'Destroy the Star Castle before looting.'}
    if(!loot&&!hp)return {error:title?'This holding is changing hands.':'The castle has fallen. Choose loot instead.'}
    let units=[{kind,quantity,origin:county,sender:src.slot,escort,landBonus:src.bonus}]
    if(manifest){
      const plan=assaultPlan(body.units,src,travel,county,destination)
      if(plan.error)return plan
      quantity=plan.quantity
      units=plan.units.map(u=>({...u,origin:county,sender:src.slot,landBonus:src.bonus}))
      if(units.length===1&&!units[0].escort)kind=units[0].kind
      returned=now+siegeSetup+2*plan.seconds
    }
    if(rally){
      const [,orders]=await db.batch(guildReads(db,player,now))
      units=orders.results.filter(d=>d.rally===rally&&!d.returned&&d.destination===destination&&d.target===target)
      if(!units.some(d=>d.id===rally&&d.mine&&d.origin===county))return {error:'Only the rally leader can launch an open siege.'}
      if(units.some(d=>d.kind==='cannons'&&!d.escort))return {error:'Recall unescorted cannons and send them with escorts.'}
      // Upkeep continues while a rally assembles. Recheck each contributing
      // city at departure without disclosing allies' supplies to the leader.
      const {results}=await db.prepare(`SELECT c.county,c.slot,${archiveSql} AS archive FROM cities c
        WHERE EXISTS(SELECT 1 FROM deployments d WHERE d.rally=? AND d.origin=c.county
          AND d.sender=c.slot AND d.recalled IS NULL AND d.expires>?)`).bind(rally,now).all()
      for(const row of results){
        const city=inventory(row.archive,now)
        if(units.some(d=>d.origin===row.county&&d.sender===row.slot&&supplyWarning(city,d.kind)))
          return {error:'A rally force is short on supplies. Resupply or recall it before launching.'}
      }
      quantity=units.reduce((n,d)=>n+d.quantity*(d.escort?2:1),0)
    }
    if(!manifest)for(const unit of units){
      const route=spyPlan(travel,unit.origin,destination,unit.kind,unit.landBonus)
      if(!route)return {error:'No route to this city.'}
      returned=Math.max(returned,now+siegeSetup+2*route.seconds)
    }
    attack=siegePower(units,0,0).attack
    impact=now+(returned-now+siegeSetup)/2
    force=JSON.stringify(units.map(u=>({county:u.origin,slot:u.sender,kind:u.kind,quantity:u.quantity,escort:u.escort,duty:u.id??null})))
  }
  const statement=db.prepare(record(vacant,now)).bind(id,action,now,returned,kind,quantity,attack,0,hp,0,good,0,
    stone,lumber,rally,escort,0,null,null,impact,Number(repair),force,...(vacant?[title]:[]),action,action,destination,target,rally,county,player,src.version,dst.version,title,title)
  return {statement,result:repair?{action,hp}:{action,departed:now,arrives:impact,returned}}
}

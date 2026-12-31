import {canFight} from './pacts.mjs'
import {freightGoods} from '../shared/routes.mjs'
import {spyPlan,troopTypes,supplyWarning,garrisonDefense} from '../shared/buildings.mjs'
import {archiveSql,inventory,balancesFor,versionGuard} from './storage.mjs'

const launch=now=>`INSERT INTO spy_missions
 (id,origin,sender,destination,target,kind,skill,specialty,departed,observed,returned,detected,wiped,commander)
 SELECT ?,src.county,src.slot,dst.county,dst.slot,?,?,?,?,?,?,?,CASE WHEN src.player<>dst.player THEN ? ELSE 0 END,src.player
 FROM cities src JOIN cities dst ON dst.county=? AND dst.slot=? AND dst.player<>''
 WHERE src.county=? AND src.player=? AND (src.county<>dst.county OR src.slot<>dst.slot)
 AND (src.player=dst.player OR ${canFight('src.player','dst.player',now)})
 AND ${versionGuard('src')} ON CONFLICT DO NOTHING`

export async function spyAction(db,player,body,travel,counties,now){
  const {id,origin,destination,target,spy}=body
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||!counties.has(origin)||!counties.has(destination)||
     !Number.isInteger(target)||target<1||target>5)return null
  if(typeof spy!=='string'||!Object.hasOwn(troopTypes,spy))return null
  const [state,dst]=await balancesFor(db,player,origin,now,destination,target)
  const plan=spyPlan(travel,origin,destination,spy,state?.bonus)
  if(!plan||!plan.scouting)return null
  const detected=Math.random()*100<plan.risk
  const wiped=detected&&dst?.defenders.scouts>0
  const warning=supplyWarning(state,spy)
  if(warning)return {error:warning}
  const specialty=freightGoods[counties.get(destination).region]
  return db.prepare(launch(now)).bind(id,spy,plan.scouting,specialty,now,now+plan.seconds,now+2*plan.seconds,
    Number(detected),Number(wiped),destination,target,origin,player,state?.troops[spy]>0?state.version:-1)
}

// Reconstruct the target at arrival even if neither player was online.
// The strings interpolated here are fixed game constants, never request data.
const fields=(keys,expression)=>`json_object(${keys.map(k=>`'${k}',${expression(k)}`).join(',')})`
const levels=fields(freightGoods,g=>`COALESCE((SELECT MAX(level) FROM upgrades WHERE county=src.county AND slot=src.slot AND good='${g}' AND built<=m.observed),1)`)
const freeze=`UPDATE spy_missions AS m SET report=(
 SELECT json_object(
   'fortified',3,
   'barracks',EXISTS(SELECT 1 FROM military_orders WHERE county=src.county AND slot=src.slot AND kind='barracks' AND finish<=m.observed),
   'levels',CASE WHEN m.skill>=10 THEN ${levels} END
 ) FROM cities src WHERE src.county=m.destination AND src.slot=m.target
 ) WHERE m.wiped=0 AND m.report IS NULL AND m.returned<=? AND EXISTS(
 SELECT 1 FROM cities c WHERE c.county=m.origin AND c.slot=m.sender AND c.player=?)`
const missions=`SELECT m.id,m.origin,m.destination,m.target,m.kind,m.skill,m.departed,m.observed,m.returned,
 src.name AS fromName,dst.name AS toName,src.player=dst.player AS practice,
 CASE WHEN m.returned<=? THEN m.detected END AS detected,
 CASE WHEN m.returned<=? THEN m.report END AS report,
 CASE WHEN m.report IS NOT NULL THEN
   (SELECT ${archiveSql} FROM cities c WHERE c.county=m.destination AND c.slot=m.target) END AS archive
 FROM spy_missions m JOIN cities src ON src.county=m.origin AND src.slot=m.sender
 JOIN cities dst ON dst.county=m.destination AND dst.slot=m.target
 WHERE src.player=? AND COALESCE(m.commander,src.player)=src.player AND m.returned`
const notices=`SELECT m.origin,m.destination,m.observed,src.name AS fromName,dst.name AS toName
 FROM spy_missions m JOIN cities src ON src.county=m.origin AND src.slot=m.sender
 JOIN cities dst ON dst.county=m.destination AND dst.slot=m.target
 WHERE dst.player=? AND src.player<>dst.player AND m.detected=1 AND m.observed<=?`

export function intelligenceQueries(db,player,now){
  return [
    db.prepare(freeze).bind(now,player),
    db.prepare(missions+'>? ORDER BY m.returned').bind(now,now,player,now),
    db.prepare(missions+'<=? AND m.wiped=0 ORDER BY m.returned DESC LIMIT 12').bind(now,now,player,now),
    db.prepare(notices+' ORDER BY m.observed DESC LIMIT 12').bind(player,now)
  ]
}

export function intelligence(cities,results){
  const [active,reports,alerts]=results.slice(-3).map(r=>r.results)
  for(const m of active)delete m.archive
  return {active,reports:filterReports(reports),alerts}
}

function filterReports(reports){
  for(const m of reports){
    const snapshot=JSON.parse(m.report)
    const seen=inventory(m.archive,m.observed)
    if(snapshot.fortified===3)snapshot.troops=seen.defenders
    // Older reports predate manual stationing and defensive cannon stats.
    if(snapshot.fortified===2)for(const kind of Object.keys(snapshot.troops)){
      snapshot.troops[kind]+=seen.castle.reinforcements[kind]
    }
    const total=Object.values(snapshot.troops).reduce((n,v)=>n+v,0)
    m.report={total,barracks:!!snapshot.barracks}
    if(snapshot.fortified){
      const {hp,level,maxHp}=seen.castle
      m.report.castle={hp,level,maxHp}
    }
    if(m.skill>=4){
      m.report.troops=snapshot.troops
      m.report.defense=snapshot.fortified===3?seen.castle.defense:
        garrisonDefense({...snapshot.troops,cannons:0},m.report.castle?.hp>0,[],{}).defense
    }
    if(m.skill>=8){
      m.report.stock=snapshot.stock??seen.stock
      if(m.skill>=10)m.report.storehouse=seen.storehouse
    }
    delete m.archive
    if(m.skill>=10)m.report.levels=snapshot.levels
  }
  return reports
}

export async function cityIntelligence(db,player,county,now,start,end){
  const [,reports,alerts]=await db.batch([
    db.prepare(freeze).bind(now,player),
    db.prepare(missions+'<=? AND m.wiped=0 AND m.origin=? AND m.returned>=? AND m.returned<? ORDER BY m.returned DESC')
      .bind(now,now,player,now,county,start,end),
    db.prepare(notices+' AND m.destination=? AND m.observed>=? AND m.observed<? ORDER BY m.observed DESC')
      .bind(player,now,county,start,end)
  ])
  return {reports:filterReports(reports.results),alerts:alerts.results}
}

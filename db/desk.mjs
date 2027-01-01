import {forceRoster} from '../shared/buildings.mjs'
import {warnings,incomingSql} from './battles.mjs'
import {fights,stolen} from './convoy-sql.mjs'
import {freightGoods} from '../shared/routes.mjs'
import {archiveSql,inventory} from './storage.mjs'
import {cityIntelligence} from './espionage.mjs'

const zone='America/New_York'
const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
const hour=new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'2-digit',hourCycle:'h23'})
function dateKey(t){
  const pieces=Object.fromEntries(calendar.formatToParts(t*1000).map(v=>[v.type,v.value]))
  return pieces.year+'-'+pieces.month+'-'+pieces.day
}
// At 05:00 UTC it is either midnight or 01:00 in Pennsylvania.
// Resolve each midnight independently to account for daylight saving.
export function dayRange(day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return null
  const t=Date.parse(day+'T05:00:00Z')
  if(!Number.isFinite(t)||dateKey(t/1000)!==day)return null
  const midnight=ms=>ms/1000-Number(hour.format(ms))*3600
  return [midnight(t),midnight(t+86400000)]
}
const trade=`SELECT CASE WHEN s.arrival<=? THEN ${stolen} ELSE 0 END AS stolen,s.sender,s.recipient,(SELECT price FROM market_offers m WHERE m.id=substr(s.id,3) AND s.id='m:'||m.id) AS price,s.origin,s.destination,s.vehicle,s.good,s.amount,s.departure,s.arrival,
 src.name AS fromName,CASE WHEN s.recipient=0 THEN 'Field supplies' ELSE dst.name END AS toName
 FROM shipments s JOIN cities src ON src.county=s.origin AND src.slot=s.sender
 LEFT JOIN cities dst ON dst.county=s.destination AND dst.slot=s.recipient
 LEFT JOIN ${fights} f ON f.shipment=s.id WHERE (s.origin=? AND s.sender=? AND departure>=? AND departure<?)
 OR (s.destination=? AND s.recipient=? AND arrival>=? AND (arrival<? OR ?=1))
 ORDER BY s.departure DESC`
function formatRoster(m){
  if(m.roster)m.units=forceRoster(JSON.parse(m.roster))
  delete m.roster
  if(m.kind?.startsWith('{')){
    m.units=JSON.parse(m.kind)
    m.kind='mixed'
  }
  return m
}

// In-transit rows deliberately contain no result, cargo captured, detection
// or casualty information. All phases use the dispatch clock, even offline.
async function marches(db,county,slot,now){
  const active=statement=>db.prepare(statement).bind(county,slot,now)
  const sets=await db.batch([
    active(`SELECT o.action AS type,s.destination,CASE WHEN s.recipient=0 THEN 'Field supplies' ELSE d.name END AS name,o.started AS start,s.arrival,
      o.returned AS homeAt,o.kind,o.quantity,o.vehicles,s.vehicle FROM convoy_orders o JOIN shipments s ON s.id=o.shipment
      LEFT JOIN cities d ON d.county=s.destination AND d.slot=s.recipient
      WHERE o.county=? AND o.slot=? AND o.returned>?`),
    active(`SELECT s.vehicle AS type,s.destination,CASE WHEN s.recipient=0 THEN 'Field supplies' ELSE d.name END AS name,s.departure AS start,s.arrival AS arrival,
       s.home_at AS homeAt,s.good,s.amount FROM shipments s LEFT JOIN cities d ON d.county=s.destination AND d.slot=s.recipient
       WHERE s.origin=? AND s.sender=? AND s.home_at>?`),
    active(`SELECT s.vehicle AS type,s.origin AS destination,d.name,s.departure AS start,s.arrival AS arrival,
       s.home_at AS homeAt,s.good,s.amount FROM shipments s JOIN cities d ON d.county=s.origin AND d.slot=s.sender
       WHERE s.destination=? AND s.recipient=? AND s.home_at>? AND s.id LIKE 'm:%'`),
    active(`SELECT 'spy' AS type,m.destination,d.name,m.departed AS start,m.observed AS arrival,m.returned AS homeAt,
       m.kind,1 AS quantity FROM spy_missions m JOIN cities d ON d.county=m.destination AND d.slot=m.target
       WHERE m.origin=? AND m.sender=? AND m.returned>?`),
    active(`SELECT e.action AS type,e.destination,COALESCE(d.name,'Vacant holding') AS name,e.happened AS start,COALESCE(e.impact,(e.returned+e.happened)/2) AS arrival,
       e.returned AS homeAt,e.kind,e.quantity,e.escort,CASE WHEN e.kind='mixed' THEN e.force END AS roster FROM castle_events e LEFT JOIN cities d ON d.county=e.destination AND d.slot=e.target
       WHERE e.origin=? AND e.sender=? AND e.returned>? AND e.rally IS NULL AND e.action<>'repair'`),
    active(`SELECT * FROM (SELECT CASE WHEN u.rally IS NULL THEN 'defend' WHEN e.id IS NULL THEN 'assemble' ELSE 'rally' END AS type,
       u.destination,d.name,COALESCE(e.happened,u.started) AS start,
       COALESCE(e.impact,(e.happened+e.returned)/2,u.started+u.march) AS arrival,
       COALESCE(u.recalled,e.returned,u.expires) AS leaveAt,
       COALESCE(u.recalled,e.returned,u.expires)+MIN(u.march,COALESCE(u.recalled,e.returned,u.expires)-u.started) AS homeAt,
       u.kind,u.quantity-COALESCE((SELECT sum(quantity) FROM battle_losses WHERE duty=u.id AND kind=u.kind AND side='ally'),0) AS quantity,
       u.escort,u.quantity-COALESCE((SELECT sum(quantity) FROM battle_losses WHERE duty=u.id AND kind=u.escort AND side='ally'),0) AS cover FROM deployments u JOIN cities d ON d.county=u.destination AND d.slot=u.target
       LEFT JOIN castle_events e ON e.rally=u.rally AND u.recalled IS NULL
       WHERE u.origin=? AND u.sender=?) WHERE homeAt>? AND (quantity>0 OR (escort IS NOT NULL AND cover>0))`)
  ])
  return sets.flatMap(s=>s.results).map(formatRoster).sort((a,b)=>a.homeAt-b.homeAt)
}
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}})
export async function cityDesk(db,player,now,params,counties){
  const county=params.get('desk')
  const province=counties.get(county)
  if(!province)return json({error:'Select a city.'},400)
  const today=dateKey(now),day=params.get('day')||today
  const range=dayRange(day)
  if(!range||day>today)return json({error:'Choose today or a past date.'},400)
  const {results:[city]}=await db.prepare(`SELECT name,slot,founded,${archiveSql} AS archive FROM cities c WHERE county=? AND player=?`).bind(county,player).all()
  if(!city)return json({error:'Only the mayor can view this desk.'},403)
  const first=dateKey(city.founded??now)
  if(day<first)return json({error:'City founded on '+first+'.'},400)
  const [start,end]=range,until=Math.min(now,end)
  const {results:shipments}=await db.prepare(trade).bind(now,county,city.slot,start,end,county,city.slot,start,end,Number(day===today)).all()
  // Gold earned through midnight closes the day. Purchases at midnight start the next.
  const before=inventory(city.archive,start,{excludeOrdersAtBoundary:true})
  const after=inventory(city.archive,until,{excludeOrdersAtBoundary:until===end})
  const gold={earned:after.treasury.minted-before.treasury.minted+after.treasury.sales-before.treasury.sales,spent:after.treasury.spent-before.treasury.spent,balance:after.treasury.balance}
  const tax={...after.treasury.tax}
  for(const k of ['Count','King','received'])tax[k]-=before.treasury.tax[k]
  const output=Object.fromEntries(freightGoods.map(g=>[g,after.output[g]-before.output[g]]))
  const upkeep=Object.fromEntries(freightGoods.map(g=>[g,Number((after.spent[g]-before.spent[g]).toFixed(3))]))
  const intel=await cityIntelligence(db,player,county,now,start,end)
  const incoming=day===today?warnings((await db.prepare(incomingSql).bind(player,player).all()).results,{...after,county},now):[]
  const movements=day===today?await marches(db,county,city.slot,now):[]
  const {results:battles}=await db.prepare(`SELECT e.action,e.happened,e.returned,e.kind,e.quantity,e.escort,CASE WHEN e.kind='mixed' THEN e.force END AS roster,e.attack,e.defense,
    e.impact,e.outcome,e.damage,e.hp,e.good,e.amount,e.haul,e.prize,src.name AS fromName,CASE WHEN instr(e.destination,' · ')>0 THEN e.destination ELSE dst.name END AS toName,
    COALESCE(e.defender,dst.player)<>? AS outgoing
    FROM castle_events e JOIN cities src ON src.county=e.origin AND src.slot=e.sender
    LEFT JOIN cities dst ON dst.county=e.destination AND dst.slot=e.target
    WHERE e.settled=1 AND e.action<>'repair' AND e.returned>=? AND e.returned<? AND e.returned<=?
    AND ((COALESCE(e.defender,dst.player)=? AND (
      (e.destination=? AND e.target=?) OR
      (dst.player<>e.defender AND ?=(SELECT county FROM cities WHERE player=e.defender AND instr(county,' · ')=0 ORDER BY founded,rowid LIMIT 1))))
      OR (e.wiped=0 AND (((e.rally IS NULL OR e.impact IS NULL) AND e.origin=? AND e.sender=? AND COALESCE(e.commander,src.player)=?)
        OR EXISTS(SELECT 1 FROM deployments d WHERE d.rally=e.rally AND d.recalled IS NULL
        AND (e.outcome IS NULL OR d.id IN (SELECT value FROM json_each(e.outcome,'$.returning')))
        AND d.origin=? AND d.sender=? AND (d.commander IS NULL OR d.commander=?)))))
    ORDER BY e.returned DESC,e.rowid DESC`)
    .bind(player,start,end,now,player,county,city.slot,county,county,city.slot,player,county,city.slot,player).all()
  for(const battle of battles){
    if(battle.outcome){
      const {blocked,capacity,attackLost,defenseLost,survivors,fallen,guardLosses=[]}=JSON.parse(battle.outcome)
      const losses={attack:{},defense:{}}
      for(const {side,kind,quantity} of [...fallen,...guardLosses]){
        const line=losses[side==='attack'?'attack':'defense']
        line[kind]=(line[kind]||0)+quantity
      }
      battle.outcome={blocked,capacity,attackLost,defenseLost,survivors,losses}
    }
    if(battle.haul){
      battle.haul=JSON.parse(battle.haul)
      battle.amount=Object.values(battle.haul).reduce((a,b)=>a+b,0)
    }
  }
  const {results:encounters}=await db.prepare(`SELECT o.action,o.kind,o.quantity,o.returned,s.origin,s.destination,s.good,
    f.offense AS attack,f.guard AS defense,${stolen} AS amount
    FROM convoy_orders o JOIN shipments s ON s.id=o.shipment JOIN ${fights} f ON f.shipment=s.id
    WHERE o.county=? AND o.slot=? AND o.commander=? AND o.returned>=? AND o.returned<? AND o.returned<=?
      AND f.offense>0 AND (o.action='escort' OR f.guard<2*f.offense)`).bind(county,city.slot,player,start,end,now).all()
  battles.push(...encounters)
  battles.forEach(formatRoster)
  battles.sort((a,b)=>b.returned-a.returned)
  return json({county,slot:city.slot,incoming,movements,battles,name:city.name,first,day,today,now,gold,tax,output,upkeep,shipments,...intel})
}

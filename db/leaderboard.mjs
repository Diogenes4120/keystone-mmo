import {fights,stolen} from './convoy-sql.mjs'
import {buildingRate,cargoDelivered} from '../shared/buildings.mjs'
import {productionFactor} from './storage.mjs'
import {freightGoods,hourlyRates} from '../shared/routes.mjs'

// The leaderboard measures the sender's estimated regional trade margin
// in value points. Regional pricing stays fixed even as county yields vary.
const trade=`SELECT COALESCE(s.merchant,src.player) AS player,s.origin,s.destination,s.good,s.amount,${stolen} AS lost,count(*) AS trips
 FROM shipments s JOIN cities src ON src.county=s.origin AND src.slot=s.sender
 JOIN cities dst ON dst.county=s.destination AND dst.slot=s.recipient
 LEFT JOIN ${fights} f ON f.shipment=s.id WHERE s.arrival<=? AND COALESCE(s.merchant,src.player)<>COALESCE(s.customer,dst.player)
 GROUP BY COALESCE(s.merchant,src.player),s.origin,s.destination,s.good,s.amount,lost`

// One result per battle per player, even for multiple units or cities in a rally.
// Inconclusive wall damage, an empty haul and repairs are not victories.
const winners=`SELECT victor,count(*) AS battles FROM (
 SELECT e.id,COALESCE(e.commander,src.player) AS victor FROM castle_events e
 JOIN cities src ON e.origin=src.county AND e.sender=src.slot
 WHERE e.returned<=? AND e.wiped=0 AND ((e.action='siege' AND e.hp=0 AND (e.damage>0 OR e.haul IS NOT NULL)) OR e.amount>0 OR e.haul IS NOT NULL)
 UNION
 SELECT e.id,COALESCE(d.commander,ally.player) FROM castle_events e
 JOIN deployments d ON d.rally=e.rally AND d.recalled IS NULL
 JOIN cities ally ON ally.county=d.origin AND ally.slot=d.sender
 WHERE e.returned<=? AND e.wiped=0 AND e.action='siege' AND e.hp=0 AND (e.damage>0 OR e.haul IS NOT NULL)
 UNION
 SELECT e.id,COALESCE(e.defender,dst.player) FROM castle_events e
 JOIN cities dst ON e.destination=dst.county AND e.target=dst.slot
 WHERE e.returned<=? AND e.action<>'repair' AND (e.wiped=1 OR json_extract(e.outcome,'$.blocked')=1 OR (e.damage=0 AND e.attack<=e.defense))
 UNION
 SELECT 'route:'||o.shipment,o.commander FROM convoy_orders o JOIN ${fights} f ON o.shipment=f.shipment
 WHERE o.returned<=? AND f.offense>0 AND ((o.action='raid' AND f.offense>f.guard)
 OR (o.action='escort' AND f.guard>=f.offense))
) GROUP BY victor`

// Count each finished recruit exactly once at their home city, regardless of deployment.
const holdings=`SELECT c.player,c.name,c.county,c.slot,(SELECT name FROM profiles p WHERE p.player=c.player) AS displayName,
 (SELECT json_group_object(good,level) FROM (
   SELECT good,max(level) AS level FROM upgrades u
   WHERE u.county=c.county AND u.slot=c.slot AND u.built<=? GROUP BY good
 )) AS levels,
 (SELECT json_group_array(json_array(action,subject,amount)) FROM (
   SELECT action,subject,amount FROM civic_orders v WHERE v.county=c.county AND v.slot=c.slot
    AND v.action IN ('workers','research') AND v.finish<=? ORDER BY v.finish,v.rowid
 )) AS bonuses,
 COALESCE((SELECT sum(amount) FROM civic_orders v WHERE v.county=c.county AND v.slot=c.slot AND v.action='heal' AND v.finish<=?),0) +
 (SELECT count(*) FROM naval_orders n WHERE n.county=c.county AND n.slot=c.slot AND n.finish<=?) +
 COALESCE((SELECT sum(MIN(quantity,CAST((?-started)/seconds AS INTEGER))) FROM military_orders m
   WHERE m.county=c.county AND m.slot=c.slot AND m.kind<>'barracks' AND m.started<=?),0)
 - (SELECT count(*) FROM spy_missions s WHERE s.origin=c.county AND s.sender=c.slot AND s.wiped=1 AND s.returned<=?)
 - COALESCE((SELECT sum(quantity*(1+(escort IS NOT NULL))) FROM castle_events e WHERE e.origin=c.county AND e.sender=c.slot
   AND e.rally IS NULL AND e.impact IS NULL AND e.wiped=1 AND e.returned<=?),0)
 - COALESCE((SELECT sum(d.quantity*(1+(d.escort IS NOT NULL))) FROM deployments d JOIN castle_events e ON e.rally=d.rally
   WHERE d.origin=c.county AND d.sender=c.slot AND d.recalled IS NULL AND e.impact IS NULL AND e.wiped=1 AND e.returned<=?),0)
 - COALESCE((SELECT sum(quantity) FROM battle_losses WHERE county=c.county AND slot=c.slot AND effective<=?),0)
 - COALESCE((SELECT sum(o.quantity) FROM convoy_orders o JOIN ${fights} f ON o.shipment=f.shipment
   WHERE o.county=c.county AND o.slot=c.slot AND o.action='raid' AND o.returned<=? AND f.guard>=2*f.offense),0) AS army
 FROM cities c WHERE c.player<>'' ORDER BY (instr(c.county,' · ')>0),c.founded,c.rowid`

export async function leaderboard(db,player,now,counties){
  const [sites,deliveries,victories]=await db.batch([
    db.prepare(holdings).bind(now,now,now,now,now,now,now,now,now,now,now),
    db.prepare(trade).bind(now),
    db.prepare(winners).bind(now,now,now,now)
  ])
  const owners=new Map()
  for(const city of sites.results){
    if(!owners.has(city.player))owners.set(city.player,{
      name:city.displayName||city.name,county:city.county,slot:city.slot,mine:city.player===player,
      sites:[],economy:0,army:0,trade:0,battles:0,world:0,ranks:{}
    })
    const entry=owners.get(city.player)
    entry.sites.push(city.county+'/'+city.slot)
    const levels=JSON.parse(city.levels)
    const civic={workers:Object.fromEntries(freightGoods.map(k=>[k,0])),research:{Industry:0,Agriculture:0}}
    for(const [type,key,value] of JSON.parse(city.bonuses))civic[type][key]=value
    entry.economy+=hourlyRates(counties.get(city.county)).reduce((n,base,i)=>
      n+buildingRate(base,levels[freightGoods[i]]??1)*productionFactor(freightGoods[i],civic),0)
    entry.army+=city.army
  }
  for(const row of deliveries.results){
    for(const [g,n] of cargoDelivered(row.good,row.amount,row.lost)){
      const price=county=>g===freightGoods[counties.get(county).region]?2:3
      owners.get(row.player).trade+=row.trips*n*(price(row.destination)-price(row.origin))
    }
  }
  for(const row of victories.results)if(owners.has(row.victor))owners.get(row.victor).battles=row.battles
  const entries=[...owners.values()]
  for(const row of entries)row.economy=Math.round((row.economy+1e-9)*100)/100
  for(const metric of ['economy','army','trade','battles','world']){
    entries.sort((a,b)=>b[metric]-a[metric])
    let rank=0
    for(let i=0;i<entries.length;i++){
      if(!i||entries[i-1][metric]!==entries[i][metric])rank=i+1
      entries[i].ranks[metric]=rank
    }
    if(metric!=='world')for(let i=entries.length-1,points=0;i>=0;i--){
      if(i===entries.length-1||entries[i+1][metric]!==entries[i][metric])points=entries.length-i-1
      entries[i].world+=points
    }
  }
  // Account IDs are used only for grouping on the server.
  return {entries,now}
}

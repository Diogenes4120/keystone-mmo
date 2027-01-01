import {canFight,allied} from './pacts.mjs'
import {convoySize} from '../shared/routes.mjs'
import {lookout,spyPlan,patrolPlan,raidCapacity} from '../shared/buildings.mjs'
import {balancesFor,versionGuard} from './storage.mjs'
import {fights} from './convoy-sql.mjs'

const raidAllowed=now=>`(${canFight('me.player','s.merchant',now)} AND ${canFight('me.player','s.customer',now)})`
const friendly=`(${allied('me.player','s.merchant')} OR ${allied('me.player','s.customer')} OR s.merchant=me.player OR s.customer=me.player OR EXISTS(
 SELECT 1 FROM guild_members a JOIN guild_members b ON b.code=a.code
 WHERE a.player=me.player AND b.player IN (s.merchant,s.customer)))`
export function convoyRead(db,player,now){
  return db.prepare(`SELECT s.id,s.origin,s.destination,s.good,s.amount,s.recipient=0 AS relief,s.vehicle,s.arrival,s.home_at AS homeAt,
    a.name AS fromName,CASE WHEN s.recipient=0 THEN 'Field supplies' ELSE b.name END AS toName,COALESCE(f.guard,0) AS guard,COALESCE(f.offense,0)>0 AS engaged,
    CASE WHEN ${friendly} THEN 'escort' ELSE 'raid' END AS role,
    s.merchant=me.player OR s.customer=me.player AS own,
    (SELECT sum(quantity) FROM convoy_orders WHERE shipment=s.id AND commander=me.player AND action='escort') AS posted
    FROM shipments s JOIN cities a ON a.county=s.origin AND a.slot=s.sender
    LEFT JOIN cities b ON b.county=s.destination AND b.slot=s.recipient
    CROSS JOIN (SELECT ? AS player) me LEFT JOIN ${fights} f ON f.shipment=s.id
    WHERE s.arrival>? AND s.departure<=? AND (${friendly} OR ${raidAllowed(now)}) ORDER BY s.arrival`).bind(player,now,now)
}
export function visibleConvoys(rows,city,travel){
  const sight=lookout(city)
  return rows.filter(s=>{
    if(s.role==='escort')return true
    if(!sight||s.engaged||(!s.relief&&s.amount<2)||s.posted)return false
    const range=spyPlan(travel,city.county,s.destination,'scouts',city.bonus)
    return range&&range.seconds<=sight*10
  }).map(s=>({...s,guard:s.role==='escort'||sight>=8?s.guard:null}))
}

export async function convoyAction(db,player,body,now,travel,counties){
  const {county,shipment,id,convoy:role}=body
  if(!counties.has(county)||typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||
     (body.units===undefined?typeof body.kind!=='string':body.kind!==undefined||body.quantity!==undefined))
    return {error:'Select a city and a valid force.'}
  const [city]=await balancesFor(db,player,county,now)
  if(!city)return {error:'Choose your city.'}
  const routes=(await convoyRead(db,player,now).all()).results
  const s=visibleConvoys(routes,{...city,county},travel).find(r=>r.id===shipment&&r.role===role)
  if(!s)return {error:'Convoy unavailable. Check your scouts and refresh the routes.'}
  const counts=body.units===undefined?{[body.kind]:body.quantity}:body.units
  const plan=patrolPlan(counts,{...city,county},travel,s)
  if(plan.error)return plan
  const {seconds:march,quantity,power,units}=plan
  if(now+march>=s.arrival)return {error:'This force cannot reach the convoy before delivery.'}
  // Keep a single interception, cargo reservation and return per convoy.
  const kind=units.length===1?units[0].kind:JSON.stringify(counts)
  const raid=role==='raid'
  const cargo=raid?raidCapacity(city,s,travel):0
  if(raid&&!cargo)return {error:'Free up transport and storage for the loot.'}
  const returned=Math.max(s.arrival+Math.max(5,march),raid?0:s.homeAt)
  const statement=db.prepare(`INSERT INTO convoy_orders
    (id,shipment,county,slot,commander,action,started,returned,kind,quantity,power,vehicles,cargo)
    SELECT ?,s.id,me.county,me.slot,me.player,?,?,?,?,?,?,?,?
    FROM cities me JOIN shipments s ON s.id=?
    WHERE me.county=? AND me.player=? AND s.arrival>?
    AND ${raid?raidAllowed(now)+' AND NOT ':''}${friendly} AND ${versionGuard('me')}
    AND NOT EXISTS(SELECT 1 FROM convoy_orders o WHERE o.shipment=s.id AND o.commander=me.player AND o.action<>?)
    ON CONFLICT DO NOTHING`).bind(id,role,now,returned,kind,quantity,power,
      convoySize(s.vehicle,cargo),cargo,shipment,county,player,now+march,city.version,role)
  return {statement,conflict:'The convoy or your available forces changed. Refresh the routes.'}
}

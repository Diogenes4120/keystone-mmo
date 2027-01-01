import {openingSql} from './titles.mjs'
import {supplyOrders,resupply} from './supplies.mjs'
import {crewSize} from '../shared/buildings.mjs'
import {councilAction,communityData} from './council.mjs'
import {convoyRead,convoyAction,visibleConvoys} from './convoys.mjs'
import {fights,stolen} from './convoy-sql.mjs'
import {settleBattles,incomingSql,warnings} from './battles.mjs'
import {atlas} from '../shared/map.mjs'
import {createTravel,freightGoods,packCargo,convoySize,cityProvinces,seatRole} from '../shared/routes.mjs'
import {upgradeAction,vehicleAction} from './production.mjs'
import {archiveSql,inventory,versionGuard,balancesFor,roomFor,spendingVersion} from './storage.mjs'
import {offersSql,marketAction} from './market.mjs'
import {militaryAction,garrisonAction,navalAction} from './military.mjs'
import {spyAction,intelligenceQueries,intelligence} from './espionage.mjs'
import {guildAction,guildReads} from './guild.mjs'
import {castleAction} from './castle.mjs'
import {leaderboard} from './leaderboard.mjs'
import {cityDesk} from './desk.mjs'

const travel=createTravel(atlas)
const counties=cityProvinces(atlas)
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})

// All debits are committed at dispatch. An arriving credit is counted exactly
// once by its timestamp, even if both players are offline at delivery time.
const dispatch=`INSERT INTO shipments
  (id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival,home_at,merchant,customer)
 SELECT ?,src.county,src.slot,dst.county,dst.slot,?,?,?,?,?,?,src.player,dst.player
 FROM cities src JOIN cities dst ON dst.county=? AND dst.slot=? AND dst.player<>''
 WHERE src.county=? AND src.player=? AND src.founded IS NOT NULL
 AND (?=0 OR dst.player=src.player) AND ${versionGuard('src')} AND ${versionGuard('dst')}
 ON CONFLICT(id) DO NOTHING`

const trips=`SELECT CASE WHEN s.arrival<=? THEN ${stolen} ELSE 0 END AS stolen,(SELECT price FROM market_offers m WHERE m.id=substr(s.id,3) AND s.id='m:'||m.id) AS price,s.origin, s.destination, s.sender,s.recipient, s.vehicle,s.good,s.amount,s.departure,s.arrival,COALESCE(s.home_at,s.arrival) AS homeAt,
 src.name AS fromName,CASE WHEN s.recipient=0 THEN 'Field supplies' ELSE dst.name END AS toName, src.player=? AS outgoing,dst.player=? AS incoming
 FROM shipments s JOIN cities src ON src.county=s.origin AND src.slot=s.sender
 LEFT JOIN cities dst ON dst.county=s.destination AND dst.slot=s.recipient
 LEFT JOIN ${fights} f ON f.shipment=s.id WHERE (src.player=? OR dst.player=?) AND s.arrival>=? ORDER BY s.arrival DESC`

export async function transportApi(request,db,player,now=Math.floor(Date.now()/1000),upgrade=false){
  if(!player)return json({error:'Sign in to manage your city.'},401)
  if(!db)return json({error:'Transport is unavailable.'},503)
  const send=request.method==='POST'
  if(!send&&request.method!=='GET')return json({error:'Unsupported request.'},405)
  await settleBattles(db,now)
  const params=new URL(request.url).searchParams
  if(!send&&params.has('rankings'))return json(await leaderboard(db,player,now,counties))
  if(!send&&params.has('desk'))return cityDesk(db,player,now,params,counties)
  const actions=[
    // Apply the new rates to existing cities starting at the first game sync.
    // New cities have this timestamp from foundation. Up to 335 regular cities and 70 estates.
    db.prepare(`UPDATE cities SET upkeep_since=COALESCE(upkeep_since,?),yields_since=COALESCE(yields_since,?),
      founded=CASE WHEN player=? THEN COALESCE(founded,?) ELSE founded END
      WHERE upkeep_since IS NULL OR yields_since IS NULL OR (player=? AND founded IS NULL)`).bind(now,now,player,now,player)
  ]
  let conflict,battle,military=false,spying=false,storageFull=false
  if(send){
    if(request.headers.get('sec-fetch-site')==='cross-site'||request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')
      return json({error:'Invalid request.'},400)
    const body=await request.json().catch(()=>null)
    if(body?.supply!==undefined&&upgrade){
      const action=await resupply(db,player,body,now,travel,counties)
      if(action.error)return json({error:action.error},409)
      actions.push(action.statement)
      conflict=action.conflict
    }else if(body?.council!==undefined&&upgrade){
      const action=await councilAction(db,player,body,now)
      if(action.error)return json({error:action.error},409)
      conflict=action.conflict||'This order has changed. Refresh and try again.'
      actions.push(action.statement)
    }else if(body?.convoy!==undefined&&upgrade){
      const action=await convoyAction(db,player,body,now,travel,counties)
      if(action.error)return json({error:action.error},409)
      conflict=action.conflict
      actions.push(action.statement)
    }else if(body?.market!==undefined&&upgrade){
      const action=await marketAction(db,player,body,now,travel,counties)
      if(action.error)return json({error:action.error},409)
      conflict=action.conflict
      actions.push(action.statement)
    }else if(body?.warship!==undefined&&upgrade){
      if(!counties.has(body.county))return json({error:'Choose a city.'},400)
      const [state]=await balancesFor(db,player,body.county,now)
      const action=navalAction(db,player,body,now,state)
      if(action.error)return json({error:action.error},409)
      conflict=action.conflict
      actions.push(action.statement)
    }else if(body?.garrison!==undefined&&upgrade){
      const province=counties.get(body.county)
      if(!province)return json({error:'Choose a city.'},400)
      const [state]=await balancesFor(db,player,province.name,now)
      const action=garrisonAction(db,player,province,body,now,state)
      if(action.error)return json({error:action.error},409)
      actions.push(action.statement)
      conflict='Your roster changed. Check available troops and try again.'
    }else if(body?.guild!==undefined&&upgrade){
      const action=await guildAction(db,player,body,now,counties,travel)
      if(action.error)return json({error:action.error},409)
      conflict=action.conflict
      actions.push(action.statement)
    }else if(body?.castle!==undefined&&upgrade){
      const action=await castleAction(db,player,body,now,travel,counties)
      if(action.error)return json({error:action.error},409)
      actions.push(action.statement)
      battle=action.result
    }else if(body?.spy!==undefined && !upgrade){
      spying=true
      const action=await spyAction(db,player,body,travel,counties,now)
      if(action?.error)return json({error:action.error},409)
      if(!action)return json({error:'Choose a valid city and troop type.'},400)
      actions.push(action)
    }else if(upgrade){
      const province=counties.get(body?.county)
      if(!province)return json({error:'Choose a county.'},400)
      const [state]=await balancesFor(db,player,province.name,now)
      military=body?.military!==undefined
      const people=military&&body.military!=='barracks'?body.quantity*crewSize(body.military):0
      if(state&&Number.isInteger(people)&&people>state.civic.free)return json({error:'Not enough free population. Reassign workers or upgrade Town Hall.'},409)
      const action=military?militaryAction(db,player,province,body,now,state):
        body?.vehicle!==undefined?vehicleAction(db,player,province,body,now,travel.isCoastal,state):
        upgradeAction(db,player,province,body?.good,body?.level,now,state)
      if(!action)return json({error:military?'Select a valid troop type and quantity.':body?.vehicle!==undefined?'Choose a vehicle available in this county.':'Choose a building below level 50.'},400)
      actions.push(action)
    }else{
      const {origin,destination,recipient,vehicle,id}=body||{}
      if(!counties.has(origin)||!counties.has(destination))return json({error:'Choose a valid city.'},400)
      if(!Number.isInteger(recipient)||recipient<1||recipient>5)return json({error:"Choose a valid recipient."},400)
      const [source,recipientState]=await balancesFor(db,player,origin,now,destination,recipient)
      const route=travel.route(origin,destination,vehicle,source?.bonus)
      if(!route)
        return json({error:'Choose a valid route to another county.'},400)
      const load=packCargo(body)
      if(!load||load.amount>travel.vehicles[vehicle].capacity*Math.max(1,source?.availableFleet[vehicle]||0))
        return json({error:'Check your goods and cargo limit.'},400)
      if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))return json({error:'Invalid shipment.'},400)
      const {items,good,amount}=load
      storageFull=source&&recipientState&&items.some(i=>!roomFor(recipientState,i.name,i.amount))
      actions.push(db.prepare(dispatch).bind(id,vehicle,good,amount,now,now+route.seconds,now+2*route.seconds,
        destination,recipient,origin,player,Number(body.ownTransfer===true),
        source?.availableFleet[vehicle]>=convoySize(vehicle,amount)?spendingVersion(source,items):-1,storageFull?-1:recipientState?.version??-1))
    }
  }
  const firstRead=actions.length
  actions.push(
    db.prepare(`SELECT county,slot,name,player=? AS mine,CASE WHEN player=? THEN founded END AS founded,
      EXISTS(SELECT 1 FROM guild_members gm JOIN guild_members me ON me.code=gm.code
        WHERE gm.player=c.player AND me.player=? AND me.player<>gm.player) AS ally,
      CASE WHEN instr(c.county,' · ') THEN (SELECT name FROM cities root WHERE root.player=c.player
        AND instr(root.county,' · ')=0 ORDER BY root.founded,root.rowid LIMIT 1) END AS ruler,
      COALESCE((SELECT hp=0 AND awarded=0 FROM castle_events WHERE destination=c.county AND target=c.slot
        AND settled=1 AND (returned<=? OR c.player=?)
        ORDER BY COALESCE(impact,happened) DESC,rowid DESC LIMIT 1),0) AS breached,
      CASE WHEN player=? OR (EXISTS(SELECT 1 FROM castle_events e WHERE e.settled=0 AND e.destination=c.county AND e.target=c.slot)
        AND EXISTS(SELECT 1 FROM guild_members a JOIN guild_members b ON a.code=b.code WHERE a.player=? AND b.player=c.player))
        THEN ${archiveSql} END AS archive FROM cities c WHERE c.player<>'' ORDER BY county,slot`).bind(player,player,player,now,player,player,player),
    db.prepare(trips).bind(now,player,player,player,player,now-86400),
    ...guildReads(db,player,now),
    db.prepare(offersSql).bind(player),
    convoyRead(db,player,now),
    db.prepare(incomingSql).bind(player,player),
    db.prepare(openingSql).bind(),
    ...intelligenceQueries(db,player,now)
  )
  const results=await db.batch(actions)
  const [cities,journeys]=results.slice(firstRead,firstRead+2).map(r=>r.results)
  for(const city of cities){
    if(seatRole(city.county))city.role=seatRole(city.county)
    if(city.mine){
      const {civic,watchtower,treasury,availableFleet,listed,shipbuilding,bonus,hiddenLoot,stock,reserved,levels,rates,upkeep,storehouse,pending,fleet,castle,troops,barracks,training}=inventory(city.archive,now)
      // Do not reveal a successful haul through cargo reservations.
      for(const g of freightGoods)reserved[g]-=hiddenLoot[g]
      Object.assign(city,{civic,watchtower,availableFleet,listed,shipbuilding,tax:treasury.tax,treasury:{level:treasury.level,rate:treasury.rate,balance:treasury.balance},bonus,stock,reserved,levels,rates,upkeep,storehouse,pending,fleet,castle,troops,barracks,training})
    }
    if(city.mine)city.supplies=await supplyOrders(db,city,player,now,travel)
    if(city.mine)city.incoming=warnings(results[firstRead+6].results,city,now)
    if(city.ally&&city.archive){
      const local=inventory(city.archive,now)
      const alerts=warnings(results[firstRead+6].results,{...local,county:city.county},now)
      if(alerts.length)city.incoming=alerts
    }
    if(city.mine)city.convoys=visibleConvoys(results[firstRead+5].results,city,travel)
    delete city.archive
  }
  const data={now,royalOpens:results[firstRead+7].results[0].opens,cities,offers:results[firstRead+4].results,trips:journeys,intel:intelligence(cities,results)}
  const guild=results[firstRead+2].results[0]
  if(guild)data.guild={...guild,orders:results[firstRead+3].results}
  data.community=await communityData(db,player,now,cities)
  if(send&&!results[1].meta.changes)
    return json({...data,error:conflict?conflict:battle?'Battle order declined. Check the cities and try again.':storageFull?'Not enough room in the receiving Storehouse. Send a smaller load or wait for space.':spying?'Mission declined. Check that the soldier is in the field reserve and choose a different target city.':military?'Order declined. Check your Barracks and supplies.':upgrade?'Could not start construction. Check gold, materials and work in progress.':'Shipment not sent. Check available stock, vehicle and destination.'},409)
  if(battle)data.battle=battle
  return json(data,send?201:200)
}

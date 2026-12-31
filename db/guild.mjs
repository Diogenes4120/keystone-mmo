import {challengeRestriction} from './titles.mjs'
import {canFight} from './pacts.mjs'
import {balancesFor,versionGuard} from './storage.mjs'
import {combatTypes,freeSlots,isShip,supplyWarning,escortReady,spyPlan} from '../shared/buildings.mjs'

const end='COALESCE(d.recalled,b.returned,d.expires)'
const homeAt=`(${end}+MIN(d.march,${end}-d.started))`
const active=`${homeAt}>?`
const links=`FROM deployments d JOIN cities s ON s.county=d.origin AND s.slot=d.sender
 JOIN cities t ON t.county=d.destination AND t.slot=d.target LEFT JOIN castle_events b ON b.rally=d.rally`
const roster=`SELECT mine.name,mine.code,count(*) AS members FROM guild_members mine
 JOIN guild_members others ON others.code=mine.code WHERE mine.player=? GROUP BY mine.player`
const missions=`SELECT d.started,d.land_bonus AS landBonus,b.impact,b.happened AS launched,d.id,d.rally,d.origin,d.sender,d.destination,d.target,d.kind,
 d.quantity-COALESCE((SELECT sum(quantity) FROM battle_losses WHERE duty=d.id AND kind=d.kind AND side='ally'),0) AS quantity,
 d.quantity-COALESCE((SELECT sum(quantity) FROM battle_losses WHERE duty=d.id AND kind=d.escort AND side='ally'),0) AS cover,d.escort,
 d.started+d.march AS arrives,${end} AS expires,${homeAt} AS homeAt,
 b.returned,s.player=? AS mine,t.player=? AS host,s.name AS fromName,t.name AS toName
 ${links} WHERE d.guild=(SELECT code FROM guild_members WHERE player=?) AND ${active} AND (d.rally IS NOT NULL OR
 COALESCE((SELECT sum(quantity) FROM battle_losses WHERE duty=d.id),0)<d.quantity*(1+(d.escort IS NOT NULL))) ORDER BY d.started,d.rowid`
export function guildReads(db,player,now){
  return [db.prepare(roster).bind(player),db.prepare(missions).bind(player,player,player,now)]
}

const enroll=now=>`INSERT INTO deployments(id,guild,rally,origin,sender,destination,target,kind,quantity,started,expires,escort,march,land_bonus,commander)
 SELECT ?,g.code,?,src.county,src.slot,dst.county,dst.slot,?,?,?,?,?,?,?,src.player
 FROM cities src JOIN guild_members g ON g.player=src.player
 JOIN cities dst ON dst.county=? AND dst.slot=? AND dst.player<>src.player AND dst.player<>''
 LEFT JOIN guild_members ally ON ally.player=dst.player
 WHERE src.county=? AND src.player=? AND g.code=?
 AND ((? IS NULL AND ally.code=g.code) OR (? IS NOT NULL AND ally.code IS NOT g.code AND ${canFight('src.player','dst.player',now)}))
 AND ${versionGuard('src')} AND ${versionGuard('dst')} ON CONFLICT DO NOTHING`
const recall=`UPDATE deployments SET recalled=? WHERE id IN (
 SELECT CASE WHEN d.id=d.rally THEN party.id ELSE d.id END
 ${links} LEFT JOIN deployments party ON party.rally=d.id AND party.recalled IS NULL
 WHERE d.id=? AND (s.player=? OR (d.rally IS NULL AND t.player=?)) AND b.rally IS NULL AND d.recalled IS NULL AND d.expires>?
 )`
const leave=`DELETE FROM guild_members WHERE player=? AND
 (EXISTS(SELECT 1 FROM guild_members b WHERE b.code=guild_members.code AND b.player<>guild_members.player)
  OR COALESCE((SELECT sum(gold) FROM civic_orders WHERE subject=guild_members.code AND action IN ('deposit','grant')),0)=0)
 AND NOT EXISTS(
 SELECT 1 ${links} WHERE (s.player=? OR (d.rally IS NULL AND t.player=?)) AND ${active})`
export async function guildAction(db,player,body,now,counties,travel){
  const {guild,county,destination,target,quantity,kind,id}=body
  if(guild==='create'){
    const name=typeof body.name==='string'?body.name.normalize('NFC').trim():''
    if(!name||name.length>32||/[\p{Cc}\p{Cf}]/u.test(name))return {error:'Choose a guild name of 1 to 32 characters.'}
    const code=crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()
    return {statement:db.prepare(`INSERT OR IGNORE INTO guild_members SELECT ?,?,?
     WHERE NOT EXISTS(SELECT 1 FROM guild_members WHERE code=? OR lower(name)=lower(?))`).bind(player,code,name,code,name),
      conflict:'You already belong to a guild or that name is taken.'}
  }
  if(guild==='join'){
    const code=typeof body.code==='string'?body.code.trim().toUpperCase():''
    return {statement:db.prepare('INSERT OR IGNORE INTO guild_members SELECT ?,code,name FROM guild_members WHERE code=? LIMIT 1').bind(player,code),
      conflict:'Check the invitation code and make sure you have left your previous guild.'}
  }
  if(guild==='leave')return {statement:db.prepare(leave).bind(player,player,player,now),
    conflict:'Wait for troops to return. The last member must also empty the treasury.'}
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))return {error:'Choose a valid order.'}
  if(guild==='recall')return {statement:db.prepare(recall).bind(now,id,player,player,now),
    conflict:'That order has already ended or launched.'}
  const defend=guild==='defend'
  if((!defend&&guild!=='rally')||!counties.has(county)||!counties.has(destination)||
      !Number.isInteger(target)||target<1||target>5||typeof kind!=='string'||!Object.hasOwn(combatTypes,kind)||
      !Number.isInteger(quantity)||quantity<1)return {error:'Check your cities, troops and quantity.'}
  const [src,dst]=await balancesFor(db,player,county,now,destination,target)
  if(!src||!dst||src.troops[kind]<quantity)return {error:'Select a city with enough ready troops.'}
  const [membership,orders]=await db.batch(guildReads(db,player,now))
  const g=membership.results[0]
  if(!g)return {error:'Join a guild first.'}
  const escort=kind==='cannons'?body.escort:null
  if(kind==='cannons'&&!escortReady(src.troops,escort,quantity))return {error:'Choose one available field escort per cannon.'}
  const warning=supplyWarning(src,kind)
  if(warning)return {error:warning}
  const route=spyPlan(travel,county,destination,kind,src.bonus)
  if(!route)return {error:'Warships require coastal cities at both ends.'}
  const march=defend?route.seconds:0
  let rally=null,expires=now+march+86400
  if(defend){
    const free=freeSlots(dst.castle,kind)
    if(quantity*(escort?2:1)>free)return {error:'Only '+free+(isShip(kind)?' ship berths':' garrison slots')+' available.'}
  }else{
    if(!dst.castle.hp)return {error:'The castle is already breached.'}
    const existing=orders.results.find(d=>d.rally===d.id&&!d.returned&&d.destination===destination&&d.target===target)
    if((body.rally??null)!==(existing?.id??null))return {error:'The rally changed. Review current orders.'}
    if(!existing&&counties.get(destination).seat){
      const error=await challengeRestriction(db,player,destination,now)
      if(error)return {error}
    }
    rally=existing?.id??id
    expires=existing?.expires??now+1800
  }
  return {statement:db.prepare(enroll(now)).bind(id,rally,kind,quantity,now,expires,escort,march,src.bonus,destination,target,county,player,g.code,rally,rally,src.version,dst.version),
    conflict:'Defense requires a guild ally. Rally against a rival. Check for updated orders.'}
}

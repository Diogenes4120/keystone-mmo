import {buildDuration,crewSize,warships,isShip,freeSlots,combatTypes,barracksPlan,troopTypes,militaryPrice} from '../shared/buildings.mjs'
import {versionGuard,spendingVersion} from './storage.mjs'

// Each city has one training line. A second order can start at the exact
// second the last soldier finishes, without needing a client to claim it.
const placeOrder=`INSERT INTO military_orders
 (id,county,slot,kind,quantity,started,seconds,finish,first_material,first_amount,second_material,second_amount,coal)
 SELECT ?,src.county,src.slot,?,?,?,?,?,?,?,?,?,?
 FROM cities src WHERE src.county=? AND src.player=? AND src.founded IS NOT NULL
 AND (?='barracks' OR EXISTS(SELECT 1 FROM military_orders
   WHERE county=src.county AND slot=src.slot AND kind='barracks' AND finish<=?))
 AND NOT EXISTS(SELECT 1 FROM military_orders WHERE county=src.county AND slot=src.slot AND finish>?)
 AND ${versionGuard('src')}
 ON CONFLICT DO NOTHING`

export function militaryAction(db,player,province,{military,quantity,id},now,state){
  if(!province||typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||
      typeof military!=='string'||!Number.isInteger(quantity)||quantity<1||quantity>100)return null
  const build=military==='barracks'
  if(build?quantity!==1:!Object.hasOwn(troopTypes,military))return null
  const plan=build?barracksPlan:troopTypes[military]
  const seconds=build?plan.seconds:buildDuration(military,state)
  const price=militaryPrice(plan,quantity)
  const [a,b,coal]=price
  return db.prepare(placeOrder).bind(id,military,quantity,now,seconds,now+quantity*seconds,
    a.name,a.amount,b.name,b.amount,coal?.amount??0,province.name,player,military,now,now,
    spendingVersion(state,price))
}

const move=`INSERT INTO garrison_moves (id,county,slot,kind,change,happened)
 SELECT ?,src.county,src.slot,?,?,? FROM cities src
 WHERE src.county=? AND src.player=? AND ${versionGuard('src')}
 ON CONFLICT DO NOTHING`
export function garrisonAction(db,player,province,{id,kind,garrison,quantity},now,state){
  if(!state||typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||typeof kind!=='string'||
    !Object.hasOwn(combatTypes,kind)||!Number.isSafeInteger(quantity)||quantity<1||
    !['station','withdraw'].includes(garrison))return {error:'Select a troop type and a positive whole quantity.'}
  const station=garrison==='station'
  if(isShip(kind)&&!state.castle.shipCapacity)return {error:'Warships require a coastal fort.'}
  if(station&&quantity>freeSlots(state.castle,kind))return {error:isShip(kind)?'Not enough free ship berths.':'Not enough open slots in the Star Castle.'}
  if(quantity>(station?state.troops:state.castle.stationed)[kind])
    return {error:station?'Only ready field troops can be stationed.':'You can only withdraw your own garrison troops.'}
  return {statement:db.prepare(move).bind(id,kind,station?quantity:-quantity,now,province.name,player,state.version)}
}

export function navalAction(db,player,{county,id,warship},now,state){
  if(!state?.castle.shipCapacity||typeof warship!=='string'||!isShip(warship)||typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))
    return {error:'Choose a warship and a coastal dockyard.'}
  const {gold,iron,lumber,coal}=warships[warship]
  const seconds=buildDuration(warship,state)
  if(state.civic.free<crewSize(warship))return {error:'Not enough people to crew this ship. Reassign workers or upgrade Town Hall.'}
  if(state.treasury.balance<gold||state.stock.Iron<iron||state.stock.Lumber<lumber||state.stock.Coal<coal)
    return {error:'Not enough Gold, Iron, Lumber or Coal.'}
  const statement=db.prepare(`INSERT INTO naval_orders (id,county,slot,kind,started,finish,gold,iron,lumber,coal)
    SELECT ?,src.county,src.slot,?,?,?,?,?,?,? FROM cities src WHERE src.county=? AND src.player=?
    AND NOT EXISTS(SELECT 1 FROM naval_orders WHERE county=src.county AND slot=src.slot AND finish>?)
    AND ${versionGuard('src')} ON CONFLICT DO NOTHING`).bind(id,warship,now,now+seconds,gold,iron,lumber,coal,county,player,now,state.version)
  return {statement,conflict:'The shipyard is busy or supplies changed.'}
}

import {freightGoods,hourlyRates} from '../shared/routes.mjs'
import {hospitalCost,watchName,watchCost,townHallName,hallCost,goldFee,goldRate,levelCap,buildingRate,buildingCost,upgradeSeconds,workshops,storehouseCost,castleName,castleCost} from '../shared/buildings.mjs'
import {versionGuard,spendingVersion} from './storage.mjs'

const upgradeSql=`INSERT INTO upgrades
 (county,slot,good,level,built,increment,first_material,first_amount,second_material,second_amount,started,gold_cost)
 SELECT src.county,src.slot,?,?,?,?,?,?,?,?,?,?
 FROM cities src
 WHERE src.county=? AND src.player=? AND src.founded IS NOT NULL
 AND COALESCE((SELECT MAX(level) FROM upgrades WHERE county=src.county AND slot=src.slot AND good=?),1)=?
 AND NOT EXISTS(SELECT 1 FROM upgrades WHERE county=src.county AND slot=src.slot AND good=? AND built>?)
 AND ${versionGuard('src')}
 ON CONFLICT DO NOTHING`

export function upgradeAction(db,player,province,good,level,now,state){
  const hospital=good==='Hospital',watch=good===watchName,hall=good===townHallName,storage=good==='Storehouse',castle=good===castleName
  const index=freightGoods.indexOf(good)
  if(!province||(!hospital&&!watch&&!hall&&!castle&&!storage&&index<0)||!Number.isInteger(level)||level<1||level>=levelCap)return null
  const fee=goldFee(level)
  const [a,b]=hospital?hospitalCost(level):watch?watchCost(level):hall?hallCost(level):castle?castleCost(level):storage?storehouseCost(level):buildingCost(index,level)
  const base=hourlyRates(province)[index]
  const change=hospital||watch||storage||castle?0:hall?goldRate(level+1)-goldRate(level):buildingRate(base,level+1)-buildingRate(base,level)
  return db.prepare(upgradeSql).bind(good,level+1,now+upgradeSeconds(level),change,a.name,a.amount,b.name,b.amount,now,fee,
    province.name,player,good,level,good,now,(!state||state.treasury.balance<fee||(castle&&!state.castle.hp))?-1:spendingVersion(state,[a,b]))
}

const vehicleSql=`INSERT INTO vehicle_builds
 (id,county,slot,vehicle,finish,first_material,first_amount,second_material,second_amount,started)
 SELECT ?,src.county,src.slot,?,?,?,?,?,?,?
 FROM cities src
 WHERE src.county=? AND src.player=? AND src.founded IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM vehicle_builds WHERE county=src.county AND slot=src.slot AND vehicle=? AND finish>?)
 AND ${versionGuard('src')}
 ON CONFLICT DO NOTHING`

export function vehicleAction(db,player,province,{vehicle,id},now,coastal,state){
  if(!province||typeof vehicle!=='string'||!Object.hasOwn(workshops,vehicle)||
     (vehicle==='caravel'&&!coastal(province.name))||typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))return null
  const {seconds,cost:[a,b]}=workshops[vehicle]
  return db.prepare(vehicleSql).bind(id,vehicle,now+seconds,a.name,a.amount,b.name,b.amount,now,
    province.name,player,vehicle,now,spendingVersion(state,[a,b]))
}

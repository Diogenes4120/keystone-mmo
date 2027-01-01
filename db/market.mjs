import {cargoLines} from '../shared/buildings.mjs'
import {packCargo,convoySize,marketRoute} from '../shared/routes.mjs'
import {balancesFor,versionGuard,roomFor} from './storage.mjs'

const available=`m.canceled IS NULL AND NOT EXISTS(SELECT 1 FROM shipments s WHERE s.id='m:'||m.id)`
export const offersSql=`SELECT m.id,m.county,m.slot,c.name,m.good,m.amount,m.price,m.vehicle,m.posted,c.player=? AS mine,
  (SELECT COALESCE(MAX(CASE WHEN r.county LIKE '% · King' THEN 0.05 ELSE 0.025 END),0)
    FROM cities r WHERE r.player=m.seller AND instr(r.county,' · ')>0) AS bonus
  FROM market_offers m JOIN cities c ON c.county=m.county AND c.slot=m.slot AND c.player=m.seller
  WHERE ${available} ORDER BY m.posted DESC,m.rowid DESC`
const conflict='Offer or capacity changed. Check the latest listings.'
export async function marketAction(db,player,body,now,travel,counties){
  const {market,id,county,price,vehicle}=body
  if(!counties.has(county)||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))return {error:'Invalid market order.'}
  if(market==='cancel'){
    return {conflict,statement:db.prepare(`UPDATE market_offers AS m SET canceled=?
      WHERE m.id=? AND m.seller=? AND m.county=? AND ${available}`).bind(now,id,player,county)}
  }
  if(market==='post'){
    const load=packCargo(body)
    if(!load||!['wagon','caravel'].includes(vehicle)||!Number.isSafeInteger(price)||price<1||price>1000000)
      return {error:'Choose goods, transport and a positive whole quantity and total price.'}
    const {good,amount,items}=load
    const [src]=await balancesFor(db,player,county,now)
    if(!src||items.some(i=>src.stock[i.name]<i.amount))return {error:'Not enough goods to reserve this lot.'}
    if(src.availableFleet[vehicle]<convoySize(vehicle,amount))return {error:'Not enough free transport for the entire lot.'}
    return {conflict,statement:db.prepare(`INSERT INTO market_offers (id,county,slot,seller,good,amount,price,vehicle,posted)
      SELECT ?,src.county,src.slot,src.player,?,?,?,?,? FROM cities src
      WHERE src.county=? AND src.player=? AND ${versionGuard('src')} ON CONFLICT DO NOTHING`)
      .bind(id,good,amount,price,vehicle,now,county,player,src.version)}
  }
  if(market!=='accept')return {error:'Choose a market action.'}
  const {results:[lot]}=await db.prepare(`SELECT * FROM market_offers m WHERE id=? AND ${available}`).bind(id).all()
  if(!lot||lot.seller===player)return {error:'Choose an open offer from another player.'}
  const [buyer,seller]=await balancesFor(db,player,county,now,lot.county,lot.slot)
  if(!buyer||!seller)return {error:conflict}
  const duration=marketRoute(travel,lot.county,county,lot.vehicle,seller.bonus,buyer.bonus)
  if(!duration)return {error:'Caravel trades require two different coastal counties.'}
  const items=cargoLines(lot.good,lot.amount)
  const needed=convoySize(lot.vehicle,lot.amount)
  if(buyer.availableFleet[lot.vehicle]<needed||seller.availableFleet[lot.vehicle]<0||items.some(([g,n])=>seller.listed[g]<n))
    return {error:'Both sides need enough transport for the entire lot.'}
  if(items.some(([g,n])=>!roomFor(buyer,g,n)))return {error:'Make room in your Storehouse.'}
  if(buyer.treasury.balance<lot.price)return {error:'Not enough Gold.'}
  // A unique shipment is the acceptance record. Both ledger revisions and
  // the open offer are checked again in this single atomic write.
  return {conflict,statement:db.prepare(`INSERT INTO shipments
    (id,origin,sender,destination,recipient,vehicle,good,amount,departure,arrival,home_at,merchant,customer)
    SELECT 'm:'||m.id,src.county,src.slot,dst.county,dst.slot,m.vehicle,m.good,m.amount,?,?,?,src.player,dst.player
    FROM market_offers m JOIN cities src ON src.county=m.county AND src.slot=m.slot AND src.player=m.seller
    JOIN cities dst ON dst.county=? AND dst.player=? AND src.player<>dst.player
    WHERE m.id=? AND ${available} AND ${versionGuard('src')} AND ${versionGuard('dst')} ON CONFLICT DO NOTHING`)
    .bind(now,now+duration,now+2*duration,county,player,id,seller.version,buyer.version)}
}

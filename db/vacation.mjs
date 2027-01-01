const day=86400
const local='county=c.county AND slot=c.slot'
const route='((origin=c.county AND sender=c.slot) OR (destination=c.county AND target=c.slot))'
const busy=[
 ['castle_events',route,'returned>:now OR (impact IS NOT NULL AND settled=0)'],
 ['deployments',route,'coalesce(recalled,expires)+march>:now'],
 ['spy_missions',route,'returned>:now'],
 ['shipments',route.replace('target','recipient'),'coalesce(home_at,arrival)>:now'],
 ['convoy_orders',local,'returned>:now'],
 ...['vehicle_builds','military_orders','naval_orders','civic_orders','upgrades'].map(t=>[t,local,(t==='upgrades'?'built':'finish')+'>:now'])
].map(([table,where,time])=>'EXISTS(SELECT 1 FROM '+table+' WHERE '+where+' AND ('+time.replaceAll(':now','clock.ts')+'))').join(' OR ')
const idle='NOT EXISTS(SELECT 1 FROM cities c WHERE c.player=clock.owner AND ('+busy+'))'
const free="NOT EXISTS(SELECT 1 FROM holidays h WHERE h.player=clock.owner AND ended IS NULL)"
export async function sweep(db,now){
  // Record the time protection actually lapsed, even after delayed maintenance.
  const limit=90*day
  const results=await db.batch([
    db.prepare(`UPDATE town_activity SET seen=max(seen,(SELECT max(started)+? FROM holidays
      WHERE player=town_activity.player AND ended IS NULL))
      WHERE player IN (SELECT player FROM holidays WHERE ended IS NULL AND started<=?)`).bind(limit,now-limit),
    db.prepare('UPDATE holidays SET ended=started+? WHERE ended IS NULL AND started<=?').bind(limit,now-limit),
    db.prepare(`WITH clock(owner,ts) AS (SELECT player,? FROM town_activity WHERE seen<=?)
    DELETE FROM cities WHERE instr(county,' · ')=0 AND player<>'' AND player IN
    (SELECT owner FROM clock WHERE ${free} AND ${idle})`).bind(now,now-30*day)
  ])
  return results[2]
}
export async function touch(db,player,now){
  await db.prepare('UPDATE town_activity SET seen=max(seen,?) WHERE player=?').bind(now,player).run()
}
export async function status(db,player){
  const {results:[h]}=await db.prepare('SELECT started FROM holidays WHERE player=? AND ended IS NULL LIMIT 1').bind(player).all()
  return h?{unlock:h.started+7*day,expires:h.started+90*day}:null
}
export async function vacation(db,player,now,action){
  if(action==='end'){
    const [done]=await db.batch([
      db.prepare('UPDATE holidays SET ended=? WHERE player=? AND ended IS NULL AND started<=?').bind(now,player,now-7*day),
      db.prepare('UPDATE town_activity SET seen=? WHERE player=?').bind(now,player)
    ])
    return done.meta.changes?null:'Vacation lasts at least seven days.'
  }
  if(action!=='start')return 'Choose a vacation action.'
  const [done]=await db.batch([
    db.prepare(`WITH clock(owner,ts) AS (VALUES(?,?))
      INSERT INTO holidays(county,slot,player,started)
      SELECT county,slot,player,ts FROM cities JOIN clock ON player=owner
      WHERE ${free} AND ${idle} AND EXISTS(SELECT 1 FROM cities WHERE player=owner AND instr(county,' · ')=0)`).bind(player,now),
    db.prepare(`UPDATE market_offers SET canceled=? WHERE seller=? AND canceled IS NULL
      AND EXISTS(SELECT 1 FROM holidays WHERE player=? AND ended IS NULL)
      AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||market_offers.id)`).bind(now,player,player)
  ])
  return done.meta.changes?null:'You need a town at peace. Wait for attacks, deployments, trips and queued orders to finish.'
}

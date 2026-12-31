import {atlas} from '../shared/map.mjs'
import {cityProvinces,titleRestriction} from '../shared/routes.mjs'

// Match the profile's earliest founding, with rowid breaking ties. Estates never qualify.
const mainCounty=player=>`SELECT county FROM cities WHERE player=${player} AND instr(county,' · ')=0
  ORDER BY founded,rowid LIMIT 1`
export async function challengeRestriction(db,player,holding){
  const {results:[home]}=await db.prepare(mainCounty('?')).bind(player).all()
  return titleRestriction(atlas,home?.county,holding)
}

// Pass the same map rules to the transaction that awards titles.
const eligibleHomes=JSON.stringify(Object.fromEntries([...cityProvinces(atlas).values()]
  .filter(p=>p.seat).map(p=>[p.name,atlas.provinces.filter(h=>!titleRestriction(atlas,h.name,p.name)).map(h=>h.name)])))

// A successful challenge transfers the estate on the march home, even
// when no one is logged in. Recall allied guards and cancel unlaunched
// rallies involving the estate before transferring it in one D1 transaction.
export async function settleTitles(db,now){
  const due='awarded=0 AND prize IS NOT NULL AND prize=destination AND target=1 AND returned<=?'
  const check=await db.prepare('SELECT 1 FROM castle_events WHERE awarded=0 AND prize IS NOT NULL AND returned<=? LIMIT 1').bind(now).all()
  if(!check.results.length)return
  await db.batch([
    // Existing rulers keep their estates. Old pending ordinary sieges only
    // count as ordinary battles, even if an older client sent a prize.
    db.prepare('UPDATE castle_events SET prize=NULL WHERE awarded=0 AND prize IS NOT NULL AND prize<>destination AND returned<=?').bind(now),
    // Recheck the actual commander on return, including sieges already in flight.
    // Undo an ineligible breach so the seat can still be challenged.
    db.prepare(`UPDATE castle_events SET prize=NULL,hp=hp+damage,damage=0
      WHERE ${due} AND NOT EXISTS (
        SELECT 1 FROM json_each(?) seat JOIN json_each(seat.value) home
        WHERE seat.key=castle_events.prize AND home.value=(${mainCounty('castle_events.commander')})
      )`).bind(now,eligibleHomes),
    db.prepare(`WITH succession AS (SELECT prize,returned FROM castle_events WHERE ${due}),
      recalls AS (
        SELECT d.id,min(s.returned) AS atTime FROM deployments d
        JOIN succession s ON d.origin=s.prize OR d.destination=s.prize
          OR d.rally IN (SELECT id FROM deployments WHERE origin=s.prize AND id=rally)
        WHERE d.recalled IS NULL AND d.expires>s.returned
        AND NOT EXISTS(SELECT 1 FROM castle_events b WHERE b.rally=d.rally)
        GROUP BY d.id
      )
      UPDATE deployments SET recalled=(SELECT atTime FROM recalls WHERE id=deployments.id)
      WHERE id IN (SELECT id FROM recalls)`).bind(now),
    db.prepare(`UPDATE market_offers SET canceled=(SELECT returned FROM castle_events WHERE ${due} AND prize=market_offers.county)
      WHERE canceled IS NULL AND county IN (SELECT prize FROM castle_events WHERE ${due})
      AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||market_offers.id)`).bind(now,now),
    db.prepare(`INSERT INTO cities(county,player,slot,name,founded,storage_since,upkeep_since,yields_since)
      SELECT prize,commander,1,CASE WHEN prize LIKE '% · King' THEN 'Royal Palace' ELSE 'Count’s Estate' END,
        returned,returned,returned,returned FROM castle_events WHERE ${due}
      ON CONFLICT(county,slot) DO UPDATE SET player=excluded.player`).bind(now),
    db.prepare('UPDATE castle_events SET awarded=1 WHERE '+due).bind(now)
  ])
}

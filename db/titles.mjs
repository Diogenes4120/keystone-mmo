import {atlas} from '../shared/map.mjs'
import {cityProvinces,titleRestriction,titleWait} from '../shared/routes.mjs'

const royalDelay=30*86400
export const openingSql="SELECT min(founded)+"+royalDelay+" AS opens FROM cities WHERE instr(county,' · ')=0"

// Match the profile's earliest founding, with rowid breaking ties. Estates never qualify.
const mainCounty=player=>`SELECT county FROM cities WHERE player=${player} AND instr(county,' · ')=0
  ORDER BY founded,rowid LIMIT 1`
export async function challengeRestriction(db,player,holding,now){
  const {results:[home]}=await db.prepare(`SELECT county,founded,(${openingSql}) AS opens,
    EXISTS(SELECT 1 FROM cities WHERE player=? AND county LIKE '% · King') AS king
    FROM cities WHERE player=? AND instr(county,' · ')=0 ORDER BY founded,rowid LIMIT 1`).bind(player,player).all()
  const reason=titleRestriction(atlas,home?.county,holding,home?.king,now-(home?.founded??now))
  if(!reason&&holding.endsWith(' · King')&&now<home.opens)return 'Royal castles are protected for the first 30 days.'
  return reason
}

// Pass the same map rules to the transaction that awards titles.
const eligibleHomes=JSON.stringify(Object.fromEntries([...cityProvinces(atlas).values()]
  .filter(p=>p.seat).map(p=>[p.name,atlas.provinces.filter(h=>!titleRestriction(atlas,h.name,p.name)).map(h=>h.name)])))

// A successful challenge transfers the estate on the march home, even
// when no one is logged in. Recall allied guards and cancel unlaunched
// rallies involving the estate before transferring it in one D1 transaction.
export async function settleTitles(db,now){
  // Process returns chronologically even after long offline periods. A crown
  // takes priority over a Count claim returning at the very same second.
  const pending='awarded=0 AND prize IS NOT NULL AND returned<=?'
  const {results}=await db.prepare(`SELECT id FROM castle_events WHERE ${pending}
    ORDER BY returned,(prize LIKE '% · King') DESC,rowid`).bind(now).all()
  for(const {id} of results)await settleClaim(db,id)
}

async function settleClaim(db,id){
  // Every statement rechecks this event inside the same transaction. A
  // concurrent sync that already awarded it makes this entire batch a no-op.
  const due='id=? AND awarded=0 AND prize IS NOT NULL AND prize=destination AND target=1'
  const succession=`WITH claim AS (SELECT prize,returned,commander FROM castle_events WHERE ${due}),
    succession AS (
      SELECT prize,returned FROM claim UNION ALL
      SELECT c.county,s.returned FROM claim s JOIN cities c ON c.player=s.commander
        WHERE s.prize LIKE '% · King' AND c.county LIKE '% · Count'
    )`
  await db.batch([
    db.prepare('UPDATE castle_events SET prize=NULL WHERE id=? AND awarded=0 AND prize<>destination').bind(id),
    // Undo a disallowed breach so the next eligible challenger can fight.
    db.prepare(`UPDATE castle_events SET prize=NULL,hp=hp+damage,damage=0
      WHERE ${due} AND (NOT EXISTS (
        SELECT 1 FROM json_each(?) seat JOIN json_each(seat.value) home
        WHERE seat.key=castle_events.prize AND home.value=(${mainCounty('castle_events.commander')})
      ) OR NOT EXISTS (SELECT 1 FROM cities home WHERE home.player=castle_events.commander
        AND instr(home.county,' · ')=0 AND home.founded+${titleWait}<=castle_events.happened)
      OR (prize LIKE '% · King' AND happened<(${openingSql}))
      OR EXISTS (SELECT 1 FROM cities c WHERE c.player=castle_events.commander AND
        (c.county LIKE '% · King' OR (c.county LIKE '% · Count' AND castle_events.prize LIKE '% · Count'))))`).bind(id,eligibleHomes),
    db.prepare(`${succession}, recalls AS (
        SELECT d.id,min(s.returned) AS atTime FROM deployments d
        JOIN succession s ON d.origin=s.prize OR d.destination=s.prize
          OR d.rally IN (SELECT id FROM deployments WHERE origin=s.prize AND id=rally)
        WHERE d.recalled IS NULL AND d.expires>s.returned
        AND NOT EXISTS(SELECT 1 FROM castle_events b WHERE b.rally=d.rally)
        GROUP BY d.id
      )
      UPDATE deployments SET recalled=(SELECT atTime FROM recalls WHERE id=deployments.id)
      WHERE id IN (SELECT id FROM recalls)`).bind(id),
    db.prepare(`${succession} UPDATE market_offers SET canceled=(SELECT returned FROM claim)
      WHERE canceled IS NULL AND county IN (SELECT prize FROM succession)
      AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||market_offers.id)`).bind(id),
    // A vacant estate keeps its physical defenses and ledger. The empty
    // owner cannot log in and is excluded from player and city listings.
    db.prepare(`UPDATE cities SET player='' WHERE county LIKE '% · Count' AND player IN
      (SELECT commander FROM castle_events WHERE ${due} AND prize LIKE '% · King')`).bind(id),
    db.prepare(`INSERT INTO cities(county,player,slot,name,founded,storage_since,upkeep_since,yields_since)
      SELECT prize,commander,1,CASE WHEN prize LIKE '% · King' THEN 'Royal Palace' ELSE 'Count’s Estate' END,
        returned,returned,returned,returned FROM castle_events WHERE ${due}
      ON CONFLICT(county,slot) DO UPDATE SET player=excluded.player`).bind(id),
    db.prepare('UPDATE castle_events SET awarded=1 WHERE '+due).bind(id)
  ])
}

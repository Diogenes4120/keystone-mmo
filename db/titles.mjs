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

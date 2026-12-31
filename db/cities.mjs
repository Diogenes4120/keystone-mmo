import counties from './counties.json' with { type: 'json' }

const validCounties = new Set(counties)
const json = (data, status = 200) => Response.json(data, {
  status, headers: {'Cache-Control':'private, no-store'}
})

// Pick and claim a free slot in a single SQLite statement. The ownership check and unique keys
// enforce both limits even for simultaneous requests and retries.
const claim = `INSERT INTO cities (county, player, name, founded, upkeep_since, yields_since, protected_until, slot)
  SELECT ?, ?, ?, unixepoch(), unixepoch(), unixepoch(), unixepoch()+259200, slot FROM (
    SELECT 1 AS slot UNION ALL SELECT 2 UNION ALL SELECT 3
    UNION ALL SELECT 4 UNION ALL SELECT 5
  ) WHERE NOT EXISTS(SELECT 1 FROM cities WHERE player=? AND instr(county,' · ')=0)
  AND slot NOT IN (SELECT slot FROM cities WHERE county = ?)
  AND (? IS NULL OR slot=?) ORDER BY slot LIMIT 1 ON CONFLICT DO NOTHING`

const read = `SELECT county, slot, name, player = ? AS mine FROM cities WHERE instr(county,' · ')=0 ORDER BY county, slot`

export async function citiesApi(request, db, player) {
  if (!player) return json({error:"Sign in to build a city."},401)
  if (!db) return json({error:"City data is unavailable."},503)
  if (request.method === "GET") {
    const {results} = await db.prepare(read).bind(player).all()
    return json({cities:results})
  }
  if (request.method !== "POST") return json({error:"Unsupported request."},405)
  if (request.headers.get('sec-fetch-site') === 'cross-site' ||
      request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    return json({error:"Invalid request."},400)
  const body = await request.json().catch(()=>null)
  const county = body?.county
  if (!validCounties.has(county)) return json({error:"Choose a county."},400)
  const slot=body.slot===undefined?null:body.slot
  if(slot!==null&&(!Number.isInteger(slot)||slot<1||slot>5))return json({error:'Choose a valid holding.'},400)
  const name = typeof body?.name === "string" ? body.name.normalize('NFC').trim() : ""
  if (!name || name.length > 32 || /[\p{Cc}\p{Cf}]/u.test(name))
    return json({error:"Enter a city name of 1 to 32 characters."},400)
  const [created, snapshot] = await db.batch([
    db.prepare(claim).bind(county,player,name,player,county,slot,slot),
    db.prepare(read).bind(player)
  ])
  const cities = snapshot.results
  if (created.meta.changes >= 1) return json({cities},201)
  const mine = cities.find(c=>c.mine)
  return json({cities,error:mine?'You already have a city in '+mine.county+' County. Each player can found only one city.':slot?"That holding is already taken.":"This county is full."},409)
}

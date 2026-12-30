// All identifiers here are server-defined SQL aliases. Recheck the agreement
// in the same statement that commits each new hostile order.
const between=(a,b)=>`((r.first=${a} AND r.second=${b}) OR (r.first=${b} AND r.second=${a}))`
export const allied=(a,b)=>`EXISTS(SELECT 1 FROM relations r WHERE ${between(a,b)} AND r.status='alliance')`
export const canFight=(a,b,now)=>`(NOT EXISTS(SELECT 1 FROM cities shield WHERE shield.player IN (${a},${b}) AND shield.protected_until>${Number(now)})
 AND NOT EXISTS(SELECT 1 FROM relations r WHERE ${between(a,b)}
 AND (r.status='alliance' OR (r.status IN ('nap','truce') AND r.expires>${Number(now)}))))`

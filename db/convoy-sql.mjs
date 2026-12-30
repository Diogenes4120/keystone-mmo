// Only pre-arrival orders are accepted. The escort total therefore freezes
// at delivery even when nobody is online. All ledgers use the same result.
export const fights=`(SELECT shipment,
  MAX(CASE WHEN action='raid' THEN power ELSE 0 END) AS offense,
  SUM(CASE WHEN action='escort' THEN power ELSE 0 END) AS guard,
  MAX(cargo) AS cargo
  FROM convoy_orders GROUP BY shipment)`
export const stolen=`CASE WHEN f.offense>f.guard THEN f.cargo ELSE 0 END`

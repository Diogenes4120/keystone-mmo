-- Keep the original price of orders placed before coal was required.
ALTER TABLE military_orders ADD COLUMN coal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE naval_orders ADD COLUMN coal INTEGER NOT NULL DEFAULT 0;

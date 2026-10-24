-- Cover snapshot_quotes_instrument_key_fkey for instrument-only lookups and
-- referential checks when market_instruments rows are deleted or keys updated.
-- Existing indexes, including the primary key, lead with snapshot_id.
create index if not exists snapshot_quotes_instrument_key_idx
  on public.snapshot_quotes using btree (instrument_key);

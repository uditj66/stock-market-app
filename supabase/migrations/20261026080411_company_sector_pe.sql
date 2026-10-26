begin;
alter table public.company_fundamentals add column sector_pe numeric;
comment on column public.company_fundamentals.sector_pe is
  'Sector P/E benchmark reported by Upstox key-ratios; not company P/E or an industry aggregate calculated by Stox.';
commit;

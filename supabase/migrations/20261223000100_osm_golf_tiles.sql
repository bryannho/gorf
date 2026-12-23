-- gorf: our own copy of OpenStreetMap's golf features (gps-and-social-spec.md A1, "Our own
-- copy"), so a course nobody has played yet doesn't depend on a public Overpass server.
--
-- Files, not rows: one small gzipped file per square of a lat/lng grid, plus a manifest.
-- Written by scripts/import-osm-golf.mjs, read by the `course-geometry` Edge Function,
-- both as the service role.
--
-- Private, and no policy on storage.objects names it, so the app can't list or read it.
insert into storage.buckets (id, name, public)
values ('osm-golf', 'osm-golf', false)
on conflict (id) do nothing;

-- gorf — explicit table privileges (implementation_plan §3.4).
--
-- Hosted Supabase projects carry `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON TABLES
-- TO anon, authenticated, service_role`, so tables created there silently pick up
-- full CRUD. The local CLI stack does not, which meant local and remote disagreed
-- and these migrations were not self-contained: applied to a fresh project, the app
-- would fail with "permission denied" on every query.
--
-- Grants are the table-level gate; RLS is the row-level one. Both are stated here
-- rather than inherited from the platform.

-- Owned by the golfer, scoped by RLS to auth.uid().
grant select, insert, update, delete on public.users       to authenticated;
grant select, insert, update, delete on public.user_clubs  to authenticated;
grant select, insert, update, delete on public.rounds      to authenticated;
grant select, insert, update, delete on public.round_holes to authenticated;
grant select, insert, update, delete on public.shots       to authenticated;

-- Reference data: read-only for clients. Writes go through the course-search Edge
-- Function's service-role key, or `create_manual_course()` (SECURITY DEFINER).
-- Revoke first — a hosted project has already granted these by default.
revoke all on public.courses       from authenticated, anon;
revoke all on public.tee_sets      from authenticated, anon;
revoke all on public.tee_set_holes from authenticated, anon;
grant select on public.courses       to authenticated;
grant select on public.tee_sets      to authenticated;
grant select on public.tee_set_holes to authenticated;

-- Bookkeeping for the vendor proxy. No client has any business reading it.
revoke all on public.course_search_cache from authenticated, anon;

-- Analytics views are SECURITY INVOKER, so RLS on the base tables still applies.
grant select on public.v_shots_enriched to authenticated;
grant select on public.v_hole_outcomes  to authenticated;
grant select on public.v_round_summary  to authenticated;
revoke all on public.v_shots_enriched from anon;
revoke all on public.v_hole_outcomes  from anon;
revoke all on public.v_round_summary  from anon;

-- Nothing in this app is readable without signing in.
revoke all on public.users       from anon;
revoke all on public.user_clubs  from anon;
revoke all on public.rounds      from anon;
revoke all on public.round_holes from anon;
revoke all on public.shots       from anon;

-- green_centres is for signed-in golfers only.
--
-- 20261101000100 revoked it from `public`, but on the hosted project Supabase's default
-- privileges also grant execute to `anon` by name, which that doesn't touch. The function
-- already returns nothing without a signed-in caller; this stops it being callable at all.

revoke all on function public.green_centres(uuid) from anon;

-- Ask OpenStreetMap again about courses where a hole was dropped over its par tag.
--
-- course-geometry now keeps such a hole when its length matches the scorecard, but a
-- cached course would go on missing it for up to 30 days. Ageing the fetch makes the next
-- round there re-match; the cached greens stay in place and still serve if that fails.
-- Deploy the function before applying this.
update public.course_geometry_fetches
set fetched_at = 'epoch'
where warnings::text like '%hole dropped%';

-- Owners see every project in their camp, as admins do.
--
-- can_see_project checked for the admin role only, so an owner who was not a member of a project could not see it. Owners outrank
-- admins and already edit every project (can_edit_project in 0011), so visibility must include them too. Only the role test changes;
-- the membership test for everyone else is the same as before.

CREATE OR REPLACE FUNCTION public.can_see_project(p_board uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.boards b
     WHERE b.id = p_board
       AND b.org_id = public.current_org()
       AND (
         public.is_member(b.org_id) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role])
         OR EXISTS (
           SELECT 1 FROM public.project_members pm
            WHERE pm.org_id = b.org_id AND pm.board_id = b.id AND pm.person_id = public.current_user_id()
         )
       )
  );
$$;

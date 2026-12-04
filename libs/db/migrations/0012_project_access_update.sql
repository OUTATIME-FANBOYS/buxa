-- Changing a project member's access level (edit or view), done by a camp admin or owner of the project.
--
-- Only the access column can be updated: the grant names it, so a member's board, person and role cannot change this way. The policy
-- is the same as the one that lets an admin or owner add or remove a member (project_members_admin_insert and _delete): the caller
-- must be an admin or owner of the camp, and must see the project.

GRANT UPDATE (access) ON public.project_members TO buxa_app;

CREATE POLICY project_members_admin_update ON public.project_members FOR UPDATE TO buxa_app
    USING (((org_id = public.current_org()) AND public.can_see_project(board_id) AND ((public.is_member(public.current_org()) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role])))))
    WITH CHECK (((org_id = public.current_org()) AND public.can_see_project(board_id) AND ((public.is_member(public.current_org()) = ANY (ARRAY['admin'::public.org_role, 'owner'::public.org_role])))));

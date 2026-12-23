-- "Teacher" is no longer an access level (docs/ROLES.md): a teacher is a viewer whose person holds the instructor role. The
-- baseline kept the old enum value, so a login could still carry it, and the app has no label or permission for it.
INSERT INTO public.person_roles (org_id, person_id, role)
SELECT p.org_id, p.id, 'instructor'
  FROM public.org_members m
  JOIN public.people p ON p.org_id = m.org_id AND p.user_id = m.user_id
 WHERE m.role = 'teacher'
   AND NOT EXISTS (SELECT 1 FROM public.person_roles r
                    WHERE r.org_id = p.org_id AND r.person_id = p.id AND r.role = 'instructor');

UPDATE public.org_members SET role = 'viewer' WHERE role = 'teacher';

ALTER TABLE public.org_members ADD CONSTRAINT org_members_role_check CHECK (role <> 'teacher'::public.org_role);

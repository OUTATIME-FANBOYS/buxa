-- A person may dismiss their own notifications. Until now the app could only read them and mark them read.
CREATE POLICY notifications_own_delete ON public.notifications FOR DELETE TO buxa_app
  USING (((org_id = public.current_org()) AND (user_id = public.current_user_id())));

GRANT DELETE ON TABLE public.notifications TO buxa_app;

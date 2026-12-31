-- Uploaded documents and registration answers are stored encrypted by the app (layers/server/src/shared/crypto/envelope.ts).
-- A sealed value starts with the marker "BXE1" and is 93 bytes longer than what it holds. The database checks that shape, so a
-- document cannot be stored in clear. The constraints are NOT VALID: rows written before this migration are left as they are.

-- What a family typed. `answers` keeps only the document references ({ fileId, status }).
ALTER TABLE public.registrations ADD COLUMN answers_sealed bytea;
ALTER TABLE public.registrations ADD CONSTRAINT registrations_answers_sealed_shape
  CHECK (answers_sealed IS NULL OR substring(answers_sealed FROM 1 FOR 4) = '\x42584531'::bytea);

-- 'clean' once a malware scanner has passed the file. With a scanner configured the app downloads nothing else.
ALTER TABLE public.registration_files ADD COLUMN scan_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.registration_files ADD CONSTRAINT registration_files_scan_status_check
  CHECK (scan_status IN ('pending', 'clean'));
ALTER TABLE public.registration_form_files ADD COLUMN scan_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.registration_form_files ADD CONSTRAINT registration_form_files_scan_status_check
  CHECK (scan_status IN ('pending', 'clean'));

-- drop-approved: v0.7.0 (the stored size of a document is now its sealed size; replaced by the constraint below)
ALTER TABLE public.registration_files DROP CONSTRAINT registration_files_size_matches;
ALTER TABLE public.registration_files ADD CONSTRAINT registration_files_sealed
  CHECK (octet_length(bytes) = size_bytes + 93 AND substring(bytes FROM 1 FOR 4) = '\x42584531'::bytea) NOT VALID;

-- A form attachment is a camp's own handout and is not sealed: its first bytes must match its type.
ALTER TABLE public.registration_form_files ADD CONSTRAINT registration_form_files_content_matches CHECK (
  CASE content_type
    WHEN 'application/pdf' THEN substring(bytes FROM 1 FOR 5) = '\x255044462d'::bytea
    WHEN 'image/jpeg' THEN substring(bytes FROM 1 FOR 3) = '\xffd8ff'::bytea
    WHEN 'image/png' THEN substring(bytes FROM 1 FOR 8) = '\x89504e470d0a1a0a'::bytea
    WHEN 'image/webp' THEN substring(bytes FROM 1 FOR 4) = '\x52494646'::bytea AND substring(bytes FROM 9 FOR 4) = '\x57454250'::bytea
    ELSE false
  END) NOT VALID;

-- A stored name ends in the extension of its type and holds no control or direction-changing characters.
ALTER TABLE public.registration_files ADD CONSTRAINT registration_files_name_matches_type CHECK (
  name ~ (CASE content_type WHEN 'application/pdf' THEN '\.pdf$' WHEN 'image/jpeg' THEN '\.jpg$'
                            WHEN 'image/png' THEN '\.png$' ELSE '\.webp$' END)
  AND name !~ '[\u0001-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]') NOT VALID;
ALTER TABLE public.registration_form_files ADD CONSTRAINT registration_form_files_name_matches_type CHECK (
  name ~ (CASE content_type WHEN 'application/pdf' THEN '\.pdf$' WHEN 'image/jpeg' THEN '\.jpg$'
                            WHEN 'image/png' THEN '\.png$' ELSE '\.webp$' END)
  AND name !~ '[\u0001-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]') NOT VALID;

-- A registration can name children of more than one household, and its documents are not tied to one child. A guardian reads
-- them only when every child on the registration is theirs.
CREATE FUNCTION public.buxa_guardian_sees_registration(p_registration uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  SELECT COALESCE(bool_and(public.guardian_can_see_person(rc.person_id)), false)
    FROM public.registration_classes rc
   WHERE rc.org_id = public.current_org() AND rc.registration_id = p_registration;
$$;
REVOKE ALL ON FUNCTION public.buxa_guardian_sees_registration(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buxa_guardian_sees_registration(uuid) TO buxa_app;

ALTER POLICY registration_files_guardian_read ON public.registration_files
  USING (org_id = public.current_org() AND public.buxa_guardian_sees_registration(registration_id));

-- Backfill session memberships (phase 6, the session purchase flow). Numbered 0036 after 0035_camp_messages.sql.
--
-- From this release an enrolment needs a live membership for the session (the enrolment rule refuses no_membership). A purchase writes
-- that membership. Campers enrolled or waitlisted before this release have none, so this writes one for each of them.
--
-- What it does, in plain words:
--   * Looks at every enrolment that is still enrolled or waitlisted (cancelled ones are skipped).
--   * For its camper and the session that class belongs to, writes one membership, if the camper has no membership for that session at
--     all. A revoked membership counts as "has one": a camp that revoked it on purpose is not overridden here.
--   * Names the membership after the session, and runs it for the session's own dates, as a purchase does. A session with no dates
--     gets none (a membership needs dates), and is left for staff to sort out.
--
-- Safe to run twice: the NOT EXISTS check means the second run writes nothing. It writes only memberships, and nothing is deleted.

INSERT INTO memberships (org_id, person_id, session_id, plan, starts_on, ends_on)
SELECT DISTINCT ON (e.person_id, cm.session_id)
       e.org_id,
       e.person_id,
       cm.session_id,
       LEFT(COALESCE(NULLIF(btrim(p.name), ''), 'Session'), 80),
       p.starts_on,
       p.ends_on
  FROM enrolments e
  JOIN class_meetings cm ON cm.id = e.class_meeting_id AND cm.org_id = e.org_id
  JOIN sessions p ON p.id = cm.session_id AND p.org_id = cm.org_id
 WHERE e.status IN ('enrolled', 'waitlisted')
   AND p.starts_on IS NOT NULL
   AND p.ends_on IS NOT NULL
   AND NOT EXISTS (
     SELECT 1
       FROM memberships m
      WHERE m.org_id = e.org_id
        AND m.person_id = e.person_id
        AND m.session_id = cm.session_id
   )
 ORDER BY e.person_id, cm.session_id, e.created_at;

-- drop-approved: v0.7.0 (the constraint is added back in the same statement, now removing its rows with the person)
-- Deleting a camper who was listed on a class day failed: this was the one link to a person that neither removed its rows nor
-- was cleared. The rows only say who is expected on a day, so they go with the person, as their enrolments do.
-- Signed waivers still refuse the delete, on purpose.
ALTER TABLE class_day_participants
  DROP CONSTRAINT class_day_participants_person_fk,
  ADD CONSTRAINT class_day_participants_person_fk
    FOREIGN KEY (org_id, person_id) REFERENCES people (org_id, id) ON DELETE CASCADE;

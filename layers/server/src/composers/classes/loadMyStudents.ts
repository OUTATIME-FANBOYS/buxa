import 'server-only';
import { isInstructorView, type Actor } from '@buxa/domain';
import type { TeacherStudent } from '@buxa/contracts';
import { getRuntime } from '../../shared/runtime';
import { notFound } from '../../shared/http/errors';
import { guarded, type Loaded } from '../common/loaded';

/**
 * The students in the teacher's own classes, one row per enrolment, with whether each camper is on site now. Only a teacher has this
 * page: anyone else gets not found. The service refuses a teacher without the check-in option, which is also not found here. The
 * on-site read is the teacher's own (its campers, in its classes), so `onSite` is false for a camper who is not checked in or whose
 * visit is in a session or class the teacher does not teach.
 */
export async function loadMyStudents(actor: Actor): Promise<Loaded<TeacherStudent[]>> {
  return guarded(async () => {
    if (!isInstructorView(actor)) {
      throw notFound('That page does not exist.');
    }
    const services = getRuntime().services;
    const students = await services.classes.listMyStudents(actor);
    const onSite = new Set((await services.attendance.onSite(actor)).map(entry => entry.person.id));

    return students.map(student => ({ ...student, onSite: onSite.has(student.camperId) }));
  });
}

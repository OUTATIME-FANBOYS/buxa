import { notFound } from 'next/navigation';
import { Empty, PageHeader } from '@/components/components';
import { Pill } from '@/components/elements';
import { currentActor, loadMyStudents } from '@buxa/server/composers/index.server';
import { isInstructorView } from '@buxa/domain';

/**
 * The campers enrolled in the teacher's own classes: name, class, and whether each is on site now. Read only, with no contact,
 * age-alert or medical field (the server does not send them). Not a teacher, or a teacher without check-in: not found.
 */
export async function MyStudents() {
  const actor = await currentActor();
  if (!actor || !isInstructorView(actor)) {
    notFound();
  }
  const loaded = await loadMyStudents(actor);
  if (!loaded.ok) {
    notFound();
  }
  const students = loaded.value;

  return (
    <div className="page">
      <PageHeader title="Students" subtitle="The campers enrolled in your classes, and whether each is on site now." />
      {students.length === 0 ? (
        <Empty icon="users" title="No students yet" body="No one is enrolled in your classes yet." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Students in your classes</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Class</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {students.map(student => (
                <tr key={`${student.classId}-${student.camperId}`}>
                  <td>{student.camperName}</td>
                  <td>{student.className}</td>
                  <td>
                    {student.onSite ? (
                      <Pill tone="brand" dot={false}>
                        On site
                      </Pill>
                    ) : (
                      <span className="muted">Not checked in</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

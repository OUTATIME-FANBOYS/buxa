import 'server-only';
import { classDatesRefusal, type Actor } from '@buxa/domain';
import type { PublishedVersion } from '../../registration/RegistrationRepository';
import type { RegistrationForm, RegistrationRow, RegistrationSeries } from '@buxa/contracts';
import { recordView } from '../../shared/audit/accessLog';
import { getRuntime } from '../../shared/runtime';
import { notFound } from '../../shared/http/errors';
import { guarded, type Loaded } from '../common/loaded';
import { isRegistrationError } from '../../registration/errors';
import { readCamper } from '../../registration/registrantPeople';
import type { CamperRecord } from '@buxa/shared';

const isFormNotFound = (error: unknown): boolean => isRegistrationError(error, 'registration-form-not-found');

/** The registration pages' read guard: forbidden, or the form is not found. */
const guardedRegistration = <T>(work: () => Promise<T>): Promise<Loaded<T>> => guarded(work, isFormNotFound);

/** One form and its submissions, for the form page. Needs registration:read. */
export function loadFormPage(
  actor: Actor,
  formId: string,
): Promise<Loaded<{ form: RegistrationForm; submissions: RegistrationRow[] }>> {
  return guardedRegistration(async () => {
    const service = getRuntime().services.registration;
    const form = await service.getForm(actor, formId);
    const submissions = await service.listSubmissions(actor, formId);
    if (submissions.length > 0) {
      const ids = submissions.map(row => row.id);
      await recordView(getRuntime().services.accessLog, actor, 'registration', ids);
    }

    return { form, submissions };
  });
}

/** What the take-a-registration page offers: the published questions, the series of each session, and the children to choose. */
export interface RegisterPageData {
  form: RegistrationForm;
  published: PublishedVersion | null;
  /** The form's sessions, in name order, each with its series (one entry per series, with its days, times, seats left and waitlist). */
  sessions: {
    id: string;
    name: string;
    series: RegistrationSeries[];
    /** The session's first day, its price and its age range (issue #459): shown to the family before they choose. */
    startsOn: string | null;
    priceMinor: number | null;
    priceCurrency: string | null;
    ageMin: number | null;
    ageMax: number | null;
  }[];
  /**
   * The people with the camper role: the children a family can register, each with the name, date of birth and parent or guardian
   * on file that the form fills in (read only when on file). The server reads these again on submit.
   */
  campers: CamperRecord[];
}

/**
 * The published questions a family answers, and the choices on the page. Needs registration:submit. A family picks a series, not a
 * day, so the choices are the series of each session. The series come from the class service, so their seat counts and times are
 * the same ones the class pages show.
 */
export function loadRegisterPage(actor: Actor, formId: string): Promise<Loaded<RegisterPageData>> {
  return guardedRegistration(async () => {
    const runtime = getRuntime();
    const service = runtime.services.registration;
    const form = await service.getForm(actor, formId);
    // Families register on the published version: its sessions (not the draft's) are the ones offered.
    const published = await service.publishedVersion(actor, formId);
    const sessions = [];
    for (const session of published?.sessions ?? []) {
      // Only a live session is offered for registration. A draft is not open yet, and an archived one is closed (its classes and
      // history stay).
      const found = await runtime.services.classes.getSession(actor, session.id);
      if (found.ok && found.value.status !== 'live') {
        continue;
      }
      const series = await runtime.services.classes.listSeries(actor, session.id);
      if (!series.ok) {
        throw notFound(series.failure.message);
      }
      const offered: RegistrationSeries[] = [];
      for (const one of series.value) {
        const days = await runtime.services.classes.listSeriesOccurrences(actor, one.id);
        if (!days.ok) {
          throw notFound(days.failure.message);
        }
        const active = days.value.filter(d => d.occurrenceStatus === 'active');
        // A series with a day flagged for its dates is not offered: it takes no place until its dates are fixed (the rule the take refuses by).
        if (active.length === 0 || active.some(d => classDatesRefusal(d.datesOutsideSession) !== null)) {
          continue;
        }
        offered.push({ ...one, occurrences: active.map(d => ({ startsAt: d.startsAt, endsAt: d.endsAt })) });
      }
      sessions.push({
        id: session.id,
        name: session.name,
        series: offered,
        startsOn: found.ok ? found.value.startsOn : null,
        priceMinor: found.ok ? found.value.priceMinor : null,
        priceCurrency: found.ok ? found.value.priceCurrency : null,
        ageMin: found.ok ? found.value.ageMin : null,
        ageMax: found.ok ? found.value.ageMax : null,
      });
    }
    const campers: CamperRecord[] = [];
    for (const person of await runtime.services.people.list(actor, { role: 'camper' })) {
      const camper = await readCamper(runtime.services.people, actor, person.id);
      if (camper) {
        const { id, name, givenName, familyName, dateOfBirth, parent } = camper;
        campers.push({ id, name, givenName, familyName, dateOfBirth, parent });
      }
    }

    return { form, published, sessions, campers };
  });
}

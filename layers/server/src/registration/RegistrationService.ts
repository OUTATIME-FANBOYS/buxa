import { randomUUID } from 'node:crypto';
import {
  can,
  decideConfirmation,
  decideErasure,
  decideFormDeletion,
  decideRegistration,
  decideSessionEligibility,
  decideWithdrawal,
  describePlacementRefusal,
  isUuid,
  MAX_AGE_LIMIT,
  planRegistration,
  quoteSessionPrice,
  type Actor,
  type PlacementFacts,
  type PlacementPick,
  type PlannedPlace,
} from '@buxa/domain';
import {
  buildSubmissionSchema,
  checkUpload,
  DocumentReviewStatusSchema,
  RecordPaymentInputSchema,
  MAX_SESSION_SELECTIONS,
  RegistrationFormInputSchema,
  SessionSelectionSchema,
  type CustomField,
  type PlacementLine,
  type DocumentAnswer,
  type RegistrationForm,
  type RegistrationFormInput,
  type RegistrationRow,
} from '@buxa/contracts';
import { assertAllowed } from '../shared/auth/authorize';
import { forbidden } from '../shared/http/errors';
import { pdfProblem } from './pdfActiveContent';
import type { FileScanner } from './scanner';
import {
  readCamper,
  saveParent,
  saveParentDateOfBirth,
  type CamperOnFile,
  type ParentSave,
  type RegistrantPeople,
} from './registrantPeople';
import { PARENT_NAME_NEEDS_TWO_WORDS, parentOnFile, splitName, standardAnswers } from '@buxa/shared';
import type { CredentialService } from '../credentials/CredentialService';
import type { CredentialRepository } from '../credentials/CredentialRepository';
import {
  RegistrationClassNotFoundError,
  RegistrationFileNotCheckedError,
  RegistrationFileNotFoundError,
  RegistrationFormNotFoundError,
  RegistrationInvalidError,
  RegistrationNotFoundError,
  RegistrationRefusedError,
} from './errors';
import type {
  ClassLookup,
  FileDownload,
  NewDocument,
  NewPurchase,
  PublishedVersion,
  PurchasePrice,
  RegistrationRepository,
  StoredFileInput,
} from './RegistrationRepository';
import { systemClock, type Clock } from '../shared/clock';

/** A file as the composer reads it from a form post: its name and bytes, before it is checked. */
export interface UploadedFile {
  name: string;
  bytes: Uint8Array;
}

/** A form may carry at most this many attachments in one save. */
export const MAX_FORM_FILES = 10;

/**
 * What a screen or an API route may ask of registration forms. Each method checks its permission first (a denial throws a 403),
 * validates the input with the contract, and then calls the repository. Refusals and missing forms are thrown as the errors in
 * ./errors.ts; the composers turn them into messages.
 *
 * Holds and the waitlist are not here. When they arrive, `submit` gains a step that takes a place per session and records its status.
 */
/**
 * What a confirmation reports back. `badgesIssued` counts the campers who got a badge in the same transaction. `badgeNote` is set
 * when badges are still needed but this actor may not issue them (only credentials:manage may).
 */
export interface ConfirmOutcome {
  badgesIssued: number;
  badgeNote: string | null;
}

/** What a family's submission reports back: the registration id, and what each child got in each session (placed, waitlisted or refused). */
interface SubmissionOutcome {
  registrationId: string;
  placements: PlacementLine[];
}

export interface RegistrationService {
  listForms(actor: Actor): Promise<RegistrationForm[]>;
  getForm(actor: Actor, formId: string): Promise<RegistrationForm>;
  /** `files` are the attachments families may download. Each is checked (type by its bytes, at most 1 MB). Needs registration:manage. */
  createForm(actor: Actor, input: unknown, files?: readonly UploadedFile[]): Promise<RegistrationForm>;
  updateForm(actor: Actor, formId: string, input: unknown, files?: readonly UploadedFile[]): Promise<RegistrationForm>;
  /** Removes one attachment of a form. Needs registration:manage. Audited. */
  removeFormFile(actor: Actor, formId: string, fileId: string): Promise<void>;
  /**
   * Deletes a form that no registration names, in any status, with its versions, covered sessions and attachments. Needs
   * registration:manage. A form with registrations is refused (form_has_registrations) and nothing is written. Audited.
   */
  deleteForm(actor: Actor, formId: string): Promise<void>;
  /**
   * A form attachment, for the session the family registers for. The form must cover that session, or the file reads as not found.
   * Needs registration:submit (the people who take a registration hand the form's files out).
   */
  downloadFormFile(actor: Actor, fileId: string, sessionId: string): Promise<FileDownload>;
  /** A document a family sent with a registration. Needs registration:read. */
  downloadDocument(actor: Actor, fileId: string): Promise<FileDownload>;
  /** Sets a document to pending, accepted or needs_replacing. Needs registration:confirm. Audited. */
  reviewDocument(actor: Actor, fileId: string, status: unknown): Promise<void>;
  publishForm(actor: Actor, formId: string): Promise<RegistrationForm>;
  listSubmissions(actor: Actor, formId: string): Promise<RegistrationRow[]>;
  /** The definitions a family answers: the published version, or null when the form is not published. Needs registration:submit. */
  publishedVersion(actor: Actor, formId: string): Promise<PublishedVersion | null>;
  /**
   * Records a registration. `input` is untrusted: it is checked against the form's published version. The family chooses the session
   * and the children; the class is placed by the placement rule (libs/domain registration/placement) under the same locks as the places.
   * Returns the registration id and what each child got. A refused child refuses the whole registration: nothing is written.
   */
  submit(
    actor: Actor,
    formId: string,
    input: unknown,
    documents?: Record<string, UploadedFile>,
  ): Promise<SubmissionOutcome>;
  /** What placement would do for each child and session the family has chosen, before anything is recorded. The same rule as submit. Needs registration:submit. */
  previewPlacement(actor: Actor, formId: string, picks: unknown): Promise<PlacementLine[]>;
  /**
   * Records how one child's place in a class was paid. Staff with registration:confirm. `paid` needs a note saying how; the note
   * is stored, and the audit entry records only that there is one.
   */
  recordPayment(actor: Actor, registrationClassId: string, input: unknown): Promise<void>;
  /**
   * Confirms a pending registration. Audited as `registration.confirm`. Refuses a registration that is already confirmed. Needs
   * registration:confirm. Each camper in the registration who has no active badge gets one issued in the same transaction, when the
   * actor may manage credentials; otherwise the badges are left for an admin and the outcome says so.
   */
  confirm(actor: Actor, registrationId: string): Promise<ConfirmOutcome>;
  /**
   * Withdraws a registration: its seat holds are released, its enrolments cancelled (the waitlist moves up) and the record is
   * kept, marked withdrawn. Audited as `registration.withdraw`. A registration already withdrawn is refused. Needs registration:confirm.
   */
  withdraw(actor: Actor, registrationId: string): Promise<void>;
  /** Hides a registration from lists; it is kept. Audited. Needs registration:confirm. */
  archive(actor: Actor, registrationId: string): Promise<void>;
  /** Brings an archived registration back into lists. Audited. Needs registration:confirm. */
  unarchive(actor: Actor, registrationId: string): Promise<void>;
  /**
   * Erases a registration and all its answers. Needs registration:delete (admin and owner). A confirmed registration that still has
   * enrolments is refused: withdraw it first. Audited as `registration.delete`, without personal data.
   */
  erase(actor: Actor, registrationId: string): Promise<void>;
}

/** Zod's issues, keyed by the field name the form uses. The first message for a field wins. */
function fieldErrorsOf(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const name = issue.path.map(String).join('.') || 'form';
    errors[name] ??= issue.message;
  }

  return errors;
}

/** Checks the attachments of a form. Each one is refused with its message, keyed `attachments`, and nothing is stored. */
function storeFormFiles(files: readonly UploadedFile[], scanner: FileScanner | undefined): Promise<StoredFileInput[]> {
  if (files.length > MAX_FORM_FILES) {
    throw new RegistrationInvalidError({ attachments: `Attach at most ${MAX_FORM_FILES} files at a time.` });
  }

  return checkedFiles(files, 'attachments', scanner);
}

/**
 * Checks the files a family sent for the document questions of a form version. A file is for a document question only; any other
 * key is ignored. The answer stores the file id and the review (pending when it arrives). A question left empty stores nothing.
 */
async function storeDocuments(
  fields: readonly CustomField[],
  documents: Record<string, UploadedFile>,
  scanner: FileScanner | undefined,
): Promise<{ documents: NewDocument[]; answers: Record<string, DocumentAnswer> }> {
  const questions = fields.filter(f => f.kind === 'document' && documents[f.key] !== undefined);
  const stored: NewDocument[] = [];
  const errors: Record<string, string> = {};
  for (const question of questions) {
    const file = documents[question.key];
    if (!file) {
      continue;
    }
    const checked = await acceptUpload(file, scanner);
    if (!checked.ok) {
      errors[`custom.${question.key}`] = checked.message;
      continue;
    }
    stored.push({ id: randomUUID(), fieldKey: question.key, ...checked.value });
  }
  if (Object.keys(errors).length > 0) {
    throw new RegistrationInvalidError(errors);
  }

  return {
    documents: stored,
    answers: Object.fromEntries(stored.map(d => [d.fieldKey, { fileId: d.id, status: 'pending' as const }])),
  };
}

/** Checks one file: its name, size and type, no active content in a PDF, and the malware scan when a scanner is configured. */
async function acceptUpload(
  file: UploadedFile,
  scanner: FileScanner | undefined,
): Promise<{ ok: true; value: Omit<StoredFileInput, 'id'> } | { ok: false; message: string }> {
  const checked = checkUpload(file.name, file.bytes);
  if (!checked.ok) {
    return checked;
  }
  const problem = checked.value.contentType === 'application/pdf' ? pdfProblem(checked.value.bytes) : null;
  if (problem !== null) {
    const message =
      problem === 'active-content'
        ? 'That PDF contains scripts or embedded files. Save it as a plain PDF, or send a photo of it.'
        : 'That PDF is password protected or cannot be checked. Save it without protection, or send a photo of it.';

    return { ok: false, message };
  }
  // A scanner that cannot answer leaves the file pending: it is kept, and not downloadable until a scan passes.
  const verdict = await scanner?.scan(checked.value.bytes).catch(() => undefined);
  if (verdict === 'infected') {
    return { ok: false, message: 'The malware scanner rejected that file. Choose another file.' };
  }

  return { ok: true, value: { ...checked.value, scanStatus: verdict === 'clean' ? 'clean' : 'pending' } };
}

/** With a scanner configured, a file that no scan has passed is scanned now, and served only when the scan passes. */
async function requireClean(file: FileDownload, scanner: FileScanner | undefined): Promise<FileDownload> {
  if (!scanner || file.scanStatus === 'clean') {
    return file;
  }
  const verdict = await scanner.scan(file.bytes).catch(() => undefined);
  if (verdict !== 'clean') {
    throw new RegistrationFileNotCheckedError();
  }

  return file;
}

/** Checks files that all go to one field: the first message for the field is kept. */
async function checkedFiles(
  files: readonly UploadedFile[],
  field: string,
  scanner: FileScanner | undefined,
): Promise<StoredFileInput[]> {
  const errors: Record<string, string> = {};
  const stored: StoredFileInput[] = [];
  for (const file of files) {
    const checked = await acceptUpload(file, scanner);
    if (checked.ok) {
      stored.push({ id: randomUUID(), ...checked.value });
    } else {
      errors[field] ??= checked.message;
    }
  }
  if (Object.keys(errors).length > 0) {
    throw new RegistrationInvalidError(errors);
  }

  return stored;
}

/** Drops the answers that were left blank, so only given answers are stored. */
function present<T>(values: Record<string, T | undefined>): Record<string, T> {
  return Object.fromEntries(Object.entries(values).filter((e): e is [string, T] => e[1] !== undefined));
}

async function requireForm(
  repo: RegistrationRepository,
  actor: Pick<Actor, 'userId' | 'orgId'>,
  formId: string,
): Promise<RegistrationForm> {
  const form = await repo.getForm(actor.userId, actor.orgId, formId);
  if (!form) {
    throw new RegistrationFormNotFoundError();
  }

  return form;
}

/** A registration id that is not a uuid is a registration that does not exist. */
function requireRegistrationId(registrationId: string): string {
  if (!isUuid(registrationId)) {
    throw new RegistrationNotFoundError();
  }

  return registrationId;
}

/** Builds the credentials service over a given badge repository (the confirmation's transaction, in production). */
type CredentialsFor = (credentials: CredentialRepository) => CredentialService;

export function createRegistrationService(
  repo: RegistrationRepository,
  credentialsFor: CredentialsFor,
  people: RegistrantPeople,
  /** The current instant. A purchase's discount is decided by the camp's day at this instant (issue #459). */
  now: Clock = systemClock,
  /** Undefined when no malware scanner is configured: files are then stored and downloaded without a scan. */
  scanner?: FileScanner,
): RegistrationService {
  return {
    async listForms(actor) {
      assertAllowed(actor, 'registration:read');

      return repo.listForms(actor.userId, actor.orgId);
    },

    async getForm(actor, formId) {
      assertAllowed(actor, 'registration:read');

      return requireForm(repo, actor, formId);
    },

    async createForm(actor, input, files = []) {
      assertAllowed(actor, 'registration:manage');
      const parsed = parseFormInput(input);

      return repo.createForm(actor, { ...parsed, season: null }, await storeFormFiles(files, scanner));
    },

    async updateForm(actor, formId, input, files = []) {
      assertAllowed(actor, 'registration:manage');
      const parsed = parseFormInput(input);

      return repo.updateForm(actor, formId, { ...parsed, season: null }, await storeFormFiles(files, scanner));
    },

    async deleteForm(actor, formId) {
      assertAllowed(actor, 'registration:manage');
      if (!isUuid(formId)) {
        throw new RegistrationFormNotFoundError();
      }
      await repo.deleteForm(actor, formId, decideFormDeletion);
    },

    async removeFormFile(actor, formId, fileId) {
      assertAllowed(actor, 'registration:manage');
      if (!isUuid(formId) || !isUuid(fileId)) {
        throw new RegistrationFileNotFoundError();
      }
      await repo.removeFormFile(actor, formId, fileId);
    },

    async downloadFormFile(actor, fileId, sessionId) {
      assertAllowed(actor, 'registration:submit');
      if (!isUuid(fileId) || !isUuid(sessionId)) {
        throw new RegistrationFileNotFoundError();
      }
      const file = await repo.formFileDownload(actor.userId, actor.orgId, fileId, sessionId);
      if (!file) {
        throw new RegistrationFileNotFoundError();
      }

      return requireClean(file, scanner);
    },

    async downloadDocument(actor, fileId) {
      assertAllowed(actor, 'registration:read');
      if (!isUuid(fileId)) {
        throw new RegistrationFileNotFoundError();
      }
      const file = await repo.documentDownload(actor.userId, actor.orgId, fileId);
      if (!file) {
        throw new RegistrationFileNotFoundError();
      }

      return requireClean(file, scanner);
    },

    async reviewDocument(actor, fileId, status) {
      assertAllowed(actor, 'registration:confirm');
      const parsed = DocumentReviewStatusSchema.safeParse(status);
      if (!parsed.success) {
        throw new RegistrationInvalidError({ status: 'Choose pending, accepted or needs replacing.' });
      }
      if (!isUuid(fileId)) {
        throw new RegistrationFileNotFoundError();
      }
      await repo.setDocumentReview(actor, fileId, parsed.data);
    },

    async publishForm(actor, formId) {
      assertAllowed(actor, 'registration:manage');

      return repo.publishForm(actor, formId);
    },

    async listSubmissions(actor, formId) {
      assertAllowed(actor, 'registration:read');

      return repo.listSubmissions(actor.userId, actor.orgId, formId);
    },

    async publishedVersion(actor, formId) {
      assertAllowed(actor, 'registration:submit');
      await requireForm(repo, actor, formId);

      return repo.getPublishedVersion(actor.userId, actor.orgId, formId);
    },

    async submit(actor, formId, input, documents = {}) {
      assertAllowed(actor, 'registration:submit');
      await requireForm(repo, actor, formId);

      const published = await repo.getPublishedVersion(actor.userId, actor.orgId, formId);
      if (!published) {
        throw new RegistrationRefusedError('form_not_published');
      }
      const submission = isRecord(input) ? input : {};
      // The child's name and date of birth, and the parent or guardian on file, are read from People. A posted camper value that
      // differs is refused; the parent or guardian on file is the one stored.
      const camper = await childOf(people, actor, submission);
      const checked = standardAnswers(postedStrings(submission.standard), camper);
      if (Object.keys(checked.errors).length > 0) {
        throw new RegistrationInvalidError(checked.errors);
      }
      const parsed = buildSubmissionSchema(published.fields).safeParse({
        ...submission,
        formId,
        standard: checked.standard,
      });
      if (!parsed.success) {
        throw new RegistrationInvalidError(fieldErrorsOf(parsed.error.issues));
      }
      const { selections, standard, custom } = parsed.data;
      // Checked before anything is written: a parent or guardian to save needs a first and last name, and a household.
      const parentToSave = parentToSaveFor(camper, standard);
      // Refused before anything is written: saving these details would add a guardian or change a guardian's email.
      if (parentToSave && !can(actor, 'people:widen_family_access') && widensFamilyAccess(camper, parentToSave)) {
        throw forbidden('Only an admin or the owner can add a parent or guardian, or change their email.');
      }
      const parentBirthDate = parentBirthDateToSave(camper, standard);
      const uploaded = await storeDocuments(published.fields, documents, scanner);
      const picks = uniquePicks(selections);
      const sessionIds = [...new Set(picks.map(p => p.sessionId))];
      const lookups = await repo.classesInSessions(actor.userId, actor.orgId, sessionIds);
      const campers = await childrenOf(people, actor, picks);
      // Checked before anything is written: each child fits each session's age range, and buys each session once (issue #459).
      const purchases = sessionPurchasesFor(picks, campers, lookups, now());
      const names = namesOf(campers, lookups);

      const submitted = await repo.submit(
        actor,
        {
          formId,
          version: published.version,
          sessionIds,
          picks,
          children: [...campers.values()].map(c => ({ camperId: c.id, dateOfBirth: c.dateOfBirth })),
          purchases,
          answers: { standard: present(standard), custom: { ...present(custom), ...uploaded.answers } },
          documents: uploaded.documents,
        },
        facts => decideRegistration({ ...facts, requestedSessionIds: sessionIds }),
        facts => placeOrRefuse(facts, picks, names),
      );
      // Recorded: a parent or guardian who was not on file is now saved to the child's household.
      if (parentToSave) {
        await saveParent(people, actor, camper, parentToSave);
      }
      // A parent on file with no date of birth gets the one posted.
      if (parentBirthDate !== null) {
        await saveParentDateOfBirth(people, actor, camper, parentBirthDate);
      }

      return { registrationId: submitted.id, placements: submitted.placements.map(p => lineFor(p, names)) };
    },

    async previewPlacement(actor, formId, picks) {
      assertAllowed(actor, 'registration:submit');
      await requireForm(repo, actor, formId);
      const published = await repo.getPublishedVersion(actor.userId, actor.orgId, formId);
      const parsed = SessionSelectionSchema.array().max(MAX_SESSION_SELECTIONS).safeParse(picks);
      if (!published || !parsed.success || parsed.data.length === 0) {
        return [];
      }
      const chosen = uniquePicks(parsed.data);
      const sessionIds = [...new Set(chosen.map(p => p.sessionId))];
      const offered = new Set(published.sessions.map(s => s.id));
      if (!sessionIds.every(id => offered.has(id))) {
        throw new RegistrationRefusedError('session_not_in_form');
      }
      const lookups = await repo.classesInSessions(actor.userId, actor.orgId, sessionIds);
      const campers = await childrenOf(people, actor, chosen);
      const stock = await repo.placementStock(actor.userId, actor.orgId, sessionIds, [...campers.keys()]);
      const names = namesOf(campers, lookups);
      const planned = planRegistration(chosen, {
        sessions: stock.sessions,
        children: [...campers.values()].map(c => ({
          camperId: c.id,
          dateOfBirth: c.dateOfBirth,
          busy: stock.busy[c.id] ?? [],
        })),
      });

      return planned.map(p => lineFor(p, names));
    },

    async recordPayment(actor, registrationClassId, input) {
      assertAllowed(actor, 'registration:confirm');
      if (!isUuid(registrationClassId)) {
        throw new RegistrationClassNotFoundError();
      }
      const parsed = RecordPaymentInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new RegistrationInvalidError(fieldErrorsOf(parsed.error.issues));
      }

      return repo.recordPayment(actor, registrationClassId, parsed.data);
    },

    async withdraw(actor, registrationId) {
      assertAllowed(actor, 'registration:confirm');
      await repo.withdraw(actor, requireRegistrationId(registrationId), decideWithdrawal);
    },

    async archive(actor, registrationId) {
      assertAllowed(actor, 'registration:confirm');
      await repo.setArchived(actor, requireRegistrationId(registrationId), true);
    },

    async unarchive(actor, registrationId) {
      assertAllowed(actor, 'registration:confirm');
      await repo.setArchived(actor, requireRegistrationId(registrationId), false);
    },

    async erase(actor, registrationId) {
      assertAllowed(actor, 'registration:delete');
      await repo.erase(actor, requireRegistrationId(registrationId), decideErasure);
    },

    async confirm(actor, registrationId) {
      assertAllowed(actor, 'registration:confirm');
      if (!isUuid(registrationId)) {
        throw new RegistrationNotFoundError();
      }

      return repo.confirm(actor, registrationId, decideConfirmation, async unit => {
        const campers = await unit.campers();
        const holders = await unit.credentials.withActive(actor.userId, actor.orgId, campers);
        const missing = campers.filter(id => !holders.has(id));
        if (missing.length === 0) {
          return { badgesIssued: 0, badgeNote: null };
        }
        if (!can(actor, 'credentials:manage')) {
          return {
            badgesIssued: 0,
            badgeNote: `Badges for ${missing.length} camper${missing.length === 1 ? '' : 's'} need issuing by an admin.`,
          };
        }
        const credentials = credentialsFor(unit.credentials);
        for (const personId of missing) {
          await credentials.issue(actor, personId);
        }

        return { badgesIssued: missing.length, badgeNote: null };
      });
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The string values of a posted object. Anything else is left out, so the schema reports it as missing. */
function postedStrings(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

/**
 * The child a registration is for: the first class selection's camper, read from People. Refused when that camper is not a child
 * in People. The rest of the family's children are checked when their places are taken.
 */
async function childOf(
  people: RegistrantPeople,
  actor: Actor,
  submission: Record<string, unknown>,
): Promise<CamperOnFile> {
  const selections: unknown = submission.selections;
  const first: unknown = Array.isArray(selections) ? selections.at(0) : undefined;
  const camperId = isRecord(first) && typeof first.camperId === 'string' ? first.camperId : '';
  const camper = isUuid(camperId) ? await readCamper(people, actor, camperId) : null;
  if (!camper) {
    throw new RegistrationInvalidError({ selections: 'Choose the children from People first.' });
  }

  return camper;
}

/**
 * The parent or guardian to save, or null when one is already on file. Refused, before anything is written, when the name has no
 * last name or when the child has no household to hold a guardian.
 */
function parentToSaveFor(camper: CamperOnFile, standard: Record<string, string | undefined>): ParentSave | null {
  if (parentOnFile(camper.parent)) {
    return null;
  }
  const names = splitName(standard.guardianName ?? '');
  if (!names) {
    throw new RegistrationInvalidError({ 'standard.guardianName': PARENT_NAME_NEEDS_TWO_WORDS });
  }
  if (camper.householdId === null) {
    throw new RegistrationInvalidError({
      'standard.guardianName': 'This child has no household yet. Add them to one in People first.',
    });
  }

  return {
    ...names,
    email: standard.guardianEmail ? standard.guardianEmail : null,
    phone: standard.guardianPhone ?? '',
    dateOfBirth: standard.guardianDateOfBirth ?? '',
  };
}

/** Whether saving these parent details creates a guardian, or changes the email a guardian is reached by. */
const widensFamilyAccess = (camper: CamperOnFile, parent: ParentSave): boolean =>
  camper.guardianId === null || (parent.email ?? '').toLowerCase() !== (camper.parent?.email ?? '').toLowerCase();

/**
 * The date of birth to save on a parent who is on file without one, or null when there is nothing to save (the parent has a date of
 * birth on file, or is not on file at all, in which case parentToSaveFor saves the whole parent).
 */
function parentBirthDateToSave(camper: CamperOnFile, standard: Record<string, string | undefined>): string | null {
  if (!parentOnFile(camper.parent) || camper.parent?.dateOfBirth) {
    return null;
  }

  return standard.guardianDateOfBirth ?? null;
}

/**
 * The purchases a submission makes: one per child per session (the session price is paid once, however many classes it has). Refused,
 * with nothing written, when a child does not fit the session's age range. The age is on the day the session starts. A session with no
 * age range takes any child. The class is not chosen here: placement (in the repository, under the locks) picks it.
 */
function sessionPurchasesFor(
  picks: readonly PlacementPick[],
  campers: ReadonlyMap<string, CamperOnFile>,
  lookups: readonly ClassLookup[],
  purchasedAt: Date,
): NewPurchase[] {
  const purchases: NewPurchase[] = [];
  for (const pick of picks) {
    const camper = campers.get(pick.camperId);
    if (!camper) {
      throw new RegistrationInvalidError({ selections: 'Choose the children from People first.' });
    }
    const lookup = lookups.find(l => l.sessionId === pick.sessionId);
    if (!lookup) {
      throw new RegistrationClassNotFoundError();
    }
    const eligibility = decideSessionEligibility({
      dateOfBirth: camper.dateOfBirth,
      sessionDay: lookup.sessionDay,
      ageRange: lookup.sessionAgeRange,
    });
    if (eligibility.kind === 'refuse') {
      throw new RegistrationRefusedError(
        'class_refused',
        sessionEligibilityMessage(camper.name, lookup.sessionName, eligibility),
      );
    }
    purchases.push({ camperId: pick.camperId, sessionId: pick.sessionId, price: quotedPriceOf(lookup, purchasedAt) });
  }

  return purchases;
}

/**
 * The price a purchase is quoted at the time it is made: the discounted price when the camp's day is on or before the discount's
 * until day, else the full price; null when the session has no price. A discount that cannot apply refuses the purchase (nothing is
 * charged at a price the rule did not decide). Quote rules are in @buxa/domain (quoteSessionPrice).
 */
function quotedPriceOf(lookup: ClassLookup, purchasedAt: Date): PurchasePrice | null {
  const quote = quoteSessionPrice(
    { price: lookup.sessionPrice, discount: lookup.sessionDiscount },
    purchasedAt,
    lookup.campTimeZone,
  );
  switch (quote.kind) {
    case 'no_price':
      return null;
    case 'refused':
      throw new RegistrationRefusedError('discount_invalid');
    case 'quoted':
      return {
        priceMinor: quote.priceMinor,
        priceCurrency: quote.priceCurrency,
        listPriceMinor: quote.listPriceMinor,
        discountApplied: quote.discountApplied,
      };
  }
}

/** The names a placement message uses: each child's name and each session's name. */
interface PlacementNames {
  child: ReadonlyMap<string, string>;
  session: ReadonlyMap<string, string>;
}

function namesOf(campers: ReadonlyMap<string, CamperOnFile>, lookups: readonly ClassLookup[]): PlacementNames {
  return {
    child: new Map<string, string>([...campers.values()].map(c => [c.id, c.name] as const)),
    session: new Map<string, string>(lookups.map(l => [l.sessionId, l.sessionName] as const)),
  };
}

/** One pick per child and session: a repeated pick is the same choice, so it is taken once. */
function uniquePicks(selections: readonly { camperId: string; sessionId: string }[]): PlacementPick[] {
  const seen = new Map<string, PlacementPick>();
  for (const selection of selections) {
    seen.set(`${selection.camperId}|${selection.sessionId}`, {
      camperId: selection.camperId,
      sessionId: selection.sessionId,
    });
  }

  return [...seen.values()];
}

/** Each child the picks name, read from People. A camper who is not a child in People refuses the registration. */
async function childrenOf(
  people: RegistrantPeople,
  actor: Actor,
  picks: readonly PlacementPick[],
): Promise<Map<string, CamperOnFile>> {
  const campers = new Map<string, CamperOnFile>();
  for (const camperId of new Set(picks.map(p => p.camperId))) {
    const camper = await readCamper(people, actor, camperId);
    if (!camper) {
      throw new RegistrationInvalidError({ selections: 'Choose the children from People first.' });
    }
    campers.set(camperId, camper);
  }

  return campers;
}

/**
 * The placement rule, applied to the facts the repository gathered under the locks. The same rule the preview runs. A refusal of any
 * child refuses the whole registration with its sentence, so nothing is written.
 */
function placeOrRefuse(facts: PlacementFacts, picks: readonly PlacementPick[], names: PlacementNames): PlannedPlace[] {
  const planned = planRegistration(picks, facts);
  for (const place of planned) {
    if (place.outcome.kind === 'refuse') {
      throw new RegistrationRefusedError(
        'class_refused',
        describePlacementRefusal(
          place.outcome.reason,
          names.child.get(place.camperId) ?? '',
          names.session.get(place.sessionId) ?? '',
        ),
      );
    }
  }

  return planned;
}

/** What a family sees for one child and session: the class they were placed in, the waitlist they joined, or why not. */
function lineFor(place: PlannedPlace, names: PlacementNames): PlacementLine {
  const childName = names.child.get(place.camperId) ?? '';
  const sessionName = names.session.get(place.sessionId) ?? '';
  const base = { camperId: place.camperId, sessionId: place.sessionId, childName, sessionName };
  const outcome = place.outcome;
  if (outcome.kind === 'enrol') {
    return { ...base, kind: 'placed', className: outcome.className, message: null };
  }
  if (outcome.kind === 'waitlist') {
    return { ...base, kind: 'waitlisted', className: outcome.className, message: null };
  }

  return {
    ...base,
    kind: 'refused',
    className: null,
    message: describePlacementRefusal(outcome.reason, childName, sessionName),
  };
}

/** The sentence a family or staff member sees when a child may not buy a session. It names the child and the session. */
function sessionEligibilityMessage(
  childName: string,
  sessionName: string,
  refusal:
    { reason: 'age_unknown' } | { reason: 'age_out_of_range'; age: number; range: { minAge: number; maxAge: number } },
): string {
  if (refusal.reason === 'age_unknown') {
    return `Add ${childName}'s date of birth in People before buying ${sessionName}.`;
  }
  const { minAge, maxAge } = refusal.range;
  const ages = maxAge >= MAX_AGE_LIMIT ? `${minAge} and over` : `${minAge} to ${maxAge}`;

  return `${childName} is ${refusal.age} on the day ${sessionName} starts. ${sessionName} is for ages ${ages}.`;
}

/** A form as the camp sends it. A bad form is reported with the field names the form uses. */
function parseFormInput(input: unknown): RegistrationFormInput {
  const parsed = RegistrationFormInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new RegistrationInvalidError(fieldErrorsOf(parsed.error.issues));
  }

  return parsed.data;
}

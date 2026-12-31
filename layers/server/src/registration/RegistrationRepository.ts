import type {
  Actor,
  AgeRange,
  AttachmentContentType,
  DocumentReviewStatus,
  LocalDate,
  PlacementFacts,
  PlannedPlace,
  RegistrationDecision,
  RegistrationFacts,
  RegistrationStatus,
  SessionDiscount,
  SessionPrice,
  Span,
} from '@buxa/domain';
import type { ScanStatus } from './scanner';
import type {
  DocumentAnswer,
  PublishedForm,
  RegistrationForm,
  RegistrationFormInput,
  RegistrationRow,
} from '@buxa/contracts';
import type { CredentialRepository } from '../credentials/CredentialRepository';

/**
 * What a repository writes for a form's draft: the contract's input plus its season. The camp no longer enters a season, so the
 * service writes null; forms written before that keep their stored season, which is still read.
 */
export type RegistrationFormWrite = RegistrationFormInput & { season: string | null };

/** A file the service has checked and is about to store: its id (made by the service), name, type and bytes. */
export interface StoredFileInput {
  id: string;
  name: string;
  contentType: AttachmentContentType;
  bytes: Uint8Array;
  /** 'clean' once a malware scanner passed it; 'pending' when none has (none configured, or it did not answer). */
  scanStatus: ScanStatus;
}

/** A document question's file on a submission. */
export interface NewDocument extends StoredFileInput {
  fieldKey: string;
}

/** A stored file read back for a download. `bytes` never leaves the server except through a download route. */
export interface FileDownload {
  id: string;
  name: string;
  contentType: string;
  bytes: Uint8Array;
  scanStatus: ScanStatus;
}

/** The published definitions a submission is checked against. */
/** The published version a family registers on: its name, season, sessions and questions (see PublishedForm in contracts). */
export type PublishedVersion = PublishedForm;

/**
 * A class of a session as a registration reads it. A class is a series of days: `classId` is the series' anchor day (the row its
 * places are made against, and whose capacity and age range apply). `occurrences` are the series' active days.
 */
export interface ClassLookup {
  classId: string;
  sessionId: string;
  className: string;
  startsAt: string;
  endsAt: string;
  seriesId: string;
  occurrences: { startsAt: string; endsAt: string }[];
  /** The class's camp size and age range: a child is placed only in a class they fit. */
  capacity: number;
  ageRange: AgeRange;
  /** True when a day of the class is outside its session's dates: it takes no place (the placement refuses it). */
  datesOutsideSession?: boolean;
  /** The session's name, for the messages that name it. */
  sessionName: string;
  /** The session's price (issue #459), or null when the session has none. */
  sessionPrice: SessionPrice | null;
  /** The session's discount (issue #459), or null when it has none. It applies to purchases made on or before its until day. */
  sessionDiscount: SessionDiscount | null;
  /** The camp's IANA time zone. The purchase day, and so the discount, is read in it. */
  campTimeZone: string;
  /** The session's age range, or null when it sets none. A child must fit it to buy the session. */
  sessionAgeRange: AgeRange | null;
  /** The camp-local day the session starts (YYYY-MM-DD). The age is taken on this day. */
  sessionDay: string;
}

/** A child in a submission: the date of birth read from People (the age check and the placement both use it). */
interface SubmittedChild {
  camperId: string;
  dateOfBirth: LocalDate | null;
}

/** The facts a preview reads without locks: the classes of the chosen sessions with their seats, and each child's busy days. */
export interface PlacementStock {
  sessions: PlacementFacts['sessions'];
  busy: Record<string, Span[]>;
}

/** The placement rule: given the facts gathered under the locks, the plan for every pick. The service refuses on a refusal. */
export type PlacementRule = (facts: PlacementFacts) => PlannedPlace[];

/** A registration as stored: its id, and where each child was placed (or waitlisted) in each session. */
export interface SubmittedRegistration {
  id: string;
  placements: PlannedPlace[];
}

/**
 * The price a purchase is charged as quoted when it is made (a snapshot): the amount charged, and the session's full price then. When a
 * discount applied, `priceMinor` is the discounted amount and `discountApplied` is true. A later change to the session never changes it.
 */
export interface PurchasePrice {
  priceMinor: number;
  priceCurrency: string;
  listPriceMinor: number;
  discountApplied: boolean;
}

/**
 * One child's purchase of a session in a registration: the price quoted at the time (null when the session has no price). A child
 * buys a session once; a second purchase of it is refused (decideSessionPurchase).
 */
export interface NewPurchase {
  camperId: string;
  sessionId: string;
  price: PurchasePrice | null;
}

/**
 * A validated submission, ready to store. Answers were checked against `version` by the service. `picks` are the child and session
 * pairs the family chose (the class is not chosen: placement picks it under the locks); `children` carry the dates of birth.
 */
export interface NewRegistration {
  formId: string;
  version: number;
  sessionIds: string[];
  picks: { camperId: string; sessionId: string }[];
  children: SubmittedChild[];
  /** One purchase per child per session, in the same transaction as the places. */
  purchases: NewPurchase[];
  answers: { standard: Record<string, string>; custom: Record<string, string | boolean | DocumentAnswer> };
  /** The files for the document questions, one per question given. Stored with the registration, in the same transaction. */
  documents: NewDocument[];
}

/** Pure: decides from the number of registrations that name a form whether it may be deleted (decideFormDeletion). Runs under the row lock. */
export type FormDeletionRule = (facts: { registrationCount: number }) => RegistrationDecision;

/** The facts the rule needs, gathered inside the transaction. The service adds the requested sessions. */
export type RegistrationFactsInTx = Omit<RegistrationFacts, 'requestedSessionIds'>;

/** Pure: the service passes the domain rule, nothing else. Runs under the form's row lock. */
export type RegistrationRule = (facts: RegistrationFactsInTx) => RegistrationDecision;

/** Pure: decides from the registration's current status whether it may be confirmed (decideConfirmation). Runs under the row lock. */
export type ConfirmationRule = (status: RegistrationStatus) => RegistrationDecision;

/** Pure: decides from the registration's current status whether it may be withdrawn (decideWithdrawal). Runs under the row lock. */
export type WithdrawalRule = (status: RegistrationStatus) => RegistrationDecision;

/** Pure: decides from the status and the number of active enrolments whether it may be erased (decideErasure). Runs under the row lock. */
export type ErasureRule = (facts: { status: RegistrationStatus; activeEnrolments: number }) => RegistrationDecision;

/**
 * What a confirmation can reach while its transaction is open. Badges are written here, so a confirmation and the badges it
 * issues commit together or not at all.
 */
interface ConfirmationUnit {
  /** The people the registration names as campers: active, with the camper role, matching the camper's name and birth date. */
  campers(): Promise<string[]>;
  /** The badge repository inside the same transaction. Pass it to the credentials service. */
  credentials: CredentialRepository;
}

/** The work a confirmation runs inside its transaction. Its result is returned to the caller. */
export type ConfirmationWork<T> = (unit: ConfirmationUnit) => Promise<T>;

/**
 * Storage for registration forms and submissions. Callers decide whether something may happen (permissions, rules in
 * @buxa/domain); implementations persist it and audit it in the same transaction. Every method is scoped to the actor's camp.
 * A registration's sessions are derived from its places (registration_classes to sessions to classes); registration_sessions is no
 * longer written.
 */
export interface RegistrationRepository {
  listForms(userId: string, orgId: string): Promise<RegistrationForm[]>;
  getForm(userId: string, orgId: string, formId: string): Promise<RegistrationForm | null>;
  /** The published definitions of a form, or null when the form is missing or never published. */
  getPublishedVersion(userId: string, orgId: string, formId: string): Promise<PublishedVersion | null>;
  /** Audits `registration_form.create`. Throws RegistrationSessionNotFoundError for a session outside the camp. */
  /** Files in `files` are attached to the new form in the same transaction. Audits `registration_form.file_add` for each. */
  createForm(actor: Actor, input: RegistrationFormWrite, files: readonly StoredFileInput[]): Promise<RegistrationForm>;
  /** Removes an attachment of a form. Audits `registration_form.file_remove`. Throws RegistrationFileNotFoundError. */
  removeFormFile(actor: Actor, formId: string, fileId: string): Promise<void>;
  /**
   * Locks the form, counts the registrations that name it, checks the rule and, on allow, deletes the form with its versions, its
   * covered sessions and its attachments. Audits `registration_form.delete` in the same transaction. Throws
   * RegistrationFormNotFoundError, or RegistrationRefusedError (form_has_registrations) with nothing written.
   */
  deleteForm(actor: Actor, formId: string, rule: FormDeletionRule): Promise<void>;
  /**
   * A form attachment, only when its form covers `sessionId` (the session the family is registering for). Null otherwise: a file of
   * another camp, of another form or for a session the form does not cover.
   */
  formFileDownload(userId: string, orgId: string, fileId: string, sessionId: string): Promise<FileDownload | null>;
  /** A document a family sent, or null when the file is not in this camp. */
  documentDownload(userId: string, orgId: string, fileId: string): Promise<FileDownload | null>;
  /**
   * Sets a document's review, and the status in the answer that names it, in one statement. Audits `registration.document_review`.
   * Throws RegistrationFileNotFoundError.
   */
  setDocumentReview(actor: Actor, fileId: string, status: DocumentReviewStatus): Promise<void>;
  /** Audits `registration_form.update`. Throws RegistrationFormNotFoundError or RegistrationSessionNotFoundError. */
  updateForm(
    actor: Actor,
    formId: string,
    input: RegistrationFormWrite,
    files: readonly StoredFileInput[],
  ): Promise<RegistrationForm>;
  /** Freezes the draft as the next version. Audits `registration_form.publish`. Throws RegistrationFormNotFoundError. */
  publishForm(actor: Actor, formId: string): Promise<RegistrationForm>;
  /**
   * The classes (series) of the camp's sessions among `sessionIds`, each with its session. A session outside the camp is simply absent.
   * Only a series with an active day and no flagged day is listed: the one a child may be placed in.
   */
  classesInSessions(userId: string, orgId: string, sessionIds: readonly string[]): Promise<ClassLookup[]>;
  /**
   * What a preview of placement reads, without locks: the classes of `sessionIds` with their seats taken, and the busy days of
   * `camperIds` (their places in the camp). The submission reads the same facts under the row locks.
   */
  placementStock(
    userId: string,
    orgId: string,
    sessionIds: readonly string[],
    camperIds: readonly string[],
  ): Promise<PlacementStock>;
  /** Throws RegistrationFormNotFoundError. */
  listSubmissions(userId: string, orgId: string, formId: string): Promise<RegistrationRow[]>;
  /**
   * Checks the rule inside the transaction, purchases the sessions, locks the classes of the sessions and the children (in id order),
   * gathers the facts and runs `place` on them, then writes each planned place (a seat hold or a waitlist place), the documents and
   * `registration.submit`. A refusal (from either rule) throws RegistrationRefusedError and writes nothing.
   * Throws RegistrationFormNotFoundError.
   */
  submit(
    actor: Actor,
    registration: NewRegistration,
    rule: RegistrationRule,
    place: PlacementRule,
  ): Promise<SubmittedRegistration>;
  /**
   * Records a child-and-class place for a registration. Its payment is recorded by hand (unpaid, or paid with a note). Audits
   * `registration.payment`. Throws RegistrationClassNotFoundError when the place is not in this camp.
   */
  recordPayment(
    actor: Actor,
    registrationClassId: string,
    input: { paid: boolean; note: string | null },
  ): Promise<void>;
  /**
   * Locks the registration, checks the rule on its status and, on allow, sets it confirmed, audits `registration.confirm` and then
   * runs `work` in the same transaction. On refuse it throws RegistrationRefusedError and writes nothing. Throws
   * RegistrationNotFoundError. Returns what `work` returns.
   */
  confirm<T>(actor: Actor, registrationId: string, rule: ConfirmationRule, work: ConfirmationWork<T>): Promise<T>;
  /**
   * Locks the registration, checks the rule on its status and, on allow, releases its holds, cancels its enrolments (the existing
   * cancel path, so the waitlist moves up) and marks it withdrawn. The record and its answers stay. Audits `registration.withdraw`.
   * Throws RegistrationNotFoundError, or RegistrationRefusedError.
   */
  withdraw(actor: Actor, registrationId: string, rule: WithdrawalRule): Promise<void>;
  /** Hides a registration from lists (`archived` true) or brings it back. It is kept. Audits `registration.archive` or `registration.unarchive`. Throws RegistrationNotFoundError. */
  setArchived(actor: Actor, registrationId: string, archived: boolean): Promise<void>;
  /**
   * Erases a registration and all its answers. Checks the rule first (a confirmed registration with enrolments is refused:
   * withdraw it first). Audits `registration.delete` without personal data. Throws RegistrationNotFoundError, or RegistrationRefusedError.
   */
  erase(actor: Actor, registrationId: string, rule: ErasureRule): Promise<void>;
}

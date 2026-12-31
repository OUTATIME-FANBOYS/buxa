import { DocumentAnswerSchema } from '@buxa/contracts';
import { dataContext, type DataCipher } from '../shared/crypto/envelope';
import type { NewRegistration } from './RegistrationRepository';

/*
 * How a registration's answers are stored. What a family typed is sealed in `answers_sealed`. `answers` keeps only the document
 * references ({ fileId, status }), which hold nothing about the child and which buxa_set_document_review_v1 updates.
 */
type Answers = NewRegistration['answers'];

export function sealAnswers(
  cipher: DataCipher,
  orgId: string,
  registrationId: string,
  answers: Answers,
): { plain: string; sealed: Buffer } {
  const documents: Answers['custom'] = {};
  const typed: Answers['custom'] = {};
  for (const [key, value] of Object.entries(answers.custom)) {
    (DocumentAnswerSchema.safeParse(value).success ? documents : typed)[key] = value;
  }
  const body = JSON.stringify({ standard: answers.standard, custom: typed });

  return {
    plain: JSON.stringify({ custom: documents }),
    sealed: cipher.seal(Buffer.from(body), dataContext('registrations', orgId, registrationId)),
  };
}

export interface StoredAnswerColumns {
  id: string;
  org_id: string;
  answers: unknown;
  answers_sealed: Buffer | null;
}

/** The answers of one row, whole again. A row written without a sealed part (before migration 0013) is read as it is. */
export function openAnswers(cipher: DataCipher, row: StoredAnswerColumns): unknown {
  if (row.answers_sealed === null) {
    return row.answers;
  }
  const opened = cipher.open(row.answers_sealed, dataContext('registrations', row.org_id, row.id));
  const typed = JSON.parse(opened.toString('utf8')) as Answers;
  const documents = (row.answers as Partial<Answers>).custom;

  return { standard: typed.standard, custom: { ...typed.custom, ...documents } };
}

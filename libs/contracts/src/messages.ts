import { z } from 'zod';
import { MESSAGE_ROLE_AUDIENCES } from '@buxa/domain';

/*
 * A camp message as an admin or owner writes it (phase 6, home dashboards). Plain text only: no HTML, no markup. The limits match the
 * database (migration 0035): a title of 1 to 120 characters on one line, a body of 1 to 2000 characters.
 */

const PLAIN_TEXT_REFUSAL = 'Plain text only: remove the < and > characters';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CampMessageTitleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title')
  .max(120, 'Keep the title under 120 characters')
  .refine(value => !/[\r\n]/.test(value), 'Keep the title on one line')
  .refine(value => !/[<>]/.test(value), PLAIN_TEXT_REFUSAL);

export const CampMessageBodySchema = z
  .string()
  .trim()
  .min(1, 'Enter a message')
  .max(2000, 'Keep the message under 2000 characters')
  .refine(value => !/[<>]/.test(value), PLAIN_TEXT_REFUSAL);

export const CampMessageAudienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), value: z.enum(MESSAGE_ROLE_AUDIENCES, { message: 'Choose who this is for' }) }),
  z.object({
    kind: z.literal('class'),
    value: z.string().regex(UUID, 'Choose a class'),
  }),
]);

export const PostCampMessageInputSchema = z.object({
  title: CampMessageTitleSchema,
  body: CampMessageBodySchema,
  audience: CampMessageAudienceSchema,
});
export type PostCampMessageInput = z.infer<typeof PostCampMessageInputSchema>;

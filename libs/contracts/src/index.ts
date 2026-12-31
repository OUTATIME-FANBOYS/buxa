/**
 * The shapes the API and the web app agree on. Each is a zod schema, so the server validates what it
 * receives, the client validates what it gets back, and the TypeScript types come from the same source.
 */
import { z } from 'zod';
import {
  FAMILY_GAPS,
  CLOCK_FORMATS,
  HOLD_MINUTES_MAX,
  HOLD_MINUTES_MIN,
  ORG_ACCESS_KEYS,
  SEAT_HOLD_MINUTES,
  SLUG_HINT,
  isSlug,
  isTimeZone,
} from '@buxa/domain';

export const RoleSchema = z.enum(ORG_ACCESS_KEYS);
export const ClockFormatSchema = z.enum(CLOCK_FORMATS);
export type ClockFormat = z.infer<typeof ClockFormatSchema>;

/**
 * The signed-in person. `name` is the full name; `firstName` and `lastName` are its split (the first word, and the rest).
 * `clockFormat` is the person's own 12-hour or 24-hour choice, or null to follow the browser.
 */
export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  firstName: z.string(),
  lastName: z.string().nullable(),
  clockFormat: ClockFormatSchema.nullable(),
});
export type User = z.infer<typeof UserSchema>;

export const MembershipSchema = z.object({ orgId: z.string(), role: RoleSchema, name: z.string(), slug: z.string() });
export type Membership = z.infer<typeof MembershipSchema>;

export const MeSchema = z.object({ user: UserSchema, orgs: z.array(MembershipSchema) });
export type Me = z.infer<typeof MeSchema>;

export const OrgSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  createdAt: z.string(),
  memberCount: z.number().int(),
  timezone: z.string(),
  /** How long a seat hold lasts for this camp, in minutes, or null for the default (15). */
  holdMinutes: z.number().int().nullable(),
});
export type Org = z.infer<typeof OrgSchema>;

export const OrgSummarySchema = z.object({ id: z.string(), name: z.string(), slug: z.string() });
export type OrgSummary = z.infer<typeof OrgSummarySchema>;

export const CreatedOrgSchema = OrgSummarySchema.extend({ role: RoleSchema });
export type CreatedOrg = z.infer<typeof CreatedOrgSchema>;

/** `email` is null unless the reader is an admin or above (members:read_contact). */
export const MemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  role: RoleSchema,
  /** True when this member's person holds the instructor role (the instructor view, with viewer access). */
  instructor: z.boolean(),
  /** The person roles this member's person holds in the camp (guardian, instructor, ...), or none when they have no person record. */
  personRoles: z.array(z.string()),
  /** This member's person record in the camp, or null when none is linked to the login. */
  personId: z.string().nullable(),
  /** What is still missing before this member can open the camp's family portal (familyGaps). Empty when they can. */
  familyMissing: z.array(z.enum(FAMILY_GAPS)),
  /** When the team access ends (an ISO instant), or null for no expiry. */
  expiresAt: z.string().nullable(),
});
export type Member = z.infer<typeof MemberSchema>;
export const MembersSchema = z.object({ members: z.array(MemberSchema) });
export type Members = z.infer<typeof MembersSchema>;

/** What a client may send. */
const NameSchema = z.string().trim().min(1, 'Enter a camp name.').max(120);
/** A camp's IANA zone. It must be a zone the runtime lists (isTimeZone): free text and aliases are refused. */
export const TimeZoneSchema = z.string().refine(isTimeZone, 'Choose a valid time zone.');
/** A camp is created with the zone of the browser that made it. A missing or unknown zone is refused. */
export const NewOrgInputSchema = z.object({
  name: NameSchema,
  slug: z.string().refine(isSlug, SLUG_HINT),
  timezone: TimeZoneSchema,
});
export type NewOrgInput = z.infer<typeof NewOrgInputSchema>;
/** The camp's name only. The zone changes through TimeZoneInputSchema, so every change is audited as camp.timezone_change. */
export const OrgPatchInputSchema = z.object({ name: NameSchema });
export type OrgPatchInput = z.infer<typeof OrgPatchInputSchema>;
/** The camp's time zone, from the camp settings form (org:update). */
export const TimeZoneInputSchema = z.object({ timezone: TimeZoneSchema });
export type TimeZoneInput = z.infer<typeof TimeZoneInputSchema>;

/**
 * The seat hold length from the camp settings form, as the field posts it. An empty field means the default (null, 15 minutes).
 * Anything else must be a whole number of minutes from 5 to 60.
 */
export const HoldLengthInputSchema = z.object({
  holdMinutes: z
    .string()
    .trim()
    .transform((raw, ctx) => {
      if (raw === '') {
        return null;
      }
      const minutes = Number(raw);
      if (!/^\d+$/.test(raw) || minutes < HOLD_MINUTES_MIN || minutes > HOLD_MINUTES_MAX) {
        ctx.addIssue({
          code: 'custom',
          message: `Enter a whole number from ${HOLD_MINUTES_MIN} to ${HOLD_MINUTES_MAX}, or leave it empty for the default of ${SEAT_HOLD_MINUTES}.`,
        });

        return z.NEVER;
      }

      return minutes;
    }),
});
export type HoldLengthInput = z.output<typeof HoldLengthInputSchema>;

/** The signed-in person's first and last name, from the Update display name dialog. The first name is required. */
export const ProfileInputSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, 'Enter your first name.')
    .max(60, 'Keep your first name to 60 characters or fewer.'),
  lastName: z
    .string()
    .trim()
    .max(60, 'Keep your last name to 60 characters or fewer.')
    .default('')
    .transform(v => v || null),
});
export type ProfileInput = z.input<typeof ProfileInputSchema>;

/** The person's own 12-hour or 24-hour clock, saved from the account menu or from Settings. */
export const TimeFormatInputSchema = z.object({ clockFormat: ClockFormatSchema });
export type TimeFormatInput = z.infer<typeof TimeFormatInputSchema>;

/** A single name, used by the admin rename of a camp member. */
export const ProfileNameInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(60, 'Keep your name to 60 characters or fewer.'),
});
export type ProfileNameInput = z.infer<typeof ProfileNameInputSchema>;

/** Camp archive and delete. Both are owner only. Delete needs the camp's exact name, capitals included. */
export const ArchiveCampInputSchema = z.object({ orgId: z.string().uuid() });
export type ArchiveCampInput = z.infer<typeof ArchiveCampInputSchema>;
export const DeleteCampInputSchema = z.object({ orgId: z.string().uuid(), confirmName: z.string() });
export type DeleteCampInput = z.infer<typeof DeleteCampInputSchema>;

/** Unarchive an archived camp (owner only). It makes the camp active again; its data is unchanged. */
export const UnarchiveCampInputSchema = z.object({ orgId: z.string().uuid() });
export type UnarchiveCampInput = z.infer<typeof UnarchiveCampInputSchema>;

/** `{ ok: true }` on success; `{ ok: false, message }` with a message safe to show when the camp could not be changed. */
export const CampResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export type CampResult = z.infer<typeof CampResultSchema>;

/** An archived camp the signed-in person belongs to. Read-only, except that its owner may unarchive or delete it; `role` says which. */
export const ArchivedCampSchema = z.object({
  id: z.string(),
  name: z.string(),
  archivedAt: z.string(),
  role: RoleSchema,
});
export type ArchivedCamp = z.infer<typeof ArchivedCampSchema>;
export const ArchivedCampsSchema = z.array(ArchivedCampSchema);
export type ArchivedCamps = z.infer<typeof ArchivedCampsSchema>;

export const ErrorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), requestId: z.string().optional() }),
});

export * from './contact';
export * from './people';
export * from './attendance';
export * from './classes';
export * from './registration';
export * from './invites';
export * from './groups';
export * from './gate';
export * from './kanban';

/** A role change from Team access (Manage access). The role is one of the camp's permission roles. */
export const ChangeMemberRoleInputSchema = z.object({
  userId: z.string().uuid('Choose a person.'),
  role: z.enum(ORG_ACCESS_KEYS, { message: 'Choose a role.' }),
});
export type ChangeMemberRoleInput = z.infer<typeof ChangeMemberRoleInputSchema>;

/** A YYYY-MM-DD day that really exists (2026-02-30 is refused). Access ends at the start of that day, in UTC. */
const ExpiresOnSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid date.')
  .refine(day => {
    const parsed = new Date(`${day}T00:00:00.000Z`);

    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
  }, 'Choose a valid date.');

/** Team access expiry from Manage access: set a day, or clear it (no expiry). */
export const SetMemberExpiryInputSchema = z.discriminatedUnion('intent', [
  z.object({ userId: z.string().uuid('Choose a person.'), intent: z.literal('set'), expiresOn: ExpiresOnSchema }),
  z.object({ userId: z.string().uuid('Choose a person.'), intent: z.literal('clear') }),
]);
export type SetMemberExpiryInput = z.infer<typeof SetMemberExpiryInputSchema>;

/** Team access: take one person out of the camp. */
export const RemoveMemberInputSchema = z.object({ userId: z.string().uuid('Choose a person.') });
export type RemoveMemberInput = z.infer<typeof RemoveMemberInputSchema>;
export * from './assistant';

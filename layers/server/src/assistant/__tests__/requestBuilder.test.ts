import { describe, expect, it } from 'vitest';
import { buildModelRequest, redactText, SYSTEM_INSTRUCTIONS } from '../requestBuilder';

/**
 * Exit test (docs/specs/agents.md, Exit tests): a fixture with child, guardian, medical, check-in and registration data produces a
 * request with none of those values. The fixture is shaped like a class and a task row with those records attached.
 */
const CHILD = 'Ada Lovelace';
const CHILD_DOB = '2016-03-01';
const GUARDIAN = 'Grace Hopper';
const GUARDIAN_EMAIL = 'grace.hopper@family.example';
const GUARDIAN_PHONE = '+61 400 123 987';
const MEDICAL = 'Severe peanut allergy, carries EpiPen';
const CHECK_IN = '2027-07-05T23:17:42.000Z';
const REGISTRATION_FILE = 'ada-lovelace-medical-form.pdf';

const classRowWithChildRecords = {
  id: '00000000-0000-4000-8000-00000000c001',
  sessionId: '00000000-0000-4000-8000-00000000d001',
  sessionName: 'Winter camp',
  name: 'Watercolour',
  ageRange: { minAge: 5, maxAge: 8 },
  capacity: 10,
  startsAt: '2027-07-05T01:00:00.000Z',
  endsAt: '2027-07-05T03:00:00.000Z',
  location: 'Room 2',
  instructorIds: ['00000000-0000-4000-8000-00000000e001'],
  instructors: [{ id: '00000000-0000-4000-8000-00000000e001', name: 'Maya Teacher', phone: '+61 400 555 000' }],
  seatsTaken: 1,
  roster: [
    {
      camperName: CHILD,
      dateOfBirth: CHILD_DOB,
      guardian: { name: GUARDIAN, email: GUARDIAN_EMAIL, phone: GUARDIAN_PHONE },
    },
  ],
  medicalNotes: MEDICAL,
  checkIns: [{ checkedInAt: CHECK_IN, by: 'gate' }],
  registrationFiles: [{ filename: REGISTRATION_FILE }],
  emergencyContact: GUARDIAN_PHONE,
};

const taskRowWithChildRecords = {
  id: '00000000-0000-4000-8000-00000000f001',
  version: 2,
  boardId: '00000000-0000-4000-8000-00000000b001',
  columnId: '00000000-0000-4000-8000-00000000a001',
  title: 'Call the family about the bus',
  description: 'Ring the family before Friday about the bus times.',
  priority: 'high',
  assigneeId: null,
  start: null,
  due: '2027-07-04',
  archived: false,
  subtasks: [{ title: MEDICAL }],
  comments: [{ body: REGISTRATION_FILE }],
  createdBy: '00000000-0000-4000-8000-00000000c999',
};

const SENSITIVE = [CHILD, CHILD_DOB, GUARDIAN, GUARDIAN_EMAIL, GUARDIAN_PHONE, MEDICAL, CHECK_IN, REGISTRATION_FILE];

describe('request builder: children, guardians, medical notes, check-ins and registration files never reach the model', () => {
  it('builds a request from a fixture holding those values and none of them appear in it', () => {
    const request = buildModelRequest({
      request: 'list classes and tasks',
      results: [
        { tool: 'classes.list', raw: [classRowWithChildRecords] },
        { tool: 'tasks.list', raw: [taskRowWithChildRecords] },
      ],
    });
    const serialised = JSON.stringify(request);

    for (const value of SENSITIVE) {
      expect(serialised).not.toContain(value);
    }
  });

  it('keeps the fields a person needs to plan the day (names, times, locations, ages, titles, dates)', () => {
    const request = buildModelRequest({
      request: 'list classes',
      results: [{ tool: 'classes.list', raw: [classRowWithChildRecords] }],
    });
    const [row] = request.results[0]?.data ?? [];

    expect(row).toMatchObject({ name: 'Watercolour', location: 'Room 2', capacity: 10, sessionName: 'Winter camp' });
    expect(request.results[0]?.data[0]).toHaveProperty('instructors', [
      { id: classRowWithChildRecords.instructors[0]?.id, name: 'Maya Teacher' },
    ]);
  });

  it('drops a sensitive field even if a service starts returning it under a new name', () => {
    const request = buildModelRequest({
      request: 'show task',
      results: [
        {
          tool: 'tasks.get',
          raw: [{ ...taskRowWithChildRecords, guardianPhone: GUARDIAN_PHONE, medicalNotes: MEDICAL }],
        },
      ],
    });

    expect(JSON.stringify(request)).not.toContain(GUARDIAN_PHONE);
    expect(JSON.stringify(request)).not.toContain(MEDICAL);
  });

  it('redacts email addresses in text the camp typed', () => {
    expect(redactText('write to grace.hopper@family.example today')).toBe('write to [email removed] today');
  });

  it('sends the fixed instructions, and the results apart from the request', () => {
    const request = buildModelRequest({
      request: 'list tasks',
      results: [{ tool: 'tasks.list', raw: [taskRowWithChildRecords] }],
    });

    expect(request.system).toBe(SYSTEM_INSTRUCTIONS);
    expect(request.request).toBe('list tasks');
    expect(request.results).toHaveLength(1);
  });
});

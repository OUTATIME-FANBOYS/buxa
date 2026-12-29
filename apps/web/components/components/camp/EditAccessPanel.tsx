'use client';

import { useState } from 'react';
import type { Member } from '@buxa/contracts';
import type { MemberOption } from '@buxa/domain';
import { ROLE_LABEL, abilitiesFor, expiryDay, fmt, roleAllows } from '@buxa/shared';
import { firstNameOf } from '@buxa/shared/names';
import { Button, DatePicker, Icon } from '@/components/atoms';
import { Avatar } from '@/components/elements';
import { Dialog } from '@/components/components/shared';
import { RoleControl, dayFromToday, useMemberExpiry } from './AccessControls';
import { RemoveMemberSection } from './RemoveMemberSection';
import { TeacherOptionToggle } from './TeacherOptionToggle';

/** One teacher option a reader may switch for this person (check-in and check-out, or project boards), and whether it is on. */
export interface PanelOption {
  option: MemberOption;
  label: string;
  on: boolean;
}

/** The sensitive data each access level includes. It follows the role, so the panel shows it and does not let it be switched. */
const SENSITIVE: readonly {
  action: 'people:read_child_details' | 'people:read_contact';
  label: string;
  hint: string;
}[] = [
  { action: 'people:read_child_details', label: 'Child details', hint: 'Allergies and medical notes' },
  { action: 'people:read_contact', label: 'Contact details', hint: 'Parent phone numbers and emergency contacts' },
];

const SECTION = 'buxa:grid buxa:gap-[var(--s3)] buxa:content-start';
const HEADING = 'buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]';
const HINT = 'buxa:text-[length:var(--fs-xs,12px)] buxa:text-[var(--text-3)]';

/**
 * Everything the panel shows for one person: their role and what it allows, the sensitive data the role includes, any teacher
 * options, and when their access ends. Each change saves as it is made, the same as in the table. `startWithDatePicker` opens the date
 * field at once, for a person who chose "Pick a date…" in the table menu.
 */
export function EditAccessBody({
  member,
  options,
  startWithDatePicker = false,
}: {
  member: Member;
  options: readonly PanelOption[];
  startWithDatePicker?: boolean;
}) {
  const { save, pending, state } = useMemberExpiry(member);
  const [pickerOpen, setPickerOpen] = useState(startWithDatePicker);
  const [pickedDay, setPickedDay] = useState<string | null>(member.expiresAt ? expiryDay(member.expiresAt) : null);
  const firstName = firstNameOf(member.name);
  const today = dayFromToday(0);
  const teaching = member.role === 'viewer' && member.instructor === true;

  const chip = (label: string, selected: boolean, onClick: () => void) => (
    <Button
      key={label}
      type="button"
      size="sm"
      variant={selected ? 'primary' : 'glass'}
      disabled={pending}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  return (
    <div className="buxa:grid buxa:gap-[var(--s5)]">
      <div className="buxa:flex buxa:items-center buxa:gap-[var(--s3)]">
        <Avatar user={{ name: member.name }} size={40} />
        <div className="buxa:grid">
          <span className="buxa:font-semibold">{member.name}</span>
          {member.email && <span className={HINT}>{member.email}</span>}
        </div>
      </div>

      <section className={SECTION} aria-label="Role">
        <span className={HEADING}>Role</span>
        <RoleControl member={member} isYou={false} />
        <ul className="buxa:m-0! buxa:grid buxa:list-none buxa:gap-[var(--s3)] buxa:rounded-[var(--r-2)] buxa:border buxa:border-[var(--line)] buxa:p-[var(--s4)]!">
          {abilitiesFor(member.role, teaching).map(ability => (
            <li key={ability.label} className="buxa:flex buxa:items-center buxa:gap-[var(--s3)]">
              <Icon
                name={ability.allowed ? 'check' : 'x'}
                size={14}
                className={ability.allowed ? 'buxa:text-[var(--ok)]' : 'buxa:text-[var(--text-3)]'}
              />
              <span className={ability.allowed ? '' : 'buxa:text-[var(--text-3)]'}>{ability.label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={SECTION} aria-label="Sensitive data">
        <span className={HEADING}>Sensitive data</span>
        {SENSITIVE.map(item => {
          const included = roleAllows(member.role, item.action, teaching);

          return (
            <div key={item.action} className="buxa:flex buxa:items-start buxa:justify-between buxa:gap-[var(--s3)]">
              <div className="buxa:grid">
                <span className="buxa:font-semibold">{item.label}</span>
                <span className={HINT}>{item.hint}</span>
              </div>
              <span className={included ? 'buxa:text-[var(--ok)]' : 'buxa:text-[var(--text-3)]'}>
                {included ? 'Included' : 'Not included'}
              </span>
            </div>
          );
        })}
        <span className={HINT}>This follows the {ROLE_LABEL[member.role]} role. To change it, change the role.</span>
      </section>

      {options.length > 0 && (
        <section className={SECTION} aria-label="Teaching options">
          <span className={HEADING}>Teaching options</span>
          {options.map(item => (
            <div key={item.option} className="buxa:flex buxa:items-center buxa:justify-between buxa:gap-[var(--s3)]">
              <span>{item.label}</span>
              <TeacherOptionToggle
                userId={member.id}
                option={item.option}
                label={item.label}
                firstName={firstName}
                on={item.on}
              />
            </div>
          ))}
        </section>
      )}

      <section className={SECTION} aria-label="Access ends">
        <span className={HEADING}>Access ends</span>
        <div className="buxa:flex buxa:flex-wrap buxa:gap-[var(--s2)]">
          {chip('Never', !pickerOpen && !member.expiresAt, () => {
            setPickerOpen(false);
            save('clear');
          })}
          {chip('In 30 days', false, () => {
            setPickerOpen(false);
            save('set', dayFromToday(30));
          })}
          {chip('In 90 days', false, () => {
            setPickerOpen(false);
            save('set', dayFromToday(90));
          })}
          {chip('Pick a date…', pickerOpen, () => setPickerOpen(true))}
        </div>
        {pickerOpen && (
          <DatePicker
            compact
            label={`Pick an end date for ${firstName}`}
            value={pickedDay}
            minValue={today}
            onChange={day => {
              setPickedDay(day);
              // The date saves as it is picked. A half-typed year (0002, 0202) is not a date to save, so wait for one from today on.
              if (day !== null && day >= today) {
                save('set', day);
              }
            }}
            isDisabled={pending}
          />
        )}
        <span className={HINT}>
          {member.expiresAt
            ? `${firstName} will lose access on ${fmt(expiryDay(member.expiresAt), true)}. You can change this any time.`
            : `${firstName} keeps access until you change it.`}
        </span>
        {state.status === 'error' && (
          <span role="alert" className="field-error">
            {state.message}
          </span>
        )}
      </section>
    </div>
  );
}

/** The edit popup over Team access. Changes save as they are made, so the one footer button is Done. Removing is at the end. */
export function EditAccessPanel({
  member,
  options,
  startWithDatePicker,
  onClose,
}: {
  member: Member;
  options: readonly PanelOption[];
  startWithDatePicker: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      title="Edit access"
      onClose={onClose}
      footer={
        <Button type="button" variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="buxa:grid buxa:gap-[var(--s5)]">
        <EditAccessBody member={member} options={options} startWithDatePicker={startWithDatePicker} />
        <RemoveMemberSection member={member} />
      </div>
    </Dialog>
  );
}

'use client';

import { useState } from 'react';
import type { Member } from '@buxa/contracts';
import type { MemberOption } from '@buxa/domain';
import { Button } from '@/components/atoms';
import { PageHeader } from '@/components/components/shared';
import { MembersTable } from './MembersTable';

/**
 * Team access. The Manage access button turns on the role dropdowns and expiry dates in the table itself, so there is no second
 * page. Turning it off again leaves the table read-only. Only a reader who may change roles is given the button (see Members).
 */
export function TeamAccess({
  members,
  subtitle,
  showEmail,
  teacherOptions,
  canManage,
  currentUserId,
  familyPortalOn,
}: {
  members: readonly Member[];
  subtitle: string;
  showEmail: boolean;
  teacherOptions: readonly { userId: string; option: MemberOption; on: boolean }[];
  canManage: boolean;
  currentUserId: string;
  familyPortalOn?: boolean;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <>
      <PageHeader
        title="Team access"
        subtitle={subtitle}
        actions={
          canManage ? (
            <Button
              variant={editing ? 'glass' : 'primary'}
              size="header"
              icon={editing ? undefined : 'settings'}
              onClick={() => setEditing(on => !on)}
            >
              {editing ? 'Done' : 'Manage access'}
            </Button>
          ) : undefined
        }
      />
      <MembersTable
        members={members}
        showEmail={showEmail}
        familyPortalOn={familyPortalOn}
        teacherOptions={teacherOptions}
        manage={canManage && editing ? { currentUserId } : undefined}
      />
    </>
  );
}

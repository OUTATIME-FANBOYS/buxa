import { CAMP_ROLES, CAMP_ROLE_LABELS } from '@buxa/domain';
import { ROUTES } from '@/config/routes';
import { SEARCH_COOKIES } from '@/config/search';
import type { ListParams } from '@buxa/shared';
import { SearchField, Select } from '@/components/atoms';
import { LiveSearchForm } from './LiveSearchForm';

/** Name and role (`?role=`; the name is not put in the address). The list updates as they change. */
export function PeopleSearch({ params }: { params: ListParams }) {
  return (
    <LiveSearchForm
      action={ROUTES.people}
      cookie={SEARCH_COOKIES.people}
      className="form-row people-search buxa:flex buxa:flex-wrap buxa:gap-[var(--s3)] buxa:items-center buxa:[&>.field]:flex-[0_1_220px] buxa:[&>.field]:min-w-0"
    >
      <SearchField
        className="search-local search-expand"
        aria-label="Search by name"
        placeholder="Search by name"
        name="q"
        defaultValue={params.q}
        maxLength={80}
        autoComplete="off"
      />
      <Select
        label="Role"
        hideLabel
        name="role"
        defaultValue={params.role ?? ''}
        options={[
          { value: '', label: 'All roles' },
          ...CAMP_ROLES.map(role => ({ value: role, label: CAMP_ROLE_LABELS[role] })),
        ]}
      />
    </LiveSearchForm>
  );
}

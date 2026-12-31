import { SearchField, Button } from '@/components/atoms';
import { SEARCH_COOKIES } from '@/config/search';
import { LiveSearchForm } from '../LiveSearchForm';

interface PersonFinderProps {
  /** The page the search goes to (a household's page, when linking into it). */
  action: string;
  query: string;
}

/**
 * A search of the camp by name for someone to link. The name is not put in the address. The search is capped by the service,
 * so a short name is the way to find someone on a large camp.
 */
export function PersonFinder({ action, query }: PersonFinderProps) {
  return (
    <LiveSearchForm
      action={action}
      cookie={SEARCH_COOKIES.household}
      className="form-row buxa:flex buxa:flex-wrap buxa:gap-[var(--s3)] buxa:items-end buxa:[&>.field]:flex-[1_1_180px] buxa:[&>.field]:min-w-0 buxa:[&>.button]:flex-none buxa:[&>a.button]:flex-none"
    >
      <SearchField label="Find someone by name" name="q" defaultValue={query} maxLength={80} autoComplete="off" />
      <Button type="submit" iconOnly icon="search" aria-label="Search people by name" />
    </LiveSearchForm>
  );
}

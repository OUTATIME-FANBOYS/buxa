import { Button } from '@/components/atoms';

/*
 * Attachments on a task, shown on new and saved tasks. The file upload is not built yet, so the control is disabled and says so.
 * When uploads exist, this becomes the real list and picker; the place it sits in the drawer does not change.
 */
export function AttachmentsPlaceholder() {
  return (
    <section className="stack" aria-label="Attachments">
      <span className="field-label">Attachments</span>
      <div className="row">
        <Button variant="ghost" size="sm" icon="plus" disabled>
          Add file
        </Button>
        <span className="field-hint">Not yet implemented</span>
      </div>
    </section>
  );
}

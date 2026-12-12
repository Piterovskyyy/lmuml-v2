import { fieldErrorId, type AccountField, type AccountFieldIssue } from "../account-field";

export function AccountFieldError({
  field,
  issue,
}: {
  field: AccountField;
  issue: AccountFieldIssue | null;
}) {
  if (issue?.field !== field) return null;
  return (
    <p id={fieldErrorId(field)} className="player-account-field-error" role="alert">
      {issue.message}
    </p>
  );
}

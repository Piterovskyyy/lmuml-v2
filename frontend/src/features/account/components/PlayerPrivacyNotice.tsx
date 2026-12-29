import { Checkbox } from "@/components/ui/checkbox";
import { AccountField, fieldAria, type AccountFieldIssue } from "../account-field";
import { AccountFieldError } from "./AccountFieldError";
import { PrivacyPolicy } from "./PrivacyPolicy";

export function PlayerPrivacyNotice({
  disabled,
  issue,
}: {
  disabled: boolean;
  issue: AccountFieldIssue | null;
}) {
  return (
    <div className="player-privacy-notice">
      <label>
        <Checkbox
          name={AccountField.PrivacyNotice}
          required
          disabled={disabled}
          {...fieldAria(AccountField.PrivacyNotice, issue)}
        />
        Potwierdzam zapoznanie się z polityką prywatności.
      </label>
      <AccountFieldError field={AccountField.PrivacyNotice} issue={issue} />
      <PrivacyPolicy />
    </div>
  );
}

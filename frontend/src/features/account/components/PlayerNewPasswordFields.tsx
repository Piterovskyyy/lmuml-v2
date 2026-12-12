import { useId } from "react";
import { AccountField, fieldAria, type AccountFieldIssue } from "../account-field";
import { maximumPasswordLength, passwordLengthHint } from "../password-policy";
import { AccountFieldError } from "./AccountFieldError";
import { PlayerPasswordInput } from "./PlayerPasswordInput";

export function PlayerNewPasswordFields({
  disabled,
  issue,
}: {
  disabled: boolean;
  issue: AccountFieldIssue | null;
}) {
  const fieldId = useId();

  return (
    <>
      <div className="player-account-field">
        <label htmlFor={`${fieldId}-new`}>Nowe hasło</label>
        <PlayerPasswordInput
          id={`${fieldId}-new`}
          name={AccountField.NewPassword}
          describedPassword="nowe hasło"
          autoComplete="new-password"
          maxLength={maximumPasswordLength * 2}
          {...fieldAria(AccountField.NewPassword, issue, `${fieldId}-hint`)}
          required
          disabled={disabled}
        />
        <p id={`${fieldId}-hint`}>{passwordLengthHint}</p>
        <AccountFieldError field={AccountField.NewPassword} issue={issue} />
      </div>
      <div className="player-account-field">
        <label htmlFor={`${fieldId}-repeat`}>Powtórz nowe hasło</label>
        <PlayerPasswordInput
          id={`${fieldId}-repeat`}
          name={AccountField.RepeatPassword}
          describedPassword="powtórzone hasło"
          autoComplete="new-password"
          maxLength={maximumPasswordLength * 2}
          {...fieldAria(AccountField.RepeatPassword, issue)}
          required
          disabled={disabled}
        />
        <AccountFieldError field={AccountField.RepeatPassword} issue={issue} />
      </div>
    </>
  );
}

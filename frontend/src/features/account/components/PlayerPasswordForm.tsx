import { useState, type FormEventHandler } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccountField, fieldAria, type AccountFormFeedback } from "../account-field";
import { passwordSubmitLabels } from "../account-presentation";
import { maximumPasswordLength } from "../password-policy";
import { AccountFieldError } from "./AccountFieldError";
import { PlayerNewPasswordFields } from "./PlayerNewPasswordFields";
import { PlayerPasswordInput } from "./PlayerPasswordInput";

type PlayerPasswordFormProps = AccountFormFeedback & {
  email: string;
  disabled: boolean;
  saving: boolean;
  onSave: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
};

export function PlayerPasswordForm({
  email,
  disabled,
  saving,
  onSave,
  onClose,
  formRef,
  issue,
  onChange,
}: PlayerPasswordFormProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-expanded={open}
        aria-controls={open ? "player-password-form" : undefined}
        onClick={() => {
          if (open) onClose();
          setOpen(!open);
        }}
      >
        <KeyRound aria-hidden="true" /> {open ? "Anuluj zmianę hasła" : "Zmień hasło"}
      </Button>
      {open && (
        <form
          ref={formRef}
          id="player-password-form"
          className="player-account-form"
          aria-labelledby="player-password-form-title"
          onSubmit={onSave}
          onChange={onChange}
          noValidate
        >
          <div className="player-account-form-heading">
            <h2 id="player-password-form-title">Zmiana hasła</h2>
            <p>Po zmianie hasła zalogujesz się ponownie.</p>
          </div>
          <input type="hidden" name="username" value={email} autoComplete="username" />
          <div className="player-account-field">
            <label htmlFor="player-current-password">Obecne hasło</label>
            <PlayerPasswordInput
              id="player-current-password"
              name={AccountField.CurrentPassword}
              describedPassword="obecne hasło"
              autoComplete="current-password"
              maxLength={maximumPasswordLength * 2}
              required
              disabled={disabled}
              {...fieldAria(AccountField.CurrentPassword, issue)}
            />
            <AccountFieldError field={AccountField.CurrentPassword} issue={issue} />
          </div>
          <PlayerNewPasswordFields disabled={disabled} issue={issue} />
          <Button type="submit" disabled={disabled}>
            {saving ? passwordSubmitLabels.pending : passwordSubmitLabels.idle}
          </Button>
        </form>
      )}
    </>
  );
}

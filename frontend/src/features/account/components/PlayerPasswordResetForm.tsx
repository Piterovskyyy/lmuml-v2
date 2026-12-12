import type { FormEvent } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AccountFormFeedback } from "../account-field";
import { passwordSubmitLabels } from "../account-presentation";
import { PlayerNewPasswordFields } from "./PlayerNewPasswordFields";

type PlayerPasswordResetFormProps = AccountFormFeedback & {
  validLink: boolean;
  disabled: boolean;
  saving: boolean;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onRequestLink: () => void;
  onCancel: () => void;
  backLabel: string;
};

export function PlayerPasswordResetForm({
  validLink,
  disabled,
  saving,
  onSave,
  onRequestLink,
  onCancel,
  backLabel,
  formRef,
  issue,
  onChange,
}: PlayerPasswordResetFormProps) {
  return (
    <form
      ref={formRef}
      className="player-account-form"
      aria-labelledby="player-password-reset-title"
      onSubmit={onSave}
      onChange={onChange}
      noValidate
    >
      <div className="player-account-form-heading">
        <h2 id="player-password-reset-title">Ustaw nowe hasło</h2>
        {validLink && <p>Wybierz hasło, którego użyjesz przy następnym logowaniu.</p>}
      </div>
      {validLink ? (
        <PlayerNewPasswordFields disabled={disabled} issue={issue} />
      ) : (
        <p className="player-account-feedback" data-kind="error" role="alert">
          Ten link jest nieprawidłowy. Poproś o nowy.
        </p>
      )}
      <div className="player-account-form-actions">
        {validLink && (
          <Button type="submit" disabled={disabled}>
            {saving ? passwordSubmitLabels.pending : passwordSubmitLabels.idle}
            <ArrowRight aria-hidden="true" />
          </Button>
        )}
        <Button
          type="button"
          variant={validLink ? "outline" : "default"}
          disabled={disabled}
          onClick={onRequestLink}
        >
          Poproś o nowy link
        </Button>
        <Button
          className="player-account-back"
          type="button"
          variant="ghost"
          disabled={disabled}
          onClick={onCancel}
        >
          <ArrowLeft aria-hidden="true" /> {backLabel}
        </Button>
      </div>
    </form>
  );
}

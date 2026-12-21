import type { FormEventHandler, RefObject } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { loginLimitMessage } from "@/lib/use-login-cooldown";
import { AccountField, fieldAria, type AccountFormFeedback } from "../account-field";
import {
  AccountMode,
  accountForms,
  maximumNameLength,
  type AccountAction,
} from "../account-presentation";
import { maximumPasswordLength, passwordLengthHint } from "../password-policy";
import { AccountFieldError } from "./AccountFieldError";
import { PlayerPasswordInput } from "./PlayerPasswordInput";
import { PlayerPrivacyNotice } from "./PlayerPrivacyNotice";

type PlayerCredentialsFormProps = AccountFormFeedback & {
  mode: AccountMode;
  working: AccountAction | null;
  cooldownLabel: string | null;
  email: string;
  onEmailChange: (email: string) => void;
  emailField: RefObject<HTMLInputElement | null>;
  passwordField: RefObject<HTMLInputElement | null>;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onForgotPassword: () => void;
  onCancel: () => void;
  backLabel: string;
};

export function PlayerCredentialsForm({
  mode,
  working,
  cooldownLabel,
  email,
  onEmailChange,
  emailField,
  passwordField,
  onSubmit,
  onForgotPassword,
  onCancel,
  backLabel,
  formRef,
  issue,
  onChange,
}: PlayerCredentialsFormProps) {
  const registering = mode === AccountMode.Register;
  const requestingReset = mode === AccountMode.ForgotPassword;
  const accountForm = accountForms[mode];
  const disabled = working !== null;

  return (
    <form
      ref={formRef}
      className="player-account-form"
      onSubmit={onSubmit}
      onChange={onChange}
      noValidate
      aria-labelledby="player-account-form-title"
    >
      <div className="player-account-form-heading">
        <h2 id="player-account-form-title">{accountForm.title}</h2>
        <p>{accountForm.description}</p>
      </div>
      <div className="player-account-field">
        <label htmlFor="player-account-email">Adres e-mail</label>
        <Input
          id="player-account-email"
          ref={emailField}
          name={AccountField.Email}
          type="email"
          autoComplete={mode === AccountMode.Login ? "username" : "email"}
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          maxLength={254}
          required
          disabled={disabled}
          {...fieldAria(AccountField.Email, issue)}
        />
        <AccountFieldError field={AccountField.Email} issue={issue} />
      </div>
      {registering && (
        <div className="player-account-field">
          <label htmlFor="player-account-name">Nazwa gracza</label>
          <Input
            id="player-account-name"
            name={AccountField.DisplayName}
            autoComplete="nickname"
            maxLength={maximumNameLength * 2}
            required
            disabled={disabled}
            {...fieldAria(AccountField.DisplayName, issue)}
          />
          <AccountFieldError field={AccountField.DisplayName} issue={issue} />
        </div>
      )}
      {!requestingReset && (
        <div className="player-account-password-field">
          <label htmlFor="player-password">Hasło</label>
          <PlayerPasswordInput
            ref={passwordField}
            id="player-password"
            name={AccountField.Password}
            autoComplete={registering ? "new-password" : "current-password"}
            maxLength={maximumPasswordLength * 2}
            {...fieldAria(
              AccountField.Password,
              issue,
              registering ? "player-password-hint" : undefined,
            )}
            required
            disabled={disabled}
          />
          {mode === AccountMode.Login && (
            <Button
              className="player-account-forgot"
              type="button"
              variant="link"
              disabled={disabled}
              onClick={onForgotPassword}
            >
              Nie pamiętam hasła
            </Button>
          )}
          {registering && <p id="player-password-hint">{passwordLengthHint}</p>}
          <AccountFieldError field={AccountField.Password} issue={issue} />
        </div>
      )}
      {registering && <PlayerPrivacyNotice disabled={disabled} issue={issue} />}
      {mode === AccountMode.Login && (
        <label className="player-remember">
          <Checkbox name={AccountField.RememberMe} disabled={disabled} autoComplete="off" />
          <span>
            Zapamiętaj mnie na 30 dni
            <small>Tylko na prywatnym urządzeniu.</small>
          </span>
        </label>
      )}
      <div className="player-account-form-actions">
        {cooldownLabel && (
          <p className="player-account-feedback" data-kind="error" role="alert">
            {loginLimitMessage}
          </p>
        )}
        <Button
          type="submit"
          className={cooldownLabel ? "disabled:opacity-80" : undefined}
          disabled={disabled || !!cooldownLabel}
        >
          {cooldownLabel ??
            (working === accountForm.action ? accountForm.pending : accountForm.submit)}
          {!cooldownLabel && <ArrowRight aria-hidden="true" />}
        </Button>
        {requestingReset && (
          <Button
            className="player-account-back"
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={onCancel}
          >
            <ArrowLeft aria-hidden="true" /> {backLabel}
          </Button>
        )}
      </div>
    </form>
  );
}

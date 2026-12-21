import type { FormEventHandler, RefObject } from "react";

export enum AccountField {
  Email = "email",
  DisplayName = "displayName",
  Password = "password",
  RememberMe = "rememberMe",
  PrivacyNotice = "privacyNoticeRead",
  CurrentPassword = "currentPassword",
  NewPassword = "newPassword",
  RepeatPassword = "repeatPassword",
}

export type AccountFieldIssue = { field: AccountField; message: string };

export type AccountFormFeedback = {
  formRef: RefObject<HTMLFormElement | null>;
  issue: AccountFieldIssue | null;
  onChange: FormEventHandler<HTMLFormElement>;
};

export function fieldErrorId(field: AccountField) {
  return `player-${field}-error`;
}

export function fieldAria(field: AccountField, issue: AccountFieldIssue | null, hint?: string) {
  const invalid = issue?.field === field;
  return {
    "aria-invalid": invalid || undefined,
    "aria-describedby":
      [hint, invalid ? fieldErrorId(field) : undefined].filter(Boolean).join(" ") || undefined,
  };
}

import { HttpStatus } from "@/lib/http-status";
import { AccountField, type AccountFieldIssue } from "./account-field";
import { passwordPolicyError } from "./password-policy";

export enum AccountMode {
  Login = "login",
  Register = "register",
  ForgotPassword = "forgot",
}

export enum AccountAction {
  Login = "login",
  Register = "register",
  ChangePassword = "password",
  RequestPasswordReset = "reset-request",
  ConfirmPasswordReset = "reset-confirm",
  Logout = "logout",
  LogoutAll = "logout-all",
}

export const minimumNameLength = 2;
export const maximumNameLength = 40;

const signIn = "Zaloguj się";
const createAccount = "Załóż konto";

export const accountForms = {
  [AccountMode.Login]: {
    title: signIn,
    description: "Wpisz e-mail i hasło do konta.",
    submit: signIn,
    pending: "Logowanie…",
    action: AccountAction.Login,
  },
  [AccountMode.Register]: {
    title: createAccount,
    description: "Podaj e-mail i nazwę, pod którą będziesz grać.",
    submit: createAccount,
    pending: "Tworzenie konta…",
    action: AccountAction.Register,
  },
  [AccountMode.ForgotPassword]: {
    title: "Odzyskaj dostęp",
    description: "Wpisz adres e-mail użyty przy zakładaniu konta.",
    submit: "Wyślij link do ustawienia hasła",
    pending: "Wysyłanie…",
    action: AccountAction.RequestPasswordReset,
  },
} satisfies Record<
  AccountMode,
  { title: string; description: string; submit: string; pending: string; action: AccountAction }
>;

export const passwordSubmitLabels = {
  pending: "Zapisywanie…",
  idle: "Zapisz nowe hasło",
};

const passwordRecoveryUnavailable =
  "Odzyskiwanie hasła jest chwilowo niedostępne. Spróbuj później.";

const actionMessages: Record<
  AccountAction,
  {
    fallback: string;
    byStatus?: Partial<Record<number, string>>;
  }
> = {
  [AccountAction.Login]: {
    fallback: "Nie udało się zalogować. Spróbuj ponownie.",
    byStatus: { [HttpStatus.Unauthorized]: "Nieprawidłowy e-mail lub hasło." },
  },
  [AccountAction.Register]: {
    fallback: "Nie udało się potwierdzić rejestracji. Spróbuj się zalogować lub ponów próbę.",
    byStatus: {
      [HttpStatus.Conflict]:
        "Nie udało się utworzyć konta dla tego adresu. Jeśli masz konto, zaloguj się.",
      [HttpStatus.BadRequest]: "Sprawdź e-mail, nazwę gracza i hasło.",
    },
  },
  [AccountAction.ChangePassword]: {
    fallback: "Nie udało się potwierdzić zmiany hasła. Sprawdź stan konta i spróbuj ponownie.",
    byStatus: {
      [HttpStatus.BadRequest]: passwordPolicyError,
      [HttpStatus.UnprocessableContent]: "Obecne hasło jest nieprawidłowe.",
      [HttpStatus.Unauthorized]: "Sesja wygasła. Zaloguj się ponownie.",
      [HttpStatus.Conflict]: "Hasło zmieniło się w trakcie zapisu. Sprawdź stan konta.",
    },
  },
  [AccountAction.RequestPasswordReset]: {
    fallback: "Nie udało się poprosić o link. Spróbuj ponownie.",
    byStatus: {
      [HttpStatus.NotFound]: passwordRecoveryUnavailable,
      [HttpStatus.ServiceUnavailable]: passwordRecoveryUnavailable,
    },
  },
  [AccountAction.ConfirmPasswordReset]: {
    fallback:
      "Nie udało się potwierdzić zapisu. Spróbuj zalogować się nowym hasłem lub poproś o nowy link.",
    byStatus: {
      [HttpStatus.NotFound]: passwordRecoveryUnavailable,
      [HttpStatus.ServiceUnavailable]: passwordRecoveryUnavailable,
      [HttpStatus.BadRequest]:
        "Link jest nieprawidłowy, wygasł lub został już użyty. Poproś o nowy.",
    },
  },
  [AccountAction.Logout]: {
    fallback: "Nie udało się wylogować. Spróbuj ponownie.",
  },
  [AccountAction.LogoutAll]: {
    fallback: "Nie udało się wylogować ze wszystkich urządzeń. Spróbuj ponownie.",
  },
};

export function actionError(action: AccountAction, status?: number): string {
  if (status === HttpStatus.TooManyRequests) return "Za dużo prób. Spróbuj ponownie później.";
  const { fallback, byStatus } = actionMessages[action];
  return (status === undefined ? undefined : byStatus?.[status]) ?? fallback;
}

const errorFields: Partial<Record<AccountAction, Partial<Record<number, AccountField>>>> = {
  [AccountAction.Login]: { [HttpStatus.Unauthorized]: AccountField.Password },
  [AccountAction.Register]: { [HttpStatus.Conflict]: AccountField.Email },
  [AccountAction.ChangePassword]: {
    [HttpStatus.BadRequest]: AccountField.NewPassword,
    [HttpStatus.UnprocessableContent]: AccountField.CurrentPassword,
  },
};

export function actionFieldIssue(action: AccountAction, status?: number): AccountFieldIssue | null {
  const field = status === undefined ? undefined : errorFields[action]?.[status];
  return field ? { field, message: actionError(action, status) } : null;
}

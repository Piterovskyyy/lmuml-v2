export enum PredictionWriteStatus {
  Withdrawn = "WITHDRAWN",
  Locked = "LOCKED",
  NotInRound = "NOT_IN_ROUND",
  ParticipantsChanged = "PARTICIPANTS_CHANGED",
  PredictionChanged = "PREDICTION_CHANGED",
}

type PredictionWithdrawalRejection =
  | PredictionWriteStatus.Locked
  | PredictionWriteStatus.NotInRound
  | PredictionWriteStatus.PredictionChanged;

export type PredictionFeedback =
  | { kind: "drafts-reset" }
  | { kind: "saved"; saved: number; rejectedMatchIds: readonly string[]; conflicts: number }
  | { kind: "save-checked"; matching: number; total: number }
  | { kind: "withdrawn" }
  | { kind: "batch-withdrawn"; withdrawn: number; missed: number; conflicts: number }
  | { kind: "withdrawal-rejected"; reason: PredictionWithdrawalRejection }
  | { kind: "session-refresh" }
  | { kind: "write-unconfirmed"; operation: "withdraw" | "batch-withdraw" };

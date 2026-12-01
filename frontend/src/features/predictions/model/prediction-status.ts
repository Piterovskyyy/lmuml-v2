export enum PredictionWriteStatus {
  Withdrawn = "WITHDRAWN",
  Locked = "LOCKED",
  NotInRound = "NOT_IN_ROUND",
  ParticipantsChanged = "PARTICIPANTS_CHANGED",
}

type PredictionWithdrawalRejection =
  PredictionWriteStatus.Locked | PredictionWriteStatus.NotInRound;

export type PredictionFeedback =
  | { kind: "drafts-reset" }
  | { kind: "saved"; saved: number; rejected: number }
  | { kind: "withdrawn" }
  | { kind: "batch-withdrawn"; withdrawn: number; missed: number }
  | { kind: "withdrawal-rejected"; reason: PredictionWithdrawalRejection }
  | { kind: "session-refresh" }
  | { kind: "write-unconfirmed"; operation: "save" | "withdraw" | "batch-withdraw" };

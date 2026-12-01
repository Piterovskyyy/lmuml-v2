export enum RoundActionKind {
  Publish = "publish",
  Discard = "discard",
  AttachFinal = "attachFinal",
}

export type RoundAction =
  | { kind: RoundActionKind.Publish | RoundActionKind.Discard; id: string }
  | { kind: RoundActionKind.AttachFinal; id: string; matchId: string };

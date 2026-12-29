import type { GroupSelection } from "../api/admin-rounds";

export enum RoundActionKind {
  Publish = "publish",
  Discard = "discard",
  AttachFinal = "attachFinal",
}

export type RoundAction =
  | { kind: RoundActionKind.Publish; id: string; groups: GroupSelection[] }
  | { kind: RoundActionKind.Discard; id: string }
  | { kind: RoundActionKind.AttachFinal; id: string; matchId: string };

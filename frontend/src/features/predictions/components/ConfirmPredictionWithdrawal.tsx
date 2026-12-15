import { useState, type ComponentProps } from "react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import type { PredictionWithdrawal } from "../api/player-predictions";

type Props = Omit<
  ComponentProps<typeof ConfirmAction>,
  "onConfirm" | "onOpenChange" | "destructive"
> & {
  withdrawals: PredictionWithdrawal[];
  onWithdraw: (withdrawals: PredictionWithdrawal[]) => void;
};

export function ConfirmPredictionWithdrawal({
  description,
  withdrawals,
  onWithdraw,
  ...props
}: Props) {
  const [confirmation, setConfirmation] = useState<{
    description: string;
    withdrawals: PredictionWithdrawal[];
  }>();

  return (
    <ConfirmAction
      {...props}
      destructive
      description={confirmation?.description ?? description}
      onOpenChange={(open) => setConfirmation(open ? { description, withdrawals } : undefined)}
      onConfirm={() => {
        if (confirmation) onWithdraw(confirmation.withdrawals);
      }}
    />
  );
}

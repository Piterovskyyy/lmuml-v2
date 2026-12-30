import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function ConfirmAction({
  label,
  title = `${label}?`,
  description,
  icon,
  triggerVariant = "outline",
  busy,
  destructive = false,
  onConfirm,
  onOpenChange,
  focusAfterConfirm,
}: {
  label: string;
  title?: string;
  description: string;
  icon?: ReactNode;
  triggerVariant?: "default" | "outline" | "ghost";
  busy: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onOpenChange?: (open: boolean) => void;
  focusAfterConfirm?: () => HTMLElement | null;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant={triggerVariant} disabled={busy}>
          {icon}
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          if (!cancel.current) return;
          event.preventDefault();
          cancel.current.focus();
        }}
        onCloseAutoFocus={(event) => {
          const nextFocus = confirmed.current ? focusAfterConfirm?.() : null;
          confirmed.current = false;
          if (!nextFocus) return;
          event.preventDefault();
          nextFocus.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button ref={cancel} type="button" variant="outline">
              Anuluj
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button
              type="button"
              variant={destructive ? "destructive" : "default"}
              disabled={busy}
              onClick={() => {
                confirmed.current = true;
                onConfirm();
              }}
            >
              {label}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

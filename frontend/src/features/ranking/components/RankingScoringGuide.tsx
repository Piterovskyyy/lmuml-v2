import { CircleHelp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDialogHistory } from "@/lib/use-dialog-history";

const title = "Jak liczymy punkty?";

export function RankingScoringGuide({ variant = "outline" }: { variant?: "outline" | "link" }) {
  const { open, changeOpen, onCloseAutoFocus } = useDialogHistory();
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={variant} className="ranking-scoring-trigger min-h-11">
          {variant === "outline" && <CircleHelp aria-hidden="true" />}
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[min(48rem,calc(100dvh-2rem))]! grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-clip! p-0"
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="px-4 pt-4 pr-16 pb-2 text-left sm:px-6 sm:pt-6 sm:pr-16">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="dialog-close-icon min-h-11 min-w-11"
            aria-label="Zamknij"
          >
            <X aria-hidden="true" />
          </Button>
        </DialogClose>
        <div
          className="focus-visible:outline-ring min-h-0 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-4"
          role="region"
          aria-label="Zasady punktacji"
          tabIndex={0}
        >
          <div className="grid gap-4 px-4 pb-4 leading-relaxed sm:px-6 sm:pb-6">
            <DialogDescription>
              Do rozliczenia bierzemy wynik po 90 minutach wraz z doliczonym czasem gry.
            </DialogDescription>
            <p>
              Zaczynasz od <strong>10 punktów</strong> za trafionego zwycięzcę lub remis albo od{" "}
              <strong>5 punktów</strong> za nietrafione rozstrzygnięcie. Od tej bazy odejmujemy
              różnicę między liczbą bramek w typie i meczu, osobno dla każdej drużyny. Dokładny
              wynik daje 10 punktów, a przy dużej różnicy możesz dostać punkty ujemne.
            </p>
            <div className="border-border space-y-2 border-y py-3">
              <h3 className="font-semibold">Przykłady dla wyniku 2:1</h3>
              <dl className="grid gap-1">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt>Typ 1:0</dt>
                  <dd>
                    <strong>8 pkt</strong> (10 − 1 − 1)
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt>Typ 1:1</dt>
                  <dd>
                    <strong>4 pkt</strong> (5 − 1 − 0)
                  </dd>
                </div>
              </dl>
            </div>
            <p className="text-muted-foreground text-sm">
              Typowanie zamyka się osobno dla każdego meczu o zapisanej godzinie rozpoczęcia. Punkty
              na żywo są orientacyjne. Do klasyfikacji trafiają punkty po rozliczeniu spotkania.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { Accessibility, Eye, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function AppPreferences({
  comfort,
  onComfortChange,
  backgroundMotion,
  onBackgroundMotionChange,
  reduceMotion,
}: {
  comfort: boolean;
  onComfortChange: (comfort: boolean) => void;
  backgroundMotion: boolean;
  onBackgroundMotionChange: (enabled: boolean) => void;
  reduceMotion: boolean;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="settings-trigger"
          data-comfort-active={comfort || undefined}
        >
          <Accessibility aria-hidden="true" />
          <span>Czytelność</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="preferences-dialog">
        <DialogHeader>
          <span className="dialog-emblem">
            <Accessibility aria-hidden="true" />
          </span>
          <DialogTitle>Ustawienia czytelności</DialogTitle>
          <DialogDescription>Dopasuj rozmiar tekstu i animację tła.</DialogDescription>
        </DialogHeader>
        <label className="preference-row" htmlFor="comfort-mode">
          <Accessibility aria-hidden="true" />
          <span>
            <strong id="comfort-mode-label">Widok komfortowy</strong>
            <span id="comfort-mode-description">
              Większy tekst, więcej miejsca i wyłączona animacja tła.
            </span>
          </span>
          <Switch
            id="comfort-mode"
            aria-labelledby="comfort-mode-label"
            aria-describedby="comfort-mode-description"
            checked={comfort}
            onCheckedChange={onComfortChange}
          />
        </label>
        <label className="preference-row" htmlFor="background-motion">
          <Sparkles aria-hidden="true" />
          <span>
            <strong>Animacja tła</strong>
            <span>
              {reduceMotion
                ? comfort
                  ? "Ruch wyłączony w widoku komfortowym."
                  : "Ruch wyłączony przez ustawienia systemowe."
                : "Delikatne smugi światła płyną po krawędziach piłki."}
            </span>
          </span>
          <Switch
            id="background-motion"
            checked={backgroundMotion && !reduceMotion}
            onCheckedChange={onBackgroundMotionChange}
            disabled={reduceMotion}
          />
        </label>
        <p className="preference-note">
          <Eye aria-hidden="true" size={18} /> Ustawienie zapamiętamy w tej przeglądarce.
          Respektujemy też systemowe ograniczenie ruchu.
        </p>
        <DialogClose asChild>
          <Button className="w-full">Gotowe</Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

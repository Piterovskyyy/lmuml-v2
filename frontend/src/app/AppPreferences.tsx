import { Switch } from "@/components/ui/switch";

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
    <section aria-labelledby="app-preferences-title">
      <h2 id="app-preferences-title">Czytelność</h2>
      <label className="preference-row" htmlFor="comfort-mode">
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
        <span>
          <strong>Animacja tła</strong>
          <span>
            {reduceMotion
              ? comfort
                ? "Ruch wyłączony w widoku komfortowym."
                : "Ruch wyłączony przez ustawienia systemowe."
              : "Linie w tle powoli się poruszają."}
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
        Ustawienie zapamiętamy w tej przeglądarce. Respektujemy też systemowe ograniczenie ruchu.
      </p>
    </section>
  );
}

import { useEffect, useState } from "react";

enum AppearancePreference {
  Comfort = "lmuml.comfort.v1",
  BackgroundMotion = "lmuml.background-motion.v1",
}

function readPreference(key: AppearancePreference, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === "true" ? true : value === "false" ? false : fallback;
  } catch {
    return fallback;
  }
}

export function useAppearancePreferences() {
  const [comfort, setComfort] = useState(() => readPreference(AppearancePreference.Comfort, false));
  const [backgroundMotion, setBackgroundMotion] = useState(() =>
    readPreference(AppearancePreference.BackgroundMotion, true),
  );

  useEffect(() => {
    document.documentElement.dataset.comfort = String(comfort);
    try {
      localStorage.setItem(AppearancePreference.Comfort, String(comfort));
      localStorage.setItem(AppearancePreference.BackgroundMotion, String(backgroundMotion));
    } catch {
      // The current preferences still apply when the browser blocks storage.
    }
  }, [comfort, backgroundMotion]);

  return { comfort, setComfort, backgroundMotion, setBackgroundMotion };
}

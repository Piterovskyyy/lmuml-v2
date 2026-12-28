import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { DISPLAY_TIME_ZONE } from "../model/match-presentation";

const statNumber = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });
const capturedDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

export function MatchDetailCaptureTime({ capturedAt }: { capturedAt: string }) {
  return (
    <p className="match-panel-message">
      Pobrano <time dateTime={capturedAt}>{capturedDate.format(new Date(capturedAt))}</time>
    </p>
  );
}

export function MatchDetailError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="match-panel-error">
      <p className="match-panel-message" role="status">
        {message}
      </p>
      <Button type="button" variant="outline" onClick={retry}>
        {commonCopy.retry}
      </Button>
    </div>
  );
}

export function MatchStatValue({ value, suffix = "" }: { value: number | null; suffix?: string }) {
  if (value === null) {
    return (
      <>
        <span className="sr-only">brak danych</span>
        <span aria-hidden="true">—</span>
      </>
    );
  }

  return statNumber.format(value) + suffix;
}

import type { ReactNode } from "react";
import { Activity, CalendarClock, ChevronDown, Database, Gauge } from "lucide-react";
import type { FootballMonitor } from "../api/football-monitor";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { polishCount } from "@/lib/polish-count";
import "./football-monitor.css";

const dateTime = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  dateStyle: "short",
  timeStyle: "short",
});
const time = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});
const day = new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", day: "numeric", month: "short" });
const number = new Intl.NumberFormat("pl-PL");

/** The provider starts a new day at midnight UTC, which is 1:00 or 2:00 in Poland. */
function resetTime(observedAt: string) {
  return time.format(new Date(observedAt).setUTCHours(24, 0, 0, 0));
}
const operations = new Map([
  ["details", "Szczegóły meczu"],
  ["fixture_details", "Szczegóły meczu"],
  ["fixtures", "Terminarz"],
  ["results", "Wyniki"],
  ["skipped_fixtures", "Pominięte mecze w terminarzu"],
  ["standings", "Tabela"],
  ["sync", "Synchronizacja"],
]);
const categories = {
  lineups: "Składy",
  events: "Przebieg",
  statistics: "Statystyki drużyn",
  players: "Statystyki piłkarzy",
} as const;
const outcomes = {
  OK: "Odpowiedź poprawna",
  HTTP_ERROR: "Błąd HTTP",
  API_ERROR: "Błąd API",
  TRANSPORT_ERROR: "Błąd połączenia",
  INVALID_RESPONSE: "Nieprawidłowa odpowiedź",
  IMPORT_ERROR: "Odrzucony import",
} satisfies Record<FootballMonitor["incidents"][number]["outcome"], string>;

function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div className="monitor-meter">
      <span>{label}</span>
      <b>
        {number.format(value)} z {number.format(max)}
      </b>
      <div aria-hidden="true">
        <i style={{ width: Math.min(100, (100 * value) / max) + "%" }} />
      </div>
    </div>
  );
}

function Account({ data }: { data: FootballMonitor }) {
  const { account, days } = data;
  const peak = Math.max(1, ...days.map((row) => row.calls));
  return (
    <section>
      <h3>
        <Gauge aria-hidden="true" />
        Limit dzienny konta
      </h3>
      {account ? (
        <>
          <Meter
            label="Wykorzystano"
            value={account.limit - account.remaining}
            max={account.limit}
          />
          <p>
            Zostało <b>{number.format(account.remaining)}</b>. Stan z{" "}
            {dateTime.format(new Date(account.observedAt))}. Limit odnawia się o{" "}
            {resetTime(account.observedAt)} czasu polskiego.
          </p>
        </>
      ) : (
        <p>Brak dzisiejszego odczytu limitu. Pojawi się po odpowiedzi API z informacją o koncie.</p>
      )}
      <h4>Dzisiejsze limity w aplikacji</h4>
      <Meter label="Pobieranie automatyczne" value={data.proReserved} max={data.proCap} />
      <Meter label="Pobieranie ręczne" value={data.manualReserved} max={data.manualCap} />
      <p>Aplikacja pilnuje ich sama i liczy każde zapytanie, zanim je wyśle.</p>
      {days.length > 0 && (
        <>
          <h4>Zapytania z ostatnich 7 dni</h4>
          <ol className="monitor-days">
            {days.map((row) => (
              <li key={row.day}>
                <b>{row.calls}</b>
                <i aria-hidden="true" style={{ height: (2.8 * row.calls) / peak + "rem" }} />
                <time dateTime={row.day}>{day.format(new Date(row.day))}</time>
              </li>
            ))}
          </ol>
          <p>Tylko dni, w których aplikacja pytała API. Nie liczymy sprawdzania stanu konta.</p>
        </>
      )}
    </section>
  );
}

function Coverage({ data, action }: { data: FootballMonitor; action: ReactNode }) {
  const { coverage, batchSize, forecast } = data;
  return (
    <section>
      <h3>
        <Database aria-hidden="true" />
        Dane sezonu
      </h3>
      {coverage.finished ? (
        <>
          <p>Zakończone mecze, dla których mamy już dane:</p>
          {(Object.keys(categories) as (keyof typeof categories)[]).map((key) => (
            <Meter
              key={key}
              label={categories[key]}
              value={coverage[key]}
              max={coverage.finished}
            />
          ))}
        </>
      ) : (
        <p>W tym sezonie nie ma jeszcze zakończonych spotkań.</p>
      )}
      {coverage.eligible > 0 ? (
        <>
          <p>
            Do uzupełnienia teraz: <b>{coverage.eligible}</b>. Jedno zapytanie obejmie{" "}
            {batchSize === 1 ? "jeden mecz" : "do 20 meczów"}. Po pobraniu odczekamy dobę przed
            kolejną próbą dla tego samego spotkania.
          </p>
        </>
      ) : (
        <p>
          Brak spotkań do pobrania. Uwzględniamy dostępność danych w API i przerwę między próbami.
        </p>
      )}
      {action}
      <h4>
        <CalendarClock aria-hidden="true" />
        Najbliższy dzień meczowy
      </h4>
      {forecast ? (
        <p>
          {day.format(new Date(forecast.day))},{" "}
          {polishCount(forecast.fixtures, "mecz", "mecze", "meczów")}. Wyniki na żywo zajmą około{" "}
          <b>{polishCount(forecast.liveRequests, "zapytanie", "zapytania", "zapytań")}</b>.
          Zakładamy 120 minut na mecz i pobieranie do 20 meczów naraz co pół minuty.
        </p>
      ) : (
        <p>Brak kolejnych spotkań z ustalonym terminem.</p>
      )}
    </section>
  );
}

function Requests({ data }: { data: FootballMonitor }) {
  return (
    <div className="monitor-logs">
      <details>
        <summary>Dzisiejsze zapytania według rodzaju ({data.endpoints.length})</summary>
        <p>
          Pobieranie automatyczne i ręczne ze wszystkich sezonów. Sprawdzania stanu konta nie
          wliczamy do limitu.
        </p>
        {data.endpoints.length === 0 ? (
          <p>Nie zarejestrowano dziś zapytań.</p>
        ) : (
          <ul>
            {data.endpoints.map((row) => (
              <li key={row.path}>
                <b>/{row.path}</b>
                <span>
                  Próby {row.calls} · błędy {row.errors} · ponowienia {row.retries}
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>
      <details>
        <summary>Błędy i automatyczne ponowienia ({data.incidents.length})</summary>
        <p>
          Do 15 ostatnich zdarzeń z 30 dni. Ponowienie oznacza kolejną próbę tego samego zapytania
          po błędzie w trakcie pracy procesu Pro.
        </p>
        {data.incidents.length === 0 ? (
          <p>Brak zarejestrowanych zdarzeń.</p>
        ) : (
          <ul>
            {data.incidents.map((row, index) => (
              <li key={row.at + index}>
                <time dateTime={row.at}>
                  {dateTime.format(new Date(row.at))} · {row.source === "PRO" ? "Pro" : "Ręcznie"}
                </time>
                <b>
                  {row.outcome === "IMPORT_ERROR"
                    ? (operations.get(row.endpoint) ?? "/" + row.endpoint)
                    : "/" + row.endpoint}
                </b>
                <span className={row.outcome === "OK" ? "admin-success" : "admin-error"}>
                  {row.retry ? "Ponowienie · " : ""}
                  {row.endpoint === "skipped_fixtures"
                    ? "Pozostałe zapisano"
                    : outcomes[row.outcome]}{" "}
                  {row.httpStatus}
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

export function FootballMonitorPanel({
  data,
  action,
}: {
  data: FootballMonitor;
  action: ReactNode;
}) {
  return (
    <details className="football-monitor">
      <summary>
        <Activity aria-hidden="true" />
        Centrum API-Football
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="monitor-grid">
        <Account data={data} />
        <Coverage data={data} action={action} />
      </div>
      <Requests data={data} />
    </details>
  );
}

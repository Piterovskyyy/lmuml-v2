import { useState } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { qualificationByPosition, qualificationZones } from "../model/qualification-zones";
import type { LeagueTableModel } from "../model/league-table";
import { ClubProfileDialog } from "./ClubProfileDialog";
import { MatchDetailCaptureTime } from "./MatchDetailFeedback";
import { teamFormLabels, teamFormLegend } from "./TeamFormResults";
import "./league-table-zones.css";

export function LeagueTable({
  table,
  seasonCode,
  competitionLabel,
}: {
  table: LeagueTableModel;
  seasonCode: string;
  competitionLabel: string;
}) {
  const [showBalance, setShowBalance] = useState(false);
  const qualification = qualificationByPosition(table.rows);
  const rows = table.rows.map((row) => {
    const { zone } = qualification(row.position);
    // The provider starts with the newest result, unlike every other view.
    return { ...row, form: row.form?.slice().reverse(), zone };
  });

  return (
    <section className="competition-panel" aria-labelledby="league-table-heading">
      <header className="competition-panel-heading">
        <div>
          <h2 id="league-table-heading">Tabela fazy ligowej</h2>
          {(table.isFinal || !table.capturedAt) && (
            <p>
              {table.isFinal ? "Końcowa klasyfikacja" : "Klasyfikacja"}
              {!table.capturedAt && " obliczona z wyników meczów"}
            </p>
          )}
        </div>
        <Button
          variant="outline"
          className="league-table-toggle"
          aria-expanded={showBalance}
          aria-controls="league-table"
          onClick={() => setShowBalance(!showBalance)}
        >
          {showBalance ? "Ukryj bilans" : "Pokaż bilans"}
        </Button>
      </header>
      {table.sharedPositions && (
        <p className="competition-panel-note">
          Przy równych wynikach dostępnych kryteriów drużyny dzielą miejsce.
          {rows.some((row) => !row.zone) && " Remis na granicy strefy pozostaje nierozstrzygnięty."}
        </p>
      )}
      <ul className="league-zone-legend" aria-label="Strefy awansu" role="list">
        {qualificationZones.map((zone) => (
          <li key={zone.id} data-qualification-zone={zone.id}>
            <strong>
              {zone.from}–{zone.to}
            </strong>
            <span>{zone.label}</span>
          </li>
        ))}
      </ul>
      {!table.isFinal && (
        <p className="league-zone-projection">Strefy są orientacyjne do końca fazy ligowej.</p>
      )}
      <table id="league-table" className="league-table" data-show-balance={showBalance}>
        <caption className="sr-only">Klasyfikacja drużyn w fazie ligowej</caption>
        <thead>
          <tr>
            <th scope="col">
              <span aria-hidden="true">#</span>
              <span className="sr-only">Pozycja</span>
            </th>
            <th scope="col">Drużyna</th>
            <th scope="col">Mecze</th>
            <th scope="col" className="league-table-wide">
              Wygrane
            </th>
            <th scope="col" className="league-table-wide">
              Remisy
            </th>
            <th scope="col" className="league-table-wide">
              Przegrane
            </th>
            <th scope="col" className="league-table-balance">
              Bilans
            </th>
            <th scope="col">Pkt</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.team.id}
              data-qualification-zone={row.zone?.id}
              data-zone-start={index > 0 && !!row.zone && row.zone !== rows[index - 1].zone}
            >
              <td className="league-zone-position">
                <span>{row.position}</span>
                <span className="sr-only">
                  {row.zone
                    ? `, ${table.isFinal ? "" : "prognoza: "}${row.zone.label}`
                    : ", strefa nierozstrzygnięta"}
                </span>
              </td>
              <th scope="row">
                <span className="league-table-team">
                  <TeamCrest name={row.team.name} logoUrl={row.team.logoUrl} />
                  <span>
                    <ClubProfileDialog
                      row={row}
                      seasonCode={seasonCode}
                      competitionLabel={competitionLabel}
                    />
                    {!!row.form?.length && (
                      <span className="league-team-form">
                        <span className="sr-only">
                          {row.form
                            .map((result) => teamFormLabels[result].label.toLowerCase())
                            .join(", ")}
                        </span>
                        {row.form.map((result, index) => (
                          <span key={index} data-result={result} aria-hidden="true">
                            {teamFormLabels[result].short}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </span>
              </th>
              <td>{row.played}</td>
              <td className="league-table-wide">{row.won}</td>
              <td className="league-table-wide">{row.drawn}</td>
              <td className="league-table-wide">{row.lost}</td>
              <td className="league-table-balance">
                {row.goalsFor}:{row.goalsAgainst}
                <span className="league-table-difference">
                  {row.goalDifference > 0 ? "+" : ""}
                  {row.goalDifference}
                </span>
              </td>
              <td className="league-table-points">{row.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer className="league-table-footer">
        {rows.some((row) => row.form?.length) && (
          <p>Ostatnie mecze od najstarszego: {teamFormLegend}</p>
        )}
        {table.capturedAt && <MatchDetailCaptureTime capturedAt={table.capturedAt} />}
      </footer>
    </section>
  );
}

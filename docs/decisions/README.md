# Decyzje techniczne

ADR zapisuje istotny wybór, jego powód i konsekwencje. Dokument badawczy lub propozycja w backlogu nie oznacza przyjęcia rozwiązania.

| Numer | Temat | Status |
| --- | --- | --- |
| [0001](0001-frontend-ui.md) | shadcn/ui, Radix, Tailwind i Motion | Przyjęta |
| [0002](0002-local-environment.md) | Temurin 25, Maven Wrapper, Node i lokalny PostgreSQL | Przyjęta |
| [0003](0003-backend-bootstrap.md) | Spring Boot, ograniczona rola bazy i kontrola gotowości | Przyjęta |
| [0004](0004-database-migrations.md) | Flyway, osobny migrator i pierwszy schemat meczów | Przyjęta |
| [0005](0005-football-data-boundary.md) | JdbcClient dla odczytu i osobne kontrakty dostawcy | Przyjęta |
| [0006](0006-betting-rounds.md) | Własne kolejki typowania, runda API osobno | Przyjęta |
| [0007](0007-prediction-score-and-deadline.md) | Wynik regulaminowy i indywidualny termin każdego meczu | Przyjęta |
| [0008](0008-football-catalog-schema.md) | Cztery tabele katalogu i przejście z demonstracyjnej V1 | Przyjęta |
| [0009](0009-provider-metadata-and-snapshots.md) | Szersze metadane i oddzielny ostatni snapshot JSONB | Przyjęta |
| [0010](0010-offline-catalog-import.md) | Import zachowanych próbek, upsert i osobna rola zapisu | Przyjęta |
| [0011](0011-player-accounts.md) | Własne konta graczy, hasze i sesje Spring Security | Przyjęta |
| [0012](0012-season-result-updates.md) | Aktualizacje wyników w Rozgrywkach i Rankingu przez SSE | Zastąpiony przez ADR 0013 |
| [0013](0013-season-result-websocket.md) | Aktualizacje wyników przez WebSocket | Przyjęty |
| [0014](0014-season-catalog-cache.md) | Cache katalogu Rozgrywek w Redisie | Przyjęty |
| [0015](0015-trial-goals.md) | Miejsce gracza po następnym golu liczy serwer | Przyjęty |
| [0016](0016-shared-ranking-read.md) | Wspólny odczyt rankingu i podsumowania dla czekających graczy | Przyjęty |

## Wymagające uzgodnienia przed implementacją danego obszaru

| Wybór | Kiedy jest potrzebny |
| --- | --- |
| Rozliczanie meczów przerwanych, odwołanych i rozstrzygniętych administracyjnie ([granice ADR 0007](0007-prediction-score-and-deadline.md#granice)) | Przed pierwszą rundą z takim meczem |
| Potwierdzanie e-maila przy rejestracji i powiązanie starych kont ([ADR 0011](0011-player-accounts.md)) | Przed udostępnieniem graczom |
| Hosting, kopie, domena i przełączenie danych | Przed udostępnieniem nowej wersji użytkownikom |

[Zakres pierwszego przepływu](../planning/first-slice.md) i [plan wdrożenia](../operations/deployment-plan.md) oddzielają propozycje od ustaleń.

# Odczyt meczów sezonu

Pierwszy endpoint czyta katalog PostgreSQL przez JdbcClient, zgodnie z [ADR 0005](../decisions/0005-football-data-boundary.md). Nie wywołuje dostawcy i nie wymaga jego klucza. Własne kolejki typowania pozostają osobnym modułem.

```http
GET /api/v1/seasons/{seasonCode}/matches
```

Po lokalnym imporcie historycznej Ligi Mistrzów kod `api-football-2-2024` wskazuje 279 meczów sezonu 2024/25. Kod jest stabilnym adresem sezonu. Mecze, drużyny, sezon i rozgrywki mają własne UUID.

Spring może współdzielić wynik tego odczytu w Redisie. Przy włączonym cache PostgreSQL sprawdza osobno wersje meczów i tabeli przed użyciem wpisu. [ADR 0014](../decisions/0014-season-catalog-cache.md).

`GET /api/v1/seasons/active` zwraca publiczne `{ "seasonCode": "…" }` z wyborem administratora albo `{ "seasonCode": null }` przed ustawieniem. `PUT /api/admin/seasons/active` przyjmuje kod istniejącego sezonu w tym samym formacie i wymaga sesji administratora oraz tokenu CSRF. Ustawienie ma jeden wiersz z kluczem obcym do katalogu sezonów.

## Kontrakty danych

| Kierunek | Odpowiedź | Gdzie sprawdzić pola i typy |
| --- | --- | --- |
| API-Football → Spring | `/leagues` | `ApiFootballResponse<ApiFootballLeague>` w module `football/apifootball`. Rekordy w `dto/ApiFootballLeague.java` opisują rozgrywki, sezony i pokrycie. |
| API-Football → Spring | `/fixtures` | `ApiFootballResponse<ApiFootballFixture>` w tym samym module. Rekordy w `dto/ApiFootballFixture.java` opisują terminarz, drużyny, status i poszczególne wyniki. |
| API-Football → Spring | `/standings` | `ApiFootballResponse<ApiFootballStanding>`. Rekordy w `dto/ApiFootballStanding.java` opisują grupy, klasyfikację, formę i bilanse u siebie i na wyjeździe. |
| Spring → React | `GET /api/v1/seasons/{seasonCode}/matches` | `football/matches/SeasonMatchesResponse.java` dla sukcesu i `ProblemDetail` dla błędów. W React kontrakt sprawdza schemat Zod w `features/matches/api/season-matches.ts`. |
| Spring → React | `GET /api/v1/seasons/{seasonCode}/betting-rounds` | Widok „Moje typy”. Odpowiedź zawiera sezon, rozgrywki i opublikowane kolejki. |

Surowe dane dostawcy są zachowywane w snapshotach. W DTO `JsonNode` obejmuje m.in. zmienne kształty pól `errors` i `parameters`, wartości statystyk oraz niewykorzystywane jeszcze szczegóły `players`. Zakres próbek, DTO i pól opisuje [przegląd API-Football](../research/2026-10-31-api-football.md).

## Historia oficjalnej tabeli

`GET /api/v1/seasons/{seasonCode}/standings-history?teamId=<UUID>` zwraca kod sezonu, identyfikator drużyny i listę `observations` w kolejności od najstarszej. Każda obserwacja zawiera `capturedAt`, `position`, `played` i `points`. Dla znanego sezonu bez obserwacji tej drużyny lista jest pusta. Nieznany sezon zwraca 404, a niepoprawne identyfikatory 400.

V27 zachowuje ostatnią zapisaną obserwację, jeśli odpowiadają jej rzeczywiste dane źródłowe w PostgreSQL. Każdy kolejny udany import tabeli zapisuje obserwacje w tej samej transakcji co bieżące wiersze. Ponowny import tego samego pobrania nie duplikuje historii. Odczyt korzysta wyłącznie z PostgreSQL.

W Statystykach „Oficjalne miejsce” pokazuje pozycję z momentu pobrania tabeli i polską datę odczytu. „Miejsce z wyników” nadal pokazuje szacunek na podstawie pełnych kolejek. Luki w oficjalnej historii pozostają bez zapisanej obserwacji.

## Klasyfikacje piłkarzy

Pole `leagueRounds` opisuje zakres klasyfikacji. Jeśli istnieją zaakceptowane tabele dostawcy, mają pierwszeństwo i lista kolejek jest pusta. Przy ich braku dla Ligi Mistrzów serwer wylicza cztery klasyfikacje z pełnych kolejek fazy ligowej. Każda wymaga 18 zakończonych spotkań, 36 różnych klubów oraz raportów zdarzeń i statystyk piłkarzy z obu stron. Lista zawiera numery faktycznie uwzględnionych kolejek, również gdy nie są kolejne.

Do zestawienia wchodzą występy z podanym czasem gry. Bramki i asysty pochodzą ze statystyk zawodników, kartki ze zdarzeń przypisanych do zawodnika i strony meczu. Druga żółta kartka zwiększa oba liczniki. Przy zmianie klubu widoczny jest ostatni klub w próbie. Wartości dodatnie zajmują miejsca do 20. włącznie z remisami. `capturedAt` oznacza czas najnowszego raportu w próbie.

`GET /api/v1/seasons/{seasonCode}/player-leaderboards` zwraca `categories` z PostgreSQL. Każda kategoria zawiera `category`, `capturedAt` i uporządkowane `rows`. Typ kategorii to `GOALS`, `ASSISTS`, `YELLOW_CARDS` albo `RED_CARDS`. Wiersz zawiera pozycję, tożsamość piłkarza i klubu, liczbę występów i minut, jeśli dostawca je podał, oraz wartość `value` dla danej kategorii. Dla znanego sezonu bez przyjętych danych lista jest pusta. Nieznany sezon zwraca 404.

V28 przechowuje najnowszą poprawną odpowiedź i relacyjną klasyfikację dla każdej kategorii. Sprawdzenie zgodności z katalogiem odbywa się przed zastąpieniem zapisanej wersji. Statystyki wyświetlają źródło i czas pobrania. [Import i harmonogram](../planning/api-football-pro.md)

## Aktualizacje wyników

Publiczny WebSocket przyjmuje połączenia w tym samym originie pod `/api/v1/season-updates`. Po otwarciu połączenia przeglądarka wysyła tekstowy komunikat JSON.

```json
{"type":"subscribe","seasonCode":"api-football-2-2024"}
```

Serwer odpowiada bieżącymi wersjami meczów i tabeli. Wysyła kolejną wiadomość, gdy zmieni się choć jedna z nich. Czasy pobrania zapisanych próbek są zapisane w ISO 8601 UTC. Wartość `null` oznacza brak danej próbki. Nowa subskrypcja na tym samym połączeniu zastępuje poprzednią.

```json
{"type":"fixtures","fixturesRevision":12,"fixturesCapturedAt":"2026-10-26T20:15:00.123456Z","standingsCapturedAt":"2026-10-26T20:18:00Z"}
```

`GET /api/v1/seasons/{seasonCode}/matches` i `GET /api/v1/player/seasons/{seasonCode}/ranking` zwracają `fixturesRevision` oraz `fixturesCapturedAt` z tego samego odczytu bazy co dane. Zmiana któregokolwiek pola względem REST powoduje odświeżenie. Rozgrywki dodatkowo porównują `standingsCapturedAt` z `standings.capturedAt`. Aktywna zakładka modalu odświeża w oknie meczowym własny odczyt REST i pokazuje poprzednie dane podczas oczekiwania.

Przykładowo partia dla meczu A z 21:05 zmienia wersję na 12. Później dociera partia z 21:04 dla meczu B, poprzednio obserwowanego o 21:00. Po zapisie wersja wynosi 13, a najnowsza obserwacja sezonu nadal pochodzi z 21:05. Ponowienie tej samej partii Pro dla B zostaje pominięte. Przeglądarka po rozłączeniu może przeskoczyć kilka wersji i pobrać aktualny stan jednym żądaniem.

Okno szczegółów przechowuje poprawnie wczytane dane osobno dla każdej sekcji meczu. Powrót do zakładki w ciągu minuty od pobrania wykorzystuje zapamiętane dane. Późniejszy powrót uruchamia odświeżenie w tle. Opuszczenie zakładki anuluje jej trwające żądanie, a zamknięcie okna usuwa zapamiętane dane.

Niepoprawna wiadomość, nieznany sezon lub brak subskrypcji w wyznaczonym czasie zamyka połączenie kodem `1008`. Po osiągnięciu limitu 128 połączeń serwer zwraca kod zamknięcia `1013`. Ping/pong pozwala serwerowi wykryć zerwane połączenie. Klient odnawia je po trzech minutach bez wiadomości, bo gniazdo może wyglądać na otwarte mimo utraty sieci. Po wznowieniu klient dostaje aktualną wersję, więc może nadrobić zmianę jednym odczytem REST. [ADR 0013](../decisions/0013-season-result-websocket.md).

## Opublikowane kolejki

`/betting-rounds` zwraca `season`, `competition` oraz `rounds`. Każda kolejka ma `id`, `number`, `name`, `publishedAt`, `awaitingFinal` i `matches`. `name` przyjmuje postać `Runda N` na podstawie `number`. Pola sezonu, rozgrywek i poszczególnych meczów mają ten sam format co w katalogu. Skład wynika z zapisanych identyfikatorów meczów. `awaitingFinal` wskazuje zarezerwowany blok finału czekający na przypisanie meczu.

Kolejki są uporządkowane od najwyższego numeru. Mecze w kolejce są uporządkowane po terminie, z nieznanymi terminami na końcu. Istniejący sezon bez publikacji zwraca 200 i `rounds: []`. Nieznany kod sezonu zwraca 404.

W meczu `predictionsLocked: true` oznacza trwałą blokadę po wcześniejszym ujawnieniu typów. Przy `false` klient nadal sprawdza status i termin względem czasu serwera. Serwer sprawdza wszystkie warunki ponownie przy zapisie i wycofaniu.

Opcjonalne `previewSummaries` w rundzie dostarcza skrót dla kart otwartych meczów. Każdy wpis ma `matchId`, `lineupsAvailable`, `home` i `away`. `lineupsAvailable: true` oznacza, że szczegóły meczu pokazują już obie wyjściowe jedenastki. Dane drużyny zawierają `recentMatches`, `leaguePosition`, liczniki `missing` i `questionable` oraz pole `form` dla dotychczasowych klientów. Wartość `null` licznika oznacza brak zaimportowanego raportu, a `0` oznacza brak zgłoszeń danego rodzaju w raporcie. `leaguePosition` podaje `leagueName` i `position` w lidze krajowej albo `null`, gdy miejsce jest nieznane lub starsze niż trzy dni.

Opcjonalne `modelForecasts` w rundzie zawiera prognozy zapisane przed meczem. Każdy wpis ma `matchId`, `capturedAt` (ISO 8601 UTC) i wartości procentowe `home`, `draw` oraz `away`. Odczyt udostępnia wpis po zamknięciu typowania, gdy termin i drużyny odpowiadają zapisowi prognozy. Widok „Gracze kontra model” liczy trafienia 1/X/2 po regulaminowym czasie na tej samej puli zakończonych meczów. W zależności od wyboru porównuje z modelem najczęstsze wskazania grupy lub ujawnione typy jednego gracza.

`recentMatches` zawiera do pięciu rozegranych spotkań drużyny z rozgrywek pokrytych przez dostawcę, w kolejności od najstarszego do najnowszego. Każde spotkanie zawiera `fixtureId`, `opponentName`, opcjonalny `opponentLogoUrl`, `competition`, `kickoffAt`, `goalsFor`, `goalsAgainst` i `result` (`W`, `D` lub `L`). Wynik jest podany z perspektywy drużyny po regulaminowym czasie lub dogrywce. `penaltyGoalsFor` i `penaltyGoalsAgainst` zawierają wynik serii karnych, gdy rozstrzygnęła spotkanie. Ten zapis jest wyłącznie kontekstem przedmeczowym. Zapis typów korzysta z osobnych reguł. Skróty są odczytywane zbiorczo z PostgreSQL w ramach tego samego żądania o rundy.

## Moje typy

`GET /api/v1/player/betting-rounds/{roundId}/predictions` zwraca zapisane typy zalogowanego gracza, `serverNow` i zbiorczy `outcomeCounts`. Każdy wpis rozkładu zawiera `matchId` oraz liczbę wskazań na gospodarzy (`home`), remis (`draw`) i gości (`away`).

Własny typ zawiera `revision` i zapisane `homeTeamId` i `awayTeamId`. Jeśli para w katalogu się zmieniła, wpis zachowuje wcześniejszy wynik, zwraca `requiresConfirmation: true` i `points: null`. Taki zapis jest dostępny dla właściciela. Ranking, statystyki, podsumowanie, typy innych graczy i rozkład 1/X/2 go pomijają.

`POST /api/v1/player/betting-rounds/{roundId}/predictions` wymaga `matchId`, `homeTeamId`, `awayTeamId`, `homeGoals` i `awayGoals` dla każdego typu. Przy zmianie przekaż `expectedRevision` z ostatniego odczytu. Przy pierwszym zapisie przekaż `null`. Konflikt wymaga odświeżenia i potwierdzenia aktualnej wersji przez gracza. Identyfikatory tworzą uporządkowaną parę z listy meczów. Gdy para otwartego meczu się zmieniła, odpowiedź `rejected` zwraca `PARTICIPANTS_CHANGED` dla tego meczu. Pozostałe poprawne typy są zapisywane. Po odświeżeniu terminarza gracz może ponownie wpisać wynik do terminu zamknięcia.

Rozkład obejmuje mecze z opublikowanej rundy, które spełniają regułę ujawnienia stosowaną w „Typach graczy” i mają co najmniej jeden zapisany typ. Frontend pobiera te liczby razem z własnymi typami.

Podczas meczu typ może zawierać `provisionalPoints`, czyli podgląd punktów wyliczony na podstawie bieżącego rezultatu. Pole `points` zawiera rozliczone punkty.

## Historia własnych typów

`GET /api/v1/player/betting-rounds/{roundId}/predictions/history` wymaga sesji gracza i nagłówka `X-Expected-Player`. Serwer wybiera gracza na podstawie sesji. Niezgodność nagłówka daje 409, brak uwierzytelnienia 401. Pusta lista oznacza brak dostępnej historii w tej rundzie.

Lista zawiera pola `action`, `recordedAt`, `homeName`, `awayName`, `homeGoals` i `awayGoals`, od najnowszego wpisu. Wartości `SAVED`, `CHANGED` i `WITHDRAWN` opisują skuteczne zmiany, a wynik przy wycofaniu to usunięty typ. Wpis `INITIAL` pochodzi sprzed V54 i nie ma daty. Identyfikatory drużyn pochodzą z danego zapisu, nazwy z bieżącego katalogu. Zegar PostgreSQL jest wspólny dla oceny terminu i czasu wpisu. Kolejność zapisów w jednej paczce nie oznacza osobnych kliknięć.

Zapis i wycofanie dopisują zdarzenia w tej samej instrukcji SQL z wierszy `RETURNING`. Odrzucone pozycje, ponowienie wycofania bez istniejącego typu i szkice w przeglądarce nie tworzą zdarzeń. Historia nie uczestniczy w punktacji.

## Wycofanie własnego typu

`DELETE /api/v1/player/betting-rounds/{roundId}/predictions/{matchId}` wymaga sesji gracza, tokenu CSRF i parametru `expectedRevision`. Odpowiedź 200 zawiera `status` i `serverNow` (ISO 8601 UTC).

| Status | Znaczenie |
| --- | --- |
| `WITHDRAWN` | Dla tego gracza i meczu nie ma zapisanego typu. Powtórzenie żądania przed rozpoczęciem meczu zwraca ten sam `status`. |
| `LOCKED` | Mecz ma status inny niż `NS`, nie ma potwierdzonego terminu, termin upłynął lub typy zostały wcześniej ujawnione. |
| `NOT_IN_ROUND` | Mecz nie należy do wskazanej rundy. |

Nieistniejąca lub nieopublikowana runda zwraca 404. Zapis i wycofanie korzystają z tej samej blokady gracza. O wycofaniu decydują członkostwo meczu w rundzie, jego status i zegar PostgreSQL.

`POST /api/v1/player/betting-rounds/{roundId}/predictions/withdrawals` przyjmuje pole `withdrawals` z listą od 1 do 256 obiektów z polami `matchId` i `expectedRevision`. Identyfikatory spotkań muszą być unikalne. W tej samej transakcji wycofuje własne typy dla otwartych meczów rundy. Odpowiedź zwraca `serverNow` oraz `results` z `matchId` i `status` każdego spotkania. Sesja gracza i CSRF są obowiązkowe.

## Ranking sezonu

`GET /api/v1/player/seasons/{seasonCode}/ranking` jest dostępny dla gości. Tylko sesja gracza pozwala rozpoznać jego pozycję w odpowiedzi przez `isCurrentPlayer`. Zalogowany gracz dostaje też `playerId` każdego wpisu w `entries` i `projectedEntries`, potrzebne do linku do pojedynku. Gość i administrator nie otrzymują tego pola. Panel administratora odczytuje ten sam ranking przez `GET /api/admin/seasons/{seasonCode}/ranking` w sesji administratora.

Parametr `roundId` obejmuje jedną opublikowaną rundę. `throughRoundId` obejmuje opublikowane rundy od początku sezonu do wybranej rundy włącznie. Bez obu parametrów ranking obejmuje cały sezon. Podanie obu parametrów daje 400, a runda z innego sezonu lub bez publikacji daje 404.

Punkty są przeliczane z bieżących wyników także dla wcześniejszych zakresów. Odpowiedź wskazuje `roundId` oraz `throughRoundId`, a `latestScoredRound` odnosi się do ostatniej rozliczonej rundy w wybranym zakresie narastającym. Gracze pytający w tej samej chwili dostają wynik jednego wspólnego odczytu ([ADR 0016](../decisions/0016-shared-ranking-read.md)). Tak samo działa [podsumowanie rundy](#podsumowanie-rundy).

Pole `entries` obejmuje punkty rozliczone. `liveEntries` zawiera osobny podgląd punktów z meczów w trakcie gry, z nazwą gracza i liczbą typów objętych podglądem.

`projectedEntries` zwraca przewidywaną klasyfikację, gdy w danym zakresie można policzyć punkty na żywo. Stosuje wybrane sortowanie i reguły remisów rankingu. Każdy wpis obejmuje `position`, `officialPosition`, `displayName`, łączne `points`, składowe `livePoints` i `livePredictions`, a także `exactScores`, `correctOutcomes` oraz `isCurrentPlayer`. Dla gracza bez rozliczonego typu `officialPosition` ma wartość `null`. Gdy podgląd punktów na żywo jest niedostępny, lista jest pusta.

`nextGoals` odpowiada zalogowanemu graczowi, które miejsce miałby w przewidywanej klasyfikacji po jednym kolejnym golu. Każdy wpis dotyczy jednego meczu w regulaminowym czasie gry i ma `matchId`, wynik wyjściowy `homeGoals` i `awayGoals` oraz `home` i `away` z polami `position` i `points`. Gol zmienia punkty wszystkich, którzy typowali ten mecz, więc własne miejsce może się zmienić także bez własnego typu. Lista jest pusta dla gościa, administratora, gracza spoza klasyfikacji i wtedy, gdy nic nie trwa. Mecz bez żadnego typu nie ma wpisu. Start pokazuje odpowiedź tylko wtedy, gdy wynik wyjściowy zgadza się z pokazywanym wynikiem meczu. Uzasadnienie: [ADR 0015](../decisions/0015-trial-goals.md).

## Typy graczy

`GET /api/v1/player/betting-rounds/{roundId}/players-predictions` jest dostępny dla gości i zalogowanych graczy. Zwraca `roundId`, `serverNow` (ISO 8601 UTC) i `players`. Uczestnik ma `id`, `displayName`, `isCurrentPlayer` oraz `predictions`. Każdy ujawniony typ zawiera `matchId`, `homeGoals`, `awayGoals` i nullable `points`. Nie ma adresów e-mail ani danych uwierzytelnienia. Metadane spotkań pochodzą z publicznego odczytu opublikowanych rund.

W odpowiedzi publicznej uczestnik pojawia się po ujawnieniu pierwszego typu i otrzymuje identyfikator przypisany do rundy. Po zalogowaniu lista obejmuje wszystkich uczestników, którzy zapisali typ. `predictions: []` oznacza brak ujawnionych typów. SQL zwraca wartości typu wyłącznie przy znanym terminie `kickoffAt <= serverNow` i rozpoznanym statusie dopuszczającym ujawnienie. Statusy `TBD`, `PST`, `CANC`, nieznane wartości oraz brak terminu pozostawiają wynik ukryty. Dotyczy to również własnych typów w tym widoku. Edycja i pełny odczyt własnych zapisów pozostają w „Moich typach”.

Czas PostgreSQL, lista uczestników, wyniki i punkty pochodzą z jednego zapytania. Punkty wylicza wspólne `PredictionScoring` według [reguły po 90 minutach](../decisions/0007-prediction-score-and-deadline.md). `points: null` oznacza brak rozliczenia. Przyczyną może być oczekiwanie na wynik, odwołanie spotkania, walkower bez wyniku regulaminowego lub zmiana drużyn. `0` jest rozliczonym wynikiem. W trakcie meczu odpowiedź może dodatkowo zawierać `provisionalPoints`. Korekta wyniku jest uwzględniana przy następnym odczycie.

Odpowiedź ma `Cache-Control: no-store`. Niepoprawny UUID daje 400, a nieistniejąca lub nieopublikowana runda 404. Opublikowana runda bez uczestników zwraca 200 z pustą listą. Przejściowa awaria bazy daje 503, pozostały błąd SQL 500, bez ujawniania szczegółów połączenia.

Przepływ: `PlayersPredictionsController` → `PlayersPredictionsQuery` → `PredictionScoring` → rekordy odpowiedzi. Frontend waliduje kontrakt w `features/players-predictions/api/players-predictions.ts`. `PlayerAccountsIT` weryfikuje granicę ujawnienia, chronione statusy, zakres opublikowanej rundy i rozliczanie.

## Profil drużyny w sezonie

`GET /api/v1/seasons/{seasonCode}/teams/{teamId}/profile` jest publiczny. Zwraca `seasonCode`, `team` (`id`, `name`, `logoUrl`), opcjonalne dane `profile` i listę `recentMatches` wraz z czasem jej pobrania `recentMatchesCapturedAt`. Profil obejmuje nazwę kraju, skrót klubu, rok założenia oraz stadion z nazwą, miastem, pojemnością i adresem zdjęcia, o ile dostawca je podał. Bilans fazy ligowej jest już w odczycie katalogu i nie jest powielany w profilu.

Zapis profilu i ostatnich meczów dotyczy wskazanego sezonu. Znana drużyna sezonu bez dodatkowych danych ma `profile: null` i pustą listę meczów. Niepoprawny identyfikator lub kod sezonu daje 400. Brak drużyny w meczach i tabeli wskazanego sezonu daje 404. Otwarcie profilu w tabeli Rozgrywek odczytuje wyłącznie PostgreSQL.

Pole `players` ma wartość `null` przed zapisaniem kompletu danych. Po imporcie zawiera `capturedAt` i `items` dla zawodników z odnotowanym występem w wybranym klubie, sezonie i rozgrywkach. Lista korzysta ze statystyk sezonowych, więc obejmuje także kwalifikacje, jeśli zwraca je dostawca. Każda pozycja zawiera `id`, `name`, `photoUrl`, `nationality`, `position`, `appearances`, `starts`, `minutes`, `goals`, `assists`, `yellowCards`, `redCards` i `averageRating`. Brak wartości daje `null`, a zero pozostaje wartością statystyki. `position` przyjmuje `GOALKEEPER`, `DEFENDER`, `MIDFIELDER` lub `FORWARD`. Zakładka Zawodnicy korzysta z tej samej odpowiedzi co podsumowanie.

Pole `squad` ma wartość `null` przed pierwszym zapisem aktualnej kadry klubu. Po imporcie zawiera `capturedAt` i listę `items` z polami `id`, `name`, `photoUrl`, `position`, `number` i `age`. Pozycja, numer i wiek mogą być niepodane. Wiek pochodzi z ostatniej migawki API-Football. Dane z tabel V44 są wspólne dla profili tego klubu we wszystkich sezonach, a nazwy i zdjęcia są odczytywane z `lmuml.football_players`.

`coaches` zawiera trenerów zapisanych dla klubu i sezonu, od najpóźniej rozpoczętej kadencji. Wpis ma `id`, `name`, `photoUrl`, `nationality`, `startedOn`, `endedOn` i `trophies`. Daty kadencji mogą mieć wartość `null`. `trophies` jest zapisem wygranych z całej kariery trenera i zawiera `capturedAt` oraz `items` z polami `competition`, `country` i `season`. Wartość `null` oznacza brak zapisu trofeów, a pusta lista oznacza udany odczyt bez zwycięstw. Dane są odczytywane w ramach profilu klubu.

V37 zapisuje statystyki sezonowe w `lmuml.season_team_player_entries`, po jednym wierszu na parę klubu i zawodnika w danym sezonie. `lmuml.season_team_players` przechowuje czas pobrania kompletnej kadry, a nazwisko, zdjęcie i narodowość pochodzą z `lmuml.football_players`. Import zastępuje wpisy i aktualizuje czas pobrania w jednej transakcji po odebraniu wszystkich stron.

V38 przechowuje nazwisko, portret i narodowość trenera w `lmuml.football_coaches`. Kadencje w `lmuml.season_team_coaches` i trofea w `lmuml.coach_trophies` odwołują się do tego samego identyfikatora dostawcy. Mecze z zapisanym ID trenera korzystają z jego portretu przy istniejącym nazwisku z dnia meczu.

## Stadion meczu i klubu

Publiczny `GET /api/v1/matches/{matchId}/venue` zwraca nazwę, miasto, pojemność, zdjęcie, adres, kraj i nawierzchnię jako `name`, `city`, `capacity`, `imageUrl`, `address`, `country` i `surface`. Wszystkie pola mogą mieć wartość `null`. Odpowiedź 404 oznacza brak danych o miejscu tego meczu. `profile.stadium` w profilu klubu korzysta z tego samego formatu.

Widok meczu łączy `matches.venue_api_football_id` z `football_venues.api_football_id`. Profil klubu korzysta z ID stadionu zapisanego z `/teams`. Nazwa i miasto zapisane przy meczu oraz dane stadionu zapisane w profilu klubu uzupełniają braki w katalogu. Rozwinięcie sekcji Stadion odczytuje własne API LMuML.

## Kariera piłkarza

Publiczny `GET /api/v1/seasons/{seasonCode}/teams/{teamId}/players/{playerId}/career` sprawdza listę zawodników klubu w wybranym sezonie, a potem zwraca przekrojową historię danego gracza. `playerId` jest dodatnim identyfikatorem dostawcy. Niepoprawny kod lub identyfikator daje 400. Brak piłkarza na zapisanej liście wybranego klubu i sezonu daje 404.

Odpowiedź zawiera `playerId` i dwie osobno aktualizowane sekcje z `capturedAt` oraz `items`. Sekcja `teams` opisuje kluby i reprezentacje przez `id`, `name`, `logoUrl` i tablicę lat `seasons`. Sekcja `transfers` daje `date` w ISO, `type` z odpowiedzi dostawcy oraz `from` i `to` w formacie `{id,name,logoUrl}`. Nieznany kierunek po jednej stronie, brak herbu lub brak typu może mieć wartość `null`. Sekcja ma wartość `null` przed zapisaniem danych. Zapisany pusty wynik ma `items: []`. Widok kariery odczytuje PostgreSQL po rozwinięciu przez użytkownika.

Historia kariery, obie strony transferu i klasyfikacje sezonowe korzystają z nazw i herbów z `lmuml.teams`, łączonych po identyfikatorze dostawcy. Jeśli w katalogu brakuje klubu albo herbu, odpowiedź korzysta z danych zapisanych podczas importu.

Pole `profile` zawiera `firstName`, `lastName`, `birthDate`, `birthPlace`, `birthCountry`, `heightCm`, `weightKg` i `capturedAt`. Profil ma wartość `null` przed pierwszym zapisem, a brakujące informacje mają wartość `null` w obrębie profilu. Wzrost i waga są liczbami w centymetrach i kilogramach. Wspólny profil w `lmuml.football_player_profiles` jest przypisany do ID piłkarza w `lmuml.football_players`, a dostęp z danego klubu nadal wymaga obecności zawodnika w kadrze tego sezonu.

Pole `trophies` zawiera `capturedAt` i tablicę `items` z polami `competition`, `country` i `season`. Ma wartość `null` przed pierwszym poprawnym zapisem. Pokazujemy zwycięstwa z podanym sezonem z całej kariery zawodnika. Dane są współdzielone między widokami klubów i sezonów po ID z katalogu piłkarzy.

Pole `absences` zawiera `capturedAt` i tablicę `items` od najnowszej daty rozpoczęcia. Każdy wpis ma `reason` z API-Football, `startDate` i `endDate` w ISO. Niepodana data zakończenia ma wartość `null`. Wartość `absences: null` oznacza brak zapisu, a `items: []` pustą historię u dostawcy. Migrowana przez V42 tabela `lmuml.football_player_absences` jest powiązana z katalogiem piłkarzy. Bieżące zgłoszenia dotyczące konkretnego meczu dalej obsługuje endpoint zapowiedzi.

Pole `seasonPerformance` udostępnia `competitionName` oraz `items` z maksymalnie czterech ostatnich sezonów z danymi w rozgrywkach wskazanych przez adres. Wpis zawiera `year` jako rok rozpoczęcia sezonu, klub `team` w formacie `{id,name,logoUrl}` oraz `appearances`, `goals`, `assists` i `minutes`. Brak miary ma wartość `null`. Po zmianie klubu w tym samym sezonie zawodnik ma osobny wpis dla każdego klubu. Dane sezonu otwartego w profilu pochodzą ze statystyk klubowych, a poprzednie lata mogą korzystać z uzupełnień zapisanych przez V46. Brak danych do porównania daje `seasonPerformance: null`.

## Zapowiedź meczu

Publiczny `GET /api/v1/matches/{matchId}/preview` odczytuje zapowiedź z PostgreSQL. Znany mecz zwraca `200` z `matchId` i sekcjami opisanymi poniżej. Każda sekcja ma czas ostatniego pobrania `capturedAt` w ISO 8601 UTC. Wartość `null` na poziomie sekcji oznacza brak pasującego zapisu. Niepoprawny UUID daje `400`, a nieznany mecz `404`.

| Pole | Zawartość |
| --- | --- |
| `headToHead` | Do pięciu wcześniejszych zakończonych spotkań. Każdy element `items` zawiera `kickoffAt`, `competition`, `homeTeam`, `awayTeam`, `homeGoals` i `awayGoals`. Wyniki dotyczą 90 minut wraz z czasem doliczonym. Data, rozgrywki i gospodarze pochodzą z danego historycznego spotkania. |
| `homeForm` i `awayForm` | Forma drużyny w sezonie tych rozgrywek. `recentForm` to ciąg do pięciu rezultatów z oznaczeniami `W`, `D` i `L`. To pole oraz liczby `played`, `won`, `drawn`, `lost`, `goalsFor`, `goalsAgainst` i `cleanSheets` mogą mieć wartość `null`, jeśli dostawca ich nie podał. |
| `absences` | Każdy element `items` zawiera `side` (`HOME` albo `AWAY`), `playerName`, `status` i `reason` (tekst albo `null`). Status `MISSING` oznacza zgłoszoną nieobecność, `QUESTIONABLE` niepewny udział, a `UNKNOWN` brak rozpoznanego statusu. |

Puste `absences.items` po udanym odczycie oznacza brak zgłoszeń u dostawcy w chwili pobrania. Puste `headToHead.items` oznacza brak wcześniejszych spotkań w dostępnych danych. Zapowiedź jest widoczna w szczegółach spotkania dostępnych z Rozgrywek i Moich typów. [Harmonogram i limity pobrań](../planning/api-football-pro.md#wdrożenie-dla-aktywnego-sezonu)

## Statystyki meczu

Publiczny `GET /api/v1/matches/{matchId}/statistics` odczytuje porównanie z PostgreSQL. Zwraca `matchId` (UUID), `capturedAt` (ISO 8601 UTC) oraz `home` i `away`. Każdy zestaw ma `shotsTotal`, `shotsOnTarget`, `possessionPercent`, `corners`, `fouls` i `saves`. Brak konkretnej wartości daje `null`. Liczba zero pozostaje wynikiem. `possessionPercent` jest liczbą od 0 do 100.

Jeśli są zapisane dane z przynajmniej jednej połowy, odpowiedź zawiera też `periods` z obiektami `{period,capturedAt,home,away}`. Pole `period` przyjmuje `FIRST_HALF` lub `SECOND_HALF`. Każde porównanie ma własny czas pobrania i wymaga zgodności obu drużyn z aktualną obsadą meczu. Wartości pochodzą z dedykowanych tablic dostawcy. V45 przechowuje je w `lmuml.match_half_statistics`.

Odpowiedź 200 wymaga zapisu obu drużyn z tej samej próbki i ma `Cache-Control: no-store`. Brak zapisu lub meczu daje 404, niepoprawny UUID 400, a czasowa awaria odczytu 503. Terminarz jest niezależny od statystyk. Widok pobiera porównanie po wybraniu „Statystyki” w szczegółach zakończonego, trwającego lub wstrzymanego meczu.

Importer przypisuje strony na podstawie identyfikatorów drużyn w katalogu i zapisuje obie w jednej transakcji. Gdy zmieni się uczestnik meczu, odczyt zwraca 404 do czasu importu próbki dla aktualnej pary. Publiczny kontrakt zawiera znormalizowane wartości. Oryginalna próbka i metadane zostają w katalogu importu. [Instrukcja synchronizacji jednego meczu](local-environment.md#statystyki-pojedynczego-spotkania).

## Portrety piłkarzy

Składy i indywidualne statystyki zwracają opcjonalne `photoUrl`. Przebieg zwraca `playerPhotoUrl` i `relatedPlayerPhotoUrl`, a zapowiedź zwraca `photoUrl` przy zgłoszonej nieobecności, jeśli import zawierał ID piłkarza. Adresy pochodzą ze wspólnego katalogu `lmuml.football_players`, kluczowanego przez `api_football_id`. Nazwiska i statystyki z dnia spotkania pozostają w zapisie tego meczu. Profil klubu i klasyfikacje sezonowe również korzystają z katalogu. Odczyty tych widoków nie uruchamiają zapytań do API-Football.

## Przebieg meczu

Publiczny `GET /api/v1/matches/{matchId}/events` zwraca `matchId`, `capturedAt` (ISO 8601 UTC) i uporządkowaną listę `events`. Zdarzenie ma `minute`, opcjonalny czas doliczony `addedTime`, stronę `side` (`HOME`, `AWAY` albo `null`), rodzaj `kind`, `playerName` oraz `relatedPlayerName`. Brak nazwiska daje `null`. Dla zmiany te dwa pola oznaczają zawodnika schodzącego i wchodzącego. Dla gola drugie pole oznacza asystującego, jeśli występuje w odpowiedzi dostawcy.

`kind` przyjmuje `GOAL`, `OWN_GOAL`, `PENALTY_GOAL`, `MISSED_PENALTY`, `YELLOW_CARD`, `SECOND_YELLOW_CARD`, `RED_CARD`, `SUBSTITUTION`, `VAR`, `GOAL_CANCELLED`, `PENALTY_CONFIRMED`, `PENALTY_CANCELLED` lub `UNKNOWN`. Zdarzenia z tym samym czasem zachowują kolejność dostawcy. Dane pochodzą z pojedynczej zapisanej próbki dla bieżącej pary drużyn. `200` z `events: []` oznacza zapisaną pustą listę. Gdy próbki brakuje lub zmienił się uczestnik meczu, odpowiedź ma status `404`. Odczyt ma `Cache-Control: no-store`. [Instrukcja synchronizacji zdarzeń](local-environment.md#zdarzenia-pojedynczego-spotkania).

## Składy meczu

Publiczny `GET /api/v1/matches/{matchId}/lineups` zwraca `matchId`, `capturedAt` (ISO 8601 UTC) i składy `home` oraz `away`. Każdy skład ma `formation`, `coachName`, `coachPhotoUrl`, `starters` i `substitutes`. Starszy zapis składu bez ID trenera zwraca `coachPhotoUrl: null`. Zawodnik ma `name`, `number`, `position`, `gridRow` i `gridColumn`. Ustawienie, trener, numer i współrzędne mogą mieć wartość `null`, a `position` przyjmuje `GOALKEEPER`, `DEFENDER`, `MIDFIELDER`, `FORWARD` lub `UNKNOWN`. Współrzędne oznaczają rząd od własnej bramki i kolejność zawodnika w rzędzie według dostawcy.

Listy zachowują kolejność ze źródła. Odpowiedź `200` wymaga obu składów z tej samej próbki dla bieżących uczestników. Brak zapisu daje `404`, a odpowiedź ma `Cache-Control: no-store`. [Instrukcja synchronizacji składów](local-environment.md#składy-pojedynczego-spotkania).

Wpis zawodnika zawiera też `rating`, `goals`, `assists`, `substitutedOn` i `substitutedOff`. Dwa ostatnie mają postać `{minute, addedTime}`. Każde z tych pól może mieć wartość `null`. Odczyt łączy zapisane dane na podstawie meczu, strony i identyfikatora zawodnika u dostawcy. Identyfikator pozostaje wewnętrzny.

## Statystyki zawodników meczu

Publiczny `GET /api/v1/matches/{matchId}/player-statistics` zwraca `matchId`, `capturedAt` (ISO 8601 UTC) oraz listy zawodników `home` i `away`. Każdy wpis ma `name`, `number`, `position`, `minutes`, `rating`, `goals`, `assists`, `shotsTotal`, `shotsOnTarget`, `passesTotal`, `keyPasses`, `tackles` i `saves`. Pozycje mają tę samą reprezentację co w składach. Pola liczbowe mogą być `null`. Ocena pochodzi od dostawcy i mieści się w skali od 0 do 10. Wartość zero i brak danej są rozróżniane.

Odpowiedź `200` obejmuje jedną próbkę z danymi obu aktualnych uczestników. Brak zapisu daje `404`. Odpowiedź ma `Cache-Control: no-store`. [Instrukcja synchronizacji statystyk zawodników](local-environment.md#statystyki-zawodników-pojedynczego-spotkania).

## Statystyki typowania

Publiczny `GET /api/v1/seasons/{seasonCode}/prediction-statistics` zwraca `seasonName`, `playersWithSettledPredictions`, `settledPredictions`, `exactScores` i `correctOutcomes`. Liczba graczy obejmuje osoby z co najmniej jednym rozliczonym typem w opublikowanych rundach sezonu. `leaders` zawiera do pięciu pozycji z `position`, `displayName` i `points`. `sharedCutoff` wskazuje, że ostatnie prezentowane miejsce dzielą też gracze spoza listy. Kolejność rozstrzygają punkty, a potem dokładne wyniki. Każdy element `rounds` ma `number`, `name` i zbiorcze `points`, `settledPredictions`, `exactScores` oraz `correctOutcomes`. Ten odczyt udostępnia nazwy graczy z czołówki. Pełny ranking i ujawnione typy mają własne publiczne odczyty.

`GET /api/v1/player/seasons/{seasonCode}/statistics` wymaga sesji i zwraca statystyki zalogowanego gracza. Zawiera `seasonName`, `totals` z `points`, `settledPredictions`, `exactScores` i `correctOutcomes`, a także `rounds` i `history`. Każda rozliczona runda gracza ma `id`, `number`, `name` i te same cztery miary. Rundy są uporządkowane według numeru. Sezon bez rozliczonych typów gracza ma zerowe sumy i puste listy.

Tylko prywatna odpowiedź zawiera historię. Serwer wylicza ją z rozliczonych typów w PostgreSQL bez zapytań do API-Football.

- `history.standings` podaje numer rundy, miejsce gracza, liczbę sklasyfikowanych graczy i sumę punktów do tej rundy włącznie. Od pierwszego rozliczonego typu gracza uwzględniamy także rundy, w których punktowali tylko inni. Ranking stosuje te same reguły remisów co tabela sezonu. Po korekcie wyniku historia może się zmienić.
- `history.picks` zawiera wyłącznie rozliczone typy gracza, uporządkowane według terminu meczu, a przy tym samym terminie według identyfikatora meczu. Serię tworzą kolejne oddane typy. Klient łączy je z katalogiem meczów przez `matchId`, żeby pokazać wyniki obu drużyn i statystyki klubów.
- `consensus` porównuje wybór 1/X/2 z głosami pozostałych graczy. Przy mniej niż trzech innych typach zwracamy `TOO_FEW`. Bez ponad połowy głosów na jeden wariant zwracamy `SPLIT`. W pozostałych przypadkach gracz wybrał tak jak większość (`WITH_MAJORITY`) albo inaczej (`AGAINST_MAJORITY`).

W obu odpowiedziach `analysis.correctHomeGoals` oraz `analysis.correctAwayGoals` zliczają trafienia liczby bramek odpowiednio gospodarzy i gości. Dokładny wynik zwiększa oba liczniki. Wykres porównuje odsetki wśród wszystkich rozliczonych typów w danym zakresie.

Obie odpowiedzi zawierają też `analysis` obliczone dla rozliczonych typów z danego zakresu. W `choices` każdy wiersz opisuje wybrany wynik `outcome` (`HOME`, `DRAW`, `AWAY`). Pola `homeWins`, `draws` i `awayWins` zliczają typy według rzeczywistego rozstrzygnięcia po 90 minutach. Brak typów na dany wariant oznacza brak podstaw do wyliczenia skuteczności.

Pola `oneGoalOff` i `twoGoalsOff` liczą typy, w których suma bezwzględnych błędów dla obu zespołów wynosiła odpowiednio jeden i dwa gole. Typ 2:1 przy wyniku 1:2 daje błąd dwóch goli. Sumy `predictedGoals` oraz `actualGoals` liczą bramki dla tych samych typów, więc wynik spotkania wchodzi do sumy tyle razy, ile osób je wytypowało. Średnie dzielimy przez liczbę rozliczonych typów. Porównanie „Wszyscy” uwzględnia też bieżącego gracza.

Oba odczyty używają [reguły punktacji](../decisions/0007-prediction-score-and-deadline.md) i rozliczają tylko mecze znanego terminu, który już upłynął. Pokazują dane bieżącego importu z `Cache-Control: no-store`. Kod sezonu w nieprawidłowym formacie daje 400, brak sezonu 404. Prywatny odczyt bez sesji daje 401.

## Podsumowanie rundy

Mecze odwołane i walkowery pomijamy w punktacji i statystykach typowania. Pozwalają zamknąć rundę. Jeśli wszystkie spotkania pominięto, `winners` pozostaje puste, a `personal` ma wartość `null`. Przełożenie, przerwanie, niekompletny wynik regulaminowy i oczekiwanie na przypisanie zarezerwowanego finału wstrzymują podsumowanie.

`GET /api/v1/seasons/{seasonCode}/round-recap` zwraca `{ "recap": null }`, jeśli żadna opublikowana runda sezonu nie ma kompletu rozliczalnych spotkań. W przeciwnym razie `recap` zawiera jej `round` (`id`, `number`, `name`), zwycięzców `winners` (`displayName`, `points`) oraz `biggestClimbers` (`displayName`, `placesGained`). Awans porównuje klasyfikację sezonu przed uwzględnieniem rundy i po niej. Gracze bez wcześniejszego miejsca nie mają obliczanego awansu. Pełne remisy obejmują wszystkich współzwycięzców i graczy z równym największym awansem.

`personal` zwraca `points`, `position`, `previousPosition` i `bestMatch` (`matchId`, `homeTeamName`, `awayTeamName`, `points`) dla bieżącego gracza z rozliczonym typem. `position` to miejsce w samej rundzie, a `previousPosition` to miejsce w sezonie przed nią. Przed pierwszą rozliczoną rundą gracza `previousPosition` ma wartość `null`. Dla gości albo graczy bez rozliczonego typu ma wartość `null`. Odpowiedź jest oznaczona `Cache-Control: no-store` i `Vary: Cookie`. Nieznany sezon zwraca `404`.

## Model odpowiedzi dla Reacta

| Pole | Zawartość |
| --- | --- |
| `season` | `id`, `code`, `name`, `startYear` |
| `competition` | `id`, `code`, `name`, nullable `logoUrl` |
| `matches` | Lista wszystkich meczów tego sezonu |
| `fixturesCapturedAt` | Moment UTC w ISO 8601, kiedy pobrano ostatnią zapisaną próbkę meczów tego sezonu, lub `null` przed pierwszym importem próbki. |
| `fixturesRevision` | Licznik zapisów w obrębie sezonu od migracji V49. Początkowa wartość to 0, również dla wcześniej zaimportowanych danych. |
| `standings` | `null` przed importem tabeli lub `{ capturedAt, rows }`. Wiersz zawiera pozycję dostawcy, drużynę, punkty, liczbę meczów, zwycięstw, remisów, porażek, gole, ich różnicę i opcjonalną formę `W/D/L`. |
| `matches[].id` | UUID aplikacji |
| `tournamentRound` | Nullable opis rundy turnieju, odrębnej od kolejki typowania |
| `kickoffAt` | Moment UTC w ISO 8601 albo `null` |
| `status` | `state`, nullable `finishType`, `elapsedMinutes`, `extraMinutes` |
| `homeTeam`, `awayTeam` | Własne `id`, `name`, nullable `logoUrl` |
| `scores` | Pary `total`, `halfTime`, `regulationTime`, `extraTime`, `penalties` |
| Każda para wyniku | `home`, `away`: niezależnie liczba lub `null` |
| `homeWinner`, `awayWinner` | Nullable informacja źródłowa o zwycięzcy |

Przykład fragmentu jednego meczu po dogrywce, bez pozostałych metadanych:

```json
{
  "status": { "state": "FINISHED", "finishType": "EXTRA_TIME", "elapsedMinutes": 120, "extraMinutes": null },
  "scores": {
    "total": { "home": 1, "away": 1 },
    "halfTime": { "home": 0, "away": 0 },
    "regulationTime": { "home": 1, "away": 0 },
    "extraTime": { "home": 0, "away": 1 },
    "penalties": { "home": null, "away": null }
  }
}
```

Pary są zachowanymi polami dostawcy, bez sumowania i odejmowania: `total` pochodzi z `goals`, `regulationTime` z `score.fulltime`, pozostałe z odpowiednich par `score`. Dla zweryfikowanego Fenerbahçe–Lille wynik regulaminowy to 1:0 przy łącznym 1:1 i dogrywce 0:1. `0:0` jest wynikiem, a `null:null` brakiem danych. Nie uzupełniamy częściowo znanej pary zerem.

Zwycięzca jest zachowaną informacją, nie porównaniem `total` — szczególnie przy karnych. Odczyt nie oblicza punktów ani wyjątków dla walkowerów i przerwanych spotkań.

Lista jest pełna, bez filtrów, paginacji i ukrytego limitu. Porządek: `kickoffAt` rosnąco, nieznane terminy na końcu, przy tym samym terminie UUID rosnąco. Frontend formatuje datę w jawnej strefie użytkownika. Opcjonalne `logoUrl` w katalogu i opublikowanych rundach zawiera adres HTTP(S) albo `null`. Serwer pomija nieprawidłowe adresy również w starszych rekordach. Nie pobiera ani nie kopiuje obrazu.

## Status prezentacyjny

| `state` | Obecne kody źródłowe |
| --- | --- |
| `TIME_UNCONFIRMED` | TBD |
| `SCHEDULED` | NS |
| `LIVE` | 1H, 2H, ET, P, LIVE |
| `BREAK` | HT, BT |
| `SUSPENDED` | SUSP, INT |
| `FINISHED` | FT, AET, PEN |
| `POSTPONED` | PST |
| `CANCELLED` | CANC |
| `ABANDONED` | ABD |
| `AWARDED` | AWD, WO |
| `UNKNOWN` | Inne lub brakujące wartości |

`finishType` przyjmuje `REGULATION_TIME`, `EXTRA_TIME` lub `PENALTIES` odpowiednio dla FT/AET/PEN, w innych przypadkach `null`. Minuty są nullable wartościami źródłowymi. Zod zamienia rozpoznane ciągi JSON na enumy `MatchState` i `FinishType`. Nowa tekstowa wartość stanu trafia do `Unknown`, a nowy sposób zakończenia do `null`. Nieprawidłowy typ pola, np. liczba zamiast statusu, jest błędem kontraktu.

## Błędy i granice

| Przypadek | HTTP |
| --- | --- |
| Istniejący sezon, również pusty | 200; dla pustego `matches: []` |
| Kod niespełniający formatu | 400 |
| Poprawny kod nieistniejącego sezonu | 404 |
| Brak połączenia lub timeout odczytu | 503 |
| Inny błąd SQL, np. niezgodny schemat | 500 |

Kod ma maksymalnie 64 znaki: małe litery ASCII i cyfry, rozdzielane pojedynczymi myślnikami. SQL wiąże parametr. Błędy mają `application/problem+json` i stałe komunikaty bez treści wyjątków SQL lub połączenia, zgodnie ze [wsparciem ProblemDetail w Spring MVC](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html). Techniczne komunikaty są po angielsku; przyszły interfejs lokalizuje opisy dla użytkownika.

Przepływ: `SeasonMatchesController` → `SeasonMatchesQuery` → `SeasonMatchesResponse` → JSON. `MatchStatus` przekłada kod źródłowy na prezentację. Zapytanie z `LEFT JOIN` odróżnia pusty sezon od nieistniejącego. Katalog, czas pobrania meczów i tabela z `season_standings` korzystają z tej samej migawki PostgreSQL w transakcji tylko do odczytu.

Rola runtime ma SELECT tabel katalogu, `season_standings` z migracji V6 i `fixture_snapshot_times` z migracji V13. Widok zawiera klucz ligi, rok sezonu oraz czas pobrania. Surowe snapshoty są dostępne dla importera. Odpowiedź nie zawiera surowej koperty, identyfikatorów dostawcy, coverage, sekretów ani uprawnień do typowania. Klasy odczytu mają [warunek aplikacji webowej](https://docs.spring.io/spring-boot/api/java/org/springframework/boot/autoconfigure/condition/ConditionalOnWebApplication.html), więc nie powstają w jednorazowych profilach migracji, próbek i importu.

`fixturesCapturedAt` i `standings.capturedAt` odpowiadają za momenty pobrania dwóch osobnych próbek. Import z pliku zachowuje czas pierwotnego pobrania. Rozgrywki pokazują czas najnowszej obserwacji meczów w strefie Europe/Warsaw. Może ona dotyczyć tylko części spotkań.

`SeasonMatchesIT` sprawdza HTTP z prawdziwym PostgreSQL: zakres sezonu, UUID i logo, zmianę czasu, sortowanie, pusty sezon, walidację, nullable pola, 0:0, dogrywkę/karne, ograniczenia roli oraz awarię i odzyskanie bazy. `MatchStatusTest` sprawdza kody i nieznane wartości.

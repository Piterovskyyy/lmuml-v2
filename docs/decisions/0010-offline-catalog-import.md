# ADR 0010 — powtarzalny import katalogu z zachowanych próbek

Status: przyjęta 2 listopada 2026 r. Użytkownik zaakceptował import zapisanych plików, dedykowane konto zapisu, wspólną transakcję i kontrolę ponownego uruchomienia bez duplikatów.

## Przepływ

`ApiFootballSampleReader` czyta z jawnie wskazanego katalogu `leagues.json`, `fixtures.json` i dwa pliki `*.metadata.json`. Wymaga ograniczonych rozmiarów zwykłych plików, kompletnego JSON-a, zgodności metadanych i zakresu oraz oryginalnego `capturedAt`. Nie odczytuje klucza i nie pobiera danych przez HTTP.

`ApiFootballImportMapper` zamienia kontrakty dostawcy na osobny `ApiFootballImportBatch`. Przed otwarciem transakcji sprawdza wymagane identyfikatory/nazwy/statusy, daty, nieujemne wyniki/minuty, różne drużyny i duplikaty meczów. Pojedynczy błędny mecz pomija ([zasady z 29 grudnia](#pominięty-mecz)). Zachowuje nullable wartości, niezależne pary bramek i oryginalne wskazanie zwycięzcy. Coverage pochodzi z pełnego źródłowego JSON-a, więc nieznane flagi nie giną przy konwersji DTO.

`ApiFootballCatalogImporter` otwiera jedną transakcję: snapshot rozgrywek → snapshot meczów → zapis katalogu. Błąd lub konflikt wycofuje cały zakres. `ApiFootballCatalogWriter` wykonuje SQL przez JdbcClient, bez kontrolera, JPA lub dodatkowej warstwy interfejsów.

## Tożsamość i aktualizacje

- Rozgrywki i drużyny dopasowujemy po `api_football_id`, sezon po rozgrywkach i roku, mecz po `api_football_id`. Mecz, któremu dostawca zmienił numer, rozpoznajemy według [zasad z 29 grudnia](#mecz-pod-nowym-numerem).
- UUID jest kandydatem przy INSERT. Konflikt aktualizuje dane bez zastępowania istniejącego UUID lub kodu.
- Początkowe kody to `api-football-{leagueId}` i `api-football-{leagueId}-{year}`. Zmiana nazwy dostawcy nie zmienia kodu.
- Wspólne drużyny i rozgrywki mają `source_captured_at`. Starsza obserwacja z innego sezonu może dodać jego mecze, ale nie nadpisze nowszej nazwy/logo wspólnego obiektu. Istniejące rekordy bez znanej chwili źródłowej przyjmują pierwszą obserwację.
- Mecz z istniejącym ID dostawcy nie jest automatycznie przenoszony do innego sezonu: konflikt zatrzymuje import.
- Brak meczu w odpowiedzi nie powoduje DELETE. Poprawna pusta lista nie usuwa historii.
- Metadane pochodzące z API są zarządzane przez importer; ponowny import może zastąpić ich ręczne lokalne poprawki. Osobny mechanizm własnych nadpisań nie jest częścią tego etapu.

Nie wyliczamy punktów, własnych kolejek, reguł przełożeń ani dostępności typowania. Nie interpretujemy brakujących wyników jako zera.

## Odrębny proces i rola

Profil `api-football-import` uruchamia zadanie jednorazowo bez serwera HTTP, Flyway i klienta API. Launcher przekazuje wyłącznie konfigurację bazy importera. `LMUML_IMPORT_DB_USER/PASSWORD` są odrębne od administratora, migratora i runtime. Generator dopisuje brakujące dane bez rotacji istniejących haseł i kluczy.

[V5](../../backend/src/main/resources/db/migration/V5__grant_catalog_import_access.sql) dodaje źródłowe czasy wspólnych obiektów oraz SELECT/INSERT/UPDATE katalogu i snapshotów dla roli importera. Ta rola nie ma DELETE/TRUNCATE, DDL ani odczytu historii Flyway. Provisioning tworzy rolę, CONNECT i USAGE; właściciel migracji nadaje prawa do tabel. Rola runtime pozostaje tylko do odczytu katalogu, bez snapshotów i sekretów importera.

Lokalnie: przygotowanie środowiska i ról → budowa/testy → migracje → jawna komenda importu. W przyszłym pobieraniu te same mapper, writer i transakcja mogą obsłużyć odpowiedzi klienta HTTP; pierwszy etap korzysta z zachowanych próbek bez kolejnego zużycia API.

## Uzupełnienie z 29 grudnia 2026 r.

Przyjęte przed startem aplikacji. Dotyczy każdego importu pełnego terminarza: codziennego, ręcznego „Pobierz wyniki” i z zapisanych plików.

### Pominięty mecz

Wcześniej jeden mecz z błędnym polem odrzucał cały terminarz, więc zmiana godziny innego spotkania nie trafiała do aplikacji.

- Mecz z brakującym lub nieprawidłowym polem jest pomijany, a pozostałe się zapisują. Dotyczy to też meczu bez podanej ligi lub sezonu. Jeśli był już w katalogu, zostaje z ostatnimi dobrymi danymi. Wraca sam przy pierwszym imporcie, w którym dostawca poda go poprawnie.
- Całą odpowiedź odrzucamy, gdy błędna jest ponad jedna dziesiąta meczów (jeden wolno pominąć zawsze) albo nie ma żadnego poprawnego. Powtórzony numer meczu oraz inna liga lub inny sezon niż w zapytaniu też odrzucają całość, bo podważają zakres odpowiedzi.
- Gdy odpowiedź podaje dwie nazwy lub dwa herby jednej drużyny, zostaje pierwszy wariant.
- „Synchronizacja wyników” w panelu podaje, ile meczów pominął ostatni pełny import sezonu i co stanie się dalej. Komunikat znika po imporcie bez pominięć. Wymienia mecze z katalogu, których ten import nie potwierdził, o ile nie ma ich więcej niż pominiętych. Większa liczba oznacza, że niektórych dostawca już nie podaje, więc nie wiadomo, które pominięto.
- Numery pominiętych meczów są w dzienniku serwera. W „Centrum API-Football” każdy ma zdarzenie „Pominięte mecze w terminarzu” z dopiskiem „Pozostałe zapisano”.

### Mecz pod nowym numerem

Wcześniej zmiana numeru u dostawcy tworzyła drugi mecz. Typy zostawały przy starym, który nie dostawał już wyniku, a kreator rund przestawał pokazywać cały etap.

Mecz w katalogu dostaje nowy numer, gdy jednocześnie:

- nowego numeru nie ma jeszcze w bazie;
- dokładnie jeden mecz tego sezonu ma tę samą rundę, gospodarza i gościa, a jego numeru nie ma już w pełnej odpowiedzi;
- do tego meczu pasuje dokładnie jeden nowy numer;
- mecz nie ma jeszcze końcowego wyniku (`FT`, `AET`, `PEN`, `AWD`, `WO`).

Zmienia się tylko `api_football_id`, potem zwykły zapis aktualizuje termin i stan. UUID, miejsce w rundzie, typy i szczegóły zostają, więc wynik spod nowego numeru rozlicza wcześniej oddane typy. Importer nadal niczego nie usuwa. Każda zmiana numeru jest w dzienniku serwera.

Gdy warunki nie są spełnione, nowy numer tworzy osobny mecz, tak jak dotąd. Wyjątkiem jest sytuacja, w której nie wiadomo, czy stary numer zniknął: jest wśród pominiętych meczów, pominięty mecz nie ma czytelnego numeru albo stary numer odświeżono już po pobraniu tej odpowiedzi. Zapis nowego numeru utrwaliłby wtedy podwójny mecz, więc czeka on do następnego importu i jest liczony razem z pominiętymi. Czeka najwyżej tak długo, aż od ostatniej poprawnej odpowiedzi ze starym numerem miną dwa dni. Potem przejmuje mecz, nawet jeśli dostawca nadal podaje błędny wpis.

Stary numer z odwołaniem (`CANC`) traktujemy tak, jakby zniknął, gdy ta sama odpowiedź podaje dokładnie jeden nowy, nieodwołany numer dla tej samej rundy, gospodarza i gościa. Mecz przechodzi pod nowy numer razem z typami. Gdy w katalogu jest też wpis tego spotkania, którego numer zniknął z odpowiedzi, nowy numer dostaje właśnie on. Odwołany numer spoza bazy nie tworzy drugiego meczu, jeśli to samo spotkanie jest już w katalogu albo w odpowiedzi pod innym numerem. Gdy odpowiedź podaje tylko ten odwołany numer, aplikacja przez dwa dni czeka na powrót właściwego i liczy go z pominiętymi, a potem uznaje odwołanie. Nie robi tego, dopóki dostawca podaje także właściwy numer, choćby z błędnym polem. Przełożony mecz (`PST`) podany obok nowego numeru nadal zostaje osobnym meczem.

Nowy numer może przyjść z wcześniejszym terminem. Typ oddany po prawdziwym pierwszym gwizdku, ale przed terminem znanym wtedy aplikacji, liczy się. Tak samo jest przy zwykłej zmianie godziny, ale taką zmianę aplikacja zauważa w ostatniej dobie przed meczem w ciągu około 15 minut. Nowy numer poznaje dopiero przy pełnym imporcie: codziennym albo ręcznym „Pobierz wyniki”. Czas, w którym można oddać spóźniony typ, jest więc dłuższy.

Nie rozpoznajemy meczu, w którym razem z numerem zmieniła się runda, drużyna lub gospodarz. Nie łączymy też dwóch meczów, które są już w katalogu. Wystarczy, że dostawca w jednym imporcie podał oba numery i żaden nie był odwołany. Późniejsze odwołanie jednego z nich niczego wtedy nie łączy, a typy zostają przy meczu, na który je oddano, także odwołanym.

## Weryfikacja i ograniczenia

Pełne `Maven verify` przeszło: 65 testów jednostkowych i 37 integracyjnych, bez pominięć. Siedem przypadków importera sprawdza metadane/snapshoty, stabilność identyfikatorów przy powtórce, nowsze i starsze źródła, odrzucenie błędnych danych, rollback po konflikcie sezonu, ochronę wspólnych metadanych między sezonami, brak usuwania przy pustej odpowiedzi i ograniczenia roli. Przeszły też 24 testy narzędzi Node.

Po zachowaniu lokalnej kopii wykonano V5, a następnie import rzeczywistych próbek sezonu 2024: 1 rozgrywka, 1 sezon, 81 drużyn, 279 meczów i 2 snapshoty. Powtórzono tę samą komendę; porównanie treści wszystkich pięciu tabel potwierdziło zachowanie wartości i UUID oraz brak dodatkowych rekordów. Oba procesy zakończyły się kodem 0. Nie wykonano nowych żądań API ani zapisów do starej aplikacji.

Importer nie działa jeszcze cyklicznie. Dane to historyczna Liga Mistrzów 2024/25 dostępna na koncie Free; nie potwierdzają obsługi zmian live, odwołań i korekt w trakcie rzeczywistego sezonu. Logi błędów komendy nie powtarzają surowych plików ani komunikatów SQL. Szczegółowa diagnoza błędnych wejść odbywa się w lokalnych próbkach/testach.

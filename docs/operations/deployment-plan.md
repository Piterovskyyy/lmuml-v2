# Plan wdrożenia i utrzymania

Stan: 29 października 2026 r., aktualizacja 31 października. **Propozycja do wspólnego wyboru, nie działająca infrastruktura.** Wybrano już [Flyway i osobny proces migracji](../decisions/0004-database-migrations.md). Hosting, domena, uwierzytelnianie, zadania i komunikacja na żywo nadal wymagają ustaleń. Dokument nie uruchamia zakupu ani wdrożenia.

## Granice

Potwierdzony kierunek to React/TypeScript, Java/Spring Boot, PostgreSQL i modularny monolit. Redis ma otrzymać rzeczywistą funkcję produkcyjną. Cel kosztowy: około 150 zł, maksymalnie 200 zł miesięcznie, bez statusu studenta i czasowych kredytów. Skala około 50 graczy nie zastępuje pomiaru obciążenia podczas meczu.

Stary projekt pozostaje dostępny i niezmieniony. Nowa aplikacja powstaje osobno; przeniesienie kont i historii wymaga odrębnego ustalenia. Nie zakładamy równoległego, niezależnego zapisu do obu systemów.

## Proponowana topologia

| Element | Rola i granica |
| --- | --- |
| Jeden VPS Linux, Docker Compose | Jeden host aplikacji i danych; prosty koszt i obsługa, lecz wspólny punkt awarii |
| Reverse proxy i statyczny frontend | Serwowanie plików Vite i przekazywanie żądań API; Caddy jest kandydatem, Nginx alternatywą |
| Jeden backend Spring Boot | API, logika oraz później uzgodnione zadania i aktualizacje na żywo |
| PostgreSQL w trwałym wolumenie | Autorytatywne typy, wyniki i rozliczenia; bez publicznego portu bazy |
| Redis w sieci wewnętrznej | Odbudowywalny cache katalogu Rozgrywek, działający lokalnie. [ADR 0014](../decisions/0014-season-catalog-cache.md) |
| Zaszyfrowane kopie poza VPS | Odtworzenie po utracie całego hosta; osobny dostawca lub niezależne miejsce przechowywania |

Proponujemy jedną domenę i trasę API pod tym samym originem. Proxy musi przekazać WebSocket na `/api/v1/season-updates` do Spring Boot. Jeśli proxy kończy TLS, Spring potrzebuje publicznego hosta i schematu HTTPS do sprawdzenia originu. Przekazywane nagłówki powinny pochodzić z proxy, które nadpisuje wartości przesłane przez klienta i jest jedyną publiczną drogą do backendu. Podczas próbnego wdrożenia sprawdzimy ustanowienie połączenia `wss:`, ping/pong i ponowne połączenie. Produkcja korzysta z gotowych obrazów. [ADR 0013](../decisions/0013-season-result-websocket.md), [Compose na jednym serwerze](https://docs.docker.com/compose/how-tos/production/).

Caddy potrafi uzyskiwać i odnawiać certyfikaty. Dla proponowanego wdrożenia przygotowujemy poprawny DNS, osiągalne porty 80/443 oraz trwały, zapisywalny katalog danych. Szczegóły wymagań zależą od wybranego sposobu walidacji certyfikatu. Sama instalacja kontenera nie potwierdza poprawnego HTTPS. [Automatic HTTPS](https://caddyserver.com/docs/automatic-https).

Nie obiecujemy wysokiej dostępności ani wdrożeń bez przerwy na jednym VPS. Krótkie okno obsługowe poza terminami typowania jest rozsądnym wariantem startowym. Wielkość maszyny, limity JVM, pula połączeń i zapas dysku wynikną z pomiarów, nie z samej liczby kont.

## Rozdzielenie build, release i deploy

| Krok | Wynik | Dostęp do produkcji |
| --- | --- | --- |
| CI dla zmiany | Sprawdzenie dokumentacji; wraz z kodem format/lint, testy, kompilacja i potrzebne integracje | Bez sekretów produkcyjnych |
| Build wydania | Obrazy backendu i frontendu z jednego sprawdzonego commita; identyfikator wersji oraz digest | Prawo zapisu wyłącznie do wybranego rejestru obrazów |
| Release | Manifest pary obrazów i wersji migracji, opis zmiany i dostępny poprzedni manifest | Samo wydanie nie przełącza użytkowników |
| Deploy | Ręcznie uruchamiane wdrożenie konkretnego manifestu, kontrola stanu, test podstawowej ścieżki | Dedykowany dostęp wdrożeniowy z ustalonym zakresem |

Workflow CI obejmuje testy i budowę obrazów oraz sprawdzenie [próby HTTPS](rehearsal.md#github-actions-verification) na runnerze. Przy ręcznym wydaniu [osobne zadanie publikuje w GHCR tę samą parę obrazów](release.md) i tworzy manifest z digestami oraz wersją Flyway.

Obraz budujemy raz i wdrażamy ten sam digest; nie kompilujemy ponownie na VPS. Wydania nie opierają się wyłącznie na zmiennym tagu `latest`. Akcje zewnętrzne przypinamy do sprawdzonych SHA, uprawnienia workflow ograniczamy do jego zadania. [Publikowanie obrazów w GitHub Actions](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images).

Sekrety wdrożenia nie trafiają do zadań sprawdzających kod z nieufnej zmiany. Dostęp do hosta nie powinien wymagać używania osobistego klucza administratora. Sposób dostępu do Dockera trzeba świadomie ograniczyć, ponieważ możliwość sterowania daemonem ma szerokie uprawnienia.

The source repository is public. Production credentials and player data belong in the deployment environment. The initial workflow uses a manual release and deployment. [Release workflow](release.md)

## Konfiguracja i sekrety

| Wartość | Miejsce |
| --- | --- |
| Publiczny adres aplikacji, publiczna konfiguracja klienta | Jawna konfiguracja frontendu; nie traktujemy jej jako sekretu |
| Klucz dostawcy wyników, hasło bazy, ewentualne dane administracyjne Auth | Wyłącznie backend/host, poza repo, obrazem i frontendem |
| `LMUML_ADMIN_REMINDER_EMAIL`, adres organizatora (nieobowiązkowy) | Backend/host, poza repo. [Przypomnienia](#przypomnienia-dla-organizatora) |
| Dostęp do rejestru i wdrożenia | Ograniczone sekrety odpowiedniego zadania CI/CD; bez drukowania w logach |
| Hasło szyfrowania kopii i instrukcja odzyskania | Oddzielone od samych kopii; odzyskiwalne po utracie VPS |

`VITE_*` trafia do kodu przeglądarki w czasie budowania. Klucz API wyników musi zostać na serwerze, niezależnie od prywatności repo. [Zmienne Vite](https://vite.dev/guide/env-and-mode).

Compose może udostępnić sekret jako plik tylko wskazanym usługom. Na pojedynczym hoście jest to montowany plik, a nie automatyczny szyfrowany sejf: potrzebne są uprawnienia, ochrona hosta i procedura rotacji. Konwencja `_FILE` nie działa automatycznie w każdej aplikacji. W repo umieszczamy tylko przykłady nazw i opisy. [Sekrety Compose](https://docs.docker.com/compose/how-tos/use-secrets/), [sekrety Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).

## Gotowość i diagnostyka

- Rozróżniamy działanie procesu, gotowość przyjmowania żądań i poprawność głównej ścieżki produktu.
- Healthcheck PostgreSQL oraz zależność `service_healthy` ograniczają wyścig startu. Samo `depends_on` nie oznacza gotowości ani ciągłego naprawiania zależności. [Kolejność startu Compose](https://docs.docker.com/compose/how-tos/startup-order/).
- Lokalny backend korzysta już z Actuatora: readiness obejmuje bazę, liveness wyłącznie stan aplikacji. Wskaźniki kolejnych zależności włączamy świadomie: awaria dostawcy wyników nie powinna wywoływać pętli restartów zdrowego procesu. Redis używany jako cache nie może decydować o poprawności zapisanych typów.
- Udostępniamy tylko potrzebny zakres diagnostyki, bez publicznego `env`, konfiguracji, dumpów pamięci i danych graczy. Oddzielny port zarządzania nie dowodzi, że główny port działa. [Health i probes Spring Boot](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html).
- Minimum operacyjne: rotacja logów, wolne miejsce na dysku, restarty, błędy API, wiek ostatniego importu, wiek poprawnej kopii poza hostem oraz kontrola dostępności spoza VPS.

## Migracje i wycofanie wydania

Wybrano Flyway i migracje SQL, uruchamiane osobno z ograniczoną rolą właściciela schematu. Każda migracja ma przejść uruchomienie od pustej bazy oraz aktualizację z poprzedniej wersji na danych demonstracyjnych. Pierwszy etap sprawdza V1 i jej ponowne wykonanie; nie jest to jeszcze test aktualizacji V1 → V2.

Proponowany model to **expand → migrate → contract**: najpierw zgodne wstecz dodatki, później migracja danych i przełączenie kodu, na końcu usuwanie starych pól po zakończeniu okresu powrotu. Nie łączymy w jednym nieodwracalnym kroku zmiany nazwy/usunięcia kolumny z wymianą kodu.

Rollback obrazu przywraca kod, **nie cofa bazy ani zapisów graczy**. Musi być wykazane, że poprzednia aplikacja rozumie aktualny schemat. W innym przypadku potrzebna jest poprawka do przodu lub kontrolowane odtworzenie; to drugie może utracić późniejsze zapisy i wymaga osobnej decyzji operacyjnej.

Kopia przed wdrożeniem jest zabezpieczeniem, nie domyślną metodą cofania każdej nieudanej aktualizacji.

## Kopie i odtwarzanie

| Zakres | Propozycja do uzgodnienia i sprawdzenia |
| --- | --- |
| Dane PostgreSQL | Automatyczny `pg_dump` w formacie obsługiwanym przez `pg_restore`, potwierdzony kodem zakończenia i kontrolą odczytu |
| Role i uruchomienie | Odtwarzalna konfiguracja ról/uprawnień oraz zabezpieczona konfiguracja usług; dump pojedynczej bazy nie zawiera wszystkich ról klastra |
| Kopia poza hostem | Szyfrowanie przed wysłaniem, ograniczony dostęp i potwierdzenie zakończonego transferu |
| Retencja | Roboczo: 24 kopie godzinowe, 7 dziennych i 4 tygodniowe; skorygować po pomiarze rozmiaru i kosztu |
| Cel odzyskiwania | Do rozmowy: RPO do 1 godziny i RTO do 4 godzin; nie są to osiągnięte parametry ani SLA |
| Próba odtworzenia | Przed przyjęciem pierwszych danych, po istotnej zmianie schematu/procedury i okresowo, np. co miesiąc |

RPO jednej godziny oznacza możliwość utraty godziny typów; przed startem trzeba uzgodnić akceptowalną stratę również tuż przed meczem. Krótszy harmonogram lub PITR wybierzemy, jeśli wynikają z tej potrzeby i pomiarów. Błąd backupu lub zbyt stara poprawna kopia muszą być widoczne, a nie odkryte dopiero przy awarii.

Dump zapewnia spójny obraz pojedynczej bazy; nie zastępuje kopii ról, konfiguracji ani dostępu do kluczy. Własne pliki użytkowników, jeśli dojdą, również otrzymają osobny zakres kopii. Dla Redis jako odbudowywalnego cache nie zakładamy backupu; jeżeli później przechowa trwałe zadania, ta decyzja wymaga ponownej oceny. [Dump i przywracanie](https://www.postgresql.org/docs/current/backup-dump.html), [metody kopii, w tym PITR](https://www.postgresql.org/docs/current/backup.html).

[Lokalna próba odtworzenia](database-recovery.md) uruchamia API na bazie odbudowanej z kopii i porównuje logowanie, typ, ranking, liczbę rekordów i wersję Flyway. Raportuje czas odzyskania oraz czas, w którym potwierdzono zapis odzyskanego typu testowego.

## Informacja o prywatności

Formularz rejestracji pokazuje sposób wykorzystania adresu e-mail, ciasteczka sesji oraz publicznych nazw graczy i typów. Do uruchomienia na rzeczywistych kontach trzeba uzupełnić treść o dane administratora i kontakt, podstawy przetwarzania, zasady retencji, odbiorców oraz prawa gracza na podstawie faktycznej konfiguracji wdrożenia. [Art. 13 RODO](https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=PL).

## Proces ręcznej synchronizacji

Uruchomić drugi proces z tego samego obrazu backendu w profilu `api-football-manual-sync` po migracji V25. Wystarczy dostęp do PostgreSQL jako importer, `LMUML_API_FOOTBALL_ENABLED=true` i `LMUML_API_FOOTBALL_API_KEY`. Proces działa bez portu HTTP. Panel używa osobnego klienta bazy z ograniczoną rolą API. PostgreSQL utrzymuje kolejkę, zapobiega podwójnym próbom i rezerwuje cztery zapytania na dobę UTC dla ręcznych pobrań. [Uruchomienie lokalne](../development/local-environment.md#ręczna-synchronizacja-z-panelu).

## Przypomnienia dla organizatora

Nieobowiązkowa zmienna `LMUML_ADMIN_REMINDER_EMAIL` to adres osoby, która zatwierdza rundy. Backend wysyła na nią najwyżej jeden e-mail dziennie, o 8:00 czasu polskiego, i tylko wtedy, gdy:

- pierwszy mecz proponowanej rundy albo szkicu zaczyna się za najwyżej 5 dni,
- problem z panelu dotyczy meczu w ciągu 5 dni, np. brakuje meczu w parze albo finał nie został dodany,
- terminarz ma nieznaną nazwę etapu, a pierwszy taki mecz zaczyna się za mniej niż 14 dni, bo wtedy potrzebna jest poprawka w aplikacji,
- terminarz aktywnego sezonu nie odświeżył się od 26 godzin.

Wiadomość zawiera nazwę rundy, termin, opis problemu i link do `/admin/`. Mówi, co zrobić, albo że na razie nic nie trzeba. Nie zawiera danych graczy. Wysyłka korzysta z ustawień `spring.mail` oraz z nadawcy i adresu aplikacji od resetu hasła: `LMUML_PLAYER_PASSWORD_RESET_FROM` i `LMUML_PLAYER_PASSWORD_RESET_PUBLIC_URL`. Bez `LMUML_ADMIN_REMINDER_EMAIL` nic się nie wysyła, a panel pisze, że przypomnienia są wyłączone. Gdy adres jest ustawiony, backend przy starcie sprawdza resztę: jeden adres odbiorcy, poprawnego nadawcę, adres aplikacji z `https://` i serwer poczty. Błąd nie zatrzymuje aplikacji. Log i panel podają nazwę złego ustawienia. Po poprawce trzeba uruchomić backend ponownie. Nieudana wysyłka zostawia w logu wpis bez adresu i treści; następna próba jest kolejnego dnia rano. Restart backendu dokładnie o 8:00 pomija przypomnienie z tego dnia.

## Pierwsze udostępnienie i przełączenie

[Lokalna próba wdrożenia](rehearsal.md) przygotowuje obrazy, osobny start Flyway i sprawdzenie HTTPS na syntetycznych meczach.

1. Wdrożyć pierwsze demo odczytu meczów z danymi syntetycznymi; sprawdzić telefon i HTTPS. Po dodaniu kont i typowania sprawdzić także logowanie, zapis i ponowny odczyt typu, zanim zostaną dopuszczeni rzeczywiści gracze.
2. Potwierdzić koszty, limity, monitoring, kopię poza hostem i działające odtworzenie.
3. Jeśli przenosimy stare konta/historię: uzgodnić mapowanie UID, meczów i sezonów; wykonać import próbny oraz porównać rankingi i rozbieżności.
4. Ustalić okno poza zamknięciem typowania; zatrzymać zapisy starego procesu na uzgodniony czas, wykonać końcowy eksport i kontrolę. Dla procesu wskazać jeden system przyjmujący zapis.
5. Przełączyć użytkowników dopiero po demonstracji i weryfikacji. Zachować poprzednie obrazy, konfigurację i kopię danych.
6. Jeśli nowy system przyjął już typy, sam powrót DNS do starej aplikacji zgubiłby ich widoczność. Plan powrotu musi uwzględniać te zapisy; nie włączamy dwóch niezależnych miejsc zapisu.

## Budżet i kolejny krok

Poniżej **limity alokacji**, nie oferty ani potwierdzone ceny: VPS 60 zł, API 95 zł, kopie 10 zł, domena w przeliczeniu miesięcznym 5 zł, rezerwa 30 zł = maksymalnie 200 zł. Cel 150 zł wymaga ofert poniżej tych limitów. Przed zakupem liczymy VAT, kurs waluty, odnowienia, transfer i ewentualne opłaty CI/rejestru. Brak miejsca w budżecie oznacza ponowny dobór usług przed uruchomieniem.

Kolejny etap to przygotowanie środowiska próbnego i potwierdzenie kopii poza hostem. Wybór dostawcy, DNS, dane dostępu, płatne usługi, docelowe RPO/RTO i przełączenie graczy pozostają do ustalenia przy odpowiednim etapie.

## Existing database upgrade and feed monitoring

Stop all application instances that can write predictions before applying V54. Keep writes disabled until all instances use revision-aware writes and history. Before V55, run `psql -X -v ON_ERROR_STOP=1 -f scripts/preflight-player-names.sql` against the target database. Resolve any collisions with the players, repeat the check, then migrate. Do not start an older writer against V54 or later. Roll back with a compatible application or a verified restore following the [closure replay procedure](database-recovery.md#reconcile-closures-before-opening-a-restored-database).

Run `psql -X -v ON_ERROR_STOP=1 -f scripts/check-live-freshness.sql` every minute from a monitor independent of the Pro worker. Use a read-only role with SELECT on the active season and match data. Alert on nonzero exit or missing runs. Clear the alert on the next successful check. The initial grace period and maximum observation age are five minutes. The admin panel also counts stale fixtures. Both checks continue beyond the four-hour polling window until a fresh observation or a status change resolves the alert. This check is independent of HTTP readiness. Test it with synthetic fixtures before enabling live scores.

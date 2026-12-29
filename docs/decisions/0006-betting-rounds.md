# ADR 0006 — kolejka typowania niezależna od rundy dostawcy

Status: przyjęta 2 listopada 2026 r.

## Problem

API-Football opisuje rundę turnieju tekstem, np. fazą ligową lub ćwierćfinałem. LMuML potrzebuje własnego zestawu meczów, na który użytkownicy oddają typy. Przełożenie meczu lub zmiana oznaczenia rundy u dostawcy nie powinny samoczynnie reorganizować tego zestawu.

## Decyzja

LMuML zachowuje własne kolejki typowania. Runda API jest osobną informacją o meczu. Nie wyliczamy numeru kolejki typowania z tekstu rundy ani automatycznie z daty rozpoczęcia meczu.

## Konsekwencje

- Synchronizacja terminarza nie zmienia samodzielnie przynależności do kolejki graczy.
- Kolejka typowania ma własną tożsamość i jawne przypisania meczów.
- Dotychczasowe `matches.matchday` z demonstracyjnej V1 nie staje się polem rundy API.
- Zasady ręcznego przenoszenia meczów i ponownego otwierania typowania wymagają osobnego ustalenia. Wynik do punktacji opisuje [ADR 0007](0007-prediction-score-and-deadline.md).

## Uzupełnienie z 4 listopada 2026 r.

- W panelu administracyjnym administrator wybiera gotowe grupy spotkań z terminarza. Jedna kolejka typowania może łączyć kilka grup, np. półfinały i finał.
- Wybrany blok spotkań trafia w całości do jednej kolejki typowania. Administrator widzi w podglądzie daty i liczbę spotkań przed publikacją.
- Po publikacji skład wynika z zapisanych identyfikatorów meczów. Aktualizacja daty lub nazwy rundy w katalogu sama nie przesuwa meczu między kolejkami.
- Proponowany podział w panelu to jedna grupa na numer kolejki UEFA w fazie ligowej i osobne grupy na pierwsze mecze i rewanże w fazie pucharowej. W danych sezonu 2024/25 `League Stage - 1` to 18 meczów rozłożonych na trzy daty. `Round of 16` obejmuje pierwsze mecze 4–5 marca i rewanże 11–12 marca. Obie grupy można przypisać do tej samej kolejki typowania. Zachowany kod starej aplikacji pokazuje wybór dat, a historyczny przydział konkretnych dat nie jest dostępny lokalnie.

## Model bazy

Migracja [V7](../../backend/src/main/resources/db/migration/V7__add_betting_rounds.sql) dodaje `betting_rounds` z numerem w sezonie i momentem publikacji. Od V15 baza wylicza nazwę `Runda N` z numeru. `betting_round_groups` wiąże wybrane bloki z kolejką, a `betting_round_matches` zapisuje identyfikatory meczów. Identyfikator bloku jest osobny od tekstu rundy API, więc pierwsze mecze i rewanże mogą mieć wspólną etykietę dostawcy. Klucze bazy egzekwują przynależność do tego samego sezonu, unikalność bloku w sezonie i pojedyncze przypisanie każdego meczu.

## Panel i publikacja

W Lidze Mistrzów typowanie zaczyna się od pierwszej kolejki fazy ligowej. Panel udostępnia numerowane kolejki tej fazy oraz bloki fazy pucharowej. Kwalifikacje pozostają dostępne w katalogu rozgrywek.

Administrator zapisuje całe bloki jako szkic, a publikację zatwierdza osobno. Żądanie zapisu zawiera identyfikatory meczów widocznych w podglądzie. Backend ponownie odczytuje grupy, odrzuca nieaktualny wybór i zapisuje całość w jednej transakcji. Można odrzucić szkic i zwolnić jego bloki. Opublikowaną kolejkę identyfikuje `published_at`.

Pierwsza publikacja porównuje zapisane identyfikatory z bieżącym składem wybranych bloków. Przy rozbieżności administrator odświeża widok, usuwa szkic i wybiera bieżące bloki ponownie. Import meczów i publikacja używają tej samej blokady transakcyjnej dla sezonu, więc sprawdzenie i zatwierdzenie dotyczą jednego składu.

Przy pierwszej publikacji PostgreSQL wyznacza jeden czas dla całej rundy. Jeśli upłynął termin choć jednego meczu lub dostawca zgłosił jego rozpoczęcie, cała runda pozostaje szkicem. Administrator dostaje odpowiedź HTTP 409 z kodem `MATCH_STARTED`. Powtórzenie udanej publikacji zwraca wcześniej opublikowaną rundę.

Jeśli finał jeszcze czeka na parę, administrator może zarezerwować jego blok przy półfinałach. Po pojawieniu się spotkania potwierdza jego dopięcie. Po publikacji można dodać tylko zarezerwowany finał i tylko przed jego rozpoczęciem.

Panel działa pod `/admin/`. Spring Security kontroluje rolę `ADMIN` dla odczytu i zmian w `/api/admin/`, utrzymuje sesję w ciasteczku i sprawdza token CSRF dla operacji zmieniających stan. Konto administracyjne jest konfigurowane skrótem hasła i służy temu panelowi. Mechanizm kont graczy pozostaje osobnym etapem. [Ochrona CSRF w Spring Security](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html)

[Propozycja mapowania](../planning/football-data-model.md).

## Uzupełnienie z 29 grudnia 2026 r. — propozycja następnej rundy

Status: przyjęte 29 grudnia 2026 r.

Runda przepadała, gdy nikt nie ułożył jej i nie opublikował przed pierwszym gwizdkiem. Od teraz aplikacja sama wskazuje następną rundę, a administrator ją zatwierdza. **Aplikacja nigdy nie publikuje rundy sama.**

- Propozycję wylicza serwer przy każdym odczycie panelu i nigdzie jej nie zapisuje, więc nie może się zestarzeć. Jest to najwcześniejszy blok, którego nie ma w żadnej rundzie i w którym nie rozpoczął się żaden mecz. Pierwsze mecze, rewanże i finał to osobne rundy.
- Zapisany szkic ma pierwszeństwo: panel proponuje wtedy jego publikację. Jeśli wcześniej zaczyna się blok spoza szkicu, panel o tym ostrzega.
- „Zatwierdź rundę” wysyła identyfikatory meczów widocznych na ekranie. Serwer w jednej transakcji, pod blokadą sezonu, tworzy i publikuje rundę z dokładnie tych meczów albo nie zmienia nic. Obowiązują te same kontrole co przy szkicu. Powtórzone żądanie zwraca rundę, która już powstała.
- Panel pokazuje, co może zatrzymać mecz poza rundą: niepełny blok z nazwami drużyn, nieznaną nazwę etapu, zarezerwowany finał, który nie został dodany, i terminarz starszy niż 26 godzin. Niepełny blok fazy ligowej jest ostrzeżeniem, nie blokadą.
- Mecz odwołany (`CANC`), którego nie ma w żadnej rundzie, nie liczy się do bloku, jeśli terminarz podaje obok nowy mecz tej samej pary w tym samym etapie. Mecz z opublikowanej rundy zostaje w niej, a jego nowa wersja nie tworzy drugiego spotkania w bloku.
- Rano, tylko gdy coś czeka, administrator może dostać krótki e-mail. Aplikacja nie zapisuje historii wysyłek. [Konfiguracja](../operations/deployment-plan.md#przypomnienia-dla-organizatora).

Układanie rund z bloków, szkice i rezerwacja finału działają jak wcześniej.

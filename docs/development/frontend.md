# Frontend: typowanie i mecze

Frontend React/TypeScript pokazuje opublikowane kolejki typowania oraz katalog z [odczytu sezonu](season-matches-api.md). Katalog pokazuje zaimportowane 279 meczów Ligi Mistrzów 2024/25, oznaczone jako archiwum. Ranking i ujawnione typy graczy są dostępne dla gości. Zapis i zmiana własnych typów wymagają zalogowania.

## Nawigacja i podgląd typowania

Aktywna jest oprawa Ligi Mistrzów, ustawiona w `frontend/index.html` przez `data-event-theme="champions-league"` i zgodny kolor `meta[name="theme-color"]`. [Wspólne palety i konfiguracja](event-themes.md) obejmują tła, formularze, szkło i animowaną sieć. Euro 2028 i Mundial 2030 pozostają zachowane na przyszłość; tymczasowy przełącznik został usunięty.

- Start (`/` i `#start`): miejsce gracza i to, co może teraz zrobić. Układ zależy od [etapu dnia meczowego](#start). Gość widzi zasady, próbę punktacji, ranking i najbliższe mecze.
- `#typy`: odczyt opublikowanych kolejek z wybranego sezonu. Lista startuje od kolejki o najwyższym numerze. Można wybrać konkretny dzień, zobaczyć mecze zgrupowane według dat w czasie polskim i otworzyć szczegóły. Filtr dnia zachowuje szkice z pozostałych dni. Po powrocie do karty lista kolejek jest odczytywana ponownie, więc pokazuje kolejkę opublikowaną w międzyczasie. Oczekiwanie na dopięcie zarezerwowanego finału ma osobny komunikat.
- `?demo=1#typy`: osobny podgląd formularza na przykładowych danych. Przełączniki pokazują sytuację przed meczami, w trakcie kolejki i po spotkaniach.
- `#rozgrywki`: tabela w fazie ligowej, drabinka w fazie pucharowej, a przed fazą ligową lista meczów. Zakładki `#tabela`, `#drabinka` i `#mecze` pozwalają otworzyć dostępny widok. Tabela pozostaje dostępna po fazie ligowej. Odnośnik `#o-wynikach` prowadzi do listy meczów. Parametr `?season=` wskazuje sezon.
- `#konto`: rejestracja, logowanie i wylogowanie gracza przez [własny backend](../decisions/0011-player-accounts.md). Polityka prywatności otwiera się w oknie z rejestracji i ze stopki każdej strony, a wpisane dane zostają.
- Ranking ma trzy widoki. „Klasyfikacja” (`#ranking`) ma wyszukiwanie po nazwie, osobny podgląd punktów na żywo oraz okno „Jak liczymy punkty?” z przykładami zgodnymi z [ADR 0007](../decisions/0007-prediction-score-and-deadline.md). „Typy graczy” (`#typy-graczy`) pozwalają wybrać rundę i dzień, wyszukać uczestnika i zobaczyć ujawnione typy z punktami. „Statystyki” (`#statystyki`) porównują rundy typowania i pokazują przebieg fazy ligowej po wybraniu klubu. Po zalogowaniu wyświetlają też skuteczność i punkty gracza w kolejnych rundach.
- Telefon ma pływającą, szklaną wyspę z pozycjami Start, Moje typy, Rozgrywki i Ranking. Desktop pokazuje tę samą nawigację w nagłówku. Konto jest obok ustawień wyglądu na obu ekranach. Rozmycie ma kryjący fallback, a odstęp od dolnej krawędzi uwzględnia safe area. Rezerwa pod treścią i przy przewijaniu zapobiega zasłonięciu ostatnich kontrolek. Natywne odnośniki hash obsługują historię Wstecz/Dalej. Zmiana widoku przenosi fokus do jego treści, a ukryte strony nie uczestniczą w nawigacji klawiaturą.

Podgląd ma duże pola z klawiaturą numeryczną i jeden przypięty przycisk „Zapisz typy”. Zapisuje w podglądzie kompletne, zmienione typy dla otwartych meczów. Niepełne wyniki pozostają w polach. Każda karta pokazuje fazę rozgrywek, miasto, godzinę i stan spotkania. W trakcie meczu widać minutę oraz bieżący wynik. Po spotkaniu karta pokazuje własny typ, wynik do przerwy i wynik po 90 minutach.

Podgląd `?demo=1` przechowuje typy w pamięci komponentu React do odświeżenia strony. Każdy scenariusz zachowuje własne wartości podczas przełączania widoków. Zwykłe typowanie wysyła typy gracza do Springa, gdzie backend sprawdza sesję, uprawnienia i termin zgodnie z [ADR 0007](../decisions/0007-prediction-score-and-deadline.md).

„Do uzupełnienia” w edytorze rundy pokazuje otwarte mecze bez zapisanego typu. Po przełączeniu filtra widoczne są wszystkie dni, a wpisane szkice zachowują się podczas filtrowania. Zbiorczy zapis obejmuje kompletne zmiany z całej rundy.

Adresy `/?season=KOD#typy?round=UUID` i `/?season=KOD#ranking?round=UUID` prowadzą do wskazanej opublikowanej rundy. `/?season=KOD#mecze?match=UUID` otwiera szczegóły publicznego meczu w danym sezonie. Link do typowania zachowuje wybraną rundę przy przejściu przez logowanie.

`#konto?view=register` otwiera rejestrację i zachowuje rundę z linku. `#pojedynek?round=UUID&player=UUID` porównuje zalogowanego gracza ze wskazanym. `#ranking?sort=EXACT_SCORES` i `#ranking?sort=OUTCOMES` otwierają pozostałe klasyfikacje.

## Start

Etap wyznacza `homeStage` z opublikowanych rund. Mecz po planowanej godzinie rozpoczęcia liczy się jako trwający jeszcze przed pierwszym wynikiem z API, najdłużej przez 3 godziny.

| Etap | Nagłówek | Kolejność kart |
| --- | --- | --- |
| Trwa mecz | Miejsce na żywo i oficjalne, zmiana od ostatniej wizyty, skrót do brakujących albo niezapisanych typów | Trwające mecze z typem i punktami, ranking na żywo, typy, podsumowanie rundy |
| Otwarte typy | Miejsce i strata do wyższego | Typy, ranking, podsumowanie rundy |
| Po rundzie | Miejsce i wynik rundy, pojedynek z najbliższym rywalem | Podsumowanie rundy, ranking, rozkład typów wybranego meczu |

- Typy najbliższej rundy są podzielone według godziny rozpoczęcia. Na początku otwarta jest pierwsza godzina z brakami. Zapis obejmuje kompletne zmiany ze wszystkich godzin. Edytor, szkice i obsługa konfliktów są wspólne z „Moimi typami” (`useRoundPredictions`, `round-picks.ts`). Gdy po ostatnim meczu edytowanej rundy karta przechodzi do następnej, nadal wymienia typy i zmiany niezapisane przed tym meczem, dopóki gracz nie wyjdzie ze Startu.
- Runda, w której gracz zaczął pisać, pozostaje na Starcie, dopóki ma otwarte mecze. Szkic meczu, który ruszył przed zapisem, ma osobny komunikat, dopóki ten mecz trwa. Gdy żadna runda nie jest otwarta, komunikat zostaje także po przeładowaniu strony.
- Niezapisane typy mają pierwszeństwo przed brakującymi w nagłówku karty i w skrócie u góry strony. Start i Moje typy liczą je tymi samymi tekstami (`round-picks.ts`, `prediction-copy.ts`). Gdy odpowiedź na zapis zaginie, typ może już być w bazie, więc do odczytu typów Start pokazuje neutralny nagłówek bez skrótu.
- Skrót leży nad polami, a WebKit nie wyrównuje przewinięcia, gdy coś nad nimi zmieni wysokość. Następne dotknięcie trafiłoby wtedy do innego meczu. Dlatego od wejścia w pole do zejścia karty z ekranu albo ukrycia karty przeglądarki skrót nie pojawia się, nie znika i nie zmienia rodzaju. Gdy po zapisie nie ma już o czym mówić, jest niewidoczny, ale zajmuje miejsce (`use-editing-hold.ts`). Szkice sprzed otwarcia strony widać w nim od razu. Wyników, rankingu i komunikatów nie wstrzymujemy: w tym samym czasie strona pamięta, w którym miejscu ekranu są pola, i po każdej zmianie układu wraca do niego jeszcze przed narysowaniem klatki. Miejsce zmienia tylko przewinięcie przez gracza albo aplikację oraz następne dotknięcie ekranu, bo gracz celuje w to, co widzi. Do czasu powrotu strona zachowuje wysokość, bo przeglądarka sama cofa stronę krótszą od przewinięcia, także gdy treść znika tylko na chwilę. Kotwiczenie przewijania w przeglądarce (`overflow-anchor`) jest wtedy wyłączone, bo przy pierwszym gwizdku Chrome przeskakiwał z nim na górę strony.
- Start i Moje typy pokazują jedną rundę, a pod jej nagłówkiem link do każdej innej otwartej rundy z brakującymi typami (`use-other-open-rounds.ts`). Przełożony mecz starej rundy nie zasłania więc nowej. W trakcie wpisywania typów te linki się nie zmieniają (`use-frozen.ts`).
- Po zakończonym finale Start mówi, że sezon się skończył i kto wygrał (`season-result.ts`). Zwycięzcę podaje dopiero wtedy, gdy finał ma wynik po 90 minutach, a ranking już go uwzględnia.
- „Od Twojej wizyty” porównuje punkty i gole z ostatnim stanem zapisanym w tej przeglądarce (`last-visit.ts`). Wylogowanie i usunięcie konta kasują ten zapis.
- Gość sprawdza punktację na trwającym albo ostatnim meczu. Liczy ją `scorePrediction` w przeglądarce. Typy rozlicza backend, a zgodność obu wersji sprawdzają [wspólne przykłady](../../backend/src/test/resources/scoring-examples.csv).
- Mecze, ranking, podsumowanie i typy graczy odświeżają się razem po zmianie wyników i po powrocie do karty. Po błędzie zostają poprzednie dane z godziną ich pobrania. Tę samą godzinę Start pokazuje zamiast „Na żywo”, gdy trwa mecz, a dostawca wyników nie odpowiada dłużej niż 5 minut (`use-results-delay.ts`). Czas liczy według zegara serwera z nagłówka `Date`, bo zegar telefonu bywa przestawiony. Znikają wtedy podpowiedzi o następnym golu.
- [Podsumowanie rundy](season-matches-api.md#podsumowanie-rundy) prowadzi do jej rankingu i do meczu z najlepszym typem gracza.

## Uruchomienie

Z katalogu głównego repozytorium, po przygotowaniu PostgreSQL, migracji i importu:

```powershell
mise exec -- npm --prefix frontend ci
mise exec -- node scripts/run-backend.mjs
```

W drugim terminalu:

```powershell
mise exec -- npm --prefix frontend run dev
```

Otwórz [localhost:5173](http://127.0.0.1:5173/). Podgląd typowania działa również bez backendu i bazy. Katalog wymaga uruchomionego PostgreSQL i Springa; Vite przekazuje `/api` do `127.0.0.1:8080`. Oba serwery słuchają wyłącznie na interfejsie lokalnym. Zatrzymuj każdy proces przez Ctrl+C; kontener bazy ma własny cykl życia.

Frontend nie potrzebuje `.env` ani klucza API-Football. Nie przekazuj sekretów do zmiennych `VITE_*`, które mogą trafić do przeglądarki. W przyszłym wdrożeniu statyczny build i `/api` powinny być dostępne przez jeden origin z reverse proxy; konfiguracja hostingu jest osobnym etapem.

Start, Moje typy, Typy graczy, Rozgrywki i Ranking otwierają sezon ustawiony w panelu administratora. Przy braku ustawienia domyślne jest dotychczasowe archiwum 2024/25. Link z `?season=kod-sezonu` otwiera wskazany sezon, więc nadal można udostępniać adresy do archiwów. Wybór jest odczytywany przy otwarciu aplikacji.

## Zachowanie

- W rankingu zakres „Do rundy” pokazuje klasyfikację narastająco według zapisanych wyników. „Ranking do udostępnienia” w panelu administratora pozwala skopiować tekst dla tego samego zakresu, całego sezonu lub jednej rundy. [Zakresy API rankingu](season-matches-api.md#ranking-sezonu).
- Okno meczu należy do wiersza na liście. Otwarty mecz zostaje więc na swoim miejscu, także po końcu albo zmianie terminu, dopóki użytkownik nie zamknie okna (`onOpenMatchChange`).
- Lista meczów w Moich typach zaczyna się od dni z otwartymi typami. Pozostałe dni są ułożone od najstarszego. Wyjątkiem jest finał: po rozegraniu półfinałów z tej samej rundy jego dzień jest pierwszy.
- Bez rundy w adresie Moje typy otwierają rundę z najbliższym otwartym meczem. Wybór zapada przy wejściu na stronę i przy powrocie do karty. Oglądana runda zostaje na ekranie także po swoim ostatnim gwizdku (`use-default-round.ts`).
- W „Moich typach” akcja „Wycofaj typ” jest dostępna przy zapisanym wyniku przed rozpoczęciem meczu. Po potwierdzeniu API usuwa typ tego gracza, a pola meczu można wypełnić ponownie. Szkice pozostałych meczów pozostają w edytorze. [Kontrakt wycofania](season-matches-api.md#wycofanie-własnego-typu).
- Typy graczy mają wybór opublikowanej rundy i wyszukiwanie po nazwie bez rozróżniania wielkości liter i polskich znaków. Bez rundy w adresie Typy graczy i Pojedynek otwierają najnowszą rundę, w której zaczął się już jakiś mecz. Rozwinięta karta pokazuje mecze, typy, wynik i punkty. Nieujawniony typ jest pomijany już przez backend. Przed rozpoczęciem meczu karta pokazuje „Typy dostępne po rozpoczęciu meczu”, niezależnie od tego, czy gracz zapisał wynik. Bieżący gracz ma znacznik „Ty”. Odświeżenie zachowuje wyszukiwanie i rozwiniętą kartę, a wygaśnięcie sesji usuwa prywatne dane z widoku. [Kontrakt i moment ujawnienia](season-matches-api.md#typy-graczy).
- „Rozkład typów” liczy głosy na wygraną gospodarzy, remis i wygraną gości dla każdego meczu w wybranej rundzie. Korzysta z ujawnionych typów wszystkich graczy z bieżącej odpowiedzi. Wyszukiwanie gracza i przełączanie widoku zachowują stan rundy. Te same liczby widać w kartach „Moich typów” po ujawnieniu rozkładu dla danego spotkania.
- Tabela używa pozycji, punktów, bilansu i formy zapisanych z `/standings`. Oznacza strefy 1–8, 9–24 i 25–36. Gdy sezon nie ma zaimportowanej tabeli, widok korzysta z rozegranych meczów fazy ligowej i oznacza to źródło. Gdy dostępne kryteria zastępcze nie rozstrzygają remisu, drużyny dzielą miejsce. [Kryteria UEFA](https://www.uefa.com/uefachampionsleague/news/0291-1bd88ae04870-e1e038c319e3-1000--champions-league-league-phase-standings-how-t/)
- Drabinka korzysta z zapisanych meczów, grupuje pary według `TournamentStage` i sumuje dwumecze z uwzględnieniem dogrywki. Karne mają osobny wynik. Łącza wskazują przejście zwycięzcy do zapisanej pary w kolejnej rundzie. Desktop pokazuje wszystkie rundy, a telefon pozwala wybrać jedną. Każdy wynik otwiera szczegóły danego spotkania. Mecz bez wyniku nie trafia do drabinki, gdy jego miejsce zajął inny, już rozegrany. Tak samo odwołany albo przełożony, gdy obok jest nowy wpis tego samego meczu. Import nie usuwa meczów, których dostawca przestał podawać.
- Desktop: szersza lista, panel statystyk i podsumowanie finału. Tablet przenosi panel pod listę; telefon używa kart z tymi samymi funkcjami. Układ działa od 320 px.
- Rozgrywki ogłaszają koniec sezonu dopiero po rozstrzygniętym finale. W przerwie między etapami piszą, że sezon trwa, i podają datę następnych meczów albo jej brak do czasu losowania (`season-moment.ts`). Gdy finału brakuje w danych, a od ostatniego wyniku minęło ponad 35 dni i nic nie czeka na rozegranie, sezon też jest archiwum. Najdłuższe czekanie na terminy, przed finałem, trwa 31 dni.
- Wyszukiwanie drużyn/rund toleruje wielkość liter i znaki diakrytyczne. Filtry statusu, wybór rundy turnieju i sortowanie działają lokalnie na pełnym sezonie.
- Widok „Mecze i wyniki” domyślnie pokazuje dni najbliższe dzisiejszej dacie w Polsce. Przy równej odległości pierwszeństwo ma nadchodzący dzień. Można wybrać porządek od najnowszych lub najstarszych meczów. Nieznane terminy trafiają na koniec. Lista wyświetla po 24 mecze.
- Zakończony mecz pokazuje wynik po 90 minutach; dogrywka i karne mają osobne pozycje w szczegółach. W trakcie dogrywki i karnych główny wynik jest bieżący, a obok punktów stoi wynik po 90 minutach, z którego są liczone (`countedScore`). Brak wyniku pozostaje kreską, również gdy brakuje tylko jednej strony. Godziny i grupy dni używają `Europe/Warsaw`, z obsługą zmiany czasu.
- Zakładka „Statystyki” pokazuje dostępne strzały, posiadanie, rożne, faule i obrony obu drużyn. Odczyt z LMuML zaczyna się po wybraniu zakładki. Brak próbki lub wybranej wartości ma jawny stan. Liczby pozostają dostępne niezależnie od kolorów pasków. [Kontrakt statystyk meczu](season-matches-api.md#statystyki-meczu).
- W tej samej zakładce widok „Zawodnicy” umożliwia wybór drużyny, wyszukanie po nazwisku i rozwinięcie statystyk piłkarza. Minuty i ocena API-Football są widoczne przy nazwisku, jeśli dostawca je zwrócił. Lista obejmuje zawodników z co najmniej jedną zapisaną statystyką, w tym wartości zerowe. Dane są pobierane po wybraniu widoku. [Kontrakt statystyk zawodników](season-matches-api.md#statystyki-zawodników-meczu).
- „Przebieg” w szczegółach rozegranego meczu pokazuje chronologicznie minuty, drużynę i uczestników bramek, kartek, zmian i decyzji VAR. Przełącznik „Statystyki” otwiera porównanie drużyn w tym samym oknie. [Kontrakt przebiegu meczu](season-matches-api.md#przebieg-meczu).
- „Składy” pokazują obie drużyny i trenerów. Gdy znane są pozycje obu jedenastek, zajmują przeciwne połowy wspólnego boiska. Na telefonie boisko jest pionowe. Pod nim są pełne listy obu składów i rozwijane listy rezerwowych. Oznaczenia przy zawodnikach pokazują dostępne oceny, gole, asysty oraz minuty wejścia i zejścia. Jeśli brakuje danych do rozrysowania ustawienia, pozostają listy. Składy są dostępne także przed meczem po imporcie. [Kontrakt składów meczu](season-matches-api.md#składy-meczu).
- Pierwsze ładowanie, pusty sezon, brak wyników wyszukiwania i błąd połączenia mają osobne stany. Ponowienie po nieudanym odświeżeniu zachowuje ostatnie dane, sezon i filtry; informacja o błędzie nie sugeruje, że dane są świeże.
- Gdy nie można sprawdzić sesji gracza, Start i Moje typy pokazują komunikat i co 20 sekund ponawiają sprawdzenie w tle, dopóki karta jest widoczna. Po odpowiedzi serwera wracają do typów. Start przewija się wtedy raz na górę, jeśli czeka szkic meczu otwartego lub trwającego, a gracz nie odszedł daleko (`use-top-after-interruption.ts`).
- Start, Moje typy, Typy graczy, Pojedynek, Rozgrywki, Ranking i Statystyki subskrybują wersję wyników wybranego sezonu przez WebSocket. Zmiana wersji meczów uruchamia odczyt odpowiednich danych przez REST. W Statystykach obejmuje to publiczne zestawienia gry oraz dane zalogowanego gracza. Zmiana samej wersji tabeli odświeża katalog rozgrywek. Widoki zachowują dotychczasowe dane i filtry przy odświeżaniu. Ukrycie karty lub przejście do innego widoku zamyka połączenie. Po powrocie aktualna wersja z serwera pozwala wykryć pominiętą zmianę. [Kontrakt aktualizacji](season-matches-api.md#aktualizacje-wyników).
- Gdy połączenie jest niedostępne albo sezon nie ma jeszcze zapisanej wersji wyników, aplikacja odczytuje dane w oknie meczowym mniej więcej co minutę. Okno trwa od 15 minut przed rozpoczęciem spotkania do 3 godzin i 5 minut po jego starcie. Ranking korzysta z `refreshKickoffs`, czyli terminów z opublikowanych kolejek wybranego zakresu. Ręczne odświeżanie działa niezależnie od WebSocket.
- Ranking sezonu pokazuje sumę punktów i wkład ostatniej rozliczanej rundy, np. `60 (+20)`. Podpis wskazuje numer rundy. Brak typu w tej rundzie daje wkład `0`, a ujemna punktacja daje wartość z minusem. Nazwa rundy i wkład pochodzą z pól `latestScoredRound` oraz `latestRoundPoints` odpowiedzi rankingu.
- Ustawienie „Widok komfortowy” w sekcji „Czytelność” na stronie Konto, dostępne także bez logowania, powiększa tekst i odstępy oraz ogranicza ruch. Jest zapisywane tylko lokalnie w przeglądarce. Brak dostępu do localStorage nie blokuje korzystania. Systemowe `prefers-reduced-motion` jest respektowane również w widoku standardowym.
- Kontrolki mają etykiety, fokus i cele dotykowe co najmniej 44 px. Dialogi Radix obsługują pułapkę fokusu, Escape i powrót do wyzwalacza. Okna otwierane na stronach graczy (np. szczegóły meczu, profil klubu, zasady punktacji) mają własny wpis w historii (`lib/use-dialog-history.ts`): „wstecz” zamyka okno, a strona pod nim zostaje bez zmian. Niedostępne logo zastępuje neutralna tarcza; tekstowa nazwa drużyny pozostaje widoczna.
- „Zamknij” jest pierwszym elementem okna, bo Shift+Tab wychodzi z zakładek Radix tylko do wcześniejszej kontrolki w oknie. Okno, które ma zacząć od pola, ustawia fokus w `onOpenAutoFocus`.
- Fokus nie znika po akcji gracza. Po logowaniu trafia na powitanie, po zapisie zostaje na „Zapisz typy” (`SavePicksButton.tsx`), a po powrocie do karty przeglądarki wraca do kontrolki, która go miała (`lib/use-kept-focus.ts`). Nie wraca do kontrolki poza ekranem ani, na ekranie dotykowym, do pola tekstowego, bo to mogłoby otworzyć klawiaturę i przesunąć stronę pod palcem.
- Czytnik ekranu ogłasza zmianę wyniku na Starcie i w szczegółach meczu (`ScoreAnnouncement.tsx`). Odświeżanie typów w tle nie zmienia ogłaszanego tekstu.
- Do startu aplikacji strona ma zwykły tekst z `frontend/index.html`. Przeglądarka, która nie uruchomi aplikacji, pokazuje w nim po 2 sekundach wymaganą wersję systemu. Przy zmianie `build.target` lub wersji Tailwinda trzeba ją sprawdzić.

## Struktura i narzędzia

| Miejsce | Odpowiedzialność |
| --- | --- |
| `frontend/src/app/` | Oprawa, nawigacja i historia hash, preferencje, konfiguracja animacji |
| `frontend/src/app/themes/` | Wspólne tokeny oprawy, aktywna paleta Ligi Mistrzów i zachowane palety przyszłych wydarzeń |
| `frontend/src/features/predictions/components/` | Podgląd kolejki, edycja typu i podsumowanie |
| `frontend/src/features/predictions/model/` | Jawne próbki UI i przekształcanie pól wyniku |
| `frontend/src/features/predictions/predictions.css` | Układ i stany ekranu typowania |
| `frontend/src/features/players-predictions/` | Wybór rundy, wyszukiwanie gracza, odczyt ujawnionych typów i karty z punktami |
| `frontend/src/features/home/` | Strona startowa, podglądy rozgrywek i rankingu, rozwijane typowanie najbliższej rundy |
| `frontend/src/features/statistics/` | Zbiorcze statystyki gry, osobiste wyniki i wykres punktów w rundach |
| `frontend/src/features/matches/api/` | Względny fetch, walidacja Zod, anulowanie/timeout i stan odczytu |
| `frontend/src/features/matches/model/` | Statusy i etapy, reguły tabeli i drabinki, formatowanie oraz filtry |
| `frontend/src/features/matches/components/` | Lista, karta i szczegóły meczu, podsumowanie sezonu, tabela i drabinka |
| `frontend/src/components/football/` | Wspólna prezentacja logo drużyny z zastępczą tarczą |
| `frontend/src/components/visual/` | Neonowa piłka, geometria paneli i animacja smug |
| `frontend/src/components/ui/` | Używane, lokalnie utrzymywane komponenty shadcn/ui na Radix |
| `frontend/src/styles.css` | Tokeny kolorów, wspólne style i breakpointy |

Zod sprawdza dane na granicy HTTP; typ TypeScript nie zastępuje walidacji JSON-a. Nieznane statusy dostają bezpieczny opis, a nowe dodatkowe pola odpowiedzi nie wywracają ekranu. Błędy nie powtarzają surowych komunikatów serwera. Hook anuluje nieaktualne żądanie przy zmianie sezonu lub odmontowaniu.

Wykres klubu korzysta z Chart.js ładowanego po wejściu w Statystyki. Punkty sumują zakończone mecze fazy ligowej według kolejki dostawcy. Bramki pochodzą z regulaminowych wyników poszczególnych kolejek. „Miejsce z wyników” używa reguł tabeli zastępczej dla kolejnych pełnych kolejek od pierwszej. Każda z nich musi zawierać komplet wyników 18 meczów tych samych 36 drużyn. Pozycje nierozstrzygnięte na podstawie dostępnych kryteriów są dzielone. Dokładne wartości są dostępne pod wykresem. Historia oficjalnych pozycji wymaga osobnych migawek tabeli po kolejkach. Licencje Chart.js i `@kurkle/color` trafiają do builda z `frontend/public/licenses/`. Noty bibliotek JavaScript build zapisuje w `licenses/third-party.md`; Tailwind CSS i `tw-animate-css`, których style trafiają do arkusza, mają osobne pliki obok.

Wersje zależności są przypięte w `frontend/package.json` i `package-lock.json`; Node pochodzi z `mise.toml`. Build sprawdza TypeScript i generuje statyczne `frontend/dist/`. React ma osobny plik wynikowy, żeby jego cache nie zależał od każdej zmiany widoku.

```powershell
mise exec -- npm --prefix frontend test
mise exec -- npm --prefix frontend run build
mise exec -- npm --prefix frontend run format:check
```

Testy obejmują kontrakt HTTP, bezpieczne błędy, null/0:0, wyniki 90 minut/dogrywki/karnych, Warsaw/DST, wyszukiwanie, filtry, doładowanie listy, Escape/fokus oraz zachowanie danych i filtrów po błędzie odświeżenia. Kontrola w przeglądarce sprawdza rzeczywiste połączenie ze Springiem i responsywność. Nie zastępuje to pełnego audytu dostępności ani testów z rzeczywistymi użytkownikami.

Testy podglądu sprawdzają zapis kilku typów naraz, w tym 0:0, zachowanie niepełnego szkicu, cofnięcie edycji, indywidualne blokady i fokus przy uzupełnianiu kolejnego typu. Testy oprawy pokrywają adresy hash, zachowanie stanu stron, tytuły, pominięcie nawigacji i wspólne preferencje.

## Pochodzenie oprawy

Baza shadcn/ui + Radix/Tailwind/Motion jest przyjęta w [ADR 0001](../decisions/0001-frontend-ui.md). Sześć użytych komponentów pochodzi z oficjalnego rejestru `new-york-v4`, pobranego 2 listopada 2026 r.: button, input, select, dialog, switch i badge. Dostosowano importy do lokalnych aliasów, formatowanie, polskie etykiety zamknięcia, tokeny i rozmiary kontrolek. Licencja MIT znajduje się w `frontend/public/licenses/shadcn-ui-MIT.txt` i trafia do builda.

Pierwsza oprawa używa preferowanej [palety UCL](../research/2026-10-29-uefa-visual-research.md): `#000040`, `#0A0A61`, `#151573`, `#17177A`, `#00EEFF`. Układ, monogram LM, CSS i motywy geometryczne są własne. Typografia to lokalnie dostarczany Inter z `@fontsource-variable/inter` 5.3.0, z łacińskim i rozszerzonym zestawem znaków; OFL zachowano w `frontend/public/licenses/Inter-OFL.txt`. Ta realizacja oprawy pozostaje pierwszą wersją do oceny.

`football-panels.ts` wyznacza gwiazdy, sześciokąty i ich wspólne krawędzie na przedniej półkuli. `StarBackdrop` rysuje je w SVG i korzysta z kolorów aktywnego wydarzenia przez `--effect-start`, `--effect-middle` i `--effect-end`. Smugi płyną po szwach w cyklach od 11 do 15,8 s. Na telefonie grafika ma mniejszą intensywność.

Warstwa jest dekoracyjna i ukryta przed technologiami asystującymi. Karty typowania mają własne, kryjące tło. Przełącznik „Animacja tła” na stronie Konto zatrzymuje ruch, a wybór zapisuje się jako `lmuml.background-motion.v1`. Widok komfortowy i systemowe `prefers-reduced-motion` pokazują statyczną piłkę. Ukryta karta przeglądarki pauzuje animacje.

Źródła techniczne: [Vite](https://vite.dev/guide/), [shadcn/ui dla Vite](https://ui.shadcn.com/docs/installation/vite), [Tailwind dla Vite](https://tailwindcss.com/docs/installation/using-vite), [dostępne animacje Motion](https://motion.dev/docs/react-accessibility), [Fontsource Inter](https://fontsource.org/fonts/inter).

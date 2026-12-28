# ADR 0015: miejsce gracza po następnym golu

- Status: przyjęty. Karta „Komu kibicować” działa na Starcie.
- Data: 28 grudnia 2026 r.

## Problem

Karta „Komu kibicować” ma podczas meczu odpowiadać na pytanie: które miejsce będę mieć, jeśli teraz padnie gol dla tej drużyny? Odpowiedź wymaga punktów wszystkich graczy za zmieniony wynik oraz ponownego ułożenia klasyfikacji.

Oba kroki wykonywał dotąd wyłącznie backend: `PredictionScoring` liczy punkty, a `PredictionLeaderboard` ustala miejsca i remisy. Przeglądarka ma kopię zasady punktów za jeden mecz (`scorePrediction`), sprawdzaną wspólnymi przykładami. Służy gościowi do próby punktacji i nie ustala miejsc. Obliczanie miejsca w przeglądarce wymagałoby dodatkowo kopii zasad rankingu.

## Możliwości

| | Obliczenie w przeglądarce | Obliczenie na serwerze |
| --- | --- | --- |
| Przepływ | Frontend liczy punkty i miejsca z danych, które już pobrał | Odczyt rankingu zwraca od razu miejsce po golu każdej drużyny |
| Reguły gry | Druga wersja zasad remisów w TypeScript, pilnowana wspólnymi przykładami | Jedna wersja, wspólna z oficjalnym rankingiem |
| Dowolna liczba goli na próbę | Możliwa bez zapytań | Osobne zapytanie dla każdej kombinacji |
| Ryzyko | Karta może pokazać inne miejsce niż ranking, gdy zmieni się tylko jedna wersja zasad | Karta nie działa bez połączenia |

## Decyzja

Miejsce liczy serwer. Odpowiedź rankingu sezonu ma pole `nextGoals`: dla każdego trwającego meczu miejsce i punkty zalogowanego gracza po jednym golu każdej z drużyn. Powstaje w tej samej transakcji co ranking na żywo, z tych samych typów i tych samych reguł remisów, więc odświeża się razem z nim i nie wymaga osobnego zapytania.

`NextGoalPlaces` podmienia punkty wszystkich graczy, którzy typowali dany mecz, i ponownie układa klasyfikację. Uwzględnia przez to także rywali oraz mecze, których gracz nie typował. Dogrywka i karne nie mają odpowiedzi, bo typ rozlicza wynik po 90 minutach.

Mecz i ranking przychodzą z dwóch odczytów. Odpowiedź zawiera wynik wyjściowy, a karta ukrywa skutek gola, dopóki oba wyniki się nie zgadzają.

## Granice

- Karta pokazuje jeden następny gol. Układanie dowolnych wyników w kilku meczach naraz pozostaje poza zakresem. Przy takiej potrzebie liczba kombinacji przemawia za obliczeniem w przeglądarce. Zakres jednego gola wynika z rekomendacji i czeka na potwierdzenie właściciela.
- Gość widzi trwające mecze bez miejsc, bo nie ma go w klasyfikacji.

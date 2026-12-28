# ADR 0015: miejsce gracza po golu na próbę

- Status: propozycja. Karta nie jest jeszcze zbudowana.
- Data: 28 grudnia 2026 r.

## Problem

Karta „Komu kibicować” ma podczas meczu odpowiadać na pytanie: które miejsce będę mieć, jeśli teraz padnie gol dla tej drużyny? Odpowiedź wymaga punktów wszystkich graczy za zmieniony wynik oraz ponownego ułożenia klasyfikacji.

Dziś oba kroki wykonuje wyłącznie backend: `PredictionScoring` liczy punkty, a `PredictionLeaderboard` ustala miejsca i remisy. `PredictionScoring.NextGoal` podaje już punkty własnego typu po następnym golu, ale bez wpływu na miejsce. Przeglądarka ma ujawnione typy trwającej rundy i ranking na żywo.

Przeglądarka ma też kopię zasady punktów za jeden mecz (`scorePrediction`), sprawdzaną wspólnymi przykładami. Służy gościowi do próby punktacji i nie ustala miejsc. Obliczanie miejsca w przeglądarce wymagałoby dodatkowo kopii zasad rankingu.

## Możliwości

| | Obliczenie w przeglądarce | Obliczenie na serwerze |
| --- | --- | --- |
| Przepływ | Frontend liczy punkty i miejsca z danych, które już pobrał | Nowy odczyt przyjmuje wyniki na próbę i zwraca klasyfikację |
| Reguły gry | Druga wersja zasad remisów w TypeScript, pilnowana wspólnymi przykładami | Jedna wersja, wspólna z oficjalnym rankingiem |
| Reakcja na dotknięcie | Natychmiastowa, także przy słabym zasięgu | Po odpowiedzi serwera |
| Obciążenie | Brak nowych zapytań | Zapytania podczas meczów, potrzebny limit i ograniczenie parametrów |
| Ryzyko | Karta może pokazać inne miejsce niż ranking, gdy zmieni się tylko jedna wersja zasad | Karta nie działa bez połączenia |

## Rekomendacja

Obliczenie na serwerze. Jeden odczyt może od razu zwrócić miejsce gracza po golu każdej drużyny w trwających meczach. Wtedy przyciski nie wysyłają osobnych zapytań, a zasady rankingu pozostają w jednym miejscu. Odpowiedź odświeża się razem z wynikami.

Gdy karta ma pozwalać na dowolną liczbę goli w kilku meczach naraz, liczba kombinacji rośnie i lepsze staje się obliczenie w przeglądarce.

## Do ustalenia

- Czy wystarcza jeden następny gol każdej drużyny, czy gracz ma układać dowolne wyniki.
- Gdzie wykonać obliczenie.

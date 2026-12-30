# ADR 0016: wspólny odczyt rankingu i podsumowania rundy

- Status: przyjęty.
- Data: 29 grudnia 2026 r.

## Problem

Zmiana wyniku wysyła sygnał do wszystkich otwartych stron. Każda z nich prosi wtedy w tej samej chwili o ranking i podsumowanie rundy, a oba odczyty liczą punkty z całego sezonu. Pula ma pięć połączeń z bazą. Gdy kolejka trwa dłużej niż trzy sekundy, część graczy dostaje `503` i widzi poprzedni wynik. Te same dane są w tym czasie liczone dziesiątki razy.

## Możliwości

| | Wynik zapamiętany w Redisie | Jeden odczyt dla czekających |
| --- | --- | --- |
| Praca bazy po golu | Jeden odczyt na wersję wyników | Zwykle dwa odczyty |
| Świeżość | Wymaga unieważniania. Pierwszy gwizdek, typ zatwierdzony tuż po nim i zamknięcie konta nie zmieniają wersji wyników | Taka jak przy własnym zapytaniu |
| Nowa funkcja zmieniająca ranking | Trzeba pamiętać o unieważnieniu | Nic do dopisania |
| Dodatkowe miejsce awarii | Sieć i zapis do JSON | Brak |

## Decyzja

`SharedRead` wykonuje jeden odczyt dla wszystkich, którzy zapytali o to samo, zanim się zaczął. Kto zapyta w trakcie, czeka na następny odczyt, więc nikt nie dostaje danych starszych niż z własnego zapytania. Po odczycie nic nie zostaje w pamięci.

Ranking i podsumowanie mają osobne kolejki, a każda używa najwyżej jednego połączenia. Reszta puli zostaje dla pozostałych żądań, w tym dla zapisu typów. Czekający nie zajmują połączeń.

Wspólna część zawiera tylko dane jednakowe dla wszystkich. Oznaczenie gracza, identyfikatory, „Komu kibicować” i własny wynik rundy powstają osobno dla każdego żądania. Oba zapytania czytają typy wyłącznie z rozpoczętych meczów, więc typ ukryty przed pierwszym gwizdkiem nie trafia do wspólnych danych.

## Konsekwencje

- Rozwiązanie działa w pamięci jednego procesu. Przy kilku procesach backendu każdy wykona własny odczyt.
- Rankingi różnych rund czekają w jednej kolejce. Wolny odczyt jednego opóźnia pozostałe.
- Oczekiwanie na kolejkę i sam odczyt mają osobne limity po dziesięć sekund, potem żądanie kończy się `503`. Przy zablokowanej bazie gracz zobaczy błąd później niż przy limicie trzech sekund na połączenie, a po dwunastu sekundach przeglądarka sama kończy próbę.
- Połączenie zgubione w trakcie odczytu zatrzymałoby całą kolejkę, dlatego backend zrywa je po 30 sekundach ciszy (`socketTimeout`).
- Błąd odczytu dostają wszyscy, którzy na niego czekali. Następne żądanie zaczyna od nowa.
- Wynik wspólnego odczytu jest używany przez wiele żądań naraz, więc nie wolno go zmieniać.

# Sprawdzanie interfejsu gracza

Zacznij od zadania na telefonie. Gracz ma wpisać wynik, zapisać go, poprawić
i sprawdzić swoje miejsce. Zmiana wyglądu jest udana, jeśli ułatwia konkretny
krok i zachowuje działanie pozostałych.

## Wybór przebiegu

Polecenia uruchamiaj z katalogu głównego repozytorium. Po pobraniu kodu
zainstaluj zależności przez `mise exec -- npm ci --prefix frontend` oraz
`mise exec -- npm ci --prefix e2e`. Do testu przeglądarkowego potrzebne są
lokalny Chrome i działający Docker Compose, jak w [próbie wdrożenia](../operations/rehearsal.md).

| Zastosowanie | Polecenie |
| --- | --- |
| Szybka kontrola wzorców w kodzie | `mise exec -- npm --prefix e2e run ui:scan` |
| Po małej zmianie w typowaniu lub rankingu | `mise exec -- npm --prefix e2e run ui:quick` |
| Pełny przebieg bez wzorców graficznych | `mise exec -- npm --prefix e2e run ui:audit` |
| Zapis stanu przed zmianą wyglądu | `mise exec -- npm --prefix e2e run ui:baseline` |
| Porównanie po zmianie | `mise exec -- npm --prefix e2e run ui:compare` |
| Ostatni raport przeglądarkowy | `mise exec -- npm --prefix e2e run ui:report` |

Szybki przebieg łączy skaner Impeccable z ukierunkowanymi testami Vitest.
Używaj go w trakcie pracy. Na zakończenie wybierz **jeden** pełny przebieg,
z porównaniem lub bez niego. Oba uruchamiają tę samą ścieżkę użytkownika.
Nie zastępują osobnej próby obciążenia i zamknięcia typów w `e2e/matchday.mjs`.

## Przebieg w Chrome

Playwright buduje obrazy próbne z bieżącego kodu. Uruchamia jednorazowy
projekt Compose z osobną bazą i losowym portem na interfejsie lokalnym.
Po teście usuwa zasoby tej próby. Nie wymaga podawania adresu serwera,
konta użytkownika ani zewnętrznego API meczów.

1. Dla każdej szerokości 360, 768 i 1440 px utwórz gracza na danych próbnych.
   Na telefonie sprawdź też 320 px w trybie komfortowym. Pasek zapisu
   nie może zasłaniać nazwy drużyny.
2. Wpisz wynik, otwórz szczegóły meczu, wróć do edycji. Szkic musi przetrwać
   nawigację. Zapisz dwa typy, popraw jeden i sprawdź wartości po odświeżeniu.
3. Zweryfikuj historię zmian. Rozlicz mecz w jednorazowej bazie.
   Sprawdź trzy klasyfikacje, zmianę sortowania i przeniesienie fokusu
   do wiersza gracza po wybraniu „Pokaż mnie”.
4. Przejrzyj zrzuty i wyniki axe. Oceń kolejność czytania, widoczność akcji,
   odróżnienie szkicu od zapisu i czytelność małych liczb. Przejście testów
   automatycznych nie gwarantuje dostępności ani dobrego wyglądu.

## Interpretacja

Wyniki są lokalne w `.local/ui-audit/`. Plik `impeccable.json` zawiera
wskazówki dotyczące kodu, `summary.md` zbiera obserwacje dla ekranów,
a `report/` zawiera zrzuty i szczegóły zgłoszeń axe. Przejrzyj te pliki
łącznie. Samo użycie popularnego kroju pisma nie jest powodem do jego zmiany.

`ui:baseline` nadpisuje lokalne wzorce w `baseline/`. Wykonaj je przed edycją,
potem użyj `ui:compare` w tym samym środowisku, najlepiej tego samego dnia.
Daty meczów są względne. Próg różnicy wynosi 0,1% pikseli obrazu.
Obejrzyj zmianę przed zatwierdzeniem nowych wzorców. Nie aktualizuj ich
automatycznie po nieudanym porównaniu.

Awaria scenariusza, poziome przepełnienie powyżej 1 px lub różnica
przekraczająca próg w trybie porównania oznacza błąd testu. Reguły
Impeccable i axe są wskazówkami do przeglądu. Dla potwierdzonego problemu
opisz ekran, działanie, skutek, najmniejszą zmianę i test regresyjny.
Emulacja szerokości w Chrome nie obejmuje fizycznej klawiatury ekranowej,
Safari ani pełnej obsługi czytnikiem ekranu.

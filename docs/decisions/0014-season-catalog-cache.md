# ADR 0014 — cache katalogu Rozgrywek w Redisie

- Status: przyjęty.
- Data: 25 listopada 2026 r.

## Kontekst

Start i Rozgrywki korzystają z tego samego katalogu sezonu. Po sygnale z WebSocket gracze mogą pobrać katalog jednocześnie. Pełny odczyt składa mecz, status, wyniki, drużyny i tabelę sezonu. Ranking zależy dodatkowo od zalogowanego gracza.

## Decyzja

Wspólny odczyt `GET /api/v1/seasons/{seasonCode}/matches` korzysta z klucza `lmuml:season-matches:v2` zawierającego UUID sezonu, numer wersji meczów oraz czasy pobrania meczów i tabeli. Brak migawki meczów kieruje odczyt bezpośrednio do PostgreSQL.

Od migracji V49 pełny zapis katalogu i każda partia Pro z co najmniej jednym zaakceptowanym meczem zwiększają licznik sezonu w tej samej transakcji co wyniki. Wycofanie transakcji wycofuje również zmianę licznika. Czas obserwacji chroni poszczególne mecze przed starszą odpowiedzią. Numer wersji pozwala wykryć zapis dla innego meczu, nawet jeśli maksymalny czas obserwacji sezonu pozostał taki sam. [Przykład w kontrakcie WebSocket](../development/season-matches-api.md#aktualizacje-wyników)

Przy braku wpisu Spring pobiera pełny katalog w istniejącej transakcji odczytu. Klucz do zapisu powstaje z wersji zawartej w tej samej odpowiedzi. Gdy import zakończy się w trakcie zapytania, starszy odczyt może wypełnić tylko klucz odpowiadający jego wersji. Kolejne żądanie po imporcie użyje nowego klucza. Tabela może odświeżyć się niezależnie od terminarza. [Wzorzec cache-aside](https://redis.io/docs/latest/develop/use-cases/cache-aside/).

Wpisy JSON wygasają po 30 sekundach. TTL zwalnia miejsce po poprzednich wersjach i ogranicza opóźnienie zmian, które zachowują obie daty, np. ręcznego zapisu bezpośrednio w bazie. Równoległe żądania po sygnale WebSocket mogą skorzystać z wpisu zapisanego przez pierwsze żądanie w tym procesie Springa. Redis jest opcjonalną zależnością. Błąd odczytu lub zapisu cache powoduje krótką przerwę w próbach użycia Redis, a aplikacja korzysta z PostgreSQL.

## Ponowne użycie danych w przeglądarce

Start, Rozgrywki i Statystyki mogą przez 15 sekund korzystać z ostatniego poprawnie odczytanego katalogu tego samego sezonu. To okno dotyczy przechodzenia między widokami. Samo jego upłynięcie nie wywołuje żądania. Karta przeglądarki przechowuje jeden katalog w pamięci, bez zapisu w pamięci trwałej.

Po zmianie widoku klient nadal porównuje wersje z WebSocket. Zmiana wersji meczów albo tabeli, ręczne odświeżenie i odświeżenie zastępcze w czasie meczu unieważniają lokalny wpis przed pobraniem danych. Klient nie współdzieli w ten sposób sesji, typów ani wyników rankingu gracza.

## Konsekwencje

- Trafienie oszczędza odczyt i składanie pełnego katalogu z tabel PostgreSQL. Każdy odczyt korzystający z cache nadal sprawdza wersję w bazie.
- Redis przechowuje publiczny katalog w oddzielnej przestrzeni kluczy. Rankingi, konta i typy korzystają ze swoich istniejących odczytów.
- Gotowość aplikacji zależy od PostgreSQL. Wdrożenie może uruchomić cache w sieci wewnętrznej na tym samym hoście. [Środowisko lokalne](../development/local-environment.md#lokalny-redis-do-rozgrywek).

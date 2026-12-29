# ADR 0011 — własne konta graczy

Status: przyjęta 10 listopada 2026 r.

## Decyzja

LMuML obsługuje rejestrację i logowanie graczy we własnym backendzie. PostgreSQL zapisuje konto pod własnym UUID. Gracz loguje się e-mailem, a wyświetlana nazwa jest osobnym polem. E-mail przechodzi normalizację przed wyszukaniem i zapisem, a jego unikalność egzekwuje baza.

Spring Security porównuje hasło ze skrótem PBKDF2 z losową solą. Po poprawnym logowaniu klient dostaje ciasteczko sesji `HttpOnly`, a serwer zmienia identyfikator sesji. Zmiany stanu wymagają tokenu CSRF. Konteksty gracza i administratora są odrębne. [Przechowywanie haseł](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html) · [Zarządzanie sesją](https://docs.spring.io/spring-security/reference/servlet/authentication/session-management.html)

## Przepływ

| Żądanie | Wynik |
| --- | --- |
| `GET /api/v1/player/session` | Stan sesji, token CSRF i dane własnego profilu po zalogowaniu |
| `POST /api/v1/player/register` | Walidacja, haszowanie i zapis konta, odpowiedź 201 |
| `POST /api/v1/player/account/close` | Usunięcie danych konta po potwierdzeniu obecnego hasła. Wymaga sesji gracza, CSRF, `expectedPlayerId` i `currentPassword`. Odpowiedź 204. |
| `POST /api/v1/player/login` | Weryfikacja e-maila i hasła. Opcjonalne pole formularza `rememberMe=true` włącza zapamiętanie przeglądarki. Odpowiedź 204, 401 lub 429. |
| `POST /api/v1/player/password` | Weryfikacja obecnego hasła i zapis nowego, odpowiedź 204. Wymaga sesji gracza i CSRF. |
| `POST /api/v1/player/password-reset/request` | Zlecenie wysyłki linku. Odpowiedź 204 jest taka sama dla znanego i nieznanego adresu. Wymaga CSRF. |
| `POST /api/v1/player/password-reset/confirm` | Zużycie jednorazowego linku i zapis nowego hasła. Wymaga CSRF. |
| `POST /api/v1/player/logout` | Usunięcie sesji w bieżącej przeglądarce. Wymaga CSRF. Odpowiedź 204. |
| `POST /api/v1/player/logout-all` | Usunięcie wszystkich sesji bieżącego gracza, w tym zapamiętanych. Wymaga sesji gracza i CSRF. Odpowiedź 204. |

Rejestracja wymaga w formularzu i API potwierdzenia zapoznania się z informacją o prywatności (`privacyNoticeRead: true`). Potwierdzenie jest warunkiem żądania rejestracji. Rejestracja tworzy konto, po czym użytkownik loguje się w tym samym widoku. Kolejne operacje gracza mogą odczytać jego UUID z sesji. Ustalenie sposobu powiązania ze starą historią to osobny etap. Sam adres e-mail wpisany przy rejestracji nie potwierdza własności starego konta.

Zmiana hasła w jednej operacji SQL zapisuje nowy skrót i zwiększa wersję danych logowania. Filtr przy kolejnym żądaniu gracza porównuje wersję z sesji z aktualną wersją w bazie. Usuwa nieaktualny kontekst gracza wraz z jego tokenem CSRF, zachowując osobny kontekst administratora. Dzięki warunkowi wersji przy zapisie tylko jedno z dwóch równoczesnych żądań zmiany może się powieść.

Odzyskiwanie hasła wysyła link z losowym tokenem w fragmencie URL. W bazie zapisuje wyłącznie jego skrót SHA-256 i czas wystawienia. Link wygasa po 30 minutach, a kolejne wystawienie dla tego samego adresu jest możliwe po minucie. Wysłanie wiadomości odbywa się poza wątkiem HTTP w kolejce o ograniczonej pojemności. Po zatwierdzeniu nowego hasła ta sama operacja SQL usuwa skrót tokenu i zwiększa wersję danych logowania. Zmiana hasła w zalogowanej sesji też unieważnia aktywny link. [Odzyskiwanie hasła według OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

Lokalny launcher włącza logowanie. Wdrożenie wymaga jawnego `LMUML_PLAYER_AUTH_ENABLED=true`, a odzyskiwanie hasła wymaga osobnego włączenia i skonfigurowania SMTP oraz publicznego adresu aplikacji. Potwierdzenie e-maila przy rejestracji pozostaje osobną decyzją.

## Otwarta rejestracja i usuwanie konta

Rejestracja pozostaje otwarta bez zaproszeń. W ciągu minuty jedna instancja dopuszcza do 10 prób z adresu IP i do 5 dla pary adres IP i e-mail. Liczymy także udane rejestracje. Odpowiedź 429 zawiera `Retry-After`. Próba obciążeniowa ma własny limit 60, ponieważ rejestruje 52 graczy przez jedną bramę. Przy wdrożeniu należy sprawdzić, jaki adres aplikacja otrzymuje od zaufanego proxy.

Od V55 unikalność nazwy obejmuje wielkość liter, normalizację Unicode NFC i powtarzające się spacje. Konflikt nazwy lub e-maila daje tę samą odpowiedź 409. Przed migracją istniejącej bazy sprawdzamy liczbę kolizji bez wypisywania nazw.

```sql
SELECT count(*) AS duplicate_groups
FROM (
    SELECT 1 FROM lmuml.players
    GROUP BY lower(normalize(regexp_replace(display_name, '[[:space:]]+', ' ', 'g'), NFC) COLLATE "unicode")
    HAVING count(*) > 1
) collisions;
```

Wynik większy od zera wymaga uzgodnienia nowych nazw z graczami przed uruchomieniem migracji. Indeks odrzuca kolizje. Migracja nie zmienia istniejących nazw automatycznie.

Gracz potwierdza usunięcie własnego konta obecnym hasłem. Funkcja `lmuml.close_player` sprawdza aktualność wersji poświadczeń i w jednej transakcji usuwa dane logowania, dane resetu, sesje oraz prywatną historię zmian. Podmienia nazwę na losowy pseudonim. Rola aplikacji nie otrzymuje ogólnego prawa modyfikacji nazwy lub adresu. Punkty nadal wynikają z zachowanych typów, również tych oddanych przed zamknięciem konta na nadchodzące mecze. Pozostaje wewnętrzny identyfikator gracza. Jest to pseudonimizacja i nie gwarantuje niemożności powiązania wyników ze znaną osobą.

Klient usuwa szkice gracza w bieżącej przeglądarce. Inne urządzenia mogą zachować dane lokalne. Przed startem z rzeczywistymi kontami trzeba uzupełnić dane organizatora, kontakt, zasady retencji i sposób ponowienia usunięć po odtworzeniu kopii.

## Sesje urządzeń

Od migracji V52 PostgreSQL przechowuje osobny wpis dla każdego logowania. Wpis zawiera skrót losowego tokenu, identyfikator gracza, wersję danych logowania, tryb i termin wygaśnięcia. Serwer odczytuje tożsamość z bazy przy żądaniach obsługiwanych przez łańcuch zabezpieczeń gracza. Zmiana lub reset hasła unieważnia wcześniejsze wersje danych logowania. Wylogowanie usuwa wpisy od razu, a pozostałe urządzenia rozpoznają zmianę przy kolejnym żądaniu. Wygasłe wpisy są usuwane przy logowaniu.

Domyślnie ciasteczko `LMUML_PLAYER` jest sesyjne. Żądania gracza przedłużają termin ważności o czas z `server.servlet.session.timeout` (domyślnie 30 minut). Po wybraniu opcji zapamiętania ciasteczko i wpis w bazie obowiązują przez 30 dni od logowania. Aktywność nie przesuwa tego terminu.

Po restarcie serwera klient odtwarza sesję przez `GET /api/v1/player/session` i pobiera aktualny token CSRF. Przy odpowiedzi 403 na zapis lub wycofanie typów klient pobiera sesję i raz ponawia to samo żądanie z nowym tokenem, jeśli sesja należy do tego samego gracza. Serwer odrzuca takie żądanie przed odczytaniem typów, a ponowienie zachowuje `expectedRevision`. W pozostałych przypadkach i po drugim 403 szkic czeka na ręczne zatwierdzenie. Logowania administratora pozostają odrębne. Wdrożenia HTTPS wymagają ustawienia `SERVER_SERVLET_SESSION_COOKIE_SECURE=true`.

## Ograniczenie prób logowania

Dla `POST /api/v1/player/login` i `POST /api/admin/login` utrzymujemy oddzielne liczniki. W ruchomym oknie 60 sekund dopuszczamy 5 nieudanych prób dla jednego loginu i 30 dla jednego adresu IP. To progi przyjęte dla LMuML. Zmiana sesji, wielkości liter lub spacji na końcach loginu nie zeruje licznika. Gracze w jednej sieci współdzielą wyższy limit. [Zalecenia OWASP dotyczące ograniczania prób](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#login-throttling)

Po sprawdzeniu CSRF backend rezerwuje miejsce w obu licznikach przed sprawdzeniem hasła. Równoczesne żądania zajmują miejsca w trakcie weryfikacji. Błędne dane, w tym nieznany login, pozostawiają wpis do upływu minuty od rozpoczęcia próby. Sukces lub awaria usługi zwalnia tylko miejsce bieżącej próby.

Po wyczerpaniu limitu serwer zwraca [HTTP 429](https://www.rfc-editor.org/rfc/rfc6585#section-4) z `Cache-Control: no-store` i `Retry-After` w pełnych sekundach, zaokrąglonych w górę. Odmowa nie przedłuża oczekiwania. Formularz czyści hasło, odlicza czas i czeka na ponowne wysłanie przez użytkownika. Odzyskiwanie hasła pozostaje dostępne.

Każdy z dwóch liczników przechowuje maksymalnie 4096 prób w pamięci jednej instancji, używając skrótów loginu i adresu IP. Po osiągnięciu tej pojemności kolejne logowania w danej grupie otrzymują 429 do zwolnienia miejsca. Wygasłe wpisy są usuwane przy kolejnej rezerwacji. Restart zeruje stan. Przed uruchomieniem wielu instancji trzeba współdzielić liczniki i zachować atomową rezerwację.

Adres klienta pochodzi z kontekstu żądania Springa. Przy włączonej obsłudze nagłówków przekazywanych przez proxy backend musi być dostępny wyłącznie przez zaufane proxy. Przed udostępnieniem kont należy potwierdzić na docelowym serwerze, że Caddy przekazuje prawidłowe adresy klientów z różnych sieci.

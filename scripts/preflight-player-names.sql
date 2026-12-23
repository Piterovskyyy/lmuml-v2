-- Run against an existing installation before V55. Report counts only.
DO $preflight$
DECLARE collisions integer;
BEGIN
    SELECT count(*) INTO collisions FROM (
        SELECT lower(normalize(regexp_replace(display_name, '[[:space:]]+', ' ', 'g'), NFC) COLLATE "unicode")
        FROM lmuml.players
        GROUP BY 1 HAVING count(*) > 1
    ) conflicts;
    IF collisions > 0 THEN
        RAISE EXCEPTION 'Resolve % conflicting player name group(s) before migration V55', collisions;
    END IF;
END
$preflight$;

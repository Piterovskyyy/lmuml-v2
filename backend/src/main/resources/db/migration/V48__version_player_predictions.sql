ALTER TABLE lmuml.player_predictions ADD COLUMN revision UUID NOT NULL DEFAULT gen_random_uuid();

GRANT UPDATE (revision) ON lmuml.player_predictions TO "${runtime}";

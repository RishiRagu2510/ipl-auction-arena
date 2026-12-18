-- P1-09: the accelerated round offers unsold players again, so a player can have a lot in each
-- round (1 main, 2 accelerated). Lot numbers keep counting across rounds.
ALTER TABLE auction.lots ADD COLUMN round smallint NOT NULL DEFAULT 1 CHECK (round IN (1, 2));
ALTER TABLE auction.lots DROP CONSTRAINT lots_room_id_player_id_key;
ALTER TABLE auction.lots ADD CONSTRAINT lots_room_player_round_key UNIQUE (room_id, player_id, round);

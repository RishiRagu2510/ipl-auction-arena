-- P1-07: the auction's record in PostgreSQL (docs/adr/0020). Live state is in Valkey; workers copy
-- every accepted bid and every result here. The bid ledger is append-only.
ALTER TABLE auction.rooms
  ADD COLUMN seed bigint NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
  ADD COLUMN started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN finished_at timestamptz;

CREATE TABLE auction.lots (
  room_id uuid NOT NULL REFERENCES auction.rooms(id),
  lot_no integer NOT NULL CHECK (lot_no >= 1),
  lot_id uuid NOT NULL UNIQUE,
  player_id bigint NOT NULL REFERENCES catalog.players(id),
  auction_set integer NOT NULL,
  base_price integer NOT NULL CHECK (base_price >= 30),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SOLD','UNSOLD')),
  franchise_id smallint CHECK (franchise_id BETWEEN 1 AND 10),
  price integer CHECK (price >= base_price),
  closed_at timestamptz,
  PRIMARY KEY (room_id, lot_no),
  UNIQUE (room_id, player_id),
  CHECK ((status = 'SOLD') = (franchise_id IS NOT NULL AND price IS NOT NULL))
);

CREATE TABLE auction.bids (
  id uuid PRIMARY KEY,                                    -- the client's commandId: a repeat is the same bid
  room_id uuid NOT NULL,
  lot_no integer NOT NULL,
  franchise_id smallint NOT NULL CHECK (franchise_id BETWEEN 1 AND 10),
  amount integer NOT NULL CHECK (amount >= 30),
  room_seq bigint NOT NULL,                               -- the room event that announced it
  placed_at timestamptz NOT NULL,
  UNIQUE (room_id, room_seq),
  FOREIGN KEY (room_id, lot_no) REFERENCES auction.lots (room_id, lot_no)
);
CREATE INDEX bids_by_lot_idx ON auction.bids (room_id, lot_no, amount);

CREATE FUNCTION auction.bids_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'auction.bids is append-only';
END $$;
CREATE TRIGGER bids_append_only BEFORE UPDATE OR DELETE ON auction.bids
  FOR EACH ROW EXECUTE FUNCTION auction.bids_append_only();

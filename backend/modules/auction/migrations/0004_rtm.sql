-- P2-04: a lot sold by right to match (docs/adr/0033). Its price is the lot's highest bid (the
-- winner's bid or his final raise), but the buyer is the franchise that released the player.
ALTER TABLE auction.lots ADD COLUMN rtm boolean NOT NULL DEFAULT false;
ALTER TABLE auction.lots ADD CONSTRAINT lots_rtm_sold CHECK (NOT rtm OR status = 'SOLD');

-- Defence in depth behind the FOR UPDATE row lock: seat counters can never
-- go negative or exceed capacity, whatever code path writes them.
ALTER TABLE "TicketTier"
  ADD CONSTRAINT "TicketTier_bookedSeats_range_check"
  CHECK ("bookedSeats" >= 0 AND "bookedSeats" <= "totalSeats");
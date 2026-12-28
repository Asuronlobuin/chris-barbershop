CREATE TABLE shop_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  shop_name text NOT NULL DEFAULT 'GoldLine Barber',
  default_minutes integer NOT NULL DEFAULT 30,
  opening_time text NOT NULL DEFAULT '08:00',
  closing_time text NOT NULL DEFAULT '20:00',
  slot_interval integer NOT NULL DEFAULT 30,
  queue_open boolean NOT NULL DEFAULT true,
  barber_pin_hash text,
  barber_pin_salt text,
  updated_at timestamptz NOT NULL DEFAULT now()
)
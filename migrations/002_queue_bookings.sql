CREATE TABLE queue_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_no bigserial UNIQUE NOT NULL,
  customer_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  service text NOT NULL DEFAULT 'Haircut',
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','in_chair','completed','cancelled')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 1800,
  completed_at timestamptz
)
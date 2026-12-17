CREATE TYPE stage AS ENUM ('queued','transit','failed','delivered');
CREATE TABLE orders (
  id int PRIMARY KEY, stop text NOT NULL, address text NOT NULL,
  area text NOT NULL, driver text NOT NULL,
  stage stage NOT NULL, version int NOT NULL CHECK(version>0)
);
CREATE TABLE history (
  order_id int NOT NULL REFERENCES orders(id),
  version int NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  stage stage NOT NULL, title text NOT NULL, note text NOT NULL,
  recovery_key uuid,
  UNIQUE(order_id,recovery_key),
  PRIMARY KEY(order_id,version)
);

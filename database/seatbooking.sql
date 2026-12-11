-- SeatBooking schema for an empty MySQL 8.4 database.
SET NAMES utf8mb4;
CREATE TABLE schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(254) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL, password_hash VARCHAR(255) NOT NULL,
  role ENUM('customer','admin') NOT NULL DEFAULT 'customer',
  active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY, user_id INT NOT NULL,
  expires_at DATETIME(3) NOT NULL, INDEX(expires_at), INDEX(user_id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS wallets (
  user_id INT PRIMARY KEY, balance INT NOT NULL DEFAULT 0 CHECK(balance >= 0),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS listings (
  id INT AUTO_INCREMENT PRIMARY KEY, category ENUM('movies','events','concerts') NOT NULL,
  title VARCHAR(180) NOT NULL, description TEXT NOT NULL, image_url VARCHAR(1000) NOT NULL DEFAULT '',
  archived BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX(category, archived, id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS venues (
  id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(160) NOT NULL, city VARCHAR(100) NOT NULL,
  address VARCHAR(250) NOT NULL, INDEX(city)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS halls (
  id INT AUTO_INCREMENT PRIMARY KEY, venue_id INT NOT NULL, name VARCHAR(120) NOT NULL,
  FOREIGN KEY (venue_id) REFERENCES venues(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS seats (
  id INT AUTO_INCREMENT PRIMARY KEY, hall_id INT NOT NULL,
  row_label VARCHAR(6) NOT NULL, seat_number INT NOT NULL, UNIQUE(hall_id,row_label,seat_number),
  FOREIGN KEY (hall_id) REFERENCES halls(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS schedules (
  id INT AUTO_INCREMENT PRIMARY KEY, listing_id INT NOT NULL,
  hall_id INT NOT NULL, starts_at DATETIME(3) NOT NULL,
  INDEX(listing_id, starts_at), UNIQUE(hall_id,starts_at),
  FOREIGN KEY (listing_id) REFERENCES listings(id),
  FOREIGN KEY (hall_id) REFERENCES halls(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS reservations (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL,
  schedule_id INT NOT NULL, total INT NOT NULL,
  expires_at DATETIME(3) NOT NULL, status ENUM('active','released','expired','booked') NOT NULL DEFAULT 'active',
  INDEX(status,expires_at), INDEX(user_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (schedule_id) REFERENCES schedules(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS bookings (
  id CHAR(36) PRIMARY KEY, reservation_id CHAR(36) NOT NULL UNIQUE,
  user_id INT NOT NULL, schedule_id INT NOT NULL,
  total INT NOT NULL, ticket_token CHAR(36) NOT NULL UNIQUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  cancelled_at DATETIME(3), INDEX(user_id,created_at),
  FOREIGN KEY (reservation_id) REFERENCES reservations(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (schedule_id) REFERENCES schedules(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS inventory (
  schedule_id INT NOT NULL, seat_id INT NOT NULL,
  price INT NOT NULL CHECK(price > 0), reservation_id CHAR(36),
  booking_id CHAR(36), PRIMARY KEY(schedule_id,seat_id),
  INDEX(reservation_id), INDEX(booking_id),
  FOREIGN KEY (schedule_id) REFERENCES schedules(id),
  FOREIGN KEY (seat_id) REFERENCES seats(id),
  FOREIGN KEY (reservation_id) REFERENCES reservations(id),
  FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS booking_seats (
  booking_id CHAR(36) NOT NULL, seat_id INT NOT NULL,
  price INT NOT NULL, PRIMARY KEY(booking_id,seat_id),
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  FOREIGN KEY (seat_id) REFERENCES seats(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL,
  reservation_id CHAR(36), amount INT NOT NULL,
  provider_order VARCHAR(80) UNIQUE, provider_payment VARCHAR(80) UNIQUE,
  status ENUM('pending','paid','credited') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(user_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (reservation_id) REFERENCES reservations(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL,
  amount INT NOT NULL, balance_after INT NOT NULL, kind ENUM('topup','booking','cancellation','late_payment') NOT NULL,
  reference_id CHAR(36) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(kind,reference_id), INDEX(user_id,id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL,
  action VARCHAR(100) NOT NULL, details JSON NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS settings (
  name VARCHAR(64) PRIMARY KEY, value INT NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO settings VALUES ('cancellation_minutes', 60);

INSERT INTO schema_migrations(name) VALUES ('001_schema.sql');
ALTER TABLE payments
  ADD next_check_at DATETIME(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3) + INTERVAL 2 MINUTE),
  ADD INDEX payment_recovery(status,next_check_at);

INSERT INTO schema_migrations(name) VALUES ('002_payment_recovery.sql');
INSERT IGNORE INTO settings VALUES ('max_seats',8),('hold_seconds',0);

INSERT INTO schema_migrations(name) VALUES ('003_booking_limits.sql');
ALTER TABLE payments ADD demo_key CHAR(36),
  ADD UNIQUE KEY payment_demo_request (user_id,demo_key);
ALTER TABLE schedules ADD ends_at DATETIME(3), ADD base_price INT;
UPDATE schedules s SET
  ends_at=TIMESTAMPADD(MINUTE,120,s.starts_at),
  base_price=COALESCE((SELECT MIN(i.price) FROM inventory i WHERE i.schedule_id=s.id),100);
ALTER TABLE schedules
  MODIFY ends_at DATETIME(3) NOT NULL,
  MODIFY base_price INT NOT NULL,
  ADD CONSTRAINT schedule_price_positive CHECK(base_price>0),
  ADD CONSTRAINT schedule_time_order CHECK(ends_at>starts_at);
CREATE TABLE posters (
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  mime ENUM('image/jpeg','image/png','image/webp') NOT NULL,
  content MEDIUMBLOB NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO schema_migrations(name) VALUES ('004_demo_checkout_and_show_editing.sql');
ALTER TABLE payments DROP INDEX payment_recovery, DROP COLUMN next_check_at;

INSERT INTO schema_migrations(name) VALUES ('005_remove_payment_recovery_queue.sql');

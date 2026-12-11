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

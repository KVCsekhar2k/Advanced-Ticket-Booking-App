ALTER TABLE payments
  ADD next_check_at DATETIME(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3) + INTERVAL 2 MINUTE),
  ADD INDEX payment_recovery(status,next_check_at);

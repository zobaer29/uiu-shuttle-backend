-- DEVELOPMENT ONLY. Never run against production.
-- 1. App Users
INSERT INTO app_users (role, full_name, email, university_id, password_hash, phone, status)
VALUES
  ('admin', 'UIU Shuttle Admin', 'admin@uiu.ac.bd', 'admin', '$2b$10$S7yUF96GH0gAPs1OnmEL.OjKBKUMQN4Ug.UotNKl9yUbZ0Myp3NKu', '01700000000', 'active'),
  ('driver', 'Md. Rahim Ali (Driver)', 'driver1@uiu.ac.bd', 'DRV001', '$2b$10$S7yUF96GH0gAPs1OnmEL.OjKBKUMQN4Ug.UotNKl9yUbZ0Myp3NKu', '01711111111', 'active'),
  ('student', 'Tanvir Hasan', 'tanvir@bscse.uiu.ac.bd', '011211001', '$2b$10$S7yUF96GH0gAPs1OnmEL.OjKBKUMQN4Ug.UotNKl9yUbZ0Myp3NKu', '01722222222', 'active')
ON CONFLICT (university_id) DO NOTHING;


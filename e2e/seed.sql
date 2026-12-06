-- E2E 테스트 전용 유저 시드
-- 실행: docker exec -i mysql-mvp mysql -u gantodo -pgantodo1234 gantodo_db < e2e/seed.sql

SET NAMES utf8mb4;

INSERT INTO users (email, name, profile_image, provider, created_at, updated_at)
VALUES ('e2e-tester@example.com', 'E2E 테스터', NULL, 'google', NOW(), NOW())
ON DUPLICATE KEY UPDATE name = VALUES(name);

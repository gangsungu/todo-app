-- 부모와 소유자가 다른 할일을 찾는다 (읽기 전용).
-- 서버를 새로 띄우거나 데이터를 옮길 때 실행하며, 결과가 0건이어야 정상이다.
-- <=>는 NULL도 비교하므로 한쪽만 소유자가 없는 행도 나온다.
SELECT c.id, c.user_id, p.id AS parent_id, p.user_id AS parent_user_id
FROM todos c
JOIN todos p ON c.parent_id = p.id
WHERE NOT (c.user_id <=> p.user_id);

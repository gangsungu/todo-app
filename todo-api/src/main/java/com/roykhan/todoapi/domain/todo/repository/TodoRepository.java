package com.roykhan.todoapi.domain.todo.repository;

import com.roykhan.todoapi.domain.todo.Todo;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface TodoRepository extends JpaRepository<Todo, Long> {

    @Query("""
        select t
        from Todo t
        left join fetch t.parent p
        where t.user.id = :userId
        order by p.id asc nulls first, t.sortOrder asc, t.id asc
    """)
    List<Todo> findAllForTreeByUserId(Long userId);

    @Query("""
        select t from Todo t
        left join fetch t.children
        where t.id = :id
    """)
    Optional<Todo> findByIdWithChildren(Long id);

    List<Todo> findAllByUserIdAndClientTempIdIn(Long userId, Collection<String> clientTempIds);

    @Query("select t from Todo t left join fetch t.parent where t.id in :ids and t.user.id = :userId")
    List<Todo> findByIdsAndUserId(Collection<Long> ids, Long userId);

    @Query(value = """
        WITH RECURSIVE subtree AS (
            SELECT id FROM todos WHERE id = ?1
            UNION ALL
            SELECT t.id FROM todos t INNER JOIN subtree s ON t.parent_id = s.id
            WHERE t.user_id = ?2
        )
        SELECT id FROM subtree WHERE id != ?1
        """, nativeQuery = true)
    List<Long> findDescendantIds(Long rootId, Long userId);

    // 소유자가 없는(user_id NULL) 행도 본인 것이 아니므로 센다
    @Query(value = """
        WITH RECURSIVE subtree AS (
            SELECT id, user_id FROM todos WHERE id = ?1
            UNION ALL
            SELECT t.id, t.user_id FROM todos t INNER JOIN subtree s ON t.parent_id = s.id
        )
        SELECT COUNT(*) FROM subtree WHERE user_id <> ?2 OR user_id IS NULL
        """, nativeQuery = true)
    long countNotOwnedInSubtree(Long rootId, Long userId);
}

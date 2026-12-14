package com.roykhan.todoapi;

import static org.assertj.core.api.Assertions.assertThat;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * 스키마가 Flyway 마이그레이션으로 만들어졌는지 확인한다.
 * ddl-auto: validate는 테이블 · 컬럼만 보고 제약은 보지 않으므로, 빠진 제약은 여기서 잡는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
class FlywayMigrationTest {

    @Autowired
    private Flyway flyway;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void 모든_마이그레이션이_적용되어_있다() {
        assertThat(flyway.info().applied()).isNotEmpty();
        assertThat(flyway.info().pending()).isEmpty();
    }

    @Test
    void 유저별_clientTempId_유니크_제약이_있다() {
        String columns = jdbcTemplate.queryForObject("""
            SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index)
            FROM information_schema.statistics
            WHERE table_schema = DATABASE() AND table_name = 'todos'
              AND index_name = 'uq_todos_user_client_temp_id' AND non_unique = 0
            """, String.class);

        assertThat(columns).isEqualTo("user_id,client_temp_id");
    }

    @Test
    void 부모를_삭제하면_자식도_지우는_외래키가_있다() {
        String deleteRule = jdbcTemplate.queryForObject("""
            SELECT delete_rule
            FROM information_schema.referential_constraints
            WHERE constraint_schema = DATABASE() AND table_name = 'todos'
              AND constraint_name = 'fk_todos_parent'
            """, String.class);

        assertThat(deleteRule).isEqualTo("CASCADE");
    }
}

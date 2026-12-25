package fr.scrumflow.planning;

import java.util.UUID;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class ClosurePublisher {
    private final JdbcClient db;
    private final RabbitTemplate rabbit;

    ClosurePublisher(JdbcClient db, RabbitTemplate rabbit) {
        this.db = db;
        this.rabbit = rabbit;
    }

    @Scheduled(fixedDelay = 2000)
    @Transactional
    void publish() {
        var pending = db.sql("""
            SELECT sprint_id, payload FROM sprint_closures WHERE published_at IS NULL
            FOR UPDATE SKIP LOCKED
            """).query(Event.class).list();
        for (Event event : pending) {
            rabbit.invoke(channel -> {
                channel.convertAndSend("SprintClos", "", event.payload());
                channel.waitForConfirmsOrDie(5000);
                return null;
            });
            db.sql("UPDATE sprint_closures SET published_at = now() WHERE sprint_id = :id")
                .param("id", event.sprintId()).update();
        }
    }

    record Event(UUID sprintId, String payload) {}
}

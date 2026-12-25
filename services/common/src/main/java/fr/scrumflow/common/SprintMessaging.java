package fr.scrumflow.common;

import org.springframework.amqp.core.*;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class SprintMessaging {
    @Bean
    Declarables sprintQueues() {
        var exchange = new FanoutExchange("SprintClos");
        var reports = new Queue("sprint.reports", true);
        var increments = new Queue("sprint.increments", true);
        return new Declarables(exchange, reports, increments,
            BindingBuilder.bind(reports).to(exchange),
            BindingBuilder.bind(increments).to(exchange));
    }
}

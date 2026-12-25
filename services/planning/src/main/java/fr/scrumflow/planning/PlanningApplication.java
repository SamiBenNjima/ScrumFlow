package fr.scrumflow.planning;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@org.springframework.scheduling.annotation.EnableScheduling
@SpringBootApplication(scanBasePackages = "fr.scrumflow")
public class PlanningApplication {
    public static void main(String[] args) {
        SpringApplication.run(PlanningApplication.class, args);
    }
}

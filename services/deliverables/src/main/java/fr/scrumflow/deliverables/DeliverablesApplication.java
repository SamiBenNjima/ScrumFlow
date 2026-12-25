package fr.scrumflow.deliverables;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "fr.scrumflow")
public class DeliverablesApplication {
    public static void main(String[] args) {
        SpringApplication.run(DeliverablesApplication.class, args);
    }
}

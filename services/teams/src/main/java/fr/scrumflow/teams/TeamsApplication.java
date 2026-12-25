package fr.scrumflow.teams;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "fr.scrumflow")
public class TeamsApplication {
    public static void main(String[] args) {
        SpringApplication.run(TeamsApplication.class, args);
    }
}

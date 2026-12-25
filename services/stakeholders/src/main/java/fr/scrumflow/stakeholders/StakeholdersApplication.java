package fr.scrumflow.stakeholders;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "fr.scrumflow")
public class StakeholdersApplication {
    public static void main(String[] args) {
        SpringApplication.run(StakeholdersApplication.class, args);
    }
}

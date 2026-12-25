package fr.scrumflow.risks;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "fr.scrumflow")
public class RisksApplication {
    public static void main(String[] args) {
        SpringApplication.run(RisksApplication.class, args);
    }
}

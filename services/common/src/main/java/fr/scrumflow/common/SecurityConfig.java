package fr.scrumflow.common;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import java.util.List;
import java.util.Map;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityConfig {
    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        var converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(jwt -> {
            Map<String, Object> realm = jwt.getClaimAsMap("realm_access");
            if (realm == null || !(realm.get("roles") instanceof List<?> roles)) return List.of();
            return roles.stream().<GrantedAuthority>map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList();
        });
        return http
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .csrf(csrf -> csrf.disable())
            .authorizeHttpRequests(requests -> requests
                .requestMatchers("/actuator/health").permitAll()
                .requestMatchers(HttpMethod.PATCH, "/api/v1/account").hasAnyRole("PO", "SM", "DEV")
                .requestMatchers(HttpMethod.POST, "/api/v1/account/accept/*").hasAnyRole("PO", "SM", "DEV")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/account/sessions/*").hasAnyRole("PO", "SM", "DEV")
                .requestMatchers("/api/v1/account/admin/**").hasRole("PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects", "/api/v1/projects/*/stories",
                    "/api/v1/projects/*/sprints/*/tasks",
                    "/api/v1/projects/*/budget", "/api/v1/deliverables/*/reject").hasRole("PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/teams", "/api/v1/teams/*/members",
                    "/api/v1/teams/*/members/*/absences", "/api/v1/teams/*/members/*/remove",
                    "/api/v1/teams/*/tasks/*").hasRole("SM")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/teams/*/members/*/absences/*").hasRole("SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/teams/*/messages").hasAnyRole("SM", "PO", "DEV")
                .requestMatchers(HttpMethod.POST, "/api/v1/teams/*/members/*/link").hasAnyRole("SM", "PO", "DEV")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/teams/*/members/*/link").hasAnyRole("SM", "PO", "DEV")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*", "/api/v1/projects/*/state").hasRole("PO")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/stories/*").hasRole("PO")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/backlog/capacity",
                    "/api/v1/projects/*/stories/*/estimate").hasRole("SM")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/sprints/*").hasAnyRole("SM", "PO")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/internal/sprints/*/board").hasAnyRole("SM", "PO")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/stakeholders/*", "/api/v1/projects/*/stakeholders/*/archive").hasRole("PO")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/projects/*/stakeholders/*").hasRole("PO")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/risks/*", "/api/v1/projects/*/risks/*/steps/*").hasRole("SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/risks/*/steps", "/api/v1/projects/*/risks/*/assessments").hasRole("SM")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/projects/*/risks/*", "/api/v1/projects/*/risks/*/steps/*").hasRole("SM")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/projects/*/reservations/*").hasRole("SM")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/reservations/*", "/api/v1/rooms/*").hasRole("SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/rooms").hasRole("SM")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/rooms/*").hasRole("SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/stakeholders",
                    "/api/v1/projects/*/stakeholders/*/exchanges", "/api/v1/projects/*/stakeholders/*/expectations").hasRole("PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/milestones").hasAnyRole("PO", "SM")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/milestones/*").hasAnyRole("PO", "SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/expenses").hasRole("PO")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/projects/*/expenses/*",
                    "/api/v1/projects/*/budget/lines", "/api/v1/projects/*/budget/state").hasRole("PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/deliverables").hasRole("DEV")
                .requestMatchers(HttpMethod.POST, "/api/v1/deliverables/*/approve", "/api/v1/deliverables/*/publish",
                    "/api/v1/internal/projects/*/publication").hasRole("PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/reservations", "/api/v1/projects/*/risks")
                    .hasAnyRole("DEV", "SM", "PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/projects/*/sprints").hasAnyRole("SM", "PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/sprints/*/close").hasRole("SM")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/sprints/*/review", "/api/v1/sprints/*/actions/*").hasRole("SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/sprints/*/actions").hasRole("SM")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/tasks/*/status").hasRole("DEV")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/tasks/*/details", "/api/v1/tasks/*/subtasks/*").hasAnyRole("DEV", "SM")
                .requestMatchers(HttpMethod.POST, "/api/v1/tasks/*/subtasks").hasAnyRole("DEV", "SM")
                .requestMatchers(HttpMethod.DELETE, "/api/v1/tasks/*/subtasks/*").hasAnyRole("DEV", "SM")
                .requestMatchers(HttpMethod.PUT, "/api/v1/internal/sprints/*/board").hasAnyRole("SM", "PO")
                .requestMatchers(HttpMethod.POST, "/api/v1/internal/sprints/*/freeze").hasRole("SM")
                .requestMatchers(HttpMethod.PATCH, "/api/v1/teams/*/members/*").hasRole("SM")
                .requestMatchers(HttpMethod.GET, "/api/v1/**").hasAnyRole("PO", "SM", "DEV")
                .requestMatchers("/api/v1/**").denyAll()
                .anyRequest().authenticated())
            .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> jwt.jwtAuthenticationConverter(converter)))
            .build();
    }
}

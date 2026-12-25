package fr.scrumflow.finance;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}")
class BudgetController {
    private final JdbcClient db;

    private final fr.scrumflow.common.ProjectAccess projects;

    BudgetController(JdbcClient db, fr.scrumflow.common.ProjectAccess projects) {
        this.db = db;
        this.projects = projects;
    }

    @PostMapping("/budget")
    @ResponseStatus(HttpStatus.CREATED)
    Budget create(@PathVariable UUID projectId, @RequestBody Initial input,
                  @RequestHeader("Authorization") String token) {
        var value = input.initialAmount();
        if (value == null || value.signum() < 0 || value.stripTrailingZeros().scale() > 3
                || value.compareTo(new BigDecimal("1000000000000")) >= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        projects.requireProject(projectId, token);
        int inserted = db.sql("INSERT INTO budgets VALUES (:project, :amount) ON CONFLICT DO NOTHING")
            .param("project", projectId).param("amount", value).update();
        if (inserted == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return budget(projectId);
    }

    record Initial(BigDecimal initialAmount) {}

    @GetMapping("/budget")
    Budget budget(@PathVariable UUID projectId) {
        BigDecimal initial = initialAmount(projectId);
        var expenses = db.sql("""
            SELECT id, category, amount, (created_at AT TIME ZONE 'UTC')::date AS date FROM expenses
            WHERE project_id = :project ORDER BY created_at DESC, id
            """).param("project", projectId).query(Expense.class).list();
        var spent = expenses.stream().map(Expense::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        return new Budget("TND", initial, spent, initial.subtract(spent), expenses);
    }

    private BigDecimal initialAmount(UUID projectId) {
        return db.sql("SELECT initial_amount FROM budgets WHERE project_id = :project")
            .param("project", projectId).query(BigDecimal.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping("/expenses")
    @ResponseStatus(HttpStatus.CREATED)
    Expense add(@PathVariable UUID projectId, @RequestBody Payment payment) {
        var amount = payment.amount();
        if (amount == null || amount.signum() <= 0 || amount.stripTrailingZeros().scale() > 3
                || amount.compareTo(new BigDecimal("1000000000000")) >= 0
                || payment.category() == null || payment.category().isBlank() || payment.category().length() > 120) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        initialAmount(projectId);
        return db.sql("""
            INSERT INTO expenses (id, project_id, category, amount)
            VALUES (:id, :project, :category, :amount)
            RETURNING id, category, amount, (created_at AT TIME ZONE 'UTC')::date AS date
            """).param("id", UUID.randomUUID()).param("project", projectId)
            .param("category", payment.category().strip()).param("amount", amount).query(Expense.class).single();
    }

    record Payment(String category, BigDecimal amount) {}
    record Expense(UUID id, String category, BigDecimal amount, LocalDate date) {}
    record Budget(String currency, BigDecimal initialAmount, BigDecimal spent, BigDecimal remaining,
                  List<Expense> expenses) {}
}

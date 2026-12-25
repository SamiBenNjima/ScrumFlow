package fr.scrumflow.finance;

import java.math.BigDecimal;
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

    BudgetController(JdbcClient db) {
        this.db = db;
    }

    @GetMapping("/budget")
    Budget budget(@PathVariable UUID projectId) {
        BigDecimal initial = initialAmount(projectId);
        var expenses = db.sql("""
            SELECT id, category, amount FROM expenses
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
            VALUES (:id, :project, :category, :amount) RETURNING id, category, amount
            """).param("id", UUID.randomUUID()).param("project", projectId)
            .param("category", payment.category().strip()).param("amount", amount).query(Expense.class).single();
    }

    record Payment(String category, BigDecimal amount) {}
    record Expense(UUID id, String category, BigDecimal amount) {}
    record Budget(String currency, BigDecimal initialAmount, BigDecimal spent, BigDecimal remaining,
                  List<Expense> expenses) {}
}

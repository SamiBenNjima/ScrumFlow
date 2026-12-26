package fr.scrumflow.finance;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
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
        int inserted = db.sql("INSERT INTO budgets (project_id,initial_amount) VALUES (:project, :amount) ON CONFLICT DO NOTHING")
            .param("project", projectId).param("amount", value).update();
        if (inserted == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return budget(projectId);
    }

    record Initial(BigDecimal initialAmount) {}

    @GetMapping("/budget")
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Budget budget(@PathVariable UUID projectId) {
        var account = account(projectId, false);
        var expenses = db.sql("""
            SELECT e.id, e.category, e.amount, coalesce(e.expense_date, (e.created_at AT TIME ZONE 'UTC')::date) AS date,
                e.author, e.invoice, e.paid, r.filename, e.cancelled, e.version
            FROM expenses e LEFT JOIN receipts r ON r.id=e.receipt_id
            WHERE e.project_id=:project ORDER BY date DESC, e.created_at DESC, e.id
            """).param("project", projectId).query(Expense.class).list();
        var lines = db.sql("SELECT category, planned FROM budget_lines WHERE project_id=:project ORDER BY category")
            .param("project", projectId).query(Line.class).list();
        var events = db.sql("""
            SELECT closed, reason, author, occurred_at FROM budget_events
            WHERE project_id=:project ORDER BY id DESC
            """).param("project", projectId).query(Event.class).list();
        var spent = expenses.stream().filter(e -> !e.cancelled()).map(Expense::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        return new Budget("TND", account.initialAmount(), spent, account.initialAmount().subtract(spent),
            expenses, lines, account.closed(), events);
    }

    private Account account(UUID projectId, boolean lock) {
        return db.sql("SELECT initial_amount,closed FROM budgets WHERE project_id=:project" + (lock ? " FOR UPDATE" : ""))
            .param("project", projectId).query(Account.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    BigDecimal requireOpen(UUID projectId) {
        var account = account(projectId, true);
        if (account.closed()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return account.initialAmount();
    }

    @PatchMapping("/budget/lines")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void plan(@PathVariable UUID projectId, @RequestBody Line line) {
        var initial = requireOpen(projectId);
        if (line.category() == null || line.category().isBlank() || line.category().length() > 120
                || line.planned() == null || line.planned().signum() < 0 || line.planned().stripTrailingZeros().scale() > 3) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String category = line.category().strip();
        var allocated = db.sql("""
            SELECT coalesce(sum(planned),0) FROM budget_lines WHERE project_id=:project AND category<>:category
            """).param("project", projectId).param("category", category).query(BigDecimal.class).single();
        if (allocated.add(line.planned()).compareTo(initial) > 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.sql("""
            INSERT INTO budget_lines (project_id,category,planned) VALUES (:project,:category,:amount)
            ON CONFLICT (project_id,category) DO UPDATE SET planned=excluded.planned
            """).param("project", projectId).param("category", category).param("amount", line.planned()).update();
    }

    @PatchMapping("/budget/state")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void state(@PathVariable UUID projectId, @RequestBody State state, @AuthenticationPrincipal Jwt user) {
        if (state.closed() == null || state.reason() == null || state.reason().isBlank() || state.reason().length() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (account(projectId, true).closed() == state.closed()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.sql("UPDATE budgets SET closed=:closed WHERE project_id=:project")
            .param("closed", state.closed()).param("project", projectId).update();
        db.sql("INSERT INTO budget_events (project_id,closed,author,reason) VALUES (:project,:closed,:author,:reason)")
            .param("project", projectId).param("closed", state.closed())
            .param("author", user.getClaimAsString("preferred_username")).param("reason", state.reason().strip()).update();
    }

    record Account(BigDecimal initialAmount, boolean closed) {}
    record State(Boolean closed, String reason) {}
    record Line(String category, BigDecimal planned) {}
    record Event(boolean closed, String reason, String author, OffsetDateTime occurredAt) {}
    record Expense(UUID id, String category, BigDecimal amount, LocalDate date, String author, String invoice,
                   boolean paid, String filename, boolean cancelled, int version) {}
    record Budget(String currency, BigDecimal initialAmount, BigDecimal spent, BigDecimal remaining,
                  List<Expense> expenses, List<Line> lines, boolean closed, List<Event> events) {}
}

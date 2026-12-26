package fr.scrumflow.finance;

import fr.scrumflow.finance.BudgetController.Expense;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/expenses")
class ExpenseController {
    private final JdbcClient db;
    private final BudgetController budgets;

    ExpenseController(JdbcClient db, BudgetController budgets) {
        this.db = db;
        this.budgets = budgets;
    }

    record Receipt(String filename, String contentType, String contents) {}
    record Payment(String category, BigDecimal amount, LocalDate date, String invoice, boolean paid,
                   Receipt receipt, boolean removeReceipt, String reason, Integer version, boolean cancelled) {}
    record Revision(int version, String author, String reason, OffsetDateTime changedAt, String category,
                    BigDecimal amount, LocalDate date, String invoice, boolean paid, String filename) {}

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Expense add(@PathVariable UUID projectId, @RequestBody Payment payment, @AuthenticationPrincipal Jwt user) {
        budgets.requireOpen(projectId);
        if (payment.cancelled()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return write(projectId, UUID.randomUUID(), payment, user.getClaimAsString("preferred_username"), true);
    }

    @PatchMapping("/{id}")
    @Transactional
    Expense correct(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Payment payment,
                    @AuthenticationPrincipal Jwt user) {
        budgets.requireOpen(projectId);
        if (payment.reason() == null || payment.reason().isBlank() || payment.reason().length() > 500 || payment.version() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        int changed = db.sql("""
            INSERT INTO expense_changes (expense_id, version, author, reason, previous)
            SELECT e.id, e.version, :author, :reason, to_jsonb(e) || jsonb_build_object('filename',r.filename)
            FROM expenses e LEFT JOIN receipts r ON r.id=e.receipt_id
            WHERE e.id=:id AND e.project_id=:project AND e.version=:version AND NOT e.cancelled
            """).param("id", id).param("project", projectId).param("version", payment.version())
            .param("author", user.getClaimAsString("preferred_username")).param("reason", payment.reason().strip()).update();
        if (changed == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (payment.cancelled()) {
            db.sql("UPDATE expenses SET cancelled=true,version=version+1 WHERE id=:id").param("id", id).update();
            return read(id);
        }
        return write(projectId, id, payment, user.getClaimAsString("preferred_username"), false);
    }

    private Expense write(UUID projectId, UUID id, Payment payment, String author, boolean create) {
        var amount = payment.amount();
        var date = payment.date() == null ? LocalDate.now(ZoneOffset.UTC) : payment.date();
        String invoice = payment.invoice() == null || payment.invoice().isBlank() ? null : payment.invoice().strip();
        if (amount == null || amount.signum() <= 0 || amount.stripTrailingZeros().scale() > 3
                || amount.compareTo(new BigDecimal("1000000000000")) >= 0
                || payment.category() == null || payment.category().isBlank() || payment.category().length() > 120
                || date.isAfter(LocalDate.now(ZoneOffset.UTC)) || (invoice != null && invoice.length() > 120)
                || (payment.paid() && invoice == null) || (payment.removeReceipt() && payment.receipt() != null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        UUID proof = payment.receipt() == null ? null : store(projectId, payment.receipt());
        String sql = create ? """
            INSERT INTO expenses (id,project_id,category,amount,expense_date,invoice,paid,receipt_id,author)
            VALUES (:id,:project,:category,:amount,:date,:invoice,:paid,:receipt,:author)
            """ : """
            UPDATE expenses SET category=:category,amount=:amount,expense_date=:date,invoice=:invoice,
                paid=:paid,receipt_id=CASE WHEN :remove THEN NULL ELSE coalesce(:receipt,receipt_id) END,
                version=version+1 WHERE id=:id AND project_id=:project
            """;
        try {
            var statement = db.sql(sql).param("id", id).param("project", projectId).param("category", payment.category().strip())
                .param("amount", amount).param("date", date).param("invoice", invoice).param("paid", payment.paid())
                .param("receipt", proof);
            if (create) statement.param("author", author);
            else statement.param("remove", payment.removeReceipt());
            statement.update();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        return read(id);
    }

    private Expense read(UUID id) {
        return db.sql("""
            SELECT e.id,e.category,e.amount,e.expense_date AS date,e.author,e.invoice,e.paid,r.filename,e.cancelled,e.version
            FROM expenses e LEFT JOIN receipts r ON r.id=e.receipt_id WHERE e.id=:id
            """).param("id", id).query(Expense.class).single();
    }

    private UUID store(UUID projectId, Receipt file) {
        if (file.filename() == null || file.filename().isBlank() || file.filename().length() > 200
                || file.contents() == null || file.contents().length() > 2800000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(file.contents());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String header = Base64.getEncoder().encodeToString(bytes);
        boolean valid = switch (String.valueOf(file.contentType())) {
            case "application/pdf" -> header.startsWith("JVBERi0");
            case "image/png" -> header.startsWith("iVBORw0KGgo");
            case "image/jpeg" -> header.startsWith("/9j/");
            default -> false;
        };
        if (!valid || bytes.length > 2 * 1024 * 1024) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO receipts (id,project_id,filename,content_type,contents) VALUES (:id,:project,:name,:type,:bytes)")
            .param("id", id).param("project", projectId).param("name", file.filename())
            .param("type", file.contentType()).param("bytes", bytes).update();
        return id;
    }

    @GetMapping("/{id}/receipt")
    Receipt receipt(@PathVariable UUID projectId, @PathVariable UUID id) {
        return db.sql("""
            SELECT r.filename,r.content_type,encode(r.contents,'base64') AS contents
            FROM receipts r JOIN expenses e ON e.receipt_id=r.id WHERE e.id=:id AND e.project_id=:project
            """).param("id", id).param("project", projectId).query(Receipt.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @GetMapping("/{id}/changes")
    List<Revision> revisions(@PathVariable UUID projectId, @PathVariable UUID id) {
        return db.sql("""
            SELECT c.version,c.author,c.reason,c.changed_at,c.previous->>'category' AS category,
                (c.previous->>'amount')::numeric AS amount,
                coalesce((c.previous->>'expense_date')::date,(c.previous->>'created_at')::timestamptz::date) AS date,
                c.previous->>'invoice' AS invoice,(c.previous->>'paid')::boolean AS paid,c.previous->>'filename' AS filename
            FROM expense_changes c JOIN expenses e ON e.id=c.expense_id
            WHERE e.id=:id AND e.project_id=:project ORDER BY c.version DESC
            """).param("id", id).param("project", projectId).query(Revision.class).list();
    }
}

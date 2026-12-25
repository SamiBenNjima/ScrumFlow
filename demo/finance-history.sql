-- Additional fictional entries for the example portfolio only.
\set ON_ERROR_STOP on
\connect finance
INSERT INTO expenses (id, project_id, category, amount, created_at)
SELECT ('10000000-0000-4000-8000-' || lpad((p.number * 100 + e.offset_month)::text, 12, '0'))::uuid,
       p.project, e.category, e.amount * p.factor,
       date_trunc('month', current_date::timestamp) - make_interval(months => e.offset_month) + interval '9 days'
FROM (VALUES
    (1, '00000110-0000-4000-8000-000000000001'::uuid, 1),
    (2, '00000111-0000-4000-8000-000000000001'::uuid, 2),
    (3, '00000112-0000-4000-8000-000000000001'::uuid, 0.5)
) AS p(number, project, factor)
CROSS JOIN (VALUES
    (5, 'Licences', 440), (4, 'Matériel', 970), (3, 'Hébergement', 610),
    (2, 'Prestations', 1430), (1, 'Formation', 820)
) AS e(offset_month, category, amount)
JOIN budgets b ON b.project_id = p.project
ON CONFLICT DO NOTHING;

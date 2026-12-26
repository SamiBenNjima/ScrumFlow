\set ON_ERROR_STOP on
\connect planning
BEGIN;
-- Deux sprints fictifs antérieurs au sprint actif du portail. La story à 5 points est reprise au second sprint.
INSERT INTO stories (id,project_id,title,points,priority) VALUES
('00000430-0000-4000-8000-000000000001','00000110-0000-4000-8000-000000000001','Créer un compte apprenant',3,4),
('00000431-0000-4000-8000-000000000001','00000110-0000-4000-8000-000000000001','Publier une formation',5,5),
('00000432-0000-4000-8000-000000000001','00000110-0000-4000-8000-000000000001','Consulter le catalogue',3,6)
ON CONFLICT (id) DO NOTHING;
INSERT INTO sprints (id,project_id,goal,start_date,end_date,capacity,status)
SELECT x.id::uuid,s.project_id,x.goal,s.start_date-x.first_day,s.start_date-x.last_day,8,'TERMINE'
FROM sprints s CROSS JOIN (VALUES
('00000630-0000-4000-8000-000000000001','Préparer les comptes',28,15),
('00000631-0000-4000-8000-000000000001','Publier le catalogue',14,1)
) AS x(id,goal,first_day,last_day)
WHERE s.id='00000610-0000-4000-8000-000000000001'
ON CONFLICT (id) DO NOTHING;
INSERT INTO sprint_stories (sprint_id,story_id,points) VALUES
('00000630-0000-4000-8000-000000000001','00000430-0000-4000-8000-000000000001',3),
('00000630-0000-4000-8000-000000000001','00000431-0000-4000-8000-000000000001',5),
('00000631-0000-4000-8000-000000000001','00000431-0000-4000-8000-000000000001',5),
('00000631-0000-4000-8000-000000000001','00000432-0000-4000-8000-000000000001',3)
ON CONFLICT DO NOTHING;
INSERT INTO sprint_closures (sprint_id,payload)
SELECT s.id,jsonb_build_object('sprintId',s.id,'projectId',s.project_id,'goal',s.goal,
    'tasks',jsonb_agg(jsonb_build_object('storyId',st.id,'title',st.title,'points',ss.points,
        'status',CASE WHEN s.id='00000630-0000-4000-8000-000000000001' AND ss.points=5 THEN 'EN_COURS' ELSE 'TERMINE' END)))::text
FROM sprints s JOIN sprint_stories ss ON ss.sprint_id=s.id JOIN stories st ON st.id=ss.story_id
WHERE s.id IN ('00000630-0000-4000-8000-000000000001','00000631-0000-4000-8000-000000000001')
GROUP BY s.id ON CONFLICT DO NOTHING;
SELECT start_date AS portal_start FROM sprints WHERE id='00000610-0000-4000-8000-000000000001' \gset
COMMIT;
\connect reporting
INSERT INTO retrospectives (sprint_id,notes,author) VALUES
('00000630-0000-4000-8000-000000000001','Le compte apprenant est prêt. La publication a été reportée pour valider les droits.','sm')
ON CONFLICT DO NOTHING;
INSERT INTO next_actions (id,sprint_id,title,done) VALUES
('00000734-0000-4000-8000-000000000001','00000630-0000-4000-8000-000000000001','Valider les droits de publication avec le Product Owner',true)
ON CONFLICT DO NOTHING;
\connect artifacts
BEGIN;
INSERT INTO boards (sprint_id,frozen) VALUES
('00000630-0000-4000-8000-000000000001',true),
('00000631-0000-4000-8000-000000000001',true)
ON CONFLICT DO NOTHING;
INSERT INTO tasks (id,sprint_id,story_id,title,points,status) VALUES
('00000730-0000-4000-8000-000000000001','00000630-0000-4000-8000-000000000001','00000430-0000-4000-8000-000000000001','Créer un compte apprenant',3,'TERMINE'),
('00000731-0000-4000-8000-000000000001','00000630-0000-4000-8000-000000000001','00000431-0000-4000-8000-000000000001','Publier une formation',5,'EN_COURS'),
('00000732-0000-4000-8000-000000000001','00000631-0000-4000-8000-000000000001','00000431-0000-4000-8000-000000000001','Publier une formation',5,'TERMINE'),
('00000733-0000-4000-8000-000000000001','00000631-0000-4000-8000-000000000001','00000432-0000-4000-8000-000000000001','Consulter le catalogue',3,'TERMINE')
ON CONFLICT DO NOTHING;
DELETE FROM sprint_progress WHERE sprint_id IN ('00000630-0000-4000-8000-000000000001','00000631-0000-4000-8000-000000000001')
    AND day >= :'portal_start'::date;
INSERT INTO sprint_progress (sprint_id,day,committed,delivered)
SELECT s.id::uuid, :'portal_start'::date-s.days, 8, s.points FROM (VALUES
('00000630-0000-4000-8000-000000000001',28,0),
('00000630-0000-4000-8000-000000000001',22,3),
('00000630-0000-4000-8000-000000000001',15,3),
('00000631-0000-4000-8000-000000000001',14,0),
('00000631-0000-4000-8000-000000000001',10,5),
('00000631-0000-4000-8000-000000000001',4,8),
('00000631-0000-4000-8000-000000000001',1,8)
) AS s(id,days,points) ON CONFLICT DO NOTHING;
COMMIT;

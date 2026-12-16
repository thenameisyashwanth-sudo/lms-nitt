-- Keep published history and original authors intact. Only direct office roles may act.
BEGIN;
DELETE FROM role_permissions rp USING roles r, permissions p
WHERE rp.role_id = r.id AND rp.permission_id = p.id
  AND ((r.code = 'HOD' AND p.code = 'timetable:approve')
    OR (r.code = 'DEAN_ACADEMICS' AND p.code IN
      ('timetable:create_draft', 'timetable:edit_draft', 'timetable:submit', 'timetable:publish')));

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE (r.code = 'HOD' AND p.code IN
  ('timetable:create_draft', 'timetable:edit_draft', 'timetable:submit', 'timetable:publish'))
   OR (r.code = 'DEAN_ACADEMICS' AND p.code = 'timetable:approve')
ON CONFLICT DO NOTHING;

-- Older department proposals without independent Dean review need a fresh submission.
UPDATE roles SET description = 'Department-level academic governance, timetable preparation and publication, and mark approvals.' WHERE code='HOD';
UPDATE roles SET description = 'Institute-wide academic governance, curriculum oversight, timetable review, and mark publication.' WHERE code='DEAN_ACADEMICS';
UPDATE timetable_drafts SET status = 'DRAFT'
WHERE is_department_proposal AND
  (status = 'HOD_APPROVED' OR (status IN ('SUBMITTED','DEAN_APPROVED') AND submitted_by_id IS NULL));
COMMIT;

-- Run via psql -XAt -o in a directory outside web/static. No password hashes or sessions.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT json_build_object('type','settings','registration',registration_open) FROM app_settings WHERE id=1;
SELECT json_build_object('type','account','id',u.id,'email',u.email,'admin',u.is_admin,'active',u.is_active,'name',u.display_name,'colors',p.colors) FROM users u LEFT JOIN user_preferences p ON p.user_id=u.id ORDER BY u.id;
SELECT json_build_object('type','item','id',id,'owner',user_id,'created',created_at,'updated',updated_at,
 'draft',json_build_object('kind',kind,'title',title,'date',date,'priority',priority,'notes',notes,'completed',completed,'details',details))
 FROM items ORDER BY CASE WHEN details->>'entity_type'='activity' THEN 1 ELSE 0 END,id;
COMMIT;

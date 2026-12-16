SELECT 
    n.nspname AS schema_name,
    t.typname AS enum_name,
    e.enumlabel AS enum_value
FROM 
    pg_type t 
JOIN pg_enum e ON t.oid = e.enumtypid  
JOIN pg_namespace n ON n.oid = t.typnamespace
ORDER BY 
    schema_name, 
    enum_name, 
    e.enumsortorder;
SELECT 
    f_table_schema AS schema_name,
    f_table_name AS table_name,
    f_geometry_column AS column_name,
    type AS geometry_type,
    srid
FROM 
    geometry_columns;
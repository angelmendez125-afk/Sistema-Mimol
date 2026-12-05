-- Pantalla de entrada: mostrar la lista de usuarios para elegir y pedir solo la contraseña.
-- Estas dos funciones se pueden llamar SIN haber iniciado sesión, así que devuelven lo mínimo:
--  * usuarios_para_entrar(): solo id y nombre de los usuarios activos (sin rol, correo ni socia).
--  * correo_para_entrar(id): el correo de UN usuario activo, que Supabase necesita para validar
--    la contraseña. La contraseña la sigue comprobando Supabase Auth como siempre.

create or replace function usuarios_para_entrar()
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre from perfiles p where p.activo order by p.nombre;
$$;

create or replace function correo_para_entrar(p_id uuid)
returns text
language sql stable security definer set search_path = public as $$
  select u.email::text
  from perfiles p join auth.users u on u.id = p.id
  where p.id = p_id and p.activo;
$$;

revoke execute on function usuarios_para_entrar() from public;
revoke execute on function correo_para_entrar(uuid) from public;
grant execute on function usuarios_para_entrar() to anon, authenticated;
grant execute on function correo_para_entrar(uuid) to anon, authenticated;

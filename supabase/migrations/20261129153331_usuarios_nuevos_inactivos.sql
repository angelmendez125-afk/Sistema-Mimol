-- Solo el primer usuario entra activo (administradora). Los demás quedan inactivos
-- hasta que una administradora los crea desde Ajustes (la función crear-usuario los activa).
create or replace function crear_perfil_nuevo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_primero boolean := not exists (select 1 from perfiles);
begin
  insert into perfiles (id, nombre, rol, activo)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)),
          case when v_primero then 'administradora'::rol_usuario else 'cajera'::rol_usuario end,
          v_primero);
  return new;
end $$;
revoke execute on function crear_perfil_nuevo_usuario() from public, anon, authenticated;
revoke execute on function es_admin() from public, anon;
revoke execute on function es_usuario() from public, anon;
grant execute on function es_admin() to authenticated;
grant execute on function es_usuario() to authenticated;

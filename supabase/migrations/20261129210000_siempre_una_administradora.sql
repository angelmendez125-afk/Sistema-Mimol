-- Evita quedarse sin acceso: siempre debe quedar al menos una administradora activa.
create or replace function validar_administradora_activa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (old.rol = 'administradora' and old.activo)
     and not (new.rol = 'administradora' and new.activo)
     and not exists (select 1 from perfiles where id <> old.id and rol = 'administradora' and activo) then
    raise exception 'Debe quedar al menos una administradora activa';
  end if;
  return new;
end $$;

revoke execute on function validar_administradora_activa() from public, anon, authenticated;

create trigger siempre_una_administradora
before update of rol, activo on perfiles
for each row execute function validar_administradora_activa();

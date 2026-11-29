// Crea un usuario (solo administradoras). Usa la clave de servicio, que vive solo en Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const responder = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  const url = Deno.env.get('SUPABASE_URL')!;
  const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: esAdmin } = await usuario.rpc('es_admin');
  if (!esAdmin) return responder({ error: 'No autorizado' }, 403);

  const { correo, clave, nombre, rol } = await req.json();
  if (!correo || !clave || clave.length < 8) return responder({ error: 'Correo y contraseña (mínimo 8 caracteres) son obligatorios' }, 400);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data, error } = await admin.auth.admin.createUser({
    email: correo, password: clave, email_confirm: true, user_metadata: { nombre },
  });
  if (error) return responder({ error: error.message }, 400);
  // El perfil nace inactivo (ver crear_perfil_nuevo_usuario); aquí se activa con su rol.
  await admin.from('perfiles')
    .update({ activo: true, rol: rol === 'administradora' ? 'administradora' : 'cajera', nombre: nombre || correo })
    .eq('id', data.user.id);
  return responder({ id: data.user.id });
});

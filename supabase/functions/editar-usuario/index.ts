// Edita un usuario (solo administradoras): nombre, correo y contraseña nueva.
// Usa la clave de servicio, que vive solo en Supabase.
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

  const { id, nombre, correo, clave } = await req.json();
  if (!id) return responder({ error: 'Falta el usuario' }, 400);
  if (clave && String(clave).length < 8) return responder({ error: 'La contraseña debe tener al menos 8 caracteres' }, 400);
  if (nombre !== undefined && !String(nombre).trim()) return responder({ error: 'El nombre no puede quedar vacío' }, 400);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const cambios: Record<string, unknown> = {};
  if (correo) { cambios.email = String(correo).trim().toLowerCase(); cambios.email_confirm = true; }
  if (clave) cambios.password = clave;
  if (Object.keys(cambios).length) {
    const { error } = await admin.auth.admin.updateUserById(id, cambios);
    if (error) return responder({ error: error.message }, 400);
  }
  if (nombre !== undefined) {
    const { error } = await admin.from('perfiles').update({ nombre: String(nombre).trim() }).eq('id', id);
    if (error) return responder({ error: error.message }, 400);
  }
  return responder({ ok: true });
});

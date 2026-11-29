import { useEffect, useState } from 'react';
import { supabase, q } from '../supabase.js';

export default function Ajustes() {
  const [cfg, setCfg] = useState(null);
  const [usuarios, setUsuarios] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [socias, setSocias] = useState([]);
  const [nuevoU, setNuevoU] = useState({ nombre: '', correo: '', clave: '', rol: 'cajera' });
  const [nuevaCat, setNuevaCat] = useState({ nombre: '', reparto: {} });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function cargar() {
    const [c, u, cat, s] = await Promise.all([
      q(supabase.from('configuracion').select('*').single()),
      q(supabase.rpc('usuarios_con_correo')),
      q(supabase.from('categorias').select('*, categoria_reparto(porcentaje, socias(nombre)), lineas(nombre)').order('nombre')),
      q(supabase.from('socias').select('*').eq('activa', true).order('nombre')),
    ]);
    setCfg(c); setUsuarios(u); setCategorias(cat); setSocias(s);
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);
  const ok = (t) => { setMsg(t); setError(''); setTimeout(() => setMsg(''), 3000); };
  const run = (fn) => fn().catch((e) => { setError(e.message); setMsg(''); });

  const guardarCfg = (e) => { e.preventDefault(); run(async () => {
    const { id, ...d } = cfg; await q(supabase.from('configuracion').update(d).eq('id', true)); ok('Datos del negocio guardados.');
  }); };

  const crearUsuario = (e) => { e.preventDefault(); run(async () => {
    const { data, error } = await supabase.functions.invoke('crear-usuario', { body: nuevoU });
    if (error || data?.error) throw new Error(data?.error || error.message);
    setNuevoU({ nombre: '', correo: '', clave: '', rol: 'cajera' }); await cargar(); ok('Usuario creado.');
  }); };

  const cambiarUsuario = (u, campo, valor) => run(async () => {
    await q(supabase.from('perfiles').update({ [campo]: valor }).eq('id', u.id)); await cargar(); ok('Usuario actualizado.');
  });

  const guardarRecargo = (c, v) => run(async () => {
    await q(supabase.from('categorias').update({ recargo_consumidor: v }).eq('id', c.id)); await cargar();
    ok(v ? `${c.nombre}: el precio de consumidor será el de vendedor + ${v}%.` : `${c.nombre}: un solo precio.`);
  });

  const suma = Object.values(nuevaCat.reparto).reduce((s, v) => s + Number(v || 0), 0);
  const crearCategoria = (e) => { e.preventDefault(); run(async () => {
    if (suma !== 100) throw new Error('El reparto entre socias debe sumar 100%.');
    const cat = await q(supabase.from('categorias').insert({ nombre: nuevaCat.nombre }).select().single());
    const filas = Object.entries(nuevaCat.reparto).filter(([, p]) => Number(p) > 0).map(([socia_id, p]) => ({ categoria_id: cat.id, socia_id, porcentaje: Number(p) }));
    await q(supabase.from('categoria_reparto').insert(filas));
    setNuevaCat({ nombre: '', reparto: {} }); await cargar(); ok('Categoría creada.');
  }); };

  if (!cfg) return <p>{error || 'Cargando…'}</p>;
  return (
    <div>
      <h1>Ajustes</h1>
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <form className="tarjeta" onSubmit={guardarCfg} style={{ display: 'grid', gap: 10 }}>
        <h2>Datos del negocio (salen en ticket y factura)</h2>
        <div className="fila">
          <label>Nombre<input value={cfg.nombre_negocio} onChange={(e) => setCfg({ ...cfg, nombre_negocio: e.target.value })} /></label>
          <label>RNC<input value={cfg.rnc || ''} onChange={(e) => setCfg({ ...cfg, rnc: e.target.value })} /></label>
          <label>Teléfono<input value={cfg.telefono || ''} onChange={(e) => setCfg({ ...cfg, telefono: e.target.value })} /></label>
        </div>
        <label>Dirección<input value={cfg.direccion || ''} onChange={(e) => setCfg({ ...cfg, direccion: e.target.value })} /></label>
        <label>Mensaje al pie del ticket<input value={cfg.mensaje_ticket || ''} onChange={(e) => setCfg({ ...cfg, mensaje_ticket: e.target.value })} /></label>
        <div className="fila">
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={cfg.itbis_activo} onChange={(e) => setCfg({ ...cfg, itbis_activo: e.target.checked })} />Cobrar ITBIS (activar al registrarse en la DGII)</label>
          <label>Tasa ITBIS %<input type="number" value={cfg.tasa_itbis} onChange={(e) => setCfg({ ...cfg, tasa_itbis: e.target.value })} /></label>
        </div>
        <label>Redondear precio de consumidor hacia arriba a múltiplos de RD$
          <input type="number" min="1" step="1" value={cfg.redondeo_precio} onChange={(e) => setCfg({ ...cfg, redondeo_precio: e.target.value })} style={{ maxWidth: 120 }} /></label>
        <button style={{ justifySelf: 'start' }}>Guardar</button>
      </form>

      <div className="tarjeta tabla">
        <h2>Usuarios</h2>
        <table>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Activo</th></tr></thead>
          <tbody>{usuarios.map((u) => (
            <tr key={u.id}><td>{u.nombre}</td><td>{u.correo}</td>
              <td><select value={u.rol} onChange={(e) => cambiarUsuario(u, 'rol', e.target.value)}><option value="administradora">Administradora</option><option value="cajera">Cajera</option></select></td>
              <td><input type="checkbox" style={{ width: 'auto' }} checked={u.activo} onChange={(e) => cambiarUsuario(u, 'activo', e.target.checked)} /></td></tr>))}</tbody>
        </table>
        <form className="fila" onSubmit={crearUsuario} style={{ marginTop: 12 }}>
          <label>Nombre<input required value={nuevoU.nombre} onChange={(e) => setNuevoU({ ...nuevoU, nombre: e.target.value })} /></label>
          <label>Correo<input required type="email" value={nuevoU.correo} onChange={(e) => setNuevoU({ ...nuevoU, correo: e.target.value })} /></label>
          <label>Contraseña inicial<input required minLength="8" value={nuevoU.clave} onChange={(e) => setNuevoU({ ...nuevoU, clave: e.target.value })} /></label>
          <label>Rol<select value={nuevoU.rol} onChange={(e) => setNuevoU({ ...nuevoU, rol: e.target.value })}><option value="cajera">Cajera</option><option value="administradora">Administradora</option></select></label>
          <button>Crear usuario</button>
        </form>
        <small>Cajera: vende, registra clientes y abonos, ve el inventario. Administradora: todo, incluidos costos, compras, reportes y anulaciones.</small>
      </div>

      <div className="tarjeta tabla">
        <h2>Categorías y reparto</h2>
        <table>
          <thead><tr><th>Categoría</th><th>Líneas</th><th>Reparto</th><th>Precio consumidor = vendedor +</th></tr></thead>
          <tbody>{categorias.map((c) => (
            <tr key={c.id}><td>{c.nombre}</td><td>{c.lineas.map((l) => l.nombre).join(', ') || '—'}</td>
              <td>{c.categoria_reparto.map((r) => `${r.socias.nombre} ${+r.porcentaje}%`).join(' · ')}</td>
              <td><div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="number" min="0" step="0.5" style={{ maxWidth: 90 }} defaultValue={c.recargo_consumidor ?? ''} placeholder="Un solo precio"
                  onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value);
                    if (v !== (c.recargo_consumidor === null ? null : Number(c.recargo_consumidor))) guardarRecargo(c, v); }} />%</div></td></tr>))}</tbody>
        </table>
        <form className="fila" onSubmit={crearCategoria} style={{ marginTop: 12 }}>
          <label>Nueva categoría<input required value={nuevaCat.nombre} onChange={(e) => setNuevaCat({ ...nuevaCat, nombre: e.target.value })} /></label>
          {socias.map((s) => (
            <label key={s.id}>% {s.nombre}<input type="number" min="0" max="100" value={nuevaCat.reparto[s.id] || ''}
              onChange={(e) => setNuevaCat({ ...nuevaCat, reparto: { ...nuevaCat.reparto, [s.id]: e.target.value } })} /></label>))}
          <button disabled={suma !== 100}>Crear ({suma}%)</button>
        </form>
      </div>
    </div>
  );
}

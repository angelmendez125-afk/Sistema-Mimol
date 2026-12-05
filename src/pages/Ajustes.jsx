import { useEffect, useRef, useState } from 'react';
import { supabase, q } from '../supabase.js';
import { useSesion } from '../App.jsx';
import { Settings } from 'lucide-react';

export default function Ajustes() {
  const [cfg, setCfg] = useState(null);
  const [usuarios, setUsuarios] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [socias, setSocias] = useState([]);
  const [nuevoU, setNuevoU] = useState({ nombre: '', correo: '', clave: '', rol: 'cajera' });
  const [nuevaCat, setNuevaCat] = useState({ nombre: '', reparto: {} });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(null);
  const dlgUsuario = useRef();
  const [socia, setSocia] = useState(null);
  const dlgSocia = useRef();
  const { session } = useSesion();
  const yo = session.user.id;

  async function cargar() {
    const [c, u, cat, s] = await Promise.all([
      q(supabase.from('configuracion').select('*').single()),
      q(supabase.rpc('usuarios_con_correo')),
      q(supabase.from('categorias').select('*, categoria_reparto(porcentaje, socias(nombre)), lineas(id, nombre, recargo_consumidor, base_consumidor)').order('nombre')),
      q(supabase.from('socias').select('*').order('nombre')),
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

  const editarUsuario = (e) => { e.preventDefault(); run(async () => {
    const original = usuarios.find((u) => u.id === editando.id);
    const body = { id: editando.id };
    if (editando.nombre.trim() !== original.nombre) body.nombre = editando.nombre;
    if (editando.correo.trim().toLowerCase() !== (original.correo || '').toLowerCase()) body.correo = editando.correo;
    if (editando.clave) body.clave = editando.clave;
    if (Object.keys(body).length === 1) { dlgUsuario.current.close(); return; }
    const { data, error } = await supabase.functions.invoke('editar-usuario', { body });
    if (error || data?.error) throw new Error(data?.error || (await error.context?.json?.().catch(() => null))?.error || error.message);
    dlgUsuario.current.close(); setEditando(null); await cargar();
    ok(body.clave ? `${editando.nombre}: datos y contraseña actualizados. Comunícale la contraseña nueva.` : `${editando.nombre}: datos actualizados.`);
  }); };

  const cambiarUsuario = (u, campo, valor) => run(async () => {
    await q(supabase.from('perfiles').update({ [campo]: valor }).eq('id', u.id)); await cargar(); ok('Usuario actualizado.');
  });

  // Regla del precio de consumidor, en una categoría o en una línea (la de la línea manda).
  const guardarRegla = (tabla, fila, cambios) => run(async () => {
    await q(supabase.from(tabla).update(cambios).eq('id', fila.id)); await cargar();
    ok(`${fila.nombre}: regla de precio de consumidor guardada.`);
  });

  // Si el % de descuento automático del cliente se aplica a esta categoría.
  const guardarDescCliente = (fila, acepta) => run(async () => {
    await q(supabase.from('categorias').update({ acepta_descuento_cliente: acepta }).eq('id', fila.id)); await cargar();
    ok(`${fila.nombre}: el descuento del cliente ${acepta ? 'se aplica' : 'ya no se aplica'}.`);
  });

  const suma = Object.values(nuevaCat.reparto).reduce((s, v) => s + Number(v || 0), 0);
  const crearCategoria = (e) => { e.preventDefault(); run(async () => {
    if (suma !== 100) throw new Error('El reparto entre socias debe sumar 100%.');
    const cat = await q(supabase.from('categorias').insert({ nombre: nuevaCat.nombre }).select().single());
    const filas = Object.entries(nuevaCat.reparto).filter(([, p]) => Number(p) > 0).map(([socia_id, p]) => ({ categoria_id: cat.id, socia_id, porcentaje: Number(p) }));
    await q(supabase.from('categoria_reparto').insert(filas));
    setNuevaCat({ nombre: '', reparto: {} }); await cargar(); ok('Categoría creada.');
  }); };

  const sociasActivas = socias.filter((s) => s.activa);
  const abrirSocia = (s) => { setSocia(s ? { ...s } : { nombre: '', telefono: '', correo: '', documento: '', notas: '', activa: true }); dlgSocia.current.showModal(); };
  const guardarSocia = (e) => { e.preventDefault(); run(async () => {
    const { id, ...d } = socia;
    const datos = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? (v.trim() || null) : v]));
    if (!datos.nombre) throw new Error('Escribe el nombre de la socia.');
    await q(id ? supabase.from('socias').update(datos).eq('id', id) : supabase.from('socias').insert(datos));
    dlgSocia.current.close(); setSocia(null); await cargar(); ok(`${datos.nombre}: datos guardados.`);
  }); };

  if (!cfg) return <p>{error || 'Cargando…'}</p>;
  return (
    <div>
      <h1 className="titulo"><Settings size={24} aria-hidden="true" />Ajustes</h1>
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
        <label>Si se vende más de lo que hay en inventario
          <select value={cfg.venta_sin_existencia || 'confirmar'} onChange={(e) => setCfg({ ...cfg, venta_sin_existencia: e.target.value })} style={{ maxWidth: 520 }}>
            <option value="confirmar">Permitir tras confirmar en el cobro (queda registrado quién lo vendió)</option>
            <option value="solo_admin">Solo una administradora puede confirmarlo</option>
            <option value="bloquear">No permitir vender sin existencia</option>
          </select></label>
        <button style={{ justifySelf: 'start' }}>Guardar</button>
      </form>

      <div className="tarjeta tabla">
        <h2>Usuarios</h2>
        <table>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Activo</th><th></th></tr></thead>
          <tbody>{usuarios.map((u) => (
            <tr key={u.id}><td>{u.nombre}{u.id === yo && <small> (tú)</small>}</td><td>{u.correo}</td>
              <td><select value={u.rol} disabled={u.id === yo} title={u.id === yo ? 'No puedes cambiar tu propio rol' : ''} onChange={(e) => cambiarUsuario(u, 'rol', e.target.value)}><option value="administradora">Administradora</option><option value="cajera">Cajera</option></select></td>
              <td><input type="checkbox" style={{ width: 'auto' }} checked={u.activo} disabled={u.id === yo} title={u.id === yo ? 'No puedes desactivarte a ti misma' : ''} onChange={(e) => cambiarUsuario(u, 'activo', e.target.checked)} /></td>
              <td><button type="button" className="mini sec" onClick={() => { setEditando({ id: u.id, nombre: u.nombre, correo: u.correo || '', clave: '' }); dlgUsuario.current.showModal(); }}>Editar</button></td></tr>))}</tbody>
        </table>
        <form className="fila" onSubmit={crearUsuario} style={{ marginTop: 12 }}>
          <label>Nombre<input required value={nuevoU.nombre} onChange={(e) => setNuevoU({ ...nuevoU, nombre: e.target.value })} /></label>
          <label>Correo<input required type="email" value={nuevoU.correo} onChange={(e) => setNuevoU({ ...nuevoU, correo: e.target.value })} /></label>
          <label>Contraseña inicial<input required minLength="8" value={nuevoU.clave} onChange={(e) => setNuevoU({ ...nuevoU, clave: e.target.value })} /></label>
          <label>Rol<select value={nuevoU.rol} onChange={(e) => setNuevoU({ ...nuevoU, rol: e.target.value })}><option value="cajera">Cajera</option><option value="administradora">Administradora</option></select></label>
          <button>Crear usuario</button>
        </form>
        <dialog ref={dlgUsuario}>
          {editando && <form onSubmit={editarUsuario} style={{ display: 'grid', gap: 10 }}>
            <h2>Editar usuario</h2>
            <label>Nombre<input required value={editando.nombre} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} /></label>
            <label>Correo (con el que entra)<input required type="email" value={editando.correo} onChange={(e) => setEditando({ ...editando, correo: e.target.value })} /></label>
            <label>Contraseña nueva (déjala vacía para no cambiarla)
              <input minLength="8" autoComplete="new-password" value={editando.clave} onChange={(e) => setEditando({ ...editando, clave: e.target.value })} placeholder="Mínimo 8 caracteres" /></label>
            {editando.clave && <small>Al guardar, la contraseña anterior deja de funcionar. Comunícale la nueva a la persona.</small>}
            {error && <div className="error">{error}</div>}
            <div className="fila"><button type="button" className="sec" onClick={() => dlgUsuario.current.close()}>Cancelar</button><button>Guardar</button></div>
          </form>}
        </dialog>
        <small>Cajera: vende, registra clientes y abonos, ve el inventario. Administradora: todo, incluidos costos, compras, reportes y anulaciones.</small>
      </div>

      <div className="tarjeta tabla">
        <h2>Socias</h2>
        <table>
          <thead><tr><th>Nombre</th><th>Teléfono</th><th>Correo</th><th>Cédula</th><th>Le corresponde</th><th></th></tr></thead>
          <tbody>{socias.map((s) => (
            <tr key={s.id} style={s.activa ? {} : { opacity: .55 }}>
              <td><b>{s.nombre}</b>{!s.activa && <small> (inactiva)</small>}{s.notas && <><br /><small>{s.notas}</small></>}</td>
              <td>{s.telefono || '—'}</td><td>{s.correo || '—'}</td><td>{s.documento || '—'}</td>
              <td><small>{categorias.flatMap((c) => c.categoria_reparto.filter((r) => r.socias?.nombre === s.nombre)
                .map((r) => `${c.nombre}${+r.porcentaje !== 100 ? ` ${+r.porcentaje}%` : ''}`)).join(' · ') || '—'}</small></td>
              <td><button type="button" className="mini sec" onClick={() => abrirSocia(s)}>Editar</button></td></tr>))}</tbody>
        </table>
        <button type="button" className="sec" style={{ marginTop: 12 }} onClick={() => abrirSocia(null)}>Agregar socia</button>
        <dialog ref={dlgSocia}>
          {socia && <form onSubmit={guardarSocia} style={{ display: 'grid', gap: 10 }}>
            <h2>{socia.id ? 'Editar socia' : 'Nueva socia'}</h2>
            <label>Nombre<input required value={socia.nombre} onChange={(e) => setSocia({ ...socia, nombre: e.target.value })} /></label>
            <div className="fila">
              <label>Teléfono<input type="tel" value={socia.telefono || ''} onChange={(e) => setSocia({ ...socia, telefono: e.target.value })} /></label>
              <label>Cédula<input value={socia.documento || ''} onChange={(e) => setSocia({ ...socia, documento: e.target.value })} /></label>
            </div>
            <label>Correo<input type="email" value={socia.correo || ''} onChange={(e) => setSocia({ ...socia, correo: e.target.value })} /></label>
            <label>Notas<input value={socia.notas || ''} onChange={(e) => setSocia({ ...socia, notas: e.target.value })} placeholder="Ej.: cuenta para transferirle su parte" /></label>
            {socia.id && <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={socia.activa}
              onChange={(e) => setSocia({ ...socia, activa: e.target.checked })} />Activa (si la desactivas deja de salir en el cuadre)</label>}
            {error && <div className="error">{error}</div>}
            <div className="fila"><button type="button" className="sec" onClick={() => dlgSocia.current.close()}>Cancelar</button><button>Guardar</button></div>
          </form>}
        </dialog>
        <small>Solo las administradoras ven esta información. El reparto de cada categoría se ve abajo.</small>
      </div>

      <div className="tarjeta tabla">
        <h2>Categorías y reparto</h2>
        <table>
          <thead><tr><th>Categoría / línea</th><th>Reparto</th><th>Precio de consumidor</th><th title="Si el % de descuento del cliente se aplica a los productos de esta categoría">Desc. cliente</th></tr></thead>
          <tbody>{categorias.flatMap((c) => [
            <tr key={c.id}><td><b>{c.nombre}</b></td>
              <td>{c.categoria_reparto.map((r) => `${r.socias.nombre} ${+r.porcentaje}%`).join(' · ')}</td>
              <td><Regla fila={c} heredada={false} onGuardar={(cambios) => guardarRegla('categorias', c, cambios)} /></td>
              <td><label style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                <input type="checkbox" checked={c.acepta_descuento_cliente !== false} onChange={(e) => guardarDescCliente(c, e.target.checked)} />
                {c.acepta_descuento_cliente !== false ? 'Se aplica' : 'No se aplica'}</label></td></tr>,
            ...c.lineas.map((l) => (
              <tr key={l.id}><td style={{ paddingLeft: 24 }}>↳ {l.nombre}</td><td></td>
                <td><Regla fila={l} heredada onGuardar={(cambios) => guardarRegla('lineas', l, cambios)} /></td><td></td></tr>)),
          ])}</tbody>
        </table>
        <form className="fila" onSubmit={crearCategoria} style={{ marginTop: 12 }}>
          <label>Nueva categoría<input required value={nuevaCat.nombre} onChange={(e) => setNuevaCat({ ...nuevaCat, nombre: e.target.value })} /></label>
          {sociasActivas.map((s) => (
            <label key={s.id}>% {s.nombre}<input type="number" min="0" max="100" value={nuevaCat.reparto[s.id] || ''}
              onChange={(e) => setNuevaCat({ ...nuevaCat, reparto: { ...nuevaCat.reparto, [s.id]: e.target.value } })} /></label>))}
          <button disabled={suma !== 100}>Crear ({suma}%)</button>
        </form>
      </div>
    </div>
  );
}

function Regla({ fila, heredada, onGuardar }) {
  const [pct, setPct] = useState(fila.recargo_consumidor ?? '');
  const [base, setBase] = useState(fila.base_consumidor || (heredada ? '' : 'precio'));
  const cambiado = String(pct) !== String(fila.recargo_consumidor ?? '') || base !== (fila.base_consumidor || (heredada ? '' : 'precio'));
  const factor = pct === '' ? null : 1 + Number(pct) / 100;
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <select value={base} onChange={(e) => setBase(e.target.value)} style={{ maxWidth: 170 }}>
        {heredada && <option value="">Igual que la categoría</option>}
        <option value="precio">Precio vendedor +</option>
        <option value="costo">Costo +</option>
      </select>
      <input type="number" min="0" step="0.01" style={{ maxWidth: 100 }} value={pct} placeholder={heredada ? 'Heredado' : 'Un precio'}
        onChange={(e) => setPct(e.target.value)} />%
      {factor && <small>(×{factor.toFixed(4)})</small>}
      {cambiado && <button type="button" className="mini" onClick={() => onGuardar({ recargo_consumidor: pct === '' ? null : Number(pct), base_consumidor: base || null })}>Guardar</button>}
    </div>
  );
}

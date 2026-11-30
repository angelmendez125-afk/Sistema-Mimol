import { useEffect, useMemo, useRef, useState } from 'react';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q } from '../supabase.js';
import { useSesion } from '../App.jsx';
import { descargarPlantilla, leerPlantilla } from '../excelProductos.js';
import { Package } from 'lucide-react';

const vacio = { id: null, codigo: '', nombre: '', categoria_id: '', linea_id: '', precio: 0, precio_consumidor: '', costo: 0, minimo: 0, aplica_itbis: true, activo: true };

export default function Productos() {
  const { admin } = useSesion();
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [lineas, setLineas] = useState([]);
  const [busca, setBusca] = useState('');
  const [cat, setCat] = useState('');
  const [soloBajo, setSoloBajo] = useState(false);
  const [form, setForm] = useState(vacio);
  const [ajuste, setAjuste] = useState(null);
  const [error, setError] = useState('');
  const [importe, setImporte] = useState(null); // { filas, guardando, hechos, error }
  const dlg = useRef(), dlgAj = useRef(), dlgImp = useRef(), archivo = useRef();

  async function cargar() {
    const [p, c, l] = await Promise.all([
      q(supabase.from('productos_precios').select('*, categorias(nombre), lineas(nombre)').order('nombre')),
      q(supabase.from('categorias').select('*').order('nombre')),
      q(supabase.from('lineas').select('*').order('nombre')),
    ]);
    setProductos(p); setCategorias(c); setLineas(l);
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  const lista = useMemo(() => productos.filter((p) =>
    (!cat || p.categoria_id === cat) &&
    (!soloBajo || Number(p.existencia) < Number(p.minimo)) &&
    (!busca || p.nombre.toLowerCase().includes(busca.toLowerCase()) || (p.codigo || '').toLowerCase().includes(busca.toLowerCase()))
  ), [productos, cat, soloBajo, busca]);

  const valor = lista.reduce((s, p) => s + Math.max(Number(p.existencia), 0) * Number(p.costo), 0);

  function abrir(p) { setError(''); setForm(p ? { ...vacio, ...p, linea_id: p.linea_id || '', precio_consumidor: p.precio_consumidor ?? '' } : vacio); dlg.current.showModal(); }

  async function guardar(e) {
    e.preventDefault();
    const { id, categorias: _c, lineas: _l, existencia: _e, creado_en: _f, precio_vendedor: _pv,
      precio_venta_consumidor: _pc, tiene_dos_precios: _t, ...datos } = form;
    datos.linea_id = datos.linea_id || null; datos.codigo = datos.codigo || null;
    datos.precio_consumidor = datos.precio_consumidor === '' || datos.precio_consumidor === null ? null : Number(datos.precio_consumidor);
    try {
      await q(id ? supabase.from('productos').update(datos).eq('id', id) : supabase.from('productos').insert(datos));
      dlg.current.close(); cargar();
    } catch (err) { setError(err.message); }
  }

  async function guardarAjuste(e) {
    e.preventDefault();
    try {
      await q(supabase.rpc('ajustar_inventario', { p_producto: ajuste.id, p_existencia: Number(ajuste.nueva), p_motivo: ajuste.motivo }));
      dlgAj.current.close(); cargar();
    } catch (err) { setError(err.message); }
  }

  async function abrirExcel(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setError('');
    try {
      const filas = await leerPlantilla(f, productos, categorias, lineas);
      setImporte({ nombre: f.name, filas, hechos: 0 }); dlgImp.current.showModal();
    } catch (err) { setError('No pude leer el Excel: ' + err.message); }
  }

  async function guardarImporte() {
    const nuevos = importe.filas.filter((f) => f.estado === 'nuevo');
    const cambios = importe.filas.filter((f) => f.estado === 'actualiza');
    setImporte({ ...importe, guardando: true, error: '' });
    let hechos = 0;
    try {
      if (nuevos.length) { await q(supabase.from('productos').insert(nuevos.map((f) => f.datos))); hechos += nuevos.length; }
      for (const f of cambios) {
        await q(supabase.from('productos').update(f.cambios).eq('id', f.id)); hechos += 1;
        setImporte((i) => ({ ...i, hechos }));
      }
      setImporte((i) => ({ ...i, guardando: false, terminado: true, hechos }));
      cargar();
    } catch (err) {
      setImporte((i) => ({ ...i, guardando: false, hechos, error: err.message }));
      cargar();
    }
  }

  const lineasCat = lineas.filter((l) => l.categoria_id === form.categoria_id);
  const linSel = lineas.find((l) => l.id === form.linea_id);
  const catSel = categorias.find((c) => c.id === form.categoria_id);
  const recargoCat = Number(linSel?.recargo_consumidor ?? catSel?.recargo_consumidor ?? 0);
  const baseCat = linSel?.base_consumidor || catSel?.base_consumidor || 'precio';

  return (
    <div>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h1 className="titulo"><Package size={24} aria-hidden="true" />Inventario</h1>
        {admin && <div style={{ display: 'flex', gap: 6, flex: '1 1 auto', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button className="sec" style={{ whiteSpace: 'nowrap' }} onClick={() => descargarPlantilla(productos, categorias, lineas).catch((e) => setError(e.message))}>Descargar plantilla Excel</button>
          <button className="sec" style={{ whiteSpace: 'nowrap' }} onClick={() => archivo.current.click()}>Importar Excel</button>
          <input ref={archivo} type="file" accept=".xlsx" hidden onChange={abrirExcel} />
          <button style={{ whiteSpace: 'nowrap' }} onClick={() => abrir(null)}>Nuevo producto</button>
        </div>}
      </div>
      <div className="tarjeta fila">
        <Busqueda placeholder="Buscar…" value={busca} onChange={setBusca} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <label style={{ flexDirection: 'row', display: 'flex', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={soloBajo} onChange={(e) => setSoloBajo(e.target.checked)} /> Solo bajo el mínimo
        </label>
        {admin && <span>Valor al costo: <b>{RD(valor)}</b></span>}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="tarjeta tabla">
        <table>
          <thead><tr><th>Código</th><th>Producto</th><th>Categoría</th><th className="num">Precio consumidor</th><th className="num">Precio vendedor</th>{admin && <th className="num">Costo</th>}<th className="num">Exist.</th><th className="num">Mín.</th><th></th></tr></thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.id} style={{ opacity: p.activo ? 1 : 0.5 }}>
                <td>{p.codigo}</td>
                <td>{p.nombre}</td>
                <td>{p.categorias?.nombre}{p.lineas ? ` · ${p.lineas.nombre}` : ''}</td>
                <td className="num">{RD(p.precio_venta_consumidor)}</td>
                <td className="num">{p.tiene_dos_precios ? RD(p.precio_vendedor) : '—'}</td>
                {admin && <td className="num">{Number(p.costo) ? RD(p.costo) : <span className="etiqueta aviso">Sin costo</span>}</td>}
                <td className="num">{Number(p.existencia) < Number(p.minimo)
                  ? <span className="etiqueta alerta">{Number(p.existencia)}</span> : Number(p.existencia)}</td>
                <td className="num">{Number(p.minimo)}</td>
                <td>{admin && <div style={{ display: 'flex', gap: 4 }}>
                  <button className="mini sec" onClick={() => abrir(p)}>Editar</button>
                  <button className="mini sec" onClick={() => { setAjuste({ ...p, nueva: Number(p.existencia), motivo: 'Conteo físico' }); dlgAj.current.showModal(); }}>Ajustar</button>
                </div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog ref={dlg}>
        <form onSubmit={guardar} style={{ display: 'grid', gap: 10 }}>
          <h2>{form.id ? 'Editar producto' : 'Nuevo producto'}</h2>
          <label>Nombre<input required value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
          <div className="fila">
            <label>Código<input value={form.codigo || ''} onChange={(e) => setForm({ ...form, codigo: e.target.value })} /></label>
            <label>Categoría
              <select required value={form.categoria_id} onChange={(e) => setForm({ ...form, categoria_id: e.target.value, linea_id: '' })}>
                <option value="">Elegir…</option>
                {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            {!!lineasCat.length && <label>Línea
              <select value={form.linea_id} onChange={(e) => setForm({ ...form, linea_id: e.target.value })}>
                <option value="">—</option>
                {lineasCat.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
              </select></label>}
          </div>
          <div className="fila">
            <label>{recargoCat ? 'Precio vendedor' : 'Precio'}<input type="number" step="0.01" min="0" value={form.precio} onChange={(e) => setForm({ ...form, precio: e.target.value })} /></label>
            <label>Costo<input type="number" step="0.01" min="0" value={form.costo} onChange={(e) => setForm({ ...form, costo: e.target.value })} /></label>
            <label>Mínimo<input type="number" min="0" value={form.minimo} onChange={(e) => setForm({ ...form, minimo: e.target.value })} /></label>
          </div>
          {!!recargoCat && <label>Precio consumidor fijo (vacío = {baseCat === 'costo' ? 'costo' : 'precio vendedor'} + {+recargoCat.toFixed(2)}% automático)
            <input type="number" step="0.01" min="0" value={form.precio_consumidor} placeholder={`Automático: ${RD(Number((baseCat === 'costo' ? form.costo : form.precio) || 0) * (1 + recargoCat / 100))} aprox.`}
              onChange={(e) => setForm({ ...form, precio_consumidor: e.target.value })} /></label>}
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={form.aplica_itbis} onChange={(e) => setForm({ ...form, aplica_itbis: e.target.checked })} />Lleva ITBIS (cuando se active)</label>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} />Activo</label>
          {!form.id && <small>La existencia inicial se carga en Compras (entrada de mercancía).</small>}
          {error && <div className="error">{error}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlg.current.close()}>Cancelar</button><button>Guardar</button></div>
        </form>
      </dialog>

      <dialog ref={dlgImp} className="ancho">
        {importe && <Importe importe={importe} onGuardar={guardarImporte} onCerrar={() => { dlgImp.current.close(); setImporte(null); }} />}
      </dialog>

      <dialog ref={dlgAj}>
        {ajuste && <form onSubmit={guardarAjuste} style={{ display: 'grid', gap: 10 }}>
          <h2>Ajustar inventario</h2>
          <p>{ajuste.nombre} · existencia actual: <b>{Number(ajuste.existencia)}</b></p>
          <label>Nueva existencia<input type="number" step="1" value={ajuste.nueva} onChange={(e) => setAjuste({ ...ajuste, nueva: e.target.value })} /></label>
          <label>Motivo<input required value={ajuste.motivo} onChange={(e) => setAjuste({ ...ajuste, motivo: e.target.value })} /></label>
          <div className="fila"><button type="button" className="sec" onClick={() => dlgAj.current.close()}>Cancelar</button><button>Guardar ajuste</button></div>
        </form>}
      </dialog>
    </div>
  );
}

const ETIQUETA = { nuevo: ['Nuevo', ''], actualiza: ['Se actualiza', 'aviso'], igual: ['Sin cambios', ''], error: ['Error', 'alerta'] };

function Importe({ importe, onGuardar, onCerrar }) {
  const { filas } = importe;
  const cuenta = (e) => filas.filter((f) => f.estado === e).length;
  const porGuardar = cuenta('nuevo') + cuenta('actualiza');
  const [verIguales, setVerIguales] = useState(false);
  const visibles = filas.filter((f) => verIguales || f.estado !== 'igual');
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <h2>Importar productos</h2>
      <p style={{ margin: 0 }}>{importe.nombre}: <b>{cuenta('nuevo')}</b> nuevos · <b>{cuenta('actualiza')}</b> se actualizan · {cuenta('igual')} sin cambios
        {!!cuenta('error') && <> · <b className="error">{cuenta('error')} con errores</b> (no se guardan)</>}</p>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={verIguales} onChange={(e) => setVerIguales(e.target.checked)} />Mostrar también los que no cambian</label>
      <div className="tabla" style={{ maxHeight: '50vh', overflowY: 'auto' }}>
        <table>
          <thead><tr><th>Fila</th><th>Producto</th><th>Resultado</th></tr></thead>
          <tbody>{visibles.map((f) => (
            <tr key={f.numero}>
              <td>{f.numero}</td>
              <td>{f.codigo && <small>{f.codigo} · </small>}{f.nombre || '—'}</td>
              <td><span className={'etiqueta ' + ETIQUETA[f.estado][1]}>{ETIQUETA[f.estado][0]}</span>{' '}
                <small>{f.estado === 'error' ? f.errores.join('; ') : f.estado === 'actualiza' ? 'Cambia: ' + f.detalle.join(', ') : ''}</small></td>
            </tr>))}
            {!visibles.length && <tr><td colSpan="3">No hay cambios que guardar.</td></tr>}</tbody>
        </table>
      </div>
      <small>La existencia no se importa: cárgala en Compras para que el costo y el historial queden registrados.</small>
      {importe.error && <div className="error">Se guardaron {importe.hechos} de {porGuardar}. Error: {importe.error}</div>}
      {importe.terminado && <div className="ok">Listo: se guardaron {importe.hechos} productos.</div>}
      <div className="fila">
        <button type="button" className="sec" onClick={onCerrar}>{importe.terminado ? 'Cerrar' : 'Cancelar'}</button>
        {!importe.terminado && <button disabled={!porGuardar || importe.guardando} onClick={onGuardar}>
          {importe.guardando ? `Guardando… ${importe.hechos}/${porGuardar}` : `Guardar ${porGuardar} productos`}</button>}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q } from '../supabase.js';
import { Truck } from 'lucide-react';

export default function Compras() {
  const [productos, setProductos] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [items, setItems] = useState([]);
  const [proveedor, setProveedor] = useState('');
  const [notas, setNotas] = useState('');
  const [busca, setBusca] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [corrigiendo, setCorrigiendo] = useState(null); // compra original que se está corrigiendo
  const [anulando, setAnulando] = useState(null);
  const dlgAnular = useRef();

  async function cargar() {
    const [p, h] = await Promise.all([
      q(supabase.from('productos').select('id, nombre, costo, existencia, categorias(nombre), lineas(nombre)').eq('activo', true).order('nombre')),
      q(supabase.from('compras').select('id, fecha, proveedor, notas, total, estado, motivo_anulacion, reemplazada_por, perfiles!compras_usuario_id_fkey(nombre), compra_detalle(producto_id, cantidad, costo, productos(nombre))').order('fecha', { ascending: false }).limit(30)),
    ]);
    setProductos(p); setHistorial(h);
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  const sugeridos = busca.length < 2 ? [] : productos.filter((p) => p.nombre.toLowerCase().includes(busca.toLowerCase())).slice(0, 8);
  const agregar = (p) => { setItems([...items.filter((x) => x.id !== p.id), { id: p.id, nombre: p.nombre, cantidad: 1, costo: Number(p.costo) }]); setBusca(''); };
  const cambiar = (id, c, v) => setItems(items.map((x) => (x.id === id ? { ...x, [c]: v } : x)));
  const total = items.reduce((s, x) => s + Number(x.cantidad) * Number(x.costo), 0);

  const limpiar = () => { setItems([]); setProveedor(''); setNotas(''); setCorrigiendo(null); };

  async function registrar() {
    setError(''); setMsg('');
    const p_items = items.map((x) => ({ producto_id: x.id, cantidad: Number(x.cantidad), costo: Number(x.costo) }));
    try {
      if (corrigiendo) {
        await q(supabase.rpc('corregir_compra', { p_compra: corrigiendo.id, p_items, p_proveedor: proveedor || null, p_notas: notas || null, p_motivo: 'Corrección' }));
        setMsg('Compra corregida. La original quedó anulada y el inventario se ajustó.');
      } else {
        await q(supabase.rpc('registrar_compra', { p_items, p_proveedor: proveedor || null, p_notas: notas || null }));
        setMsg('Entrada registrada. El inventario y los costos se actualizaron.');
      }
      limpiar(); cargar();
    } catch (e) { setError(e.message); }
  }

  function corregir(c) {
    setError(''); setMsg(''); setCorrigiendo(c);
    setProveedor(c.proveedor || ''); setNotas(c.notas || '');
    setItems(c.compra_detalle.map((d) => ({ id: d.producto_id, nombre: d.productos.nombre, cantidad: Number(d.cantidad), costo: Number(d.costo) })));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Productos que quedarían con existencia negativa si se anula la compra (ya se vendieron).
  const negativos = (c) => c.compra_detalle.map((d) => {
    const p = productos.find((x) => x.id === d.producto_id);
    const queda = p ? Number(p.existencia) - Number(d.cantidad) : null;
    return queda !== null && queda < 0 ? `${d.productos.nombre} (quedaría en ${queda})` : null;
  }).filter(Boolean);

  async function anular(e) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      await q(supabase.rpc('anular_compra', { p_compra: anulando.id, p_motivo: anulando.motivo }));
      dlgAnular.current.close(); setAnulando(null);
      setMsg('Compra anulada. La mercancía salió del inventario.'); cargar();
    } catch (err) { setError(err.message); }
  }

  return (
    <div>
      <h1 className="titulo"><Truck size={24} aria-hidden="true" />Compras · entrada de mercancía</h1>
      <div className="tarjeta" style={{ display: 'grid', gap: 10, borderColor: corrigiendo ? 'var(--dorado)' : undefined }}>
        {corrigiendo && <div className="fila" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <b style={{ color: '#8a5a00' }}>Corrigiendo la compra del {new Date(corrigiendo.fecha).toLocaleDateString('es-DO')}</b>
          <button className="mini sec" style={{ flex: '0 0 auto', minWidth: 0, whiteSpace: 'nowrap' }} onClick={limpiar}>Cancelar corrección</button>
        </div>}
        <div className="fila">
          <label>Proveedor<input value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></label>
          <label>Notas<input value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
        </div>
        <label>Agregar producto<Busqueda placeholder="Escribe al menos 2 letras…" value={busca} onChange={setBusca} /></label>
        {!!sugeridos.length && <div className="rejilla">{sugeridos.map((p) => (
          <button key={p.id} className="producto" onClick={() => agregar(p)}>
            <span>{p.nombre}<small>{p.categorias?.nombre}{p.lineas ? ' · ' + p.lineas.nombre : ''}</small></span>
          </button>))}</div>}
        {!!items.length && <div className="tabla"><table>
          <thead><tr><th>Producto</th><th className="num">Cantidad</th><th className="num">Costo unitario</th><th className="num">Importe</th><th></th></tr></thead>
          <tbody>{items.map((x) => (
            <tr key={x.id}>
              <td>{x.nombre}</td>
              <td className="num"><input type="number" min="1" value={x.cantidad} onChange={(e) => cambiar(x.id, 'cantidad', e.target.value)} style={{ maxWidth: 90 }} /></td>
              <td className="num"><input type="number" min="0" step="0.01" value={x.costo} onChange={(e) => cambiar(x.id, 'costo', e.target.value)} style={{ maxWidth: 120 }} /></td>
              <td className="num">{RD(x.cantidad * x.costo)}</td>
              <td><button className="mini sec" onClick={() => setItems(items.filter((y) => y.id !== x.id))}>Quitar</button></td>
            </tr>))}</tbody>
        </table></div>}
        <div className="fila" style={{ justifyContent: 'space-between' }}>
          <span>Total de la compra: <b>{RD(total)}</b></span>
          <button style={{ flex: '0 0 auto', whiteSpace: 'nowrap' }} disabled={!items.length} onClick={registrar}>{corrigiendo ? 'Guardar corrección' : 'Registrar entrada'}</button>
        </div>
        {msg && <div className="ok">{msg}</div>}
        {error && <div className="error">{error}</div>}
      </div>

      <div className="tarjeta tabla">
        <h2>Últimas compras</h2>
        <table>
          <thead><tr><th>Fecha</th><th>Proveedor</th><th>Productos</th><th>Registró</th><th className="num">Total</th><th></th></tr></thead>
          <tbody>{historial.map((c) => (
            <tr key={c.id} style={{ opacity: c.estado === 'anulada' ? 0.55 : 1 }}>
              <td>{new Date(c.fecha).toLocaleDateString('es-DO')}</td>
              <td>{c.proveedor || '—'}</td>
              <td>{c.compra_detalle.map((d) => `${Number(d.cantidad)} ${d.productos.nombre}`).join(', ')}
                {c.estado === 'anulada' && <div><span className="etiqueta alerta">{c.reemplazada_por ? 'Corregida' : 'Anulada'}</span> <small>{c.motivo_anulacion}</small></div>}</td>
              <td>{c.perfiles?.nombre}</td>
              <td className="num">{RD(c.total)}</td>
              <td>{c.estado === 'completada' && <div style={{ display: 'flex', gap: 4 }}>
                <button className="mini sec" onClick={() => corregir(c)}>Corregir</button>
                <button className="mini sec" onClick={() => { setAnulando({ ...c, motivo: '' }); dlgAnular.current.showModal(); }}>Anular</button>
              </div>}</td>
            </tr>))}</tbody>
        </table>
      </div>

      <dialog ref={dlgAnular}>
        {anulando && <form onSubmit={anular} style={{ display: 'grid', gap: 10 }}>
          <h2>Anular compra</h2>
          <p>{new Date(anulando.fecha).toLocaleDateString('es-DO')} · {anulando.proveedor || 'Sin proveedor'} · <b>{RD(anulando.total)}</b></p>
          <p>Se sacará del inventario: {anulando.compra_detalle.map((d) => `${Number(d.cantidad)} ${d.productos.nombre}`).join(', ')}.</p>
          {!!negativos(anulando).length && <p className="etiqueta aviso" style={{ borderRadius: 8, padding: 8 }}>
            Parte de esta mercancía ya se vendió. Quedarán en negativo: {negativos(anulando).join(', ')}. Si la compra era correcta pero con otra cantidad o costo, usa “Corregir”.</p>}
          <label>Motivo<input required value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} placeholder="Ej.: registrada dos veces" /></label>
          {error && <div className="error">{error}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlgAnular.current.close()}>Cancelar</button><button className="peligro">Anular compra</button></div>
        </form>}
      </dialog>
    </div>
  );
}

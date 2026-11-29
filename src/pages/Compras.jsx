import { useEffect, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';

export default function Compras() {
  const [productos, setProductos] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [items, setItems] = useState([]);
  const [proveedor, setProveedor] = useState('');
  const [notas, setNotas] = useState('');
  const [busca, setBusca] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function cargar() {
    const [p, h] = await Promise.all([
      q(supabase.from('productos').select('id, nombre, costo, categorias(nombre), lineas(nombre)').eq('activo', true).order('nombre')),
      q(supabase.from('compras').select('id, fecha, proveedor, total, compra_detalle(cantidad, costo, productos(nombre))').order('fecha', { ascending: false }).limit(30)),
    ]);
    setProductos(p); setHistorial(h);
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  const sugeridos = busca.length < 2 ? [] : productos.filter((p) => p.nombre.toLowerCase().includes(busca.toLowerCase())).slice(0, 8);
  const agregar = (p) => { setItems([...items.filter((x) => x.id !== p.id), { id: p.id, nombre: p.nombre, cantidad: 1, costo: Number(p.costo) }]); setBusca(''); };
  const cambiar = (id, c, v) => setItems(items.map((x) => (x.id === id ? { ...x, [c]: v } : x)));
  const total = items.reduce((s, x) => s + Number(x.cantidad) * Number(x.costo), 0);

  async function registrar() {
    setError(''); setMsg('');
    try {
      await q(supabase.rpc('registrar_compra', {
        p_items: items.map((x) => ({ producto_id: x.id, cantidad: Number(x.cantidad), costo: Number(x.costo) })),
        p_proveedor: proveedor || null, p_notas: notas || null,
      }));
      setItems([]); setProveedor(''); setNotas(''); setMsg('Entrada registrada. El inventario y los costos se actualizaron.');
      cargar();
    } catch (e) { setError(e.message); }
  }

  return (
    <div>
      <h1>Compras · entrada de mercancía</h1>
      <div className="tarjeta" style={{ display: 'grid', gap: 10 }}>
        <div className="fila">
          <label>Proveedor<input value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></label>
          <label>Notas<input value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
        </div>
        <label>Agregar producto<input placeholder="Escribe al menos 2 letras…" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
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
          <button style={{ flex: 0 }} disabled={!items.length} onClick={registrar}>Registrar entrada</button>
        </div>
        {msg && <div className="ok">{msg}</div>}
        {error && <div className="error">{error}</div>}
      </div>

      <div className="tarjeta tabla">
        <h2>Últimas compras</h2>
        <table>
          <thead><tr><th>Fecha</th><th>Proveedor</th><th>Productos</th><th className="num">Total</th></tr></thead>
          <tbody>{historial.map((c) => (
            <tr key={c.id}>
              <td>{new Date(c.fecha).toLocaleDateString('es-DO')}</td>
              <td>{c.proveedor || '—'}</td>
              <td>{c.compra_detalle.map((d) => `${Number(d.cantidad)} ${d.productos.nombre}`).join(', ')}</td>
              <td className="num">{RD(c.total)}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </div>
  );
}

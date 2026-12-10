import { useEffect, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';
import { useSesion } from '../App.jsx';
import { imprimir, compartir, descargar } from '../comprobante.js';
import { Receipt } from 'lucide-react';

const hoy = () => new Date().toLocaleDateString('en-CA');

export default function Ventas() {
  const { admin } = useSesion();
  const [desde, setDesde] = useState(hoy());
  const [hasta, setHasta] = useState(hoy());
  const [ventas, setVentas] = useState([]);
  const [abierta, setAbierta] = useState(null);
  const [error, setError] = useState('');

  async function cargar() {
    setError('');
    const fin = new Date(hasta + 'T00:00'); fin.setDate(fin.getDate() + 1);
    setVentas(await q(supabase.from('ventas')
      .select('id, numero, fecha, total, tipo_pago, estado, clientes(nombre), perfiles(nombre), venta_detalle(cantidad, precio, productos(nombre))')
      .eq('saldo_anterior', false)
      .gte('fecha', new Date(desde + 'T00:00').toISOString()).lt('fecha', fin.toISOString())
      .order('fecha', { ascending: false })));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, [desde, hasta]);

  async function anular(v) {
    const motivo = window.prompt(`¿Por qué se anula la venta #${v.numero}? El inventario se devolverá.`);
    if (!motivo) return;
    try { await q(supabase.rpc('anular_venta', { p_venta: v.id, p_motivo: motivo })); cargar(); }
    catch (e) { setError(e.message); }
  }
  const accion = (fn) => fn().catch((e) => e.name !== 'AbortError' && setError(e.message));

  const validas = ventas.filter((v) => v.estado === 'completada');
  const porPago = validas.reduce((m, v) => ({ ...m, [v.tipo_pago]: (m[v.tipo_pago] || 0) + Number(v.total) }), {});

  return (
    <div>
      <h1 className="titulo"><Receipt size={24} aria-hidden="true" />Ventas</h1>
      <div className="tarjeta fila">
        <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
      </div>
      <div className="rejilla" style={{ marginBottom: 16 }}>
        <div className="kpi"><span>Total vendido</span><b>{RD(validas.reduce((s, v) => s + Number(v.total), 0))}</b></div>
        <div className="kpi"><span>Ventas</span><b>{validas.length}</b></div>
        {Object.entries(porPago).map(([k, t]) => <div key={k} className="kpi"><span style={{ textTransform: 'capitalize' }}>{k}</span><b>{RD(t)}</b></div>)}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="tarjeta tabla">
        <table>
          <thead><tr><th>#</th><th>Hora</th><th>Cliente</th><th>Pago</th><th>Cajera</th><th className="num">Total</th><th></th></tr></thead>
          <tbody>{ventas.map((v) => [
            <tr key={v.id} style={{ opacity: v.estado === 'anulada' ? 0.5 : 1 }}>
              <td>{v.numero}</td>
              <td>{new Date(v.fecha).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' })}</td>
              <td>{v.clientes?.nombre || 'Consumidor final'}</td>
              <td>{v.tipo_pago}{v.estado === 'anulada' && <> <span className="etiqueta alerta">Anulada</span></>}</td>
              <td>{v.perfiles?.nombre}</td>
              <td className="num">{RD(v.total)}</td>
              <td><button className="mini sec" onClick={() => setAbierta(abierta === v.id ? null : v.id)}>{abierta === v.id ? 'Cerrar' : 'Ver'}</button></td>
            </tr>,
            abierta === v.id && <tr key={v.id + 'd'}><td colSpan="7" style={{ background: 'white' }}>
              <ul>{v.venta_detalle.map((d, i) => <li key={i}>{Number(d.cantidad)} × {d.productos.nombre} · {RD(d.precio)}</li>)}</ul>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="mini" onClick={() => accion(() => imprimir(v.id, 'ticket'))}>Imprimir ticket</button>
                <button className="mini sec" onClick={() => accion(() => imprimir(v.id, 'factura'))}>Imprimir factura</button>
                <button className="mini sec" onClick={() => accion(() => descargar(v.id, 'factura'))}>Descargar PDF</button>
                <button className="mini sec" onClick={() => accion(() => compartir(v.id, 'factura'))}>Compartir (WhatsApp, correo…)</button>
                {admin && v.estado === 'completada' && <button className="mini peligro" onClick={() => anular(v)}>Anular</button>}
              </div>
            </td></tr>,
          ])}</tbody>
        </table>
        {!ventas.length && <p>No hay ventas en estas fechas.</p>}
      </div>
    </div>
  );
}

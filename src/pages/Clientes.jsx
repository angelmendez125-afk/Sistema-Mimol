import { useEffect, useRef, useState } from 'react';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q } from '../supabase.js';
import { useSesion } from '../App.jsx';
import { Users } from 'lucide-react';

const vacio = { id: null, nombre: '', telefono: '', correo: '', documento: '', limite_credito: 0, descuento_pct: 0, tipo_precio: 'consumidor', notas: '' };
const wa = (tel) => { const t = (tel || '').replace(/\D/g, ''); return t.length === 10 ? '1' + t : t; };

export default function Clientes() {
  const { admin } = useSesion();
  const [clientes, setClientes] = useState([]);
  const [busca, setBusca] = useState('');
  const [soloDeben, setSoloDeben] = useState(false);
  const [form, setForm] = useState(vacio);
  const [detalle, setDetalle] = useState(null);
  const [abono, setAbono] = useState({ monto: '', tipo_pago: 'efectivo' });
  const [error, setError] = useState('');
  const dlg = useRef();

  async function cargar() {
    setClientes(await q(supabase.from('saldos_clientes').select('*').order('nombre')));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  async function verDetalle(c) {
    setError('');
    const [cli, ventas, abonos] = await Promise.all([
      q(supabase.from('clientes').select('*').eq('id', c.cliente_id).single()),
      q(supabase.from('ventas').select('id, numero, fecha, total, tipo_pago, estado').eq('cliente_id', c.cliente_id).order('fecha', { ascending: false })),
      q(supabase.from('abonos').select('*').eq('cliente_id', c.cliente_id).order('fecha', { ascending: false })),
    ]);
    setDetalle({ ...c, cli, ventas, abonos });
  }

  async function guardar(e) {
    e.preventDefault();
    const { id, ...d } = form;
    try {
      await q(id ? supabase.from('clientes').update(d).eq('id', id) : supabase.from('clientes').insert(d));
      dlg.current.close(); await cargar();
      if (detalle && id === detalle.cliente_id) verDetalle(detalle);
    } catch (err) { setError(err.message); }
  }

  async function registrarAbono(e) {
    e.preventDefault();
    try {
      await q(supabase.from('abonos').insert({ cliente_id: detalle.cliente_id, monto: Number(abono.monto), tipo_pago: abono.tipo_pago }));
      setAbono({ monto: '', tipo_pago: 'efectivo' });
      await cargar();
      const act = (await q(supabase.from('saldos_clientes').select('*').eq('cliente_id', detalle.cliente_id)))[0];
      verDetalle(act);
    } catch (err) { setError(err.message); }
  }

  const lista = clientes.filter((c) => (!soloDeben || Number(c.saldo) > 0) &&
    (!busca || c.nombre.toLowerCase().includes(busca.toLowerCase()) || (c.telefono || '').includes(busca)));
  const totalDeuda = clientes.reduce((s, c) => s + Math.max(Number(c.saldo), 0), 0);

  return (
    <div>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h1 className="titulo"><Users size={24} aria-hidden="true" />Clientes</h1>
        <button style={{ flex: 0 }} onClick={() => { setForm(vacio); dlg.current.showModal(); }}>Nuevo cliente</button>
      </div>
      <div className="tarjeta fila">
        <Busqueda placeholder="Buscar por nombre o teléfono…" value={busca} onChange={setBusca} />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={soloDeben} onChange={(e) => setSoloDeben(e.target.checked)} />Solo con saldo pendiente</label>
        <span>Total por cobrar: <b>{RD(totalDeuda)}</b></span>
      </div>
      {error && <p className="error">{error}</p>}

      {detalle && (
        <div className="tarjeta">
          <div className="fila" style={{ justifyContent: 'space-between' }}>
            <h2>{detalle.nombre}</h2>
            <div style={{ display: 'flex', gap: 6, flex: 0 }}>
              {admin && <button className="mini sec" onClick={() => { setForm({ ...vacio, ...detalle.cli }); dlg.current.showModal(); }}>Editar</button>}
              <button className="mini sec" onClick={() => setDetalle(null)}>Cerrar</button>
            </div>
          </div>
          <p>{detalle.cli.telefono} {detalle.cli.documento && `· ${detalle.cli.documento}`} {detalle.cli.correo && `· ${detalle.cli.correo}`}</p>
          <div className="rejilla">
            <div className="kpi"><span>Saldo pendiente</span><b>{RD(detalle.saldo)}</b></div>
            <div className="kpi"><span>Límite de crédito</span><b>{Number(detalle.limite_credito) ? RD(detalle.limite_credito) : 'Sin límite'}</b></div>
            <div className="kpi"><span>Total abonado</span><b>{RD(detalle.total_abonos)}</b></div>
            <div className="kpi"><span>Descuento y precio</span><b>{Number(detalle.cli.descuento_pct) ? `${Number(detalle.cli.descuento_pct)}%` : 'Sin descuento'}</b>
              <span>{detalle.cli.tipo_precio === 'vendedor' ? 'Precio de vendedor' : 'Precio de consumidor'}</span></div>
          </div>
          {Number(detalle.saldo) > 0 && (
            <form className="fila" style={{ marginTop: 12 }} onSubmit={registrarAbono}>
              <label>Monto del abono<input type="number" min="1" step="0.01" required value={abono.monto} onChange={(e) => setAbono({ ...abono, monto: e.target.value })} /></label>
              <label>Forma de pago<select value={abono.tipo_pago} onChange={(e) => setAbono({ ...abono, tipo_pago: e.target.value })}>
                <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option>
              </select></label>
              <button>Registrar abono</button>
              {detalle.cli.telefono && <a style={{ flex: 0 }} target="_blank" rel="noreferrer"
                href={`https://wa.me/${wa(detalle.cli.telefono)}?text=${encodeURIComponent(`Hola ${detalle.nombre}, te recordamos que tu balance pendiente en Mimol es de ${RD(detalle.saldo)}. ¡Gracias!`)}`}>
                <button type="button" className="sec">Recordar por WhatsApp</button></a>}
            </form>
          )}
          <div className="rejilla" style={{ marginTop: 12, alignItems: 'start' }}>
            <div className="tabla"><h3>Compras</h3><table><tbody>{detalle.ventas.map((v) => (
              <tr key={v.id}><td>#{v.numero}</td><td>{new Date(v.fecha).toLocaleDateString('es-DO')}</td>
                <td>{v.tipo_pago === 'credito' ? <span className="etiqueta aviso">Crédito</span> : v.tipo_pago}{v.estado === 'anulada' && <span className="etiqueta alerta">Anulada</span>}</td>
                <td className="num">{RD(v.total)}</td></tr>))}</tbody></table></div>
            <div className="tabla"><h3>Abonos</h3><table><tbody>{detalle.abonos.map((a) => (
              <tr key={a.id}><td>{new Date(a.fecha).toLocaleDateString('es-DO')}</td><td>{a.tipo_pago}</td><td className="num">{RD(a.monto)}</td></tr>))}</tbody></table></div>
          </div>
        </div>
      )}

      <div className="tarjeta tabla">
        <table>
          <thead><tr><th>Cliente</th><th>Teléfono</th><th>Desc.</th><th className="num">Saldo</th><th>Deuda desde</th><th></th></tr></thead>
          <tbody>{lista.map((c) => (
            <tr key={c.cliente_id}>
              <td>{c.nombre}{c.tipo_precio === 'vendedor' && <> <span className="etiqueta">Vendedor</span></>}</td><td>{c.telefono}</td>
              <td>{Number(c.descuento_pct) ? `${Number(c.descuento_pct)}%` : ''}</td>
              <td className="num">{Number(c.saldo) > 0 ? <b>{RD(c.saldo)}</b> : RD(0)}</td>
              <td>{Number(c.saldo) > 0 && c.primera_venta_pendiente ? new Date(c.primera_venta_pendiente).toLocaleDateString('es-DO') : ''}</td>
              <td><button className="mini sec" onClick={() => verDetalle(c)}>Ver</button></td>
            </tr>))}</tbody>
        </table>
      </div>

      <dialog ref={dlg}>
        <form onSubmit={guardar} style={{ display: 'grid', gap: 10 }}>
          <h2>{form.id ? 'Editar cliente' : 'Nuevo cliente'}</h2>
          <label>Nombre<input required value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
          <div className="fila">
            <label>Teléfono / WhatsApp<input value={form.telefono || ''} onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="809-555-0000" /></label>
            <label>Cédula o RNC<input value={form.documento || ''} onChange={(e) => setForm({ ...form, documento: e.target.value })} /></label>
          </div>
          <div className="fila">
            <label>Correo<input type="email" value={form.correo || ''} onChange={(e) => setForm({ ...form, correo: e.target.value })} /></label>
            <label>Límite de crédito (0 = sin límite)<input type="number" min="0" value={form.limite_credito} onChange={(e) => setForm({ ...form, limite_credito: e.target.value })} /></label>
          </div>
          <div className="fila">
            <label>Descuento automático %<input type="number" min="0" max="100" step="0.5" value={form.descuento_pct}
              onChange={(e) => setForm({ ...form, descuento_pct: e.target.value })} /></label>
            <label>Precio que se le cobra<select value={form.tipo_precio} onChange={(e) => setForm({ ...form, tipo_precio: e.target.value })}>
              <option value="consumidor">Consumidor</option><option value="vendedor">Vendedor (revendedor)</option>
            </select></label>
          </div>
          <small>El descuento se aplica solo a todos los productos cuando se le factura.</small>
          <label>Notas<textarea value={form.notas || ''} onChange={(e) => setForm({ ...form, notas: e.target.value })} /></label>
          {error && <div className="error">{error}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlg.current.close()}>Cancelar</button><button>Guardar</button></div>
        </form>
      </dialog>
    </div>
  );
}

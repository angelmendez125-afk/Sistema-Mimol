import { useEffect, useRef, useState } from 'react';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q, refFactura } from '../supabase.js';
import { useSesion } from '../App.jsx';
import { Users, HandCoins, History } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const hoy = () => new Date().toLocaleDateString('en-CA');
const saldoVacio = { monto: '', fecha: '', notas: '' };
const vacio = { id: null, nombre: '', telefono: '', correo: '', documento: '', limite_credito: 0, descuento_pct: 0, tipo_precio: 'consumidor', notas: '' };

export default function Clientes() {
  const { admin } = useSesion();
  const [clientes, setClientes] = useState([]);
  const [busca, setBusca] = useState('');
  const [soloDeben, setSoloDeben] = useState(false);
  const [form, setForm] = useState(vacio);
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState('');
  const dlg = useRef();
  const dlgSaldo = useRef();
  const [saldo, setSaldo] = useState(saldoVacio);
  const [errorSaldo, setErrorSaldo] = useState('');
  const [guardandoSaldo, setGuardandoSaldo] = useState(false);
  const navegar = useNavigate();

  async function cargar() {
    setClientes(await q(supabase.from('saldos_clientes').select('*').order('nombre')));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  async function verDetalle(c) {
    setError('');
    const [cli, ventas, abonos] = await Promise.all([
      q(supabase.from('clientes').select('*').eq('id', c.cliente_id).single()),
      q(supabase.from('ventas').select('id, numero, fecha, total, tipo_pago, estado, saldo_anterior, notas').eq('cliente_id', c.cliente_id).order('fecha', { ascending: false })),
      q(supabase.from('abonos').select('*').eq('cliente_id', c.cliente_id).order('fecha', { ascending: false })),
    ]);
    setDetalle({ ...c, cli, ventas, abonos });
  }

  async function guardar(e) {
    e.preventDefault();
    const { id, saldo_inicial, ...d } = form;
    try {
      if (id) await q(supabase.from('clientes').update(d).eq('id', id));
      else {
        const nuevo = await q(supabase.from('clientes').insert(d).select('id').single());
        // Cliente que ya debía en la aplicación anterior: se registra su saldo anterior de una vez.
        if (Number(saldo_inicial) > 0) {
          await q(supabase.rpc('registrar_saldo_anterior', { p_cliente: nuevo.id, p_monto: Number(saldo_inicial) }));
        }
      }
      dlg.current.close(); await cargar();
      if (detalle && id === detalle.cliente_id) verDetalle(detalle);
    } catch (err) { setError(err.message); }
  }

  async function refrescarDetalle() {
    const todos = await q(supabase.from('saldos_clientes').select('*').order('nombre'));
    setClientes(todos);
    const c = todos.find((x) => x.cliente_id === detalle.cliente_id);
    if (c) await verDetalle(c);
  }

  async function guardarSaldo(e) {
    e.preventDefault();
    setErrorSaldo(''); setGuardandoSaldo(true);
    try {
      await q(supabase.rpc('registrar_saldo_anterior', {
        p_cliente: detalle.cliente_id, p_monto: Number(saldo.monto), p_fecha: saldo.fecha || null, p_notas: saldo.notas || null,
      }));
      dlgSaldo.current.close(); await refrescarDetalle();
    } catch (err) { setErrorSaldo(err.message); }
    setGuardandoSaldo(false);
  }

  async function quitarSaldo(v) {
    const motivo = window.prompt(`¿Por qué se quita el saldo anterior de ${RD(v.total)}?`, 'Registrado por error');
    if (motivo === null) return;
    try { await q(supabase.rpc('quitar_saldo_anterior', { p_venta: v.id, p_motivo: motivo })); await refrescarDetalle(); }
    catch (err) { setError(err.message); }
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
          <div className="fila" style={{ marginTop: 12 }}>
            <button type="button" className="icono" style={{ flex: 0 }} onClick={() => navegar(`/cobros?cliente=${detalle.cliente_id}`)}>
              <HandCoins size={16} aria-hidden="true" />{Number(detalle.saldo) > 0 ? 'Registrar abono · estado de cuenta' : 'Estado de cuenta'}</button>
            {admin && <button type="button" className="sec icono" style={{ flex: 0 }} onClick={() => { setSaldo(saldoVacio); setErrorSaldo(''); dlgSaldo.current.showModal(); }}>
              <History size={16} aria-hidden="true" />Agregar saldo anterior</button>}
          </div>
          <div className="rejilla" style={{ marginTop: 12, alignItems: 'start' }}>
            <div className="tabla"><h3>Compras</h3><table><tbody>{detalle.ventas.map((v) => (
              <tr key={v.id}><td>{v.saldo_anterior ? <b>Saldo anterior</b> : refFactura(v.numero)}</td><td>{new Date(v.fecha).toLocaleDateString('es-DO')}</td>
                <td>{v.saldo_anterior ? <span className="etiqueta" title={v.notas || ''}>App anterior</span>
                  : v.tipo_pago === 'credito' ? <span className="etiqueta aviso">Crédito</span> : v.tipo_pago}{v.estado === 'anulada' && <span className="etiqueta alerta">{v.saldo_anterior ? 'Quitado' : 'Anulada'}</span>}
                  {admin && v.saldo_anterior && v.estado === 'completada' && <> <button type="button" className="mini sec" onClick={() => quitarSaldo(v)}>Quitar</button></>}</td>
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
          {!form.id && <label>Saldo anterior (lo que ya debe de la aplicación anterior, opcional)
            <input type="number" min="0" step="0.01" value={form.saldo_inicial || ''} placeholder="0.00"
              onChange={(e) => setForm({ ...form, saldo_inicial: e.target.value })} /></label>}
          <label>Notas<textarea value={form.notas || ''} onChange={(e) => setForm({ ...form, notas: e.target.value })} /></label>
          {error && <div className="error">{error}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlg.current.close()}>Cancelar</button><button>Guardar</button></div>
        </form>
      </dialog>

      <dialog ref={dlgSaldo}>
        <form onSubmit={guardarSaldo} style={{ display: 'grid', gap: 10 }}>
          <h2>Saldo anterior{detalle ? ` · ${detalle.nombre}` : ''}</h2>
          <small>Lo que este cliente ya debía en la aplicación anterior. Se suma a su balance, aparece en Cuentas por cobrar
            y en su estado de cuenta, y se paga con abonos normales. No cuenta como venta en los reportes ni en el cuadre de caja.</small>
          <div className="fila">
            <label>Monto que debe<input type="number" min="0.01" step="0.01" required autoFocus value={saldo.monto}
              onChange={(e) => setSaldo({ ...saldo, monto: e.target.value })} placeholder="0.00" /></label>
            <label>Fecha de la deuda (opcional)<input type="date" max={hoy()} value={saldo.fecha}
              onChange={(e) => setSaldo({ ...saldo, fecha: e.target.value })} /></label>
          </div>
          <label>Nota (opcional)<input value={saldo.notas} onChange={(e) => setSaldo({ ...saldo, notas: e.target.value })}
            placeholder="Saldo traído de la aplicación anterior" /></label>
          {errorSaldo && <div className="error">{errorSaldo}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlgSaldo.current.close()}>Cancelar</button>
            <button disabled={guardandoSaldo}>{guardandoSaldo ? 'Guardando…' : 'Guardar saldo anterior'}</button></div>
        </form>
      </dialog>
    </div>
  );
}

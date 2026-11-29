import { useEffect, useMemo, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';
import { imprimir, compartir, descargar } from '../comprobante.js';

export default function Caja() {
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [busca, setBusca] = useState('');
  const [cat, setCat] = useState('');
  const [carrito, setCarrito] = useState([]);
  const [cliente, setCliente] = useState('');
  const [pago, setPago] = useState('efectivo');
  const [descuento, setDescuento] = useState(0);
  const [recibido, setRecibido] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [ultima, setUltima] = useState(null);

  async function cargar() {
    const [p, c, cl] = await Promise.all([
      q(supabase.from('productos').select('id, codigo, nombre, precio, existencia, categoria_id, lineas(nombre)').eq('activo', true).order('nombre')),
      q(supabase.from('categorias').select('id, nombre').eq('activa', true).order('nombre')),
      q(supabase.from('saldos_clientes').select('cliente_id, nombre, telefono, limite_credito, saldo').order('nombre')),
    ]);
    setProductos(p); setCategorias(c); setClientes(cl);
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return productos
      .filter((p) => (!cat || p.categoria_id === cat) && (!t || p.nombre.toLowerCase().includes(t) || (p.codigo || '').toLowerCase() === t))
      .slice(0, 60);
  }, [productos, busca, cat]);

  function agregar(p) {
    setUltima(null);
    setCarrito((c) => {
      const i = c.findIndex((x) => x.id === p.id);
      if (i >= 0) return c.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x));
      return [...c, { id: p.id, nombre: p.nombre, precio: Number(p.precio), cantidad: 1, existencia: Number(p.existencia) }];
    });
  }
  const cambiar = (id, campo, v) => setCarrito((c) => c.map((x) => (x.id === id ? { ...x, [campo]: Number(v) } : x)).filter((x) => x.cantidad > 0));

  const subtotal = carrito.reduce((s, x) => s + x.cantidad * x.precio, 0);
  const total = Math.max(subtotal - Number(descuento || 0), 0);
  const clienteSel = clientes.find((c) => c.cliente_id === cliente);
  const sinStock = carrito.filter((x) => x.cantidad > x.existencia);
  const excedeCredito = pago === 'credito' && clienteSel && Number(clienteSel.limite_credito) > 0 &&
    Number(clienteSel.saldo) + total > Number(clienteSel.limite_credito);

  async function cobrar() {
    setError('');
    if (pago === 'credito' && !cliente) return setError('Para vender a crédito elige un cliente.');
    setGuardando(true);
    try {
      const venta = await q(supabase.rpc('registrar_venta', {
        p_items: carrito.map((x) => ({ producto_id: x.id, cantidad: x.cantidad, precio: x.precio })),
        p_tipo_pago: pago, p_cliente: cliente || null, p_descuento: Number(descuento || 0),
      }));
      setUltima(venta);
      setCarrito([]); setDescuento(0); setRecibido(''); setPago('efectivo'); setCliente('');
      cargar();
    } catch (e) { setError(e.message); }
    setGuardando(false);
  }

  const accion = (fn) => fn().catch((e) => e.name !== 'AbortError' && setError(e.message));

  return (
    <div className="caja">
      <section>
        <div className="fila" style={{ marginBottom: 12 }}>
          <input placeholder="Buscar producto o escanear código…" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter' && lista.length === 1) { agregar(lista[0]); setBusca(''); } }} />
          <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 220 }}>
            <option value="">Todas las categorías</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div className="rejilla">
          {lista.map((p) => (
            <button key={p.id} className="producto" onClick={() => agregar(p)}>
              <span>{p.nombre}<small>{p.lineas?.nombre || ''} · Exist. {Number(p.existencia)}</small></span>
              <b>{RD(p.precio)}</b>
            </button>
          ))}
          {!lista.length && <p>No hay productos que coincidan.</p>}
        </div>
      </section>

      <aside className="tarjeta" style={{ alignSelf: 'start', position: 'sticky', top: 80 }}>
        <h2>Venta actual</h2>
        {ultima && (
          <div className="tarjeta" style={{ background: '#e5f4e4' }}>
            <b className="ok">Venta #{ultima.numero} registrada · {RD(ultima.total)}</b>
            <div className="fila" style={{ marginTop: 8 }}>
              <button className="mini" onClick={() => accion(() => imprimir(ultima.id, 'ticket'))}>Imprimir ticket</button>
              <button className="mini sec" onClick={() => accion(() => descargar(ultima.id, 'factura'))}>Factura PDF</button>
              <button className="mini sec" onClick={() => accion(() => compartir(ultima.id, 'ticket'))}>Compartir</button>
            </div>
          </div>
        )}
        {!carrito.length && !ultima && <p style={{ color: 'var(--gris)' }}>Toca un producto para agregarlo.</p>}
        {carrito.map((x) => (
          <div key={x.id} style={{ borderBottom: '1px solid var(--linea)', padding: '8px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{x.nombre}</span><b>{RD(x.cantidad * x.precio)}</b>
            </div>
            <div className="fila" style={{ marginTop: 4 }}>
              <label>Cant.<input type="number" min="0" step="1" value={x.cantidad} onChange={(e) => cambiar(x.id, 'cantidad', e.target.value)} /></label>
              <label>Precio<input type="number" min="0" step="0.01" value={x.precio} onChange={(e) => cambiar(x.id, 'precio', e.target.value)} /></label>
              <button className="mini sec" style={{ flex: 0 }} onClick={() => cambiar(x.id, 'cantidad', 0)}>Quitar</button>
            </div>
            {x.cantidad > x.existencia && <span className="etiqueta aviso">Solo hay {x.existencia} en inventario</span>}
          </div>
        ))}
        {!!carrito.length && (
          <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
            <label>Cliente
              <select value={cliente} onChange={(e) => setCliente(e.target.value)}>
                <option value="">Consumidor final</option>
                {clientes.map((c) => <option key={c.cliente_id} value={c.cliente_id}>{c.nombre}{Number(c.saldo) > 0 ? ` (debe ${RD(c.saldo)})` : ''}</option>)}
              </select>
            </label>
            <div className="fila">
              <label>Forma de pago
                <select value={pago} onChange={(e) => setPago(e.target.value)}>
                  <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option>
                  <option value="transferencia">Transferencia</option><option value="credito">Crédito</option>
                </select>
              </label>
              <label>Descuento<input type="number" min="0" value={descuento} onChange={(e) => setDescuento(e.target.value)} /></label>
            </div>
            {pago === 'efectivo' && (
              <label>Recibido<input type="number" min="0" value={recibido} onChange={(e) => setRecibido(e.target.value)} />
                {Number(recibido) >= total && <span>Devuelta: <b>{RD(Number(recibido) - total)}</b></span>}
              </label>
            )}
            {excedeCredito && <span className="etiqueta alerta">Supera el límite de crédito de {RD(clienteSel.limite_credito)}</span>}
            {!!sinStock.length && <span className="etiqueta aviso">Hay productos sin existencia suficiente; el inventario quedará negativo.</span>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Total</span><span className="total">{RD(total)}</span>
            </div>
            {error && <div className="error">{error}</div>}
            <button onClick={cobrar} disabled={guardando}>{guardando ? 'Guardando…' : 'Cobrar'}</button>
          </div>
        )}
        {error && !carrito.length && <div className="error">{error}</div>}
      </aside>
    </div>
  );
}

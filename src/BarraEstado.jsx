import { useEffect, useState } from 'react';
import { Receipt, Wifi, WifiOff, User, CalendarClock, Info } from 'lucide-react';
import { supabase, RD } from './supabase.js';

const hora = (f) => new Date(f).toLocaleString('es-DO', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const pago = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', credito: 'Crédito' };

/** Barra fina inferior (computadora): última factura, conexión, usuario, fecha y versión. */
export default function BarraEstado({ perfil, admin }) {
  const [ultima, setUltima] = useState(null);
  const [enLinea, setEnLinea] = useState(navigator.onLine);
  const [ahora, setAhora] = useState(new Date());

  useEffect(() => {
    let vivo = true;
    const cargar = () => supabase.from('ventas')
      .select('numero, total, fecha, tipo_pago, estado, clientes(nombre)')
      .order('numero', { ascending: false }).limit(1).maybeSingle()
      .then(({ data, error }) => { if (vivo && !error) setUltima(data); });
    cargar();
    const t = setInterval(cargar, 60000);
    const reloj = setInterval(() => setAhora(new Date()), 30000);
    const on = () => setEnLinea(true), off = () => setEnLinea(false);
    window.addEventListener('mimol:venta', cargar);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => {
      vivo = false; clearInterval(t); clearInterval(reloj);
      window.removeEventListener('mimol:venta', cargar);
      window.removeEventListener('online', on); window.removeEventListener('offline', off);
    };
  }, []);

  return (
    <footer className="barra-estado" role="status">
      <span className="be-item be-factura" title="Última factura registrada">
        <Receipt size={14} aria-hidden="true" />
        {ultima
          ? <>Última factura <b>#{ultima.numero}</b> · {RD(ultima.total)} · {pago[ultima.tipo_pago]} · {ultima.clientes?.nombre || 'Consumidor final'} · {hora(ultima.fecha)}
              {ultima.estado === 'anulada' && <em className="be-anulada">anulada</em>}</>
          : 'Sin facturas todavía'}
      </span>
      <span className="be-espacio" />
      <span className={'be-item ' + (enLinea ? 'be-ok' : 'be-mal')}>
        {enLinea ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}{enLinea ? 'Conectado' : 'Sin conexión'}
      </span>
      <span className="be-item"><User size={14} aria-hidden="true" />{perfil.nombre} · {admin ? 'Administradora' : 'Cajera'}</span>
      <span className="be-item"><CalendarClock size={14} aria-hidden="true" />{ahora.toLocaleString('es-DO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
      <span className="be-item" title={`Versión ${__APP_VERSION__}`}><Info size={14} aria-hidden="true" />Mimol v{__APP_VERSION__}</span>
    </footer>
  );
}

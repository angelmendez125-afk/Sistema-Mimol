import { useEffect, useState } from 'react';
import { Share2, X } from 'lucide-react';
import { alCambiarPendiente, compartirPendiente, descartarPendiente } from './comprobante.js';

/** Aparece cuando el PDF quedó listo pero el celular pidió un toque nuevo para abrir el menú de compartir. */
export default function CompartirListo() {
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => alCambiarPendiente((x) => { setP(x); if (x) setError(''); }), []);
  if (!p && !error) return null;
  return (
    <div className="compartir-listo" role="alertdialog" aria-label="PDF listo para compartir">
      {p ? (
        <>
          <span>El PDF <b>{p.archivo.name}</b> está listo.</span>
          <button type="button" className="icono" onClick={() => compartirPendiente().catch((e) => setError(e.message))}>
            <Share2 size={16} aria-hidden="true" />Compartir ahora
          </button>
        </>
      ) : <span className="error">No se pudo compartir: {error}</span>}
      <button type="button" className="sec mini" aria-label="Cerrar" onClick={() => { descartarPendiente(); setError(''); }}><X size={14} /></button>
    </div>
  );
}

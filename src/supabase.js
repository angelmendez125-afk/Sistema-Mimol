import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

export const RD = (n) =>
  'RD$' + Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

/** Nombre de una factura a crédito. Los saldos traídos de la aplicación anterior tienen número negativo. */
export const nombreFactura = (n) => (Number(n) < 0 ? 'Saldo anterior' : `Factura #${n}`);
/** Versión corta para listas: "#12" o "Saldo anterior". */
export const refFactura = (n) => (Number(n) < 0 ? 'Saldo anterior' : `#${n}`);

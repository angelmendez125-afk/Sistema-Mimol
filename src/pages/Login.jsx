import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { supabase } from '../supabase.js';

// Los navegadores ofrecen guardar la contraseña cuando ven un <input type="password">.
// Por eso la clave se escribe en un campo de texto normal que se ve con puntos (•••)
// gracias a -webkit-text-security (Chrome, Edge, Safari y Firefox recientes).
// Si un navegador no lo admite, se usa type="password" con autocomplete="new-password".
const OCULTA_CON_CSS = typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc');
const ULTIMO = 'mimol.ultimoUsuario';

/** Campo de contraseña que el navegador no reconoce como tal (no ofrece guardarla). */
function CampoClave({ valor, onCambio, autoFocus }) {
  const [ver, setVer] = useState(false);
  const comunes = {
    value: valor, onChange: (e) => onCambio(e.target.value), required: true, autoFocus,
    name: 'mimol-clave', autoComplete: OCULTA_CON_CSS ? 'off' : 'new-password',
    autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false,
    'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-form-type': 'other',
    'aria-label': 'Contraseña', placeholder: 'Contraseña',
  };
  return (
    <div className="clave-entrada">
      {OCULTA_CON_CSS
        ? <input {...comunes} type="text" className={ver ? '' : 'clave-oculta'} />
        : <input {...comunes} type={ver ? 'text' : 'password'} />}
      <button type="button" className="sec icono-solo" onClick={() => setVer(!ver)}
        title={ver ? 'Ocultar contraseña' : 'Ver contraseña'} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}>
        {ver ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

export default function Login() {
  const [usuarios, setUsuarios] = useState(null); // null = cargando
  const [conCorreo, setConCorreo] = useState(false); // respaldo si la lista no carga
  const [elegido, setElegido] = useState(null);
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const ultimo = useRef(localStorage.getItem(ULTIMO));

  useEffect(() => {
    supabase.rpc('usuarios_para_entrar').then(({ data, error }) => {
      if (error || !data?.length) { setConCorreo(true); setUsuarios([]); return; }
      setUsuarios(data);
      const u = data.find((x) => x.id === ultimo.current);
      if (u) setElegido(u);
    });
  }, []);

  function elegir(u) {
    setElegido(u); setClave(''); setError('');
    if (u) setTimeout(() => document.querySelector('input[name=mimol-clave]')?.focus(), 0);
  }
  function volver() { setClave(''); setError(''); }

  async function entrar(e) {
    e.preventDefault();
    setCargando(true); setError('');
    let email = correo.trim();
    if (!conCorreo) {
      const r = await supabase.rpc('correo_para_entrar', { p_id: elegido.id });
      if (r.error || !r.data) { setCargando(false); return setError('No se pudo encontrar este usuario. Puede que esté desactivado.'); }
      email = r.data;
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password: clave });
    setClave('');
    if (error) setError(conCorreo ? 'Correo o contraseña incorrectos.' : 'Contraseña incorrecta.');
    else if (elegido) localStorage.setItem(ULTIMO, elegido.id);
    setCargando(false);
  }

  const logo = <img src={import.meta.env.BASE_URL + 'logo-marca.jpg'} alt="Mimol" style={{ width: '100%' }} />;

  return (
    <div className="centro">
      <div className="tarjeta entrada">
        {logo}
        {usuarios === null && <p className="nota">Cargando usuarios…</p>}

        {(usuarios?.length > 0 || conCorreo) && (
          <form onSubmit={entrar} autoComplete="off" style={{ display: 'grid', gap: 12 }}>
            {!conCorreo ? (
              <label>Usuario
                <select value={elegido?.id ?? ''} required autoComplete="off" name="mimol-usuario"
                  onChange={(e) => elegir(usuarios.find((u) => u.id === e.target.value) ?? null)}>
                  <option value="" disabled>Elige tu nombre…</option>
                  {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                </select>
              </label>
            ) : (
              <label>Correo<input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} required
                autoComplete="off" name="mimol-correo" data-lpignore="true" data-1p-ignore="true" /></label>
            )}
            <CampoClave valor={clave} onCambio={setClave} autoFocus={!!elegido} />
            {error && <div className="error">{error}</div>}
            <button disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
            {conCorreo && usuarios?.length > 0 && (
              <button type="button" className="enlace" onClick={() => { setConCorreo(false); volver(); }}>Elegir de la lista de usuarios</button>
            )}
            {!conCorreo && <button type="button" className="enlace" onClick={() => { setConCorreo(true); volver(); }}>Entrar con correo</button>}
          </form>
        )}
      </div>
    </div>
  );
}

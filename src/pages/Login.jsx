import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../supabase.js';

// Los navegadores ofrecen guardar la contraseña cuando ven un <input type="password">.
// Por eso la clave se escribe en un campo de texto normal que se ve con puntos (•••)
// gracias a -webkit-text-security (Chrome, Edge, Safari y Firefox recientes).
// Si un navegador no lo admite, se usa type="password" con autocomplete="new-password".
const OCULTA_CON_CSS = typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc');
const ULTIMO = 'mimol.ultimoUsuario';
const inicial = (n) => (n || '?').trim().charAt(0).toUpperCase();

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
    });
  }, []);

  function elegir(u) { setElegido(u); setClave(''); setError(''); }
  function volver() { setElegido(null); setClave(''); setError(''); }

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

        {usuarios && !conCorreo && !elegido && (
          <>
            <h2>¿Quién va a entrar?</h2>
            <div className="lista-usuarios">
              {usuarios.map((u) => (
                <button key={u.id} type="button" className={'usuario-entrada' + (u.id === ultimo.current ? ' ultimo' : '')} onClick={() => elegir(u)}>
                  <span className="avatar" aria-hidden="true">{inicial(u.nombre)}</span>
                  <span>{u.nombre}</span>
                </button>
              ))}
            </div>
            <button type="button" className="enlace" onClick={() => setConCorreo(true)}>Entrar con correo</button>
          </>
        )}

        {(elegido || conCorreo) && (
          <form onSubmit={entrar} autoComplete="off" style={{ display: 'grid', gap: 12 }}>
            {elegido && !conCorreo ? (
              <div className="elegido">
                <button type="button" className="sec icono-solo" onClick={volver} title="Elegir otro usuario" aria-label="Elegir otro usuario">
                  <ArrowLeft size={18} aria-hidden="true" />
                </button>
                <span className="avatar" aria-hidden="true">{inicial(elegido.nombre)}</span>
                <strong>{elegido.nombre}</strong>
              </div>
            ) : (
              <label>Correo<input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} required
                autoComplete="off" name="mimol-correo" data-lpignore="true" data-1p-ignore="true" /></label>
            )}
            <CampoClave valor={clave} onCambio={setClave} autoFocus />
            {error && <div className="error">{error}</div>}
            <button disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
            {conCorreo && usuarios?.length > 0 && (
              <button type="button" className="enlace" onClick={() => { setConCorreo(false); volver(); }}>Elegir de la lista de usuarios</button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

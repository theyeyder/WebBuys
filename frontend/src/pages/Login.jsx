import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, LoaderCircle, ShieldAlert, AlertCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

import api from "../services/api.js";
import UsuarioIcon from "../assets/icons/usuario.webp";
import PasswordIcon from "../assets/icons/contraseña.webp";
import OjoOnIcon from "../assets/icons/ojoon.webp";
import OjoOffIcon from "../assets/icons/ojooff.webp";

const CLAVE_BLOQUEO = "webbuys_login_bloqueo_v13";
const normalizar = (valor) => valor.trim().toLowerCase();

function leerBloqueo() {
  try {
    const dato = JSON.parse(sessionStorage.getItem(CLAVE_BLOQUEO) || "null");
    if (dato && typeof dato.usuario === "string" && Number.isFinite(dato.hasta)
        && dato.hasta > Date.now()) return dato;
  } catch { /* El almacenamiento puede estar deshabilitado. */ }
  return null;
}

function guardarBloqueo(dato) {
  try {
    if (dato) sessionStorage.setItem(CLAVE_BLOQUEO, JSON.stringify(dato));
    else sessionStorage.removeItem(CLAVE_BLOQUEO);
  } catch { /* El servidor sigue aplicando el bloqueo. */ }
}

export default function Login() {
  const [bloqueo, setBloqueo] = useState(leerBloqueo);
  const [form, setForm] = useState(() => ({
    usuario: bloqueo?.usuario || "",
    password: "",
  }));
  const [error, setError] = useState("");
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [estadoServidor, setEstadoServidor] = useState("conectando");
  const [validando, setValidando] = useState(false);
  const [ahora, setAhora] = useState(Date.now);
  const enviando = useRef(false);
  const segundos = bloqueo?.usuario === normalizar(form.usuario)
    ? Math.max(0, Math.ceil((bloqueo.hasta - ahora) / 1000)) : 0;
  const bloqueado = segundos > 0;

  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(reloj);
  }, []);

  useEffect(() => {
    if (bloqueo && bloqueo.hasta <= ahora) {
      setBloqueo(null);
      guardarBloqueo(null);
    }
  }, [ahora, bloqueo]);

  useEffect(() => {
    let activo = true;
    let temporizador;
    const controller = new AbortController();
    async function comprobar() {
      setEstadoServidor((anterior) => anterior === "conectado" ? anterior : "conectando");
      try {
        const { data } = await api.get("/auth/estado", {
          timeout: 4000, signal: controller.signal,
        });
        if (activo) setEstadoServidor(data?.status === "OK" ? "conectado" : "desconectado");
      } catch {
        if (activo) setEstadoServidor("desconectado");
      } finally {
        if (activo) temporizador = setTimeout(comprobar, 10000);
      }
    }
    comprobar();
    return () => {
      activo = false;
      clearTimeout(temporizador);
      controller.abort();
    };
  }, []);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (enviando.current || bloqueado || estadoServidor !== "conectado") return;
    enviando.current = true;
    setValidando(true);
    setError("");
    try {
      await login(form);
      guardarBloqueo(null);
      navigate("/");
    } catch (err) {
      const datos = err.response?.data;
      if (err.response?.status === 429 && datos?.codigo === "LOGIN_BLOQUEADO") {
        const espera = Number(datos.reintentarEn);
        if (Number.isFinite(espera) && espera > 0) {
          const instante = Date.now();
          const nuevo = { usuario: normalizar(form.usuario), hasta: instante + espera * 1000 };
          setAhora(instante);
          setBloqueo(nuevo);
          guardarBloqueo(nuevo);
          setForm((anterior) => ({ ...anterior, password: "" }));
        } else setError(datos.message || "Acceso temporalmente bloqueado.");
      } else if (!err.response && err.request) {
        setEstadoServidor("desconectado");
        setError("No fue posible comunicarse con el servidor. Intenta nuevamente.");
      } else {
        setError(datos?.message || err.message || "No fue posible iniciar sesión.");
      }
    } finally {
      enviando.current = false;
      setValidando(false);
    }
  };

  return (
    <main className="login-page spatial-bg">
      <div className="floating-orb orb-one" />
      <div className="floating-orb orb-two" />

      <motion.section
        className="login-hero"
        initial={{ opacity: 0, x: -45, rotateY: -8 }}
        animate={{ opacity: 1, x: 0, rotateY: 0 }}
        transition={{ duration: 0.8 }}
        whileHover={{
          rotateX: 2,
          rotateY: -4,
          scale: 1.01,
        }}
      >
        <div className="hero-glow" />

        <motion.img
          src="/Login.webp"
          alt="WebBuys"
          className="login-hero-image"
          whileHover={{ scale: 1.06 }}
          transition={{ duration: 0.7 }}
        />

        <div className="hero-shine" />
      </motion.section>

      <motion.form
        className="login-card spatial-card"
        onSubmit={handleSubmit}
        autoComplete="off"
        initial={{ opacity: 0, y: 35 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="login-heading">
          <span className="login-tag">ACCESO A WEBBUYS</span>
          <h1>Iniciar sesión</h1>
          <p>Ingresa tus credenciales para acceder al sistema.</p>
        </header>

        {error && !bloqueado && (
          <div className="error" role="alert"><AlertCircle size={18} aria-hidden="true" /><span>{error}</span></div>
        )}
        {bloqueado && (
          <div className="login-bloqueo" role="status">
            <ShieldAlert size={21} aria-hidden="true" />
            <div className="login-bloqueo-texto">
              <strong>Acceso bloqueado temporalmente</strong>
              <span>Vuelve a intentar en:</span>
            </div>
            <b aria-live="off">{String(Math.floor(segundos / 60)).padStart(2, "0")}:{String(segundos % 60).padStart(2, "0")}</b>
          </div>
        )}

        <div className="login-fields">
          <div className="login-field">
            <label htmlFor="login-usuario">
              <img className="login-label-icon" src={UsuarioIcon} alt="" aria-hidden="true" />
              Usuario
            </label>
            <div className="login-input-wrap">
              <input
                id="login-usuario"
                type="text"
                name="usuario"
                disabled={validando}
                required
                autoComplete="off"
                spellCheck="false"
                value={form.usuario}
                onChange={(e) => setForm({ ...form, usuario: e.target.value })}
                placeholder="Ingresar usuario"
              />
            </div>
          </div>
          <div className="login-field">
            <label htmlFor="login-password">
              <img className="login-label-icon" src={PasswordIcon} alt="" aria-hidden="true" />
              Contraseña
            </label>
            <div className="login-input-wrap login-input-password">
              <input
                id="login-password"
                type={mostrarPassword ? "text" : "password"}
                name="password"
                disabled={validando || bloqueado}
                required
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Escribir contraseña"
              />
              <button
                className="login-ojo-btn"
                type="button"
                aria-label={mostrarPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                aria-controls="login-password"
                disabled={validando || bloqueado}
                onClick={() => setMostrarPassword((anterior) => !anterior)}
              >
                <img src={mostrarPassword ? OjoOnIcon : OjoOffIcon} alt="" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <button
          className="primary-btn"
          type="submit"
          disabled={validando || bloqueado || estadoServidor !== "conectado"}
          aria-busy={validando}
        >
          {validando ? <><LoaderCircle className="login-spinner" size={18} aria-hidden="true" /> Validando credenciales...</>
            : <>Iniciar sesión <ArrowRight size={19} aria-hidden="true" /></>}
        </button>

        <footer className="login-footer">
          <div className={`login-servidor login-servidor--${estadoServidor}`} role="status">
            <span className="login-servidor-punto" aria-hidden="true" />
            {estadoServidor === "conectado" ? "Servidor conectado"
              : estadoServidor === "conectando" ? "Conectando al servidor..." : "Servidor desconectado"}
          </div>
          <span className="login-version"><b>© WebBuys. Todos los derechos reservados</b></span>
        </footer>
      </motion.form>
    </main>
  );
}
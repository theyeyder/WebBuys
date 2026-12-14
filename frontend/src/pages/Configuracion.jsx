import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext.jsx";
import { puedeVerModulo } from "../utils/permisosUsuario.js";

import usuariosIcon from "../assets/icons/usuarios.webp";
import empresaIcon from "../assets/icons/empresa.webp";
import rutasIcon from "../assets/icons/rutas.webp";
import numeracionIcon from "../assets/icons/numeracion.webp";
import auditoriaIcon from "../assets/icons/auditoria.webp";
import preferenciasIcon from "../assets/icons/preferencias.webp";
import zonasDespachoIcon from "../assets/icons/zonas-despacho.webp";
import informesIcon from "../assets/icons/informes.webp";


import "../styles/configuracion.css";
import "../styles/configuracion-cabecera.css";
import "../styles/configuracion-retractil.css";

const opciones = [
  {
    nombre: "Usuarios",
    ruta: "/configuracion/usuarios",
    modulo: "usuarios",
    icono: usuariosIcon,
  },
  {
    nombre: "Empresa",
    ruta: "/configuracion/empresa",
    modulo: "empresa",
    icono: empresaIcon,
  },
  {
    nombre: "Rutas",
    ruta: "/configuracion/rutas",
    modulo: "rutas",
    icono: rutasIcon,
  },
  {
    nombre: "Zonas de despacho",
    ruta: "/configuracion/zonas-despacho",
    modulo: "zonas_despacho",
    icono: zonasDespachoIcon,
  },
  {
    nombre: "Numeración",
    ruta: "/configuracion/numeracion",
    modulo: "numeracion",
    icono: numeracionIcon,
  },
  {
    nombre: "Auditoría",
    ruta: "/configuracion/auditoria",
    modulo: "auditoria",
    icono: auditoriaIcon,
  },
  {
    nombre: "Preferencias",
    ruta: "/configuracion/preferencias",
    modulo: "preferencias",
    icono: preferenciasIcon,
  },
  {
    nombre: "Informes",
    ruta: "/configuracion/informes",
    modulo: "configuracion",
    icono: informesIcon,
  },
];

const selectorCabecera = [
  ".usuarios-title-bar", ".empresa-topbar", ".rutas-title-bar",
  ".zonas-title-bar", ".numeracion-header", ".auditoria-header",
  ".preferencias-header", ".informes-page .configuracion-topbar",
].join(", ");

export default function Configuracion() {
  const { usuario } = useAuth();
  const location = useLocation();
  const ruta = location.pathname.replace(/\/+$/, "").toLowerCase();
  const visibles = opciones.filter((opcion) => puedeVerModulo(usuario, opcion.modulo));
  const activa = visibles.find((opcion) => opcion.ruta === ruta);

  useEffect(() => { window.scrollTo(0, 0); }, [ruta]);

  if (ruta === "/configuracion") {
    return <Navigate to={visibles[0]?.ruta || "/sin-acceso"} replace />;
  }
  // Los enlaces de compatibilidad y las rutas denegadas conservan su lógica.
  if (!activa) return <Outlet />;
  return <ConfiguracionRetractil ruta={ruta} opciones={visibles} />;
}

function ConfiguracionRetractil({ ruta, opciones }) {
  const navigate = useNavigate();
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef(null);
  const contenido = useRef(null);
  const alternar = useRef(null);
  const barra = useRef(null);
  const punteroDentro = useRef(false);
  const bloqueoHover = useRef(false);

  // Mantener el mismo panel al cambiar de ruta evita reaperturas por remontaje.
  useLayoutEffect(() => {
    bloqueoHover.current = punteroDentro.current;
    setAbierto(false);
  }, [ruta]);

  function esCursor(event) {
    return window.matchMedia("(min-width: 601px) and (hover: hover)").matches &&
      (event.pointerType === "mouse" || event.pointerType === "pen");
  }

  function entrarBarra(event) {
    if (!esCursor(event)) return;
    punteroDentro.current = true;
    if (!bloqueoHover.current) setAbierto(true);
  }

  function salirBarra(event) {
    if (!esCursor(event)) return;
    punteroDentro.current = false;
    bloqueoHover.current = false;
    // No dejar el foco en una opción que va a quedar oculta.
    if (barra.current?.contains(document.activeElement) && document.activeElement !== alternar.current) {
      alternar.current?.focus({ preventScroll: true });
    }
    setAbierto(false);
  }

  function cerrarBarra() {
    // Si se cierra desde una opción o la flecha, no reabrir hasta salir y volver a entrar.
    bloqueoHover.current = punteroDentro.current;
    setAbierto(false);
  }

  function alternarBarra() {
    if (abierto) cerrarBarra();
    else {
      bloqueoHover.current = false;
      setAbierto(true);
    }
  }

  // Conserva la cabecera original de cada página a todo el ancho de la ventana.
  // Mide su altura real, incluida la cabecera de Rutas cuando sus acciones se ajustan.
  useLayoutEffect(() => {
    const shell = raiz.current;
    const workspace = contenido.current;
    if (!shell || !workspace) return;
    let cabecera;
    const medir = () => {
      if (cabecera) shell.style.setProperty("--wb-cfg-header", `${Math.ceil(cabecera.getBoundingClientRect().height)}px`);
    };
    const resize = new ResizeObserver(medir);
    const detectar = () => {
      const siguiente = workspace.querySelector(selectorCabecera);
      if (siguiente !== cabecera) {
        resize.disconnect();
        cabecera = siguiente;
        if (cabecera) resize.observe(cabecera);
      }
      medir();
    };
    detectar();
    const mutation = new MutationObserver(detectar);
    mutation.observe(workspace, { childList: true, subtree: true });
    window.addEventListener("resize", medir);
    return () => {
      resize.disconnect();
      mutation.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, [ruta]);

  function seleccionar(opcion) {
    cerrarBarra();
    alternar.current?.focus({ preventScroll: true });
    if (opcion.ruta !== ruta) navigate(opcion.ruta);
  }

  return (
    <div ref={raiz} className={`wb-cfg-retractil${abierto ? " wb-cfg-retractil--abierto" : ""}`}>
      <aside ref={barra} className="wb-cfg-barra" aria-label="Configuración"
        onPointerEnter={entrarBarra}
        onPointerLeave={salirBarra}
        onKeyDown={(event) => {
          if (abierto && event.key === "Escape") {
            event.stopPropagation(); cerrarBarra();
            alternar.current?.focus({ preventScroll: true });
          }
        }}>
        <div className="wb-cfg-barra-interior">
          <div className="wb-cfg-barra-titulo">
            {abierto && <span>CONFIGURACIÓN</span>}
            <button ref={alternar} type="button" className="wb-cfg-alternar"
              aria-label={abierto ? "Ocultar submódulos" : "Mostrar submódulos"}
              aria-expanded={abierto} aria-controls="wb-cfg-submodulos"
              title={abierto ? "Ocultar submódulos" : "Mostrar submódulos"}
              onClick={alternarBarra}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={abierto ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
              </svg>
            </button>
          </div>
          <nav id="wb-cfg-submodulos" className="wb-cfg-submodulos" hidden={!abierto} aria-label="Submódulos de configuración">
            {opciones.map((opcion) => (
              <button key={opcion.ruta} type="button" className={`wb-cfg-submodulo${opcion.ruta === ruta ? " wb-cfg-submodulo--activo" : ""}`}
                aria-current={opcion.ruta === ruta ? "page" : undefined}
                onClick={() => seleccionar(opcion)}>
                <img src={opcion.icono} alt="" />
                <span>{opcion.nombre}</span>
              </button>
            ))}
          </nav>
        </div>
      </aside>
      <div ref={contenido} className="wb-cfg-contenido"><Outlet /></div>
    </div>
  );
}

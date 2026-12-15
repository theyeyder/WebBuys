import { useAuth } from "../context/AuthContext.jsx";
import {
  Component,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";

import useAutoRefresh
  from "../hooks/useAutoRefresh.js";

import Toast
  from "../components/Toast.jsx";

import ModulosMenu
  from "../components/ModulosMenu.jsx";

import {
  listarFacturas,
  listarEntregasFacturables,
  crearFactura,
  anularFactura,
  revertirFactura,
} from "../services/factura.service.js";

import {
  imprimirFactura,
} from "../utils/facturaImpresion.js";

import { obtenerVistaPreviaFacturacion } from "../services/auxiliares.service.js";
import "../styles/facturacion.css";


/* =========================================
   MONEDA
========================================= */

function moneda(valor) {

  return new Intl.NumberFormat(
    "es-CO",
    {
      style: "currency",
      currency: "COP",
      maximumFractionDigits: 0,
    }
  ).format(
    Number(
      valor ||
      0
    )
  );

}


/* =========================================
   FECHA
========================================= */

function fechaColombia(valor) {

  if (!valor) {
    return "-";
  }


  return new Date(
    valor
  ).toLocaleDateString(
    "es-CO"
  );

}


/* =========================================
   NOMBRE DEL PERSONAL
========================================= */

function obtenerNombrePersonal(
  persona
) {

  if (!persona) {
    return "Sin asignar";
  }


  if (
    typeof persona ===
    "string"
  ) {
    return persona;
  }


  return (
    [
      persona.nombres,
      persona.apellidos,
    ]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    persona.nombre ||
    persona.nombreCompleto ||
    persona.codigo ||
    "Sin asignar"
  );

}


/* =========================================
   ID DE REFERENCIA
========================================= */

function idReferencia(
  valor
) {

  if (!valor) {
    return "";
  }


  if (
    typeof valor ===
    "string"
  ) {
    return valor;
  }


  return String(
    valor._id ||
    ""
  );

}


/* =========================================
   CANTIDAD FINAL FACTURABLE
========================================= */

function cantidadFacturableItem(
  item
) {

  if (
    item.tipoVenta ===
    "Peso"
  ) {

    return {
      cantidad:
        Number(
          item.pesoReal ||
          0
        ),

      unidad:
        "KG",
    };

  }


  return {
    cantidad:
      Number(
        item.cantidadReal ??
        item.cantidadSolicitada ??
        0
      ),

    unidad:
      item.unidad ||
      "",
  };

}


/* =========================================
   COMPONENTE
========================================= */

function pedidoDeFactura(factura) {
  return factura.pedidoCodigo || factura.entrega?.pedidoCodigo || factura.pedido?.codigo || "-";
}

function clienteDeFactura(factura) {
  return factura.clienteNombre || factura.cliente?.nombre || "-";
}

function normalizarBusqueda(valor) {
  return String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function fechaFiltro(valor) {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
}

/* Calendario local de Facturación. Mantiene el valor YYYY-MM-DD de los filtros. */
const mesesFactura = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const diasFactura = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const diasFacturaLargos = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const fechaLargaFactura = new Intl.DateTimeFormat("es-CO", { dateStyle: "full" });

function diaCalendarioFactura(valor) {
  if (valor) {
    const [a, m, d] = valor.split("-").map(Number);
    const fecha = new Date(a, m - 1, d, 12);
    if (!Number.isNaN(fecha.getTime())) return fecha;
  }
  const hoy = new Date();
  hoy.setHours(12, 0, 0, 0);
  return hoy;
}

function fechaCambiadaFactura(fecha, anio, mes) {
  const ultimo = new Date(anio, mes + 1, 0, 12).getDate();
  return new Date(anio, mes, Math.min(fecha.getDate(), ultimo), 12);
}

class CalendarioFactura extends Component {
  constructor(props) {
    super(props);
    this.state = { abierto: false, dia: diaCalendarioFactura(props.valor), posicion: null };
  }

  componentDidUpdate(prevProps, prevState) {
    if (this.state.abierto && !prevState.abierto) {
      document.addEventListener("pointerdown", this.fuera, true);
      document.addEventListener("focusin", this.fuera);
      window.addEventListener("resize", this.ubicar);
      window.addEventListener("scroll", this.alDesplazar, true);
      this.ubicar(() => this.enfocarDia());
    } else if (!this.state.abierto && prevState.abierto) {
      this.quitarEventos();
    }
  }

  componentWillUnmount() { this.quitarEventos(); }

  quitarEventos = () => {
    document.removeEventListener("pointerdown", this.fuera, true);
    document.removeEventListener("focusin", this.fuera);
    window.removeEventListener("resize", this.ubicar);
    window.removeEventListener("scroll", this.alDesplazar, true);
  };

  fuera = (e) => {
    if (!this.boton?.contains(e.target) && !this.panel?.contains(e.target)) this.cerrar(false);
  };

  alDesplazar = (e) => {
    if (!(e.target instanceof Node) || !this.panel?.contains(e.target)) this.ubicar();
  };

  ubicar = (callback) => {
    if (!this.state.abierto || !this.boton || !this.panel) return;
    const rect = this.boton.getBoundingClientRect();
    const margen = 8;
    const ancho = Math.min(320, window.innerWidth - margen * 2);
    const alto = this.panel.scrollHeight + 2;
    const abajo = window.innerHeight - rect.bottom - margen - 6;
    const arriba = rect.top - margen - 6;
    if (rect.bottom < 0 || rect.top > window.innerHeight) { this.cerrar(false); return; }
    const haciaArriba = abajo < alto && arriba > abajo;
    const maxHeight = Math.max(0, haciaArriba ? arriba : abajo);
    const top = haciaArriba ? Math.max(margen, rect.top - 6 - Math.min(alto, maxHeight)) : rect.bottom + 6;
    const left = Math.max(margen, Math.min(rect.left, window.innerWidth - ancho - margen));
    this.setState({ posicion: { top, left, width: ancho, maxHeight, visibility: "visible" } }, typeof callback === "function" ? callback : undefined);
  };

  abrir = () => this.setState({ abierto: true, dia: diaCalendarioFactura(this.props.valor), posicion: null });

  cerrar = (devolverFoco = true) => {
    if (!this.state.abierto) return;
    this.setState({ abierto: false, posicion: null }, () => { if (devolverFoco) this.boton?.focus(); });
  };

  elegir = (valor) => {
    this.props.onChange(valor);
    this.cerrar();
  };

  enfocarDia = () => {
    this.panel?.querySelector(`[data-dia="${fechaFiltro(this.state.dia)}"]`)?.focus({ preventScroll: true });
  };

  moverMes = (delta) => {
    this.setState(({ dia }) => ({ dia: fechaCambiadaFactura(dia, dia.getFullYear(), dia.getMonth() + delta) }));
  };

  tecladoDia = (e) => {
    const dia = this.state.dia;
    let nuevo = new Date(dia);
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (delta) nuevo.setDate(nuevo.getDate() + delta);
    else if (e.key === "Home") nuevo.setDate(nuevo.getDate() - (nuevo.getDay() + 6) % 7);
    else if (e.key === "End") nuevo.setDate(nuevo.getDate() + 6 - (nuevo.getDay() + 6) % 7);
    else if (e.key === "PageUp" || e.key === "PageDown") {
      const paso = e.key === "PageUp" ? -1 : 1;
      nuevo = fechaCambiadaFactura(dia, dia.getFullYear() + (e.shiftKey ? paso : 0), dia.getMonth() + (e.shiftKey ? 0 : paso));
    } else return;
    e.preventDefault();
    if (nuevo.getFullYear() < 1900 || nuevo.getFullYear() > 2100) return;
    this.setState({ dia: nuevo }, this.enfocarDia);
  };

  tecladoPanel = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.cerrar(); }
    if (e.key === "Tab") {
      const controles = Array.from(this.panel.querySelectorAll("button:not([disabled]), select")).filter(n => n.tabIndex >= 0);
      if ((e.shiftKey && e.target === controles[0]) || (!e.shiftKey && e.target === controles[controles.length - 1])) {
        e.preventDefault(); this.cerrar();
      }
    }
  };

  render() {
    const { etiqueta, valor } = this.props;
    const { abierto, dia, posicion } = this.state;
    const id = `facturacion-calendario-${etiqueta.toLowerCase()}`;
    const anio = dia.getFullYear();
    const mes = dia.getMonth();
    const inicio = new Date(anio, mes, 1, 12);
    inicio.setDate(1 - (inicio.getDay() + 6) % 7);
    const hoy = fechaFiltro(new Date());
    const texto = valor ? valor.split("-").reverse().join("/") : "dd/mm/aaaa";
    return <div className="facturacion-calendario-campo">
      <span id={`${id}-etiqueta`}>{etiqueta}</span>
      <button type="button" ref={n => { this.boton = n; }} className={`facturacion-calendario-trigger${abierto ? " abierto" : ""}${valor ? " con-fecha" : ""}`} aria-label={`${etiqueta}: ${valor ? texto : "seleccionar fecha"}`} aria-haspopup="dialog" aria-expanded={abierto} aria-controls={abierto ? id : undefined} onClick={() => abierto ? this.cerrar() : this.abrir()} onKeyDown={e => { if (!abierto && e.key === "ArrowDown") { e.preventDefault(); this.abrir(); } }}>
        <span>{texto}</span><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18M8 14h2m4 0h2m-8 3h2"/></svg>
      </button>
      {abierto && createPortal(<div id={id} ref={n => { this.panel = n; }} role="dialog" aria-label={`Seleccionar fecha ${etiqueta.toLowerCase()}`} className="facturacion-calendario-popover" style={posicion || { top: 0, left: 0, width: 320, visibility: "hidden" }} onKeyDown={this.tecladoPanel}>
        <div className="facturacion-calendario-cabecera">
          <div className="facturacion-calendario-titulo"><span>FECHA {etiqueta.toUpperCase()}</span><strong>{mesesFactura[mes]} {anio}</strong></div>
          <button type="button" className="facturacion-calendario-cerrar" aria-label="Cerrar calendario" onClick={() => this.cerrar()}>×</button>
          <div className="facturacion-calendario-navegacion">
            <button type="button" aria-label="Mes anterior" disabled={anio === 1900 && mes === 0} onClick={() => this.moverMes(-1)}>‹</button>
            <select aria-label="Mes" value={mes} onChange={e => this.setState({ dia: fechaCambiadaFactura(dia, anio, Number(e.target.value)) })}>{mesesFactura.map((m, i) => <option key={m} value={i}>{m}</option>)}</select>
            <select aria-label="Año" value={anio} onChange={e => this.setState({ dia: fechaCambiadaFactura(dia, Number(e.target.value), mes) })}>{Array.from({ length: 201 }, (_, i) => 1900 + i).map(a => <option key={a} value={a}>{a}</option>)}</select>
            <button type="button" aria-label="Mes siguiente" disabled={anio === 2100 && mes === 11} onClick={() => this.moverMes(1)}>›</button>
          </div>
        </div>
        <div className="facturacion-calendario-cuerpo">
          <div className="facturacion-calendario-semana" aria-hidden="true">{diasFactura.map((d, i) => <span key={d} title={diasFacturaLargos[i]}>{d}</span>)}</div>
          <div className="facturacion-calendario-dias">
            {Array.from({ length: 42 }, (_, i) => {
              const f = new Date(inicio); f.setDate(inicio.getDate() + i);
              const iso = fechaFiltro(f);
              const clases = ["facturacion-calendario-dia", f.getMonth() !== mes && "otro-mes", iso === hoy && "hoy", iso === valor && "seleccionado"].filter(Boolean).join(" ");
              return <button type="button" key={iso} data-dia={iso} className={clases} disabled={f.getFullYear() < 1900 || f.getFullYear() > 2100} aria-label={fechaLargaFactura.format(f)} aria-pressed={iso === valor} aria-current={iso === hoy ? "date" : undefined} tabIndex={iso === fechaFiltro(dia) ? 0 : -1} onFocus={() => { if (iso !== fechaFiltro(this.state.dia) && f.getMonth() === mes) this.setState({ dia: f }); }} onKeyDown={this.tecladoDia} onClick={() => this.elegir(iso)}>{f.getDate()}</button>;
            })}
          </div>
          <div className="facturacion-calendario-leyenda"><span><i/> Hoy</span><span><i/> Seleccionada</span></div>
        </div>
        <div className="facturacion-calendario-pie"><button type="button" onClick={() => this.elegir("")}>Limpiar</button><button type="button" onClick={() => this.elegir(hoy)}>Hoy</button></div>
      </div>, document.body)}
    </div>;
  }
}

export default function Facturacion() {
  const { usuario } = useAuth();
  const puedeImprimirFactura = usuario?.rol === "Administrador" || usuario?.permisos?.facturacion?.imprimir === true;
  const [vista, setVista] = useState("facturas");
  const [busquedaFactura, setBusquedaFactura] = useState("");
  const [estadoFactura, setEstadoFactura] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const [facturaId, setFacturaId] = useState(null);
  const [mostrarDetalle, setMostrarDetalle] = useState(false);
  const [detalleEntrega, setDetalleEntrega] = useState(null);
  const [errorDetalle, setErrorDetalle] = useState("");

  const [
    facturas,
    setFacturas,
  ] = useState([]);


  const [
    entregas,
    setEntregas,
  ] = useState([]);


  const [
    entregaSeleccionada,
    setEntregaSeleccionada,
  ] = useState(null);


  const [
    filtro,
    setFiltro,
  ] = useState("");


  const [
    cargando,
    setCargando,
  ] = useState(true);


  const [
    generando,
    setGenerando,
  ] = useState(false);


  const [
    generandoMultiples,
    setGenerandoMultiples,
  ] = useState(false);


  const [
    entregasSeleccionadas,
    setEntregasSeleccionadas,
  ] = useState([]);


  const [
    procesandoFactura,
    setProcesandoFactura,
  ] = useState(null);


  const [
    mensaje,
    setMensaje,
  ] = useState("");


  const [
    tipoMensaje,
    setTipoMensaje,
  ] = useState("info");


  /* =========================================
     CARGAR DATOS
  ========================================= */

  async function cargarDatos() {

    try {

      setCargando(
        true
      );


      const [
        dataEntregas,
        dataFacturas,
      ] =
        await Promise.all([

          listarEntregasFacturables(),

          listarFacturas(),

        ]);


      const listaEntregas =
        Array.isArray(
          dataEntregas
        )
          ? dataEntregas
          : dataEntregas?.entregas ||
            dataEntregas?.data ||
            [];


      const listaFacturas =
        Array.isArray(
          dataFacturas
        )
          ? dataFacturas
          : dataFacturas?.facturas ||
            dataFacturas?.data ||
            [];


      setEntregas(
        listaEntregas
      );


      setFacturas(
        listaFacturas
      );


    } catch (error) {

      console.error(
        "Error cargando facturación:",
        error
      );


      setMensaje(
        error?.response?.data?.mensaje ||
        "No fue posible cargar el módulo de facturación."
      );


      setTipoMensaje(
        "error"
      );


    } finally {

      setCargando(
        false
      );

    }

  }


  useEffect(
    () => {

      cargarDatos();

    },
    []
  );


  useAutoRefresh(
    () => cargarDatos(),
    {
      intervalMs: 0,
    }
  );


  /* =========================================
     CERRAR TOAST
  ========================================= */

  useEffect(
    () => {

      if (!mensaje) {
        return undefined;
      }


      const timer =
        setTimeout(
          () =>
            setMensaje(
              ""
            ),
          3000
        );


      return () =>
        clearTimeout(
          timer
        );

    },
    [
      mensaje,
    ]
  );


  /* =========================================
     ENTREGAS BLOQUEADAS POR FACTURA
  ========================================= */

  const referenciasFacturadas =
    useMemo(
      () => {

        const entregasFacturadas =
          new Set();


        const pedidosFacturados =
          new Set();


        facturas

          /*
            BLOQUEA CUANDO:
            - factura activa
            - factura anulada sin Revertir

            PERMITE NUEVAMENTE:
            - factura Anulada + fechaReversion
          */

          .filter(
            (factura) =>
              factura.estado !==
                "Anulada" ||
              !factura.fechaReversion
          )

          .forEach(
            (factura) => {

              const entregaId =
                idReferencia(
                  factura.entrega
                );


              const pedidoId =
                idReferencia(
                  factura.pedido
                );


              if (entregaId) {

                entregasFacturadas.add(
                  entregaId
                );

              }


              if (pedidoId) {

                pedidosFacturados.add(
                  pedidoId
                );

              }

            }
          );


        return {
          entregasFacturadas,
          pedidosFacturados,
        };

      },
      [
        facturas,
      ]
    );


  /* =========================================
     ENTREGAS DISPONIBLES PARA FACTURAR
  ========================================= */

  const entregasDisponibles =
    useMemo(
      () => {

        return entregas.filter(
          (entrega) => {

            if (
              entrega.estado !==
              "Entregado"
            ) {
              return false;
            }


            const entregaId =
              idReferencia(
                entrega
              );


            const pedidoId =
              idReferencia(
                entrega.pedido
              );


            return (
              !referenciasFacturadas
                .entregasFacturadas
                .has(
                  entregaId
                ) &&
              !referenciasFacturadas
                .pedidosFacturados
                .has(
                  pedidoId
                )
            );

          }
        );

      },
      [
        entregas,
        referenciasFacturadas,
      ]
    );


  useEffect(
    () => {

      const disponibles =
        new Set(
          entregasDisponibles.map(
            (entrega) =>
              entrega._id
          )
        );


      setEntregasSeleccionadas(
        (actuales) =>
          actuales.filter(
            (id) =>
              disponibles.has(
                id
              )
          )
      );

    },
    [
      entregasDisponibles,
    ]
  );


  /* =========================================
     FILTRAR ENTREGAS
  ========================================= */

  const entregasFiltradas =
    useMemo(
      () => {

        const texto =
          filtro
            .trim()
            .toLowerCase();


        if (!texto) {

          return entregasDisponibles;

        }


        return entregasDisponibles.filter(
          (entrega) => {

            const valores = [

              entrega.pedidoCodigo,

              entrega.clienteCodigo,

              entrega.clienteNombre,

              entrega.cliente
                ?.documento,

              entrega.clienteTelefono,

              entrega.rutaNombre,

              entrega.zonaDespachoNombre,

              entrega.total,
              entrega.carteraCodigo,
              entrega.facturaCorreccionCodigo,
              entrega.creditoPagado ? "Crédito pagado" : entrega.metodoPago,

            ];


            return valores.some(
              (valor) =>
                String(
                  valor ||
                  ""
                )
                  .toLowerCase()
                  .includes(
                    texto
                  )
            );

          }
        );

      },
      [
        entregasDisponibles,
        filtro,
      ]
    );


  /* =========================================
     CONSULTA DE FACTURAS
  ========================================= */
  const indicadores = useMemo(() => {
    const anuladas = facturas.filter(f => f.estado === "Anulada").length;
    return {
      anuladas,
      emitidas: facturas.length - anuladas,
      total: facturas.filter(f => f.estado !== "Anulada").reduce((suma, f) => suma + Number(f.total || 0), 0),
    };
  }, [facturas]);

  const rangoInvalido = Boolean(desde && hasta && desde > hasta);
  const facturasFiltradas = useMemo(() => {
    if (rangoInvalido) return [];
    const texto = normalizarBusqueda(busquedaFactura);
    return facturas.filter(f => {
      const estado = f.estado || "Emitida";
      const fecha = fechaFiltro(f.createdAt);
      if (estadoFactura && estado !== estadoFactura) return false;
      if (desde && (!fecha || fecha < desde)) return false;
      if (hasta && (!fecha || fecha > hasta)) return false;
      return !texto || [f.codigo, pedidoDeFactura(f), clienteDeFactura(f), f.clienteDocumento, f.cliente?.documento, f.cliente?.codigo].some(v => normalizarBusqueda(v).includes(texto));
    });
  }, [facturas, busquedaFactura, estadoFactura, desde, hasta, rangoInvalido]);
  const totalPaginas = Math.max(1, Math.ceil(facturasFiltradas.length / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);
  const facturasVisibles = facturasFiltradas.slice((paginaActual - 1) * porPagina, paginaActual * porPagina);
  const facturaSeleccionada = facturasFiltradas.find(f => f._id === facturaId) || null;
  const entregaIdActual = entregaSeleccionada?._id;
  const entregaVista = detalleEntrega?._id === entregaIdActual ? detalleEntrega : null;

  useEffect(() => {
    if (pagina > totalPaginas) setPagina(totalPaginas);
  }, [pagina, totalPaginas]);

  useEffect(() => {
    if (entregaIdActual && !entregasDisponibles.some(e => e._id === entregaIdActual)) {
      setEntregaSeleccionada(null);
    }
  }, [entregasDisponibles, entregaIdActual]);

  useEffect(() => {
    let vigente = true;
    setDetalleEntrega(null);
    setErrorDetalle("");
    if (entregaIdActual) {
      obtenerVistaPreviaFacturacion(entregaIdActual).then(data => {
        if (!data || data._id !== entregaIdActual) throw new Error("Detalle de entrega no disponible");
        if (vigente) setDetalleEntrega(data);
      }).catch(() => {
        if (vigente) setErrorDetalle("No se pudo consultar el detalle de la entrega. Los valores definitivos se registran en el servidor al facturar.");
      });
    }
    return () => { vigente = false; };
  }, [entregaIdActual]);

  function cerrarFactura() {
    setFacturaId(null);
    setMostrarDetalle(false);
  }

  function cambiarFiltro(setter, valor) {
    setter(valor);
    setPagina(1);
    cerrarFactura();
  }

  function limpiarFiltrosFactura() {
    setBusquedaFactura("");
    setEstadoFactura("");
    setDesde("");
    setHasta("");
    setPagina(1);
    cerrarFactura();
  }

  function cambiarVista(nuevaVista) {
    setVista(nuevaVista);
    cerrarFactura();
    if (nuevaVista === "entregas") cargarDatos();
  }

  function mostrarFacturasCreadas(creadas) {
    if (!creadas.length) return;
    setFacturas(actuales => [...creadas.slice().reverse(), ...actuales.filter(f => !creadas.some(nueva => nueva._id === f._id))]);
    limpiarFiltrosFactura();
    setVista("facturas");
    if (creadas.length === 1) setFacturaId(creadas[0]._id);
  }

  /* =========================================
     SELECCIONAR ENTREGA
  ========================================= */

  function seleccionarEntrega(
    entrega
  ) {

    setEntregaSeleccionada(
      entrega
    );

  }


  /* =========================================
     SELECCIÓN MÚLTIPLE
  ========================================= */

  function alternarEntregaMultiple(
    entregaId
  ) {

    setEntregasSeleccionadas(
      (actuales) => {

        if (
          actuales.includes(
            entregaId
          )
        ) {

          return actuales.filter(
            (id) =>
              id !==
              entregaId
          );

        }


        return [
          ...actuales,
          entregaId,
        ];

      }
    );

  }


  function seleccionarTodasVisibles() {

    const ids =
      entregasFiltradas.map(
        (entrega) =>
          entrega._id
      );


    setEntregasSeleccionadas(
      ids
    );

  }


  function limpiarSeleccionMultiple() {

    setEntregasSeleccionadas(
      []
    );

  }


  /* =========================================
     GENERAR FACTURA
  ========================================= */

  async function generarFactura() {

    if (
      !entregaSeleccionada
    ) {

      setMensaje(
        "Seleccione primero una entrega finalizada."
      );

      setTipoMensaje(
        "info"
      );

      return;

    }


    if (
      entregaSeleccionada.estado !==
      "Entregado"
    ) {

      setMensaje(
        "Solo se pueden facturar entregas con estado Entregado."
      );

      setTipoMensaje(
        "error"
      );

      return;

    }


    const entregaId =
      idReferencia(
        entregaSeleccionada
      );


    const pedidoId =
      idReferencia(
        entregaSeleccionada
          .pedido
      );


    if (
      referenciasFacturadas
        .entregasFacturadas
        .has(
          entregaId
        ) ||
      referenciasFacturadas
        .pedidosFacturados
        .has(
          pedidoId
        )
    ) {

      setMensaje(
        "Esta entrega ya tiene una factura generada."
      );

      setTipoMensaje(
        "info"
      );

      return;

    }


    const confirmar =
      window.confirm(
        entregaSeleccionada.facturaCorreccionCodigo
          ? `¿Deseas corregir la factura ${entregaSeleccionada.facturaCorreccionCodigo} con los datos definitivos de la entrega? Se conservará el consecutivo.`
          : `¿Deseas generar la factura de la entrega del pedido ${entregaSeleccionada.pedidoCodigo}?`
      );


    if (!confirmar) {
      return;
    }


    try {

      setGenerando(
        true
      );


      const resultado = await crearFactura({
        entrega: entregaSeleccionada._id,
      });
      if (resultado?.factura?._id) mostrarFacturasCreadas([resultado.factura]);
      else { limpiarFiltrosFactura(); setVista("facturas"); }


      setMensaje(
        resultado?.mensaje || "Factura generada correctamente."
      );


      setTipoMensaje(
        "success"
      );


      setEntregaSeleccionada(
        null
      );


      await cargarDatos();


    } catch (error) {

      console.error(
        "Error generando factura:",
        error
      );


      setMensaje(
        error?.response?.data?.mensaje ||
        "No fue posible generar la factura."
      );


      setTipoMensaje(
        "error"
      );


    } finally {

      setGenerando(
        false
      );

    }

  }


  /* =========================================
     GENERAR FACTURAS MÚLTIPLES
  ========================================= */

  async function generarFacturasMultiples() {

    const seleccionadas =
      entregasDisponibles.filter(
        (entrega) =>
          entregasSeleccionadas.includes(
            entrega._id
          )
      );


    if (
      seleccionadas.length ===
      0
    ) {

      setMensaje(
        "Seleccione al menos una entrega para generar facturas múltiples."
      );

      setTipoMensaje(
        "info"
      );

      return;

    }


    const confirmar =
      window.confirm(
        `¿Deseas procesar ${seleccionadas.length} factura(s)?\n\nLas facturas revertidas conservarán su consecutivo. Solo las entregas sin factura recibirán uno nuevo.`
      );


    if (!confirmar) {
      return;
    }


    try {

      setGenerandoMultiples(
        true
      );


      let creadas = 0;
      const nuevasFacturas = [];


      const errores =
        [];


      for (
        const entrega
        of seleccionadas
      ) {

        try {

          const resultado = await crearFactura({ entrega: entrega._id });
          if (resultado?.factura?._id) nuevasFacturas.push(resultado.factura);


          creadas +=
            1;


        } catch (error) {

          errores.push({
            codigo:
              entrega.pedidoCodigo ||
              "Entrega",

            mensaje:
              error?.response?.data?.mensaje ||
              "No fue posible generar la factura.",
          });

        }

      }


      if (
        errores.length ===
        0
      ) {

        setMensaje(
          `${creadas} factura(s) generada(s) o corregida(s) correctamente.`
        );

        setTipoMensaje(
          "success"
        );


      } else if (
        creadas >
        0
      ) {

        setMensaje(
          `${creadas} factura(s) procesada(s). ${errores.length} no pudieron procesarse.`
        );

        setTipoMensaje(
          "info"
        );


      } else {

        setMensaje(
          errores[0]?.mensaje ||
          "No fue posible generar las facturas seleccionadas."
        );

        setTipoMensaje(
          "error"
        );

      }


      setEntregasSeleccionadas([]);
      setEntregaSeleccionada(null);
      if (creadas > 0) {
        if (nuevasFacturas.length) mostrarFacturasCreadas(nuevasFacturas);
        else { limpiarFiltrosFactura(); setVista("facturas"); }
      }
      await cargarDatos();


    } finally {

      setGenerandoMultiples(
        false
      );

    }

  }


  /* =========================================
     ANULAR FACTURA
  ========================================= */

  async function manejarAnularFactura(
    factura
  ) {

    const motivo =
      window.prompt(
        `Indique el motivo de anulación de la factura ${factura.codigo}:`
      );


    if (
      motivo ===
      null
    ) {
      return;
    }


    if (
      !motivo.trim()
    ) {

      setMensaje(
        "Debe indicar el motivo de anulación."
      );

      setTipoMensaje(
        "error"
      );

      return;

    }


    try {

      setProcesandoFactura(
        factura._id
      );


      const resultado = await anularFactura(factura._id, motivo.trim());
      if (resultado?.factura?._id) setFacturas(actuales => actuales.map(f => f._id === factura._id ? resultado.factura : f));


      setMensaje(
        `Factura ${factura.codigo} anulada correctamente.`
      );

      setTipoMensaje(
        "success"
      );


      await cargarDatos();


    } catch (error) {

      console.error(
        "Error anulando factura:",
        error
      );


      setMensaje(
        error?.response?.data?.mensaje ||
        "No fue posible anular la factura."
      );

      setTipoMensaje(
        "error"
      );


    } finally {

      setProcesandoFactura(
        null
      );

    }

  }


  /* =========================================
     REVERTIR FACTURA
  ========================================= */

  async function manejarRevertirFactura(
    factura
  ) {

    const pedidoCodigo =
      factura.entrega
        ?.pedidoCodigo ||
      factura.pedido
        ?.codigo ||
      factura.pedidoCodigo ||
      "";


    const confirmar =
      window.confirm(
        `¿Deseas habilitar la corrección del pedido ${pedidoCodigo}?\n\nLa factura ${factura.codigo} continuará anulada hasta volver a facturar la entrega finalizada. Se conservará el consecutivo de la última factura del pedido.`
      );


    if (!confirmar) {
      return;
    }


    try {

      setProcesandoFactura(
        factura._id
      );


      const resultado = await revertirFactura(factura._id);
      if (resultado?.factura?._id) setFacturas(actuales => actuales.map(f => f._id === factura._id ? resultado.factura : f));


      setMensaje(
        resultado?.mensaje || `La entrega del pedido ${pedidoCodigo} quedó habilitada para corregir su factura.`
      );

      setTipoMensaje(
        "success"
      );


      await cargarDatos();


    } catch (error) {

      console.error(
        "Error revirtiendo factura:",
        error
      );


      setMensaje(
        error?.response?.data?.mensaje ||
        "No fue posible revertir la factura."
      );

      setTipoMensaje(
        "error"
      );


    } finally {

      setProcesandoFactura(
        null
      );

    }

  }


  /* =========================================
     RENDER
  ========================================= */

  return (

    <section className="facturacion-page">


      {/* CABECERA */}

      <header className="facturacion-header">

        <div className="facturacion-header-left">

          <ModulosMenu />

          <h1>
            Facturación
          </h1>

        </div>

      </header>


      <main className="facturacion-content">


        <div className="facturacion-indicadores" aria-label="Resumen general de facturación">
          <div><span>Entregas por facturar</span><strong>{entregasDisponibles.length}</strong></div>
          <div><span>Facturas generadas</span><strong>{facturas.length}</strong><small>{indicadores.emitidas} vigentes</small></div>
          <div><span>Total facturado vigente</span><strong>{moneda(indicadores.total)}</strong><small>Excluye anuladas</small></div>
          <div className="facturacion-indicador-anuladas"><span>Facturas anuladas</span><strong>{indicadores.anuladas}</strong></div>
        </div>
        <nav className="facturacion-vistas" aria-label="Secciones de facturación">
          <button type="button" aria-pressed={vista === "facturas"} className={vista === "facturas" ? "activa" : ""} onClick={() => cambiarVista("facturas")}>Facturas generadas <span>{facturas.length}</span></button>
          <button type="button" aria-pressed={vista === "entregas"} className={vista === "entregas" ? "activa" : ""} onClick={() => cambiarVista("entregas")}>Entregas para facturar <span>{entregasDisponibles.length}</span></button>
        </nav>
        {vista === "entregas" && <>
        {/* BARRA DE ACCIONES */}

        <div className="facturacion-actions-bar">

          <div>

            <h2>
              Entregas para facturar
            </h2>

            <p>
              La factura es opcional. Aparecen entregas finalizadas de contado y créditos pagados completamente.
            </p>

          </div>


          <div className="facturacion-actions-buttons">

            <button
              type="button"
              className="facturacion-generar-multiple-btn"
              disabled={
                entregasSeleccionadas.length ===
                  0 ||
                generandoMultiples ||
                generando
              }
              onClick={
                generarFacturasMultiples
              }
            >

              <span className="facturacion-btn-icon">
                ▦
              </span>

              {generandoMultiples
                ? "Generando..."
                : `Generar múltiples (${entregasSeleccionadas.length})`}

            </button>


            <button
              type="button"
              className="facturacion-generar-btn"
              disabled={
                !entregaSeleccionada ||
                !entregasDisponibles.some(e => e._id === entregaSeleccionada._id) ||
                generando ||
                generandoMultiples
              }
              onClick={
                generarFactura
              }
            >

              <span className="facturacion-btn-icon">
                +
              </span>

              {generando
                ? "Generando..."
                : entregaSeleccionada?.facturaCorreccionCodigo
                  ? `Corregir ${entregaSeleccionada.facturaCorreccionCodigo}`
                  : "Generar factura"}

            </button>

          </div>

        </div>


        <div className={`facturacion-layout ${entregasDisponibles.length === 0 ? "facturacion-layout-vacio" : ""}`}>


          {/* ENTREGAS FINALIZADAS */}

          <section className="facturacion-panel facturacion-pedidos-panel">

            <div className="facturacion-panel-header facturacion-pendientes-header">

              <div>

                <h3>
                  Entregas finalizadas
                </h3>

                <span>
                  {
                    entregasDisponibles.length
                  } sin factura
                </span>

              </div>


              <div className="facturacion-selection-tools">

                <button
                  type="button"
                  className="facturacion-selection-btn"
                  onClick={
                    seleccionarTodasVisibles
                  }
                  disabled={
                    entregasFiltradas.length ===
                    0
                  }
                >
                  Seleccionar todas
                </button>


                {entregasSeleccionadas.length >
                  0 && (

                  <button
                    type="button"
                    className="facturacion-selection-btn facturacion-selection-clear"
                    onClick={
                      limpiarSeleccionMultiple
                    }
                  >
                    Limpiar
                  </button>

                )}

              </div>

            </div>


            <div className="facturacion-search">

              <input
                type="search"
                value={
                  filtro
                }
                onChange={
                  (event) =>
                    setFiltro(
                      event.target.value
                    )
                }
                placeholder="Buscar pedido, cliente, documento o ruta..."
              />

            </div>


            <div className="facturacion-selection-summary">

              <span>
                {
                  entregasSeleccionadas.length
                } seleccionada(s)
              </span>

              <strong>
                {
                  entregasFiltradas.length
                } visible(s)
              </strong>

            </div>


            <div className="facturacion-pedidos-list">

              {cargando ? (

                <div className="facturacion-empty">
                  Cargando entregas...
                </div>

              ) : entregasFiltradas.length ===
                0 ? (

                <div className="facturacion-empty">

                  No hay entregas finalizadas pendientes por facturar.

                </div>

              ) : (

                entregasFiltradas.map(
                  (entrega) => {

                    const seleccionado =
                      entregaSeleccionada
                        ?._id ===
                      entrega._id;


                    const seleccionadoMultiple =
                      entregasSeleccionadas.includes(
                        entrega._id
                      );


                    return (

                      <article
                        key={
                          entrega._id
                        }
                        className={
                          `facturacion-pedido-item ${
                            seleccionado
                              ? "facturacion-pedido-selected"
                              : ""
                          } ${
                            seleccionadoMultiple
                              ? "facturacion-pedido-multi-selected"
                              : ""
                          }`
                        }
                      >

                        <button
                          type="button"
                          className={
                            `facturacion-multi-check ${
                              seleccionadoMultiple
                                ? "active"
                                : ""
                            }`
                          }
                          onClick={() =>
                            alternarEntregaMultiple(
                              entrega._id
                            )
                          }
                          title={
                            seleccionadoMultiple
                              ? "Quitar de facturación múltiple"
                              : "Agregar a facturación múltiple"
                          }
                          aria-label={
                            seleccionadoMultiple
                              ? `Quitar ${entrega.pedidoCodigo} de selección múltiple`
                              : `Seleccionar ${entrega.pedidoCodigo} para facturación múltiple`
                          }
                        >
                          {seleccionadoMultiple
                            ? "✓"
                            : ""}
                        </button>


                        <button
                          type="button"
                          className="facturacion-pedido-content"
                          onClick={() =>
                            seleccionarEntrega(
                              entrega
                            )
                          }
                        >

                        <div className="facturacion-pedido-top">

                          <strong>
                            {
                              entrega.pedidoCodigo
                            }
                          </strong>

                          <span>
                            {entrega.facturaCorreccionCodigo ? `Corregir ${entrega.facturaCorreccionCodigo}` : "Sin factura"}
                          </span>

                        </div>


                        <h4>

                          {entrega.clienteNombre ||
                            entrega.cliente
                              ?.nombre ||
                            "Cliente"}

                        </h4>


                        <small>

                          {entrega.cliente
                            ?.documento ||
                            entrega.clienteCodigo ||
                            "Sin documento"}
                          {entrega.creditoPagado && ` · Crédito pagado${entrega.carteraCodigo ? ` (${entrega.carteraCodigo})` : ""}`}

                        </small>


                        <div className="facturacion-pedido-bottom">

                          <span>

                            {fechaColombia(
                              entrega.fechaEntregaReal ||
                              entrega.updatedAt ||
                              entrega.fechaProgramada
                            )}

                          </span>


                          <strong>

                            {moneda(
                              entrega.total
                            )}

                          </strong>

                        </div>

                        </button>

                      </article>

                    );

                  }
                )

              )}

            </div>

          </section>


          {/* VISTA PREVIA */}

          {entregasDisponibles.length > 0 && <section className="facturacion-panel facturacion-preview-panel">

            {!entregaSeleccionada ? (

              <div className="facturacion-preview-empty">

                <h3>
                  Selecciona una entrega
                </h3>

                <p>
                  Se usarán los valores finales registrados en Entrega.
                </p>

              </div>

            ) : !entregaVista ? (
              <div className="facturacion-preview-empty" aria-live="polite">
                <h3>{errorDetalle ? "Detalle no disponible" : "Consultando entrega..."}</h3>
                <p>{errorDetalle || "Cargando los productos y valores finales."}</p>
                <p>Pedido {entregaSeleccionada.pedidoCodigo} · {moneda(entregaSeleccionada.total)}</p>
              </div>
            ) : (

              <>

                <div className="facturacion-preview-header">

                  <div>

                    <span>
                      Nueva factura
                    </span>

                    <h2>
                      Consecutivo automático
                    </h2>

                    <small>
                      Se generará como FAC-0001, FAC-0002...
                    </small>

                  </div>


                  <div className="facturacion-preview-order">

                    <span>
                      Pedido
                    </span>

                    <strong>
                      {
                        entregaSeleccionada
                          .pedidoCodigo
                      }
                    </strong>

                  </div>

                </div>


                {/* CLIENTE Y ENTREGA */}

                <div className="facturacion-info-grid">

                  <div>

                    <span>
                      Cliente
                    </span>

                    <strong>

                      {entregaVista
                        .clienteNombre ||
                        entregaVista
                          .cliente
                          ?.nombre ||
                        "Cliente"}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Documento
                    </span>

                    <strong>

                      {entregaVista
                        .cliente
                        ?.documento ||
                        "-"}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Atendido por
                    </span>

                    <strong>

                      {obtenerNombrePersonal(
                        entregaVista
                          .pedido
                          ?.empleado
                      )}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Repartidor
                    </span>

                    <strong>

                      {obtenerNombrePersonal(
                        entregaVista
                          .repartidor
                      )}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Empacador
                    </span>

                    <strong>

                      {entregaVista
                        .empacador
                        ? obtenerNombrePersonal(
                            entregaVista
                              .empacador
                          )
                        : "—"}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Fecha de entrega
                    </span>

                    <strong>

                      {fechaColombia(
                        entregaVista
                          .fechaEntregaReal ||
                        entregaVista
                          .updatedAt ||
                        entregaVista
                          .fechaProgramada
                      )}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Tipo de pago
                    </span>

                    <strong>

                      {entregaVista
                        .metodoPago ||
                        "-"}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Estado
                    </span>

                    <strong>
                      Entregado
                    </strong>

                  </div>

                </div>


                {/* PRODUCTOS */}

                <div className="facturacion-products">

                  <h3>
                    Productos finales
                  </h3>


                  <div className="facturacion-table-wrap">

                    <table className="facturacion-table">

                      <thead>

                        <tr>

                          <th>
                            Producto
                          </th>

                          <th>
                            Cantidad
                          </th>

                          <th>
                            Precio
                          </th>

                          <th>
                            Subtotal
                          </th>

                        </tr>

                      </thead>


                      <tbody>

                        {(
                          entregaVista
                            .items ||
                          []
                        ).map(
                          (
                            item,
                            index
                          ) => {

                            const final =
                              cantidadFacturableItem(
                                item
                              );


                            return (

                              <tr
                                key={
                                  item._id ||
                                  index
                                }
                              >

                                <td>

                                  <strong>
                                    {
                                      item.nombre
                                    }
                                  </strong>


                                  {item.presentacionNombre && (

                                    <small>

                                      {
                                        item.presentacionNombre
                                      }

                                    </small>

                                  )}

                                </td>


                                <td>

                                  {
                                    final.cantidad
                                  }{" "}

                                  {
                                    final.unidad
                                  }

                                </td>


                                <td>

                                  {moneda(
                                    item.precioUnitario
                                  )}

                                </td>


                                <td>

                                  <strong>

                                    {moneda(
                                      item.subtotal
                                    )}

                                  </strong>

                                </td>

                              </tr>

                            );

                          }
                        )}

                      </tbody>

                    </table>

                  </div>

                </div>


                {/* TOTALES */}

                <div className="facturacion-totales">

                  <div>

                    <span>
                      Subtotal
                    </span>

                    <strong>

                      {moneda(
                        entregaVista
                          .subtotal
                      )}

                    </strong>

                  </div>


                  <div>

                    <span>
                      Descuento
                    </span>

                    <strong>

                      {moneda(
                        entregaVista
                          .descuento
                      )}

                    </strong>

                  </div>


                  <div className="facturacion-total-final">

                    <span>
                      Total final
                    </span>

                    <strong>

                      {moneda(
                        entregaVista
                          .total
                      )}

                    </strong>

                  </div>

                </div>

              </>

            )}

          </section>}
        </div>
        </>}

        {/* FACTURAS GENERADAS */}
        {vista === "facturas" && <section className="facturacion-panel facturacion-generadas">
          <div className="facturacion-panel-header">
            <div><h3>Facturas generadas</h3><span>Selecciona una factura para consultar sus acciones.</span></div>
            <button type="button" className="facturacion-generar-btn" onClick={() => cambiarVista("entregas")}>+ Generar factura</button>
          </div>
          <div className="facturacion-filtros">
            <label className="facturacion-filtro-busqueda">Buscar factura
              <input type="search" placeholder="Factura, pedido, cliente o documento..." value={busquedaFactura} onChange={e => cambiarFiltro(setBusquedaFactura, e.target.value)} />
            </label>
            <CalendarioFactura etiqueta="Desde" valor={desde} onChange={valor => cambiarFiltro(setDesde, valor)} />
            <CalendarioFactura etiqueta="Hasta" valor={hasta} onChange={valor => cambiarFiltro(setHasta, valor)} />
            <label>Estado<select value={estadoFactura} onChange={e => cambiarFiltro(setEstadoFactura, e.target.value)}><option value="">Todos</option><option value="Emitida">Emitida</option><option value="Anulada">Anulada</option></select></label>
            <button type="button" className="facturacion-consulta-btn" onClick={limpiarFiltrosFactura}>Limpiar filtros</button>
          </div>
          {rangoInvalido && <p className="facturacion-aviso" role="alert">La fecha inicial no puede ser posterior a la fecha final.</p>}

          {facturaSeleccionada && <div className="facturacion-ficha" aria-label="Factura seleccionada">
            <div className="facturacion-ficha-cabecera">
              <div><small>Factura seleccionada</small><h2>{facturaSeleccionada.codigo}</h2><p>{clienteDeFactura(facturaSeleccionada)}</p></div>
              <div className="facturacion-ficha-importe"><small>Total</small><strong>{moneda(facturaSeleccionada.total)}</strong><span className={`facturacion-status ${facturaSeleccionada.estado === "Anulada" ? "facturacion-status-anulada" : ""}`}>{facturaSeleccionada.estado || "Emitida"}</span></div>
              <button type="button" className="facturacion-consulta-btn" onClick={cerrarFactura} aria-label="Cerrar selección">× Cerrar</button>
            </div>
            <div className="facturacion-ficha-meta"><span>Pedido: <b>{pedidoDeFactura(facturaSeleccionada)}</b></span><span>Fecha: <b>{fechaColombia(facturaSeleccionada.createdAt)}</b></span><span>Documento: <b>{facturaSeleccionada.clienteDocumento || facturaSeleccionada.cliente?.documento || "-"}</b></span><span>Pago: <b>{facturaSeleccionada.metodoPago || "-"}</b></span></div>
            <div className="facturacion-ficha-acciones">
              <button type="button" className="facturacion-consulta-btn" aria-expanded={mostrarDetalle} onClick={() => setMostrarDetalle(v => !v)}>{mostrarDetalle ? "Ocultar detalle" : "Ver factura"}</button>
              {puedeImprimirFactura && <button type="button" className="facturacion-consulta-btn" onClick={() => imprimirFactura(facturaSeleccionada)}>🖨️ Imprimir / guardar PDF</button>}
              {facturaSeleccionada.estado !== "Anulada" ? <button type="button" className="facturacion-consulta-btn facturacion-consulta-peligro" disabled={procesandoFactura !== null} onClick={() => manejarAnularFactura(facturaSeleccionada)}>🚫 Anular factura</button> : !facturaSeleccionada.fechaReversion ? <button type="button" className="facturacion-consulta-btn" disabled={procesandoFactura !== null} onClick={() => manejarRevertirFactura(facturaSeleccionada)}>↩️ Revertir anulación</button> : <span className="facturacion-revertida">✔️ Anulación revertida · la última factura se puede corregir</span>}
            </div>
            {facturaSeleccionada.estado === "Anulada" && <div className="facturacion-motivo"><strong>Motivo de anulación:</strong> {facturaSeleccionada.motivoAnulacion || "No registrado"}{facturaSeleccionada.fechaAnulacion && <span> · {fechaColombia(facturaSeleccionada.fechaAnulacion)}</span>}{facturaSeleccionada.fechaReversion && <span> · Revertida: {fechaColombia(facturaSeleccionada.fechaReversion)}</span>}</div>}
            {mostrarDetalle && <div className="facturacion-ficha-detalle">
              <h3>Productos facturados</h3>
              <div className="facturacion-table-wrap"><table className="facturacion-table"><thead><tr><th>Producto</th><th>Presentación</th><th>Cantidad</th><th>Precio aplicado</th><th>Subtotal</th></tr></thead><tbody>
                {(facturaSeleccionada.items || []).map((item, i) => <tr key={item._id || i}><td>{item.nombre || item.producto?.nombre || "-"}</td><td>{item.presentacionNombre || "-"}</td><td>{item.cantidad ?? "-"} {item.unidad || (item.tipoVenta === "Peso" ? "KG" : "")}</td><td>{moneda(item.precioAplicado)}</td><td>{moneda(item.subtotal)}</td></tr>)}
                {!facturaSeleccionada.items?.length && <tr><td colSpan={5} className="facturacion-lista-vacia">No hay productos disponibles en el registro.</td></tr>}
              </tbody></table></div>
              <div className="facturacion-ficha-totales"><span>Subtotal <b>{moneda(facturaSeleccionada.subtotal)}</b></span><span>Descuento <b>{moneda(facturaSeleccionada.descuento)}</b></span><span>IVA <b>{moneda(facturaSeleccionada.iva)}</b></span><span>Total <b>{moneda(facturaSeleccionada.total)}</b></span></div>
              {facturaSeleccionada.observaciones && <p>Observaciones: {facturaSeleccionada.observaciones}</p>}
            </div>}
          </div>}

          <div className="facturacion-table-wrap facturacion-listado-scroll">
            <table className="facturacion-table facturacion-facturas-table">
              <thead><tr><th>Factura</th><th>Pedido</th><th>Cliente</th><th>Fecha</th><th>Total</th><th>Estado</th></tr></thead>
              <tbody>
                {facturasVisibles.map(factura => <tr key={factura._id} className={facturaId === factura._id ? "facturacion-fila-activa" : ""} onClick={() => { setFacturaId(factura._id); setMostrarDetalle(false); }}>
                  <td><button type="button" className="facturacion-codigo-btn" aria-pressed={facturaId === factura._id} onClick={e => { e.stopPropagation(); setFacturaId(factura._id); setMostrarDetalle(false); }}>{factura.codigo}</button></td>
                  <td>{pedidoDeFactura(factura)}</td><td>{clienteDeFactura(factura)}</td><td>{fechaColombia(factura.createdAt)}</td><td><strong>{moneda(factura.total)}</strong></td>
                  <td><span className={`facturacion-status ${factura.estado === "Anulada" ? "facturacion-status-anulada" : ""}`}>{factura.estado || "Emitida"}</span></td>
                </tr>)}
                {!facturasVisibles.length && <tr><td colSpan={6} className="facturacion-lista-vacia">{cargando ? "Cargando facturas..." : facturas.length ? "No se encontraron facturas con los filtros aplicados." : "No hay facturas generadas."}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="facturacion-paginacion">
            <span aria-live="polite">{facturasFiltradas.length ? `${(paginaActual - 1) * porPagina + 1}–${Math.min(paginaActual * porPagina, facturasFiltradas.length)} de ${facturasFiltradas.length}` : "0 facturas"}</span>
            <label>Registros <select value={porPagina} onChange={e => cambiarFiltro(setPorPagina, Number(e.target.value))}>{[10,20,50].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
            <button type="button" className="facturacion-consulta-btn" disabled={paginaActual <= 1} onClick={() => { setPagina(paginaActual - 1); cerrarFactura(); }}>Anterior</button>
            <span>Página {paginaActual} de {totalPaginas}</span>
            <button type="button" className="facturacion-consulta-btn" disabled={paginaActual >= totalPaginas} onClick={() => { setPagina(paginaActual + 1); cerrarFactura(); }}>Siguiente</button>
          </div>
        </section>}

      </main>


      <Toast
        mensaje={
          mensaje
        }
        tipo={
          tipoMensaje
        }
      />

    </section>

  );

}

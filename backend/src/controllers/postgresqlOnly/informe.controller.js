import {
  obtenerDatosInforme,
  obtenerEmpresaInforme,
  obtenerOpcionesRepartidoresInforme,
  obtenerOpcionesCajasInforme,
} from "../../services/informes/informeDatos.service.js";

import { puede } from "../../utils/permisos.js";
import { autorizadoInforme, catalogoInformes, normalizarTipo, normalizarFormato, TIPOS_API, FORMATOS, periodoValido } from "../../utils/informePermisos.js";

function sinPermiso(res) {
  return res.status(403).json({ mensaje: "No tienes permiso para consultar o exportar este informe." });
}

import {
  generarInformeHtml,
} from "../../services/informes/informeHtml.service.js";

import {
  generarInformeExcel,
} from "../../services/informes/informeExcel.service.js";

import {
  generarInformePdf,
} from "../../services/informes/informePdf.service.js";


/* =========================================================
   CATÁLOGO DEL MÓDULO
========================================================= */

export const obtenerEstadoInformes =
  async (req, res) => {

    res.set("Cache-Control", "no-store");
    return res.json({
      modulo:
        "Informes",

      estado:
        "OK",

      tipos: catalogoInformes(req.usuario, puede),
      formatos: FORMATOS,
      exportables: catalogoInformes(req.usuario, puede).filter(tipo => autorizadoInforme(req.usuario, tipo, "pdf", puede)),
    });

  };


/* =========================================================
   OPCIONES DE REPARTIDORES PARA EL FILTRO
========================================================= */

export const listarOpcionesRepartidores = async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!autorizadoInforme(req.usuario, "repartidores", "json", puede)) return sinPermiso(res);
  try {
    return res.json(await obtenerOpcionesRepartidoresInforme());
  } catch (error) {
    console.error("Error consultando repartidores del informe:", error);
    return res.status(500).json({
      mensaje: "No fue posible cargar los repartidores del informe.",
    });
  }
};


/* Opciones de caja: solo usuarios con acceso a Caja. */
export const listarOpcionesCajas = async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!autorizadoInforme(req.usuario, "caja", "json", puede)) return sinPermiso(res);
  try {
    return res.json(await obtenerOpcionesCajasInforme());
  } catch (error) {
    console.error("Error consultando cajas para informe:", error);
    return res.status(500).json({ mensaje: "No fue posible cargar las cajas." });
  }
};

/* =========================================================
   RESUMEN GENERAL → TABLA EXPORTABLE
========================================================= */

function convertirResumenATabla(
  datos
) {

  const indicadores =
    datos.indicadores || {};


  const nombres = {
    pedidos:
      "Pedidos",

    valorPedidos:
      "Valor de pedidos",

    entregas:
      "Entregas",

    totalVentas:
      "Total ventas",

    facturas:
      "Facturas",

    valorFacturado:
      "Valor facturado",

    clientesNuevos:
      "Clientes nuevos",

    ingresosCaja:
      "Ingresos de caja",

    egresosCaja:
      "Egresos de caja",

    carteraGenerada:
      "Cartera generada",

    saldoCartera:
      "Saldo de cartera",

    pagosCartera:
      "Pagos de cartera",
  };


  const filas =
    Object.entries(
      indicadores
    ).map(
      ([clave, valor]) => ({

        indicador:
          nombres[clave] ||
          clave,

        valor:
          valor ?? 0,

      })
    );


  const inventario =
    Array.isArray(
      datos.inventarioPorTipo
    )
      ? datos.inventarioPorTipo
      : [];


  inventario.forEach(
    (item) => {

      filas.push({
        indicador:
          `Inventario - ${item.tipo}`,

        valor:
          `Movimientos: ${item.movimientos} | Cantidad: ${item.cantidad} | Valor: ${item.valor}`,
      });

    }
  );


  return {

    titulo:
      datos.titulo ||
      "Resumen general",

    desde:
      datos.desde,

    hasta:
      datos.hasta,

    columnas: [
      {
        titulo:
          "Indicador",

        campo:
          "indicador",
      },

      {
        titulo:
          "Valor",

        campo:
          "valor",
      },
    ],

    filas,

  };

}


/* =========================================================
   GENERAR INFORME
========================================================= */

export const generarInforme =
  async (req, res) => {

    try {

      res.set("Cache-Control", "no-store");
      const tipo = normalizarTipo(req.params.tipo);
      const formato = normalizarFormato(req.query.formato);
      if (!TIPOS_API.includes(tipo) || !FORMATOS.includes(formato)) {
        return res.status(400).json({ mensaje: "Tipo o formato de informe no valido." });
      }
      if (!autorizadoInforme(req.usuario, tipo, formato, puede)) return sinPermiso(res);

      const desde =
        String(
          req.query.desde ||
          ""
        )
          .trim();


      const hasta =
        String(
          req.query.hasta ||
          ""
        )
          .trim();


      if (!periodoValido(desde, hasta)) {
        return res.status(400).json({ mensaje: "Debe indicar un periodo valido (YYYY-MM-DD)." });
      }

      /* =========================================
         CONSULTAR POSTGRESQL
      ========================================= */

      const resultado =
        await obtenerDatosInforme({
          tipo,
          desde,
          hasta,
          repartidorId: tipo === "repartidores"
            ? String(req.query.repartidorId || "").trim()
            : "",
          cajaId: tipo === "caja" ? String(req.query.cajaId || "").trim() : "",
          carteraEstado: tipo === "cartera" ? String(req.query.carteraEstado || "").trim() : "",
          carteraPeriodo: tipo === "cartera" ? String(req.query.carteraPeriodo || "entrega").trim() : "entrega",
        });


      /* =========================================
         JSON / VISTA PREVIA
      ========================================= */

      if (
        formato ===
        "json"
      ) {

        return res.json(
          resultado
        );

      }


      /* =========================================
         NORMALIZAR DATOS PARA EXPORTACIÓN
      ========================================= */

      const datos =
        tipo === "resumen"
          ? convertirResumenATabla(
              resultado
            )
          : resultado;


      const usuario =
        req.usuario?.usuario ||
        req.user?.usuario ||
        "Usuario";


      const empresa =
        await obtenerEmpresaInforme();


      const datosExportacion = {

        tipo,

        empresa,

        titulo:
          datos.titulo,

        nota: datos.nota || "",

        desde,
        hasta,

        usuario,

        columnas:
          datos.columnas ||
          [],

        filas:
          datos.filas ||
          [],

        indicadores: datos.indicadores || null,
        secciones: datos.secciones || [],

      };


      /* =========================================
         HTML
      ========================================= */

      if (
        formato ===
        "html"
      ) {

        const html =
          generarInformeHtml(
            datosExportacion
          );


        return res
          .type("html")
          .send(html);

      }


      /* =========================================
         EXCEL
      ========================================= */

      if (
        formato === "xlsx" ||
        formato === "excel"
      ) {

        const archivo =
          await generarInformeExcel(
            datosExportacion
          );


        const nombre =
          `informe-${tipo}-${desde}-${hasta}.xlsx`;


        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );


        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${nombre}"`
        );


        return res.send(
          Buffer.from(
            archivo
          )
        );

      }


      /* =========================================
         PDF
      ========================================= */

      if (
        formato ===
        "pdf"
      ) {

        const archivo =
          await generarInformePdf(
            datosExportacion
          );


        const nombre =
          `informe-${tipo}-${desde}-${hasta}.pdf`;


        res.setHeader(
          "Content-Type",
          "application/pdf"
        );


        res.setHeader(
          "Content-Disposition",
          `inline; filename="${nombre}"`
        );


        return res.send(
          archivo
        );

      }


      /* =========================================
         FORMATO NO VÁLIDO
      ========================================= */

      return res
        .status(400)
        .json({
          mensaje:
            "Formato no válido. Use json, html, pdf o xlsx.",
        });


    } catch (error) {

      console.error(
        "Error generando informe:",
        error
      );


      return res
        .status(500)
        .json({
          mensaje:
            "No fue posible generar el informe.",
        });

    }

  };
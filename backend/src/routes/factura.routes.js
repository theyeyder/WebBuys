import express from "express";
import { prisma } from "../config/postgresql.js";

import {
  facturaController,
} from "../controllers/postgresqlOnly/factura.controller.js";


const router =
  express.Router();


/* =========================================
   LISTAR FACTURAS
========================================= */

router.get(
  "/",
  facturaController.listar
);


/* =========================================
   ENTREGAS FINALIZADAS DISPONIBLES
   PARA FACTURACIÓN
========================================= */

router.get(
  "/disponibles",
  facturaController.listarDisponibles
);


/* =========================================
   LOGO DE EMPRESA PARA IMPRESIÓN (SOLO LECTURA)
   Hereda la autenticación de /api/facturas.
========================================= */

router.get("/logo-empresa", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const empresa = await prisma.configuracion.findUnique({
      where: { clave: "principal" },
      select: { logo: true },
    });
    return res.json({ logo: empresa?.logo || "" });
  } catch (error) {
    console.error("Error consultando logo de factura:", error);
    return res.status(500).json({ mensaje: "No se pudo consultar el logo de la empresa." });
  }
});


/* =========================================
   OBTENER FACTURA POR ID
========================================= */

router.get(
  "/:id",
  facturaController.obtenerPorId
);


/* =========================================
   GENERAR FACTURA DESDE ENTREGA
========================================= */

router.post(
  "/",
  facturaController.crear
);


/* =========================================
   ACTUALIZAR FACTURA
========================================= */

router.put(
  "/:id",
  facturaController.actualizar
);


/* =========================================
   ANULAR FACTURA
========================================= */

router.patch(
  "/:id/anular",
  facturaController.anular
);


/* =========================================
   REVERTIR FACTURA ANULADA
========================================= */

router.patch(
  "/:id/revertir",
  facturaController.revertir
);


/* =========================================
   ELIMINAR FACTURA
========================================= */

router.delete(
  "/:id",
  facturaController.eliminar
);


export default router;

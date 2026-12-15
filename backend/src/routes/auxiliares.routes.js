import { Router } from "express";
import { prisma } from "../config/postgresql.js";
import { crearConsultaAuxiliar, RUTAS_AUXILIARES } from "../services/consultasAuxiliares.service.js";

import { crearConsultaFinanciera, RUTAS_FINANCIERAS } from "../services/consultasFinancieras.service.js";

import { crearVistaPreviaFacturacion } from "../services/vistaPreviaFacturacion.service.js";

const router = Router();
for (const ruta of RUTAS_AUXILIARES) {
  router.get(ruta, crearConsultaAuxiliar(ruta, prisma));
}
for (const ruta of RUTAS_FINANCIERAS) { router.get(ruta, crearConsultaFinanciera(ruta, prisma)); }
router.get("/facturacion/entregas/:id", crearVistaPreviaFacturacion(prisma));
export default router;
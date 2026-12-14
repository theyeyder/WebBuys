
import {
  prisma, idCompatibilidad, numero, texto, resolverCompat, usuarioIdReq,
  incrementarConsecutivoTx, registrarAuditoriaPostgreSQL, responderError,
  salidaCliente, salidaEmpleado, salidaProducto
} from "./_transactional.js";

const includeFactura = {
  pedido: true, entrega: true, cliente: true, empleado: true, repartidor: true, empacador: true, creadoPor: true,
  items: { include: { producto: true }, orderBy: { orden: "asc" } },
};

function salidaItem(i) {
  return {
    _id: i.id, id: i.id, postgresId: i.id, producto: salidaProducto(i.producto),
    nombre: i.nombre, presentacionNombre: i.presentacionNombre, unidad: i.unidad, tipoVenta: i.tipoVenta,
    cantidadSolicitada: i.cantidadSolicitada, pesoReal: i.pesoReal === null ? null : numero(i.pesoReal),
    cantidad: numero(i.cantidad), precioAplicado: numero(i.precioAplicado), subtotal: numero(i.subtotal),
  };
}
function salidaFactura(f) {
  if (!f) return null;
  return {
    _id: idCompatibilidad(f), id: idCompatibilidad(f), postgresId: f.id, legacyMongoId: f.legacyMongoId || null,
    consecutivo: f.consecutivo, codigo: f.codigo,
    pedido: f.pedido ? { _id: idCompatibilidad(f.pedido), id: idCompatibilidad(f.pedido), postgresId: f.pedido.id, codigo: f.pedido.codigo, estado: f.pedido.estado } : null,
    pedidoCodigo: f.pedidoCodigo,
    entrega: f.entrega ? { _id: idCompatibilidad(f.entrega), id: idCompatibilidad(f.entrega), postgresId: f.entrega.id, pedidoCodigo: f.entrega.pedidoCodigo, estado: f.entrega.estado } : null,
    entregaCodigo: f.entregaCodigo, cliente: salidaCliente(f.cliente), clienteNombre: f.clienteNombre,
    clienteDocumento: f.clienteDocumento, clienteTelefono: f.clienteTelefono,
    empleado: salidaEmpleado(f.empleado), empleadoNombre: f.empleadoNombre,
    repartidor: salidaEmpleado(f.repartidor), repartidorNombre: f.repartidorNombre,
    empacador: salidaEmpleado(f.empacador), empacadorNombre: f.empacadorNombre,
    items: (f.items || []).map(salidaItem),
    subtotal: numero(f.subtotal), descuento: numero(f.descuento), iva: numero(f.iva), total: numero(f.total),
    metodoPago: f.metodoPago, estado: f.estado, motivoAnulacion: f.motivoAnulacion,
    fechaAnulacion: f.fechaAnulacion, fechaReversion: f.fechaReversion, observaciones: f.observaciones,
    createdAt: f.createdAt, updatedAt: f.updatedAt,
  };
}

const ordenFacturas = [{ createdAt: "desc" }, { consecutivo: "desc" }];
const esRevertida = (f) => f.estado === "Anulada" && Boolean(f.fechaReversion);
function fallo(status, mensaje) { const error = new Error(mensaje); error.status = status; throw error; }
function errorFactura(res, e, mensaje) {
  if (e.status) return res.status(e.status).json({ mensaje: e.message });
  if (e.code === "P2034") return res.status(409).json({ mensaje: "Otra operación modificó la factura o la entrega. Actualice y vuelva a intentar." });
  return responderError(res, e, mensaje);
}
async function getFactura(id, db = prisma) {
  const base = await resolverCompat(db.factura, id, true, "Factura");
  return db.factura.findUnique({ where: { id: base.id }, include: includeFactura });
}
async function historialPedido(db, e) {
  return db.factura.findMany({ where: { pedidoId: e.pedidoId }, orderBy: ordenFacturas, include: includeFactura });
}
function facturaParaCorregir(historial, e) {
  if (historial.some(f => !esRevertida(f))) fallo(409, "El pedido ya tiene una factura vigente o anulada sin revertir.");
  const anterior = historial[0] || null;
  if (anterior?.entregaId && anterior.entregaId !== e.id) fallo(409, "La factura anterior pertenece a otra entrega. Revise el historial antes de continuar.");
  return anterior;
}
function datosFacturaEntrega(e) {
  return {
    pedidoId: e.pedidoId, pedidoCodigo: e.pedidoCodigo, entregaId: e.id, entregaCodigo: e.pedidoCodigo,
    clienteId: e.clienteId, clienteNombre: e.clienteNombre || e.cliente?.nombre || "Cliente",
    clienteDocumento: e.cliente?.documento || "", clienteTelefono: e.clienteTelefono || e.cliente?.telefono || "",
    empleadoId: e.pedido?.empleadoId || null, empleadoNombre: [e.pedido?.empleado?.nombres, e.pedido?.empleado?.apellidos].filter(Boolean).join(" "),
    repartidorId: e.repartidorId, repartidorNombre: [e.repartidor?.nombres, e.repartidor?.apellidos].filter(Boolean).join(" "),
    empacadorId: e.empacadorId, empacadorNombre: [e.empacador?.nombres, e.empacador?.apellidos].filter(Boolean).join(" "),
    subtotal: numero(e.subtotal), descuento: numero(e.descuento), iva: 0, total: numero(e.total),
    metodoPago: e.metodoPago || "Efectivo", estado: "Emitida",
  };
}
function itemsFacturaEntrega(e) {
  return e.items.map((it, orden) => ({
    productoId: it.productoId, nombre: it.nombre, presentacionNombre: it.presentacionNombre, unidad: it.unidad,
    tipoVenta: it.tipoVenta, cantidadSolicitada: it.cantidadSolicitada, pesoReal: it.pesoReal,
    cantidad: it.tipoVenta === "Peso" ? numero(it.pesoReal) : numero(it.cantidadReal ?? it.cantidadSolicitada),
    precioAplicado: numero(it.precioUnitario), subtotal: numero(it.subtotal), orden,
  }));
}
function snapshotFactura(f) {
  // JSON puro: conserva el detalle, totales, motivo y fechas anteriores sin Decimal ni Date de Prisma.
  return JSON.parse(JSON.stringify(salidaFactura(f)));
}
async function auditarCorreccionTx(tx, req, uid, anterior, nueva) {
  const usuario = req.usuario || req.user || {};
  await tx.auditoria.create({ data: {
    usuarioId: uid, codigoUsuario: usuario.codigo || "",
    nombreUsuario: [usuario.nombres, usuario.apellidos].filter(Boolean).join(" ") || usuario.usuario || "",
    modulo: "Facturación", accion: "CORREGIR_FACTURA", registroId: nueva.id, codigoRegistro: nueva.codigo,
    descripcion: `Se corrigió la factura ${nueva.codigo} conservando el consecutivo. Motivo anterior: ${anterior.motivoAnulacion || "No registrado"}`,
    datosAnteriores: snapshotFactura(anterior), datosNuevos: snapshotFactura(nueva), ip: String(req.ip || "").slice(0,64),
  } });
}

// La factura interna de una venta a crédito se habilita únicamente después del recaudo completo.
const carteraFacturableInclude = {
  include: { pagos: { where: { estado: "Activo" }, include: { movimientoCaja: true } } },
};
const centavos = (v) => v == null ? NaN : Math.round(numero(v) * 100);
function creditoPagado(e) {
  const c = e.cartera;
  const total = centavos(e.total);
  if (!c || c.estado !== "Pagada" || c.metodoPagoOriginal !== "Crédito" ||
      c.entregaId !== e.id || c.pedidoId !== e.pedidoId || c.clienteId !== e.clienteId ||
      !Number.isSafeInteger(total) || total <= 0 || centavos(c.valorOriginal) !== total ||
      centavos(c.totalAbonado) !== total || centavos(c.saldoPendiente) !== 0 || !c.pagos?.length) return false;
  let suma = 0;
  const ids = new Set();
  for (const p of c.pagos) {
    const m = p.movimientoCaja;
    const valor = centavos(p.valor);
    if (p.estado !== "Activo" || p.carteraId !== c.id || p.entregaId !== e.id || p.pedidoId !== e.pedidoId ||
        !Number.isSafeInteger(valor) || valor <= 0 || !["Efectivo", "Transferencia"].includes(p.metodoPago) ||
        !m || m.id !== p.movimientoCajaId || ids.has(m.id) || m.estado !== "Activo" || m.tipo !== "Ingreso" ||
        m.origen !== "Cartera" || m.carteraId !== c.id || m.cajaId !== p.cajaId ||
        m.pedidoId !== e.pedidoId || m.entregaId !== e.id || m.metodoPago !== p.metodoPago ||
        centavos(m.valor) !== valor || m.afectaEfectivo !== (p.metodoPago === "Efectivo")) return false;
    ids.add(m.id);
    suma += valor;
  }
  return Number.isSafeInteger(suma) && suma === total;
}

async function listar(_req, res) {
  try {
    const rows = await prisma.factura.findMany({ include: includeFactura, orderBy: { createdAt: "desc" } });
    return res.json(rows.map(salidaFactura));
  } catch (e) { return responderError(res, e, "Error al listar las facturas."); }
}

async function listarDisponibles(_req, res) {
  try {
    const entregas = await prisma.entrega.findMany({
      where: { estado: "Entregado", OR: [
        { metodoPago: { not: "Crédito" } },
        { metodoPago: "Crédito", cartera: { is: { estado: "Pagada", saldoPendiente: 0 } } },
      ] },
      include: {
        pedido: { include: { facturas: { orderBy: ordenFacturas } } }, cliente: true, ruta: true, empacador: true, repartidor: true, cartera: carteraFacturableInclude,
        items: { include: { producto: true, presentacion: true }, orderBy: { orden: "asc" } },
      },
      orderBy: [{ fechaEntregaReal: "desc" }, { updatedAt: "desc" }],
    });
    const disponibles = entregas.filter((e) => {
      const historial = e.pedido?.facturas || [];
      const ultima = historial[0];
      return (e.metodoPago !== "Crédito" || creditoPagado(e)) && historial.every(esRevertida) && (!ultima?.entregaId || ultima.entregaId === e.id);
    });
    return res.json(disponibles.map((e) => ({
      _id: idCompatibilidad(e), id: idCompatibilidad(e), postgresId: e.id, pedidoCodigo: e.pedidoCodigo,
      estado: e.estado, metodoPago: e.metodoPago, total: numero(e.total), clienteNombre: e.clienteNombre,
      fechaEntregaReal: e.fechaEntregaReal, facturaCorreccionCodigo: e.pedido?.facturas?.[0]?.codigo || null,
      creditoPagado: e.metodoPago === "Crédito", carteraCodigo: e.metodoPago === "Crédito" ? e.cartera.codigo : null,
    })));
  } catch (e) { return responderError(res, e, "No fue posible cargar las entregas finalizadas para facturación."); }
}

async function obtenerPorId(req, res) {
  try { return res.json(salidaFactura(await getFactura(req.params?.id))); }
  catch (e) { return responderError(res, e, "Error al obtener la factura."); }
}

async function crear(req, res) {
  try {
    const uid = await usuarioIdReq(req);
    const resultado = await prisma.$transaction(async (tx) => {
      const entrega = await resolverCompat(tx.entrega, req.body?.entrega, true, "Entrega");
      await tx.$queryRaw`SELECT id FROM entregas WHERE id = ${entrega.id}::uuid FOR UPDATE`;
      const e = await tx.entrega.findUnique({
        where: { id: entrega.id },
        include: { pedido: { include: { empleado: true } }, cliente: true, empacador: true, repartidor: true, items: { include: { producto: true }, orderBy: { orden: "asc" } } },
      });
      if (!e || e.estado !== "Entregado") fallo(400, "Solo se pueden facturar entregas con estado Entregado.");
      const esCredito = e.metodoPago === "Crédito";
      if (esCredito) {
        const cuenta = await tx.cartera.findUnique({ where: { entregaId: e.id }, select: { id: true } });
        if (!cuenta) fallo(409, "No existe una cuenta de Cartera para esta entrega a crédito.");
        await tx.$queryRaw`SELECT id FROM carteras WHERE id = ${cuenta.id}::uuid FOR UPDATE`;
        e.cartera = await tx.cartera.findUnique({ where: { id: cuenta.id }, ...carteraFacturableInclude });
        if (!creditoPagado(e)) fallo(409, "La cartera debe estar pagada completamente y sus abonos deben coincidir con Caja para facturar.");
        const directo = await tx.movimientoCaja.findFirst({ where: {
          pedidoId: e.pedidoId, origen: { in: ["Pedido", "Entrega"] }, estado: "Activo", tipo: "Ingreso",
          metodoPago: { in: ["Efectivo", "Transferencia"] },
        } });
        if (directo) fallo(409, "Existe un ingreso directo de contado para este crédito. Revise Caja antes de facturar.");
      }
      if (!e.clienteId) fallo(400, "La entrega no tiene un cliente válido para facturar.");
      const anterior = facturaParaCorregir(await historialPedido(tx, e), e);
      const datos = datosFacturaEntrega(e);
      const items = itemsFacturaEntrega(e);
      let f;
      if (anterior) {
        // La entrega ya registró la venta. No crear otro ingreso ni modificar el saldo de caja.
        const movimientos = esCredito ? [] : await tx.movimientoCaja.findMany({
          where: { pedidoId: e.pedidoId, origen: { in: ["Pedido", "Entrega"] }, estado: "Activo" },
        });
        if (!esCredito && (movimientos.length !== 1 || movimientos[0].tipo !== "Ingreso" ||
            (movimientos[0].entregaId && movimientos[0].entregaId !== e.id) ||
            numero(movimientos[0].valor) !== numero(e.total) || movimientos[0].metodoPago !== e.metodoPago)) {
          fallo(409, "La venta no coincide con su movimiento activo de Caja. Revise la entrega y Caja antes de corregir la factura.");
        }
        // El mismo registro y consecutivo; se conserva la fecha original y el creador.
        await tx.facturaItem.deleteMany({ where: { facturaId: anterior.id } });
        f = await tx.factura.update({ where: { id: anterior.id }, data: {
          ...datos, motivoAnulacion: "", fechaAnulacion: null, fechaReversion: null,
          observaciones: req.body?.observaciones === undefined ? anterior.observaciones : texto(req.body.observaciones),
          items: { create: items },
        }, include: includeFactura });
        if (!esCredito) await tx.movimientoCaja.update({ where: { id: movimientos[0].id }, data: {
          facturaId: f.id, facturaCodigo: f.codigo, observacion: "Factura corregida (mismo consecutivo)",
        } });
        await auditarCorreccionTx(tx, req, uid, anterior, f);
      } else {
        const c = await incrementarConsecutivoTx(tx, "facturas");
        const consecutivo = c.ultimoNumero;
        const codigo = `FAC-${String(consecutivo).padStart(4, "0")}`;
        f = await tx.factura.create({ data: {
          ...datos, consecutivo, codigo, observaciones: texto(req.body?.observaciones), creadoPorId: uid,
          items: { create: items },
        }, include: includeFactura });
        if (!esCredito) await tx.movimientoCaja.updateMany({
          where: { pedidoId: e.pedidoId, origen: { in: ["Pedido", "Entrega"] }, estado: "Activo" },
          data: { facturaId: f.id, facturaCodigo: f.codigo, observacion: "Factura generada" },
        });
      }
      if (esCredito && !anterior) {
        const u = req.usuario || req.user || {};
        await tx.auditoria.create({ data: {
          usuarioId: uid, codigoUsuario: u.codigo || "", nombreUsuario: [u.nombres, u.apellidos].filter(Boolean).join(" ") || u.usuario || "",
          modulo: "Facturación", accion: "CREAR", registroId: f.id, codigoRegistro: f.codigo,
          descripcion: `Se creó la factura ${f.codigo} de la cartera pagada ${e.cartera.codigo}. Sin nuevo ingreso de Caja.`,
          datosNuevos: snapshotFactura(f), ip: String(req.ip || "").slice(0,64),
        } });
      }
      return { factura: f, corregida: Boolean(anterior), esCredito };
    }, { isolationLevel: "Serializable" });
    const f = resultado.factura;
    if (!resultado.corregida && !resultado.esCredito) await registrarAuditoriaPostgreSQL({ req, modulo: "Facturación", accion: "CREAR", registroId: f.id, codigoRegistro: f.codigo, descripcion: `Se creó la factura ${f.codigo}.`, datosNuevos: salidaFactura(f) });
    return res.status(resultado.corregida ? 200 : 201).json({ mensaje: resultado.corregida ? `Factura ${f.codigo} corregida correctamente. Se conservó el consecutivo.` : "Factura creada correctamente.", corregida: resultado.corregida, factura: salidaFactura(f) });
  } catch (e) { return errorFactura(res, e, "Error al generar o corregir la factura."); }
}

async function actualizar(req, res) {
  try {
    const nuevo = await prisma.$transaction(async (tx) => {
      const f = await getFactura(req.params?.id, tx);
      if (f.estado === "Anulada") fallo(400, "No se puede modificar una factura anulada.");
      const metodoPago = req.body?.metodoPago !== undefined ? texto(req.body.metodoPago) : f.metodoPago;
      if (!["Efectivo","Transferencia","Crédito"].includes(metodoPago)) fallo(400, "El tipo de pago seleccionado no es válido.");
      if (metodoPago !== f.metodoPago && (metodoPago === "Crédito" || f.metodoPago === "Crédito")) {
        fallo(409, "Para cambiar entre crédito y contado debe anular y revertir la factura y corregir la entrega. No cambie el recaudo desde Facturación.");
      }
      const mov = await tx.movimientoCaja.findFirst({ where: { pedidoId: f.pedidoId, origen: { in: ["Pedido", "Entrega"] }, estado: "Activo" }, include: { caja: true } });
      if (mov?.caja?.estado === "Cerrada" && mov.metodoPago !== metodoPago) fallo(400, `No puede cambiar el tipo de pago porque la venta ya pertenece a la caja cerrada ${mov.caja.codigo}.`);
      if (metodoPago !== f.metodoPago && f.entregaId) await tx.entrega.update({ where: { id: f.entregaId }, data: { metodoPago } });
      if (metodoPago !== f.metodoPago) await tx.movimientoCaja.updateMany({ where: { pedidoId: f.pedidoId, origen: { in: ["Pedido", "Entrega"] }, estado: "Activo" }, data: { metodoPago, afectaEfectivo: metodoPago === "Efectivo" } });
      return tx.factura.update({ where: { id: f.id }, data: { metodoPago, observaciones: req.body?.observaciones !== undefined ? texto(req.body.observaciones) : f.observaciones }, include: includeFactura });
    }, { isolationLevel: "Serializable" });
    await registrarAuditoriaPostgreSQL({ req, modulo: "Facturación", accion: "ACTUALIZAR", registroId: nuevo.id, codigoRegistro: nuevo.codigo, descripcion: `Se actualizó la factura ${nuevo.codigo}.` });
    return res.json(salidaFactura(nuevo));
  } catch (e) { return errorFactura(res, e, "Error al actualizar la factura."); }
}

async function anular(req, res) {
  try {
    const motivo = texto(req.body?.motivoAnulacion);
    if (!motivo) fallo(400, "Debe indicar el motivo de anulación.");
    const { anterior, nuevo } = await prisma.$transaction(async (tx) => {
      const f = await getFactura(req.params?.id, tx);
      if (f.estado === "Anulada") fallo(400, "La factura ya se encuentra anulada.");
      await tx.movimientoCaja.updateMany({ where: { facturaId: f.id }, data: { facturaId: null, facturaCodigo: "", observacion: "Entrega sin factura generada" } });
      const nuevo = await tx.factura.update({ where: { id: f.id }, data: { estado: "Anulada", motivoAnulacion: motivo, fechaAnulacion: new Date(), fechaReversion: null }, include: includeFactura });
      return { anterior: f, nuevo };
    }, { isolationLevel: "Serializable" });
    await registrarAuditoriaPostgreSQL({ req, modulo: "Facturación", accion: "ANULAR", registroId: nuevo.id, codigoRegistro: nuevo.codigo, descripcion: `Se anuló la factura ${nuevo.codigo}.`, datosAnteriores: snapshotFactura(anterior), datosNuevos: snapshotFactura(nuevo) });
    return res.json({ mensaje: `Factura ${nuevo.codigo} anulada.`, factura: salidaFactura(nuevo) });
  } catch (e) { return errorFactura(res, e, "Error al anular la factura."); }
}

async function revertir(req, res) {
  try {
    const { anterior, nuevo } = await prisma.$transaction(async (tx) => {
      const f = await getFactura(req.params?.id, tx);
      if (f.estado !== "Anulada") fallo(400, "Solo se puede revertir una factura anulada.");
      if (f.fechaReversion) fallo(400, "Esta factura ya fue revertida.");
      const nuevo = await tx.factura.update({ where: { id: f.id }, data: { fechaReversion: new Date() }, include: includeFactura });
      return { anterior: f, nuevo };
    }, { isolationLevel: "Serializable" });
    await registrarAuditoriaPostgreSQL({ req, modulo: "Facturación", accion: "REVERTIR", registroId: nuevo.id, codigoRegistro: nuevo.codigo, descripcion: `Se revirtió la factura ${nuevo.codigo}.`, datosAnteriores: snapshotFactura(anterior), datosNuevos: snapshotFactura(nuevo) });
    return res.json({ mensaje: `Factura ${nuevo.codigo} revertida. Podrá corregirla conservando el consecutivo si es la última del pedido.`, factura: salidaFactura(nuevo) });
  } catch (e) { return errorFactura(res, e, "Error al revertir la factura."); }
}

async function eliminar(req, res) {
  try {
    const f = await prisma.$transaction(async (tx) => {
      const f = await getFactura(req.params?.id, tx);
      if (!esRevertida(f)) fallo(400, "Solo puede eliminarse una factura anulada y revertida.");
      const ultima = await tx.factura.findFirst({ where: { pedidoId: f.pedidoId }, orderBy: ordenFacturas });
      if (ultima?.id === f.id) fallo(409, "No puede eliminar la última factura revertida del pedido: se conserva para su corrección.");
      await tx.movimientoCaja.updateMany({ where: { facturaId: f.id }, data: { facturaId: null, facturaCodigo: "" } });
      await tx.factura.delete({ where: { id: f.id } });
      return f;
    }, { isolationLevel: "Serializable" });
    await registrarAuditoriaPostgreSQL({ req, modulo: "Facturación", accion: "ELIMINAR", registroId: f.id, codigoRegistro: f.codigo, descripcion: `Se eliminó la factura ${f.codigo}.` });
    return res.json({ mensaje: "Factura eliminada correctamente." });
  } catch (e) { return errorFactura(res, e, "Error al eliminar la factura."); }
}

export const facturaController = { listar, listarDisponibles, obtenerPorId, crear, actualizar, anular, revertir, eliminar };

// Same eligibility rules as the original factura controller at efc18c7.
const numero = (valor, fallback = 0) => {
  const n = Number(valor ?? fallback);
  return Number.isFinite(n) ? n : fallback;
};
export const esRevertida = (f) => f.estado === "Anulada" && Boolean(f.fechaReversion);
const centavos = (v) => v == null ? NaN : Math.round(numero(v) * 100);
export function creditoPagado(e) {
  const c = e.cartera;
  const total = centavos(e.total);
  if (!c || c.estado !== "Pagada" || c.metodoPagoOriginal !== "Cr\u00e9dito" ||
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
export function esEntregaFacturable(e) {
  if (!e || e.estado !== "Entregado") return false;
  const historial = e.pedido?.facturas || [];
  const ultima = historial[0];
  return (e.metodoPago !== "Cr\u00e9dito" || creditoPagado(e)) && historial.every(esRevertida) && (!ultima?.entregaId || ultima.entregaId === e.id);
}
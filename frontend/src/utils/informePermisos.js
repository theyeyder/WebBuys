// Politica de informes: misma tabla en backend y frontend.
const REGLAS = Object.freeze({
  resumen: null,
  ventas: [["caja", "ver"], ["entregas", "ver"]],
  facturas: [["facturacion", "ver"]],
  pedidos: [["pedidos", "ver"], ["pedidos", "descontar"]],
  entregas: [["entregas", "ver"], ["caja", "ver"]],
  inventario: [["inventario", "ver"]],
  productos: [["productos", "ver"], ["entregas", "ver"], ["caja", "ver"]],
  clientes: [["clientes", "ver"], ["entregas", "ver"], ["caja", "ver"]],
  caja: [["caja", "ver"]],
  cartera: [["cartera", "ver"]],
  "rutas-zonas": null,
  repartidores: [["entregas", "ver"], ["caja", "ver"]],
});
export const TIPOS_API = Object.freeze(Object.keys(REGLAS));
export function normalizarTipo(tipo) {
  const valor = String(tipo ?? "").trim().toLowerCase();
  return valor === "rutas_zonas" ? "rutas-zonas" : valor;
}
export function normalizarFormato(formato) {
  const valor = String(formato ?? "json").trim().toLowerCase();
  return valor === "excel" ? "xlsx" : valor;
}
export const FORMATOS = Object.freeze(["json", "html", "pdf", "xlsx"]);
export function autorizadoInforme(usuario, tipo, formato, permiso) {
  tipo = normalizarTipo(tipo);
  formato = normalizarFormato(formato);
  if (!usuario || !Object.hasOwn(REGLAS, tipo) || !FORMATOS.includes(formato)) return false;
  if (usuario.rol === "Administrador") return true;
  const reglas = REGLAS[tipo];
  if (!reglas || !reglas.every(([m, a]) => permiso(usuario, m, a) === true)) return false;
  return formato === "json" || [...new Set(reglas.map(([m]) => m))].every(m => permiso(usuario, m, "imprimir") === true);
}
export function catalogoInformes(usuario, permiso) {
  return TIPOS_API.filter(tipo => autorizadoInforme(usuario, tipo, "json", permiso));
}
export function periodoValido(desde, hasta) {
  const fechaValida = valor => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
    const fecha = new Date(`${valor}T00:00:00.000Z`);
    return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
  };
  return fechaValida(desde) && fechaValida(hasta) && desde <= hasta;
}

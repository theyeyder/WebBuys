
import {
  prisma, idCompatibilidad, numero, texto, resolverCompat, usuarioIdReq,
  registrarAuditoriaPostgreSQL, responderError
} from "./_transactional.js";

function salidaUsuario(u) {
  if (!u) return null;
  return { _id:idCompatibilidad(u), id:idCompatibilidad(u), postgresId:u.id, nombres:u.nombres, apellidos:u.apellidos, usuario:u.usuario };
}
function salidaPago(p) {
  if (!p) return null;
  return {
    _id:idCompatibilidad(p), id:idCompatibilidad(p), postgresId:p.id, legacyMongoId:p.legacyMongoId||null,
    valor:numero(p.valor), metodoPago:p.metodoPago, referencia:p.referencia, observacion:p.observacion,
    fechaPago:p.fechaPago, estado:p.estado,
    caja:p.caja?{_id:idCompatibilidad(p.caja),id:idCompatibilidad(p.caja),postgresId:p.caja.id,codigo:p.caja.codigo,estado:p.caja.estado}:null,
    usuario:salidaUsuario(p.usuario),
  };
}
function salidaCartera(c) {
  if (!c) return null;
  return {
    _id:idCompatibilidad(c), id:idCompatibilidad(c), postgresId:c.id, legacyMongoId:c.legacyMongoId||null,
    codigo:c.codigo, pedidoCodigo:c.pedidoCodigo,
    pedido:c.pedido?{_id:idCompatibilidad(c.pedido),id:idCompatibilidad(c.pedido),postgresId:c.pedido.id,codigo:c.pedido.codigo}:null,
    entrega:c.entrega?{_id:idCompatibilidad(c.entrega),id:idCompatibilidad(c.entrega),postgresId:c.entrega.id,pedidoCodigo:c.entrega.pedidoCodigo}:null,
    cliente:c.cliente?{_id:idCompatibilidad(c.cliente),id:idCompatibilidad(c.cliente),postgresId:c.cliente.id,codigo:c.cliente.codigo,nombre:c.cliente.nombre,documento:c.cliente.documento,telefono:c.cliente.telefono}:null,
    clienteCodigo:c.clienteCodigo,clienteNombre:c.clienteNombre,clienteDocumento:c.clienteDocumento,clienteTelefono:c.clienteTelefono,
    fechaEntrega:c.fechaEntrega,fechaVencimiento:c.fechaVencimiento,valorOriginal:numero(c.valorOriginal),
    totalAbonado:numero(c.totalAbonado),saldoPendiente:numero(c.saldoPendiente),metodoPagoOriginal:c.metodoPagoOriginal,
    estado:c.estado,observaciones:c.observaciones,createdAt:c.createdAt,updatedAt:c.updatedAt,
  };
}
const includeCartera={pedido:true,entrega:true,cliente:true,creadoPor:true,actualizadoPor:true};

async function listar(req,res){
  try{
    const rows=await prisma.cartera.findMany({where:req.query?.incluirRevertidas==="true"?{}:{estado:{not:"Revertida"}},include:includeCartera,orderBy:[{estado:"asc"},{fechaEntrega:"desc"}]});
    return res.json(rows.map(salidaCartera));
  }catch(e){return responderError(res,e,"No fue posible listar la cartera.");}
}

async function resumen(_req,res){
  try{
    const rows=await prisma.cartera.findMany({where:{estado:{not:"Revertida"}},select:{valorOriginal:true,totalAbonado:true,saldoPendiente:true,estado:true}});
    const out={valorOriginal:0,totalAbonado:0,saldoPendiente:0,cuentas:rows.length,pendientes:0,pagadas:0};
    for(const c of rows){
      out.valorOriginal+=numero(c.valorOriginal);out.totalAbonado+=numero(c.totalAbonado);out.saldoPendiente+=numero(c.saldoPendiente);
      if(c.estado==="Pagada")out.pagadas++;else out.pendientes++;
    }
    out.valorOriginal=Number(out.valorOriginal.toFixed(2));out.totalAbonado=Number(out.totalAbonado.toFixed(2));out.saldoPendiente=Number(out.saldoPendiente.toFixed(2));
    return res.json(out);
  }catch(e){return responderError(res,e,"No fue posible obtener el resumen de cartera.");}
}

async function obtenerPorId(req,res){
  try{
    const base=await resolverCompat(prisma.cartera,req.params?.id,true,"Cuenta de cartera");
    const c=await prisma.cartera.findUnique({where:{id:base.id},include:includeCartera});
    const pagos=await prisma.pagoCartera.findMany({where:{carteraId:c.id},include:{caja:true,usuario:true},orderBy:[{fechaPago:"desc"},{createdAt:"desc"}]});
    return res.json({cartera:salidaCartera(c),pagos:pagos.map(salidaPago)});
  }catch(e){return responderError(res,e,"No fue posible consultar la cuenta de cartera.");}
}

async function actualizar(req,res){
  try{
    const base=await resolverCompat(prisma.cartera,req.params?.id,true,"Cuenta de cartera");
    const uid=await usuarioIdReq(req);
    if(base.estado==="Revertida")return res.status(409).json({mensaje:"La cuenta está revertida y solo admite consulta."});
    const data={actualizadoPorId:uid};
    if(req.body?.fechaVencimiento!==undefined)data.fechaVencimiento=req.body.fechaVencimiento?new Date(req.body.fechaVencimiento):null;
    if(req.body?.observaciones!==undefined)data.observaciones=texto(req.body.observaciones);
    const c=await prisma.cartera.update({where:{id:base.id},data,include:includeCartera});
    await registrarAuditoriaPostgreSQL({req,modulo:"Cartera",accion:"ACTUALIZAR",registroId:c.id,codigoRegistro:c.codigo,descripcion:`Se actualizó la cartera ${c.codigo}.`});
    return res.json(salidaCartera(c));
  }catch(e){return responderError(res,e,"No fue posible actualizar la cuenta de cartera.");}
}

async function registrarPago(req,res){
  try{
    const base=await resolverCompat(prisma.cartera,req.params?.id,true,"Cuenta de cartera");

    const valor=Number(req.body?.valor);
    if(!Number.isFinite(valor)||valor<=0)return res.status(400).json({mensaje:"El valor del abono debe ser mayor que cero."});
    const metodoPago=texto(req.body?.metodoPago);
    if(!["Efectivo","Transferencia"].includes(metodoPago))return res.status(400).json({mensaje:"Seleccione Efectivo o Transferencia para registrar el abono."});
    const uid=await usuarioIdReq(req);

    const result=await prisma.$transaction(async tx=>{
      const caja=await cajaAbiertaBloqueada(tx);
      await tx.$queryRaw`SELECT id FROM carteras WHERE id = ${base.id}::uuid FOR UPDATE`;
      const cartera=await tx.cartera.findUnique({where:{id:base.id},include:includeCartera});
      if(!cartera || cartera.estado==="Revertida" || cartera.estado==="Pagada" || numero(cartera.saldoPendiente)<=0) fallo(409,"La cuenta no admite abonos.");
      if(valor>numero(cartera.saldoPendiente)) fallo(400,"El abono no puede superar el saldo pendiente.");
      if(cartera.entrega && cartera.entrega.estado!=="Entregado") fallo(409,"La entrega ya no está finalizada.");
      const pago=await tx.pagoCartera.create({
        data:{
          carteraId:cartera.id,entregaId:cartera.entregaId,pedidoId:cartera.pedidoId,clienteId:cartera.clienteId,cajaId:caja.id,
          valor,metodoPago,referencia:texto(req.body?.referencia),observacion:texto(req.body?.observacion),usuarioId:uid,estado:"Activo",
        },
      });
      const mov=await tx.movimientoCaja.create({
        data:{
          cajaId:caja.id,tipo:"Ingreso",origen:"Cartera",concepto:`Abono cartera ${cartera.codigo} - ${cartera.pedidoCodigo}`,
          valor,pedidoId:cartera.pedidoId,pedidoCodigo:cartera.pedidoCodigo,entregaId:cartera.entregaId,entregaCodigo:cartera.pedidoCodigo,
          clienteId:cartera.clienteId,clienteNombre:cartera.clienteNombre,metodoPago,afectaEfectivo:metodoPago==="Efectivo",
          carteraId:cartera.id,observacion:texto(req.body?.observacion)||"Abono de cartera",claveUnica:`CARTERA_PAGO:${pago.id}`,usuarioId:uid,estado:"Activo",
        },
      });
      await tx.pagoCartera.update({where:{id:pago.id},data:{movimientoCajaId:mov.id}});
      const totalAbonado=Number((numero(cartera.totalAbonado)+valor).toFixed(2));
      const saldoPendiente=Number(Math.max(0,numero(cartera.valorOriginal)-totalAbonado).toFixed(2));
      const estado=saldoPendiente<=0?"Pagada":totalAbonado>0?"Abonada":"Pendiente";
      const c=await tx.cartera.update({where:{id:cartera.id},data:{totalAbonado,saldoPendiente,estado,actualizadoPorId:uid},include:includeCartera});
      return {cartera:c,pago};
    },{isolationLevel:"Serializable"});

    await registrarAuditoriaPostgreSQL({req,modulo:"Cartera",accion:"PAGO",registroId:result.cartera.id,codigoRegistro:result.cartera.codigo,descripcion:`Se registró un abono en ${result.cartera.codigo}.`});
    const detalle=await prisma.cartera.findUnique({where:{id:result.cartera.id},include:includeCartera});
    const pagos=await prisma.pagoCartera.findMany({where:{carteraId:detalle.id},include:{caja:true,usuario:true},orderBy:[{fechaPago:"desc"},{createdAt:"desc"}]});
    return res.status(201).json({mensaje:detalle.estado==="Pagada"?"Pago registrado. La cuenta quedó pagada completamente.":"Abono registrado correctamente.",cartera:salidaCartera(detalle),pagos:pagos.map(salidaPago)});
  }catch(e){return errorOperacion(res,e,"No fue posible registrar el abono de cartera.");}
}

function fallo(status,mensaje){const e=new Error(mensaje);e.status=status;throw e;}
function errorOperacion(res,e,mensaje){
  if(e.status)return res.status(e.status).json({mensaje:e.message});
  if(e.code==="P2034"||e.code==="P2002")return res.status(409).json({mensaje:"Hubo otra operación simultánea. Actualice la cuenta y vuelva a intentar."});
  console.error(mensaje,e);return res.status(500).json({mensaje});
}
const centavos=v=>Math.round(numero(v)*100);
async function cajaAbiertaBloqueada(tx,id=null){
  const candidata=id?await tx.caja.findUnique({where:{id}}):await tx.caja.findFirst({where:{estado:"Abierta"},orderBy:{fechaApertura:"desc"}});
  if(!candidata)fallo(409,"Debe abrir una caja antes de continuar.");
  await tx.$queryRaw`SELECT id FROM cajas WHERE id = ${candidata.id}::uuid FOR UPDATE`;
  const caja=await tx.caja.findUnique({where:{id:candidata.id}});
  if(!caja||caja.estado!=="Abierta")fallo(409,`La caja ${candidata.codigo} está cerrada. Para corregir un registro erróneo, revierta primero su cierre en Caja.`);
  return caja;
}

async function revertirPago(req,res){
  try{
    if(req.usuario?.rol!=="Administrador")fallo(403,"Solo un Administrador puede revertir abonos.");
    const motivo=texto(req.body?.motivo), modo=texto(req.body?.modo), referencia=texto(req.body?.referenciaDevolucion);
    if(motivo.length<5||motivo.length>1000)fallo(400,"Indique un motivo de 5 a 1000 caracteres.");
    if(!["error","devolucion"].includes(modo)||req.body?.confirmado!==true)fallo(400,"Seleccione y confirme el tipo de reversión.");
    if(referencia.length>120)fallo(400,"La referencia no puede superar 120 caracteres.");
    const uid=await usuarioIdReq(req);
    if(!uid)fallo(403,"No se pudo identificar al usuario responsable.");
    const result=await prisma.$transaction(async tx=>{
      const base=await resolverCompat(tx.cartera,req.params.id,true,"Cuenta de cartera");
      const ref=await resolverCompat(tx.pagoCartera,req.params.pagoId,true,"Abono");
      if(ref.carteraId!==base.id)fallo(404,"El abono no pertenece a esta cuenta.");
      if(ref.estado!=="Activo")fallo(409,"Este abono ya no está activo.");
      if(!ref.cajaId||!ref.movimientoCajaId)fallo(409,"El abono no tiene un movimiento de caja verificable. Requiere revisión contable.");
      const caja=await cajaAbiertaBloqueada(tx,modo==="error"?ref.cajaId:null);
      await tx.$queryRaw`SELECT id FROM carteras WHERE id = ${base.id}::uuid FOR UPDATE`;
      const c=await tx.cartera.findUnique({where:{id:base.id},include:includeCartera});
      const p=await tx.pagoCartera.findUnique({where:{id:ref.id},include:{movimientoCaja:true,caja:true}});
      if(!c||c.estado==="Revertida"||!p||p.estado!=="Activo"||p.carteraId!==c.id)fallo(409,"La cuenta o el abono cambió. Actualice la información.");
      if(c.entrega && c.entrega.estado!=="Entregado")fallo(409,"La entrega ya no está finalizada. Requiere revisión contable.");
      // Una factura interna emitida por crédito presupone el recaudo completo.
      const referenciasFactura = [c.pedidoId && { pedidoId: c.pedidoId }, c.entregaId && { entregaId: c.entregaId }].filter(Boolean);
      if (referenciasFactura.length) {
        const factura = await tx.factura.findFirst({ where: { OR: referenciasFactura, estado: { not: "Anulada" } }, select: { codigo: true } });
        if (factura) fallo(409, `La cuenta tiene la factura vigente ${factura.codigo}. Anúlela antes de revertir un abono; revierta la factura si desea corregirla después.`);
      }
      const m=p.movimientoCaja;
      if(!m||m.estado!=="Activo"||m.tipo!=="Ingreso"||m.origen!=="Cartera"||m.carteraId!==c.id||m.cajaId!==p.cajaId||m.metodoPago!==p.metodoPago||centavos(m.valor)!==centavos(p.valor)||!['Efectivo','Transferencia'].includes(p.metodoPago)||m.afectaEfectivo!==(p.metodoPago==="Efectivo"))fallo(409,"El movimiento original no coincide con el abono. Requiere revisión contable.");
      const suma=await tx.pagoCartera.aggregate({where:{carteraId:c.id,estado:"Activo"},_sum:{valor:true}});
      const abonado=centavos(suma._sum.valor), valor=centavos(p.valor), original=centavos(c.valorOriginal);
      if(![valor,abonado,original].every(Number.isSafeInteger)||valor<=0||abonado<valor||abonado>original||abonado!==centavos(c.totalAbonado)||original-abonado!==centavos(c.saldoPendiente))fallo(409,"Los saldos no coinciden con los abonos activos. Requiere revisión contable.");
      let compensacion=null;
      if(modo==="error"){
        await tx.movimientoCaja.update({where:{id:m.id},data:{estado:"Anulado"}});
      }else{
        if(p.metodoPago==="Transferencia"&&!referencia)fallo(400,"Indique la referencia de la devolución por transferencia.");
        if(p.metodoPago==="Efectivo"){
          const movimientos=await tx.movimientoCaja.findMany({where:{cajaId:caja.id,estado:"Activo",afectaEfectivo:true},select:{tipo:true,valor:true}});
          const disponible=movimientos.reduce((n,x)=>n+(x.tipo==="Ingreso"?centavos(x.valor):x.tipo==="Egreso"?-centavos(x.valor):0),centavos(caja.saldoInicial));
          if(valor>disponible)fallo(409,"La devolución supera el efectivo disponible en la caja abierta.");
        }
        compensacion=await tx.movimientoCaja.create({data:{cajaId:caja.id,tipo:"Egreso",origen:"Cartera",concepto:`Devolución abono ${c.codigo} - ${c.pedidoCodigo}`,valor:p.valor,pedidoId:p.pedidoId,pedidoCodigo:c.pedidoCodigo,entregaId:p.entregaId,entregaCodigo:c.pedidoCodigo,clienteId:p.clienteId,clienteNombre:c.clienteNombre,metodoPago:p.metodoPago,afectaEfectivo:p.metodoPago==="Efectivo",carteraId:c.id,observacion:`${motivo}${referencia?" | Referencia devolución: "+referencia:""}`,claveUnica:`CARTERA_REVERSO:${p.id}`,usuarioId:uid,estado:"Activo"}});
      }
      const cambio=await tx.pagoCartera.updateMany({where:{id:p.id,estado:"Activo"},data:{estado:"Revertido"}});
      if(cambio.count!==1)fallo(409,"El abono ya fue revertido.");
      const totalAbonado=(abonado-valor)/100,saldoPendiente=(original-abonado+valor)/100;
      const actual=await tx.cartera.update({where:{id:c.id},data:{totalAbonado,saldoPendiente,estado:totalAbonado>0?"Abonada":"Pendiente",actualizadoPorId:uid},include:includeCartera});
      const u=req.usuario;
      await tx.auditoria.create({data:{usuarioId:uid,codigoUsuario:u.codigo||"",nombreUsuario:[u.nombres,u.apellidos].filter(Boolean).join(" ")||u.usuario||"",modulo:"Cartera",accion:"REVERTIR_ABONO",registroId:p.id,codigoRegistro:c.codigo,descripcion:`Reversión de abono ${c.codigo} (${modo}). Motivo: ${motivo}`,datosAnteriores:{pagoId:p.id,valor:numero(p.valor),metodoPago:p.metodoPago,estado:p.estado,cajaOriginal:p.caja?.codigo||"",movimientoOriginalId:m.id,clienteId:p.clienteId,clienteNombre:c.clienteNombre,totalAbonado:numero(c.totalAbonado),saldoPendiente:numero(c.saldoPendiente)},datosNuevos:{estado:"Revertido",modo,motivo,referenciaDevolucion:referencia,caja:caja.codigo,movimientoCompensatorioId:compensacion?.id||null,estadoMovimientoOriginal:modo==="error"?"Anulado":"Activo",totalAbonado,saldoPendiente},ip:String(req.ip||"").slice(0,64)}});
      const pagos=await tx.pagoCartera.findMany({where:{carteraId:c.id},include:{caja:true,usuario:true},orderBy:[{fechaPago:"desc"},{createdAt:"desc"}]});
      return {cartera:salidaCartera(actual),pagos:pagos.map(salidaPago)};
    },{isolationLevel:"Serializable"});
    return res.json({...result,mensaje:"Abono revertido correctamente. Se actualizó el saldo de cartera."});
  }catch(e){return errorOperacion(res,e,"No fue posible revertir el abono.");}
}

export const carteraController={listar,resumen,obtenerPorId,actualizar,registrarPago,revertirPago};

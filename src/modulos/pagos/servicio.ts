import { randomBytes, randomUUID } from 'node:crypto';

import { baseDatos } from '../../compartido/base-datos';
import {
  contarAusenciasRecientes,
  MIN_AUSENCIAS_MARCA,
  VENTANA_CERRADAS_AUSENCIAS,
} from '../../compartido/clientes-barberia';
import { configuracion } from '../../compartido/configuracion';
import {
  calcularMontoAnticipo,
  esquemaPoliticaAnticipo,
  type AnticipoPrevisto,
  type CuentaPagos,
  type EntradaConsultaAnticipoPrevisto,
  type EntradaCuentaPagos,
} from '../../compartido/contrato';
import { ErrorNegocio } from '../../compartido/errores';
import {
  type AvisoPago,
  pasarelaActual,
  verificarFirma,
  firmarAviso,
  paginaValida,
  enlacePayphone,
} from '../../compartido/pasarelas';
import { cifrar, descifrar, sinPasarela } from '../../compartido/pasarelas/cuentas';
import { funcionalidadDisponible } from '../../compartido/plan';
import { registro } from '../../compartido/registro';
import { ahora } from '../../compartido/reloj';
import type { Prisma } from '../../generado/prisma/client';
import { avisarCita, avisarPagoTardio } from '../notificaciones/servicio';
import { eliminarFotosReferencia, preparar } from '../reservas/servicio';
import {
  anticipoPausadoPorDevoluciones,
  bloquearPausaAnticipo,
  procesarReversoPendiente,
  solicitarDevolucion,
} from './devoluciones';
import { esquemaEvento, esquemaNotificacion } from './esquemas';

const noEncontrado = () => new ErrorNegocio('NO_ENCONTRADO', 404, 'No encontramos ese pago');
const vencido = () =>
  new ErrorNegocio('ANTICIPO_VENCIDO', 409, 'Venció el plazo para pagar el anticipo');
const transaccion = { timeout: 12000, maxWait: 10000 };
type ClienteBaseDatos = typeof baseDatos | Prisma.TransactionClient;
const condiciones =
  'Si cancelas dentro del plazo o cancela la barbería, recibes el anticipo completo. Si cancelas tarde o no llegas, la barbería lo conserva. Se solicita el reverso el mismo día del pago. Si no es posible, la barbería debe devolverte el dinero en cinco días hábiles.';

export async function estadoCuenta(barberiaId: string): Promise<CuentaPagos> {
  const proveedor = configuracion.PASARELA_PAGOS;
  const cuentas = await baseDatos.cuentaPagos.findMany({
    where: { barberiaId, activa: true },
    select: { proveedor: true, ultimosCuatro: true },
  });
  return {
    proveedor,
    ultimosCuatro: cuentas.find((c) => c.proveedor === proveedor)?.ultimosCuatro ?? null,
    permitePayphone: Boolean(configuracion.PAGOS_CLAVE_CIFRADO) && proveedor !== 'memoria',
    terminacionPayphone: cuentas.find((c) => c.proveedor === 'payphone')?.ultimosCuatro ?? null,
  };
}

export async function conectar(barberiaId: string, actorId: string, entrada: EntradaCuentaPagos) {
  const proveedor = entrada.proveedor;
  if (
    proveedor === 'simulada' &&
    (configuracion.PASARELA_PAGOS !== 'simulada' ||
      (!configuracion.PAGOS_SECRETO_WEBHOOK && configuracion.NODE_ENV !== 'test'))
  )
    throw sinPasarela();
  if (proveedor === 'payphone' && !(await estadoCuenta(barberiaId)).permitePayphone)
    throw sinPasarela();
  const datos =
    entrada.proveedor === 'simulada'
      ? { token: randomBytes(32).toString('hex'), tienda: 'demo-' + randomUUID() }
      : { token: entrada.token, tienda: entrada.tienda };
  const cuenta = {
    barberiaId,
    id: randomUUID(),
    proveedor,
    versionClave: configuracion.PAGOS_VERSION_CLAVE,
  };
  const cifrado = cifrar(cuenta, datos);
  await baseDatos.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM barberias WHERE id = ${barberiaId}::uuid FOR UPDATE`;
    await tx.cuentaPagos.updateMany({
      where: { barberiaId, proveedor, activa: true },
      data: { activa: false },
    });
    await tx.cuentaPagos.create({
      data: { ...cuenta, cifrado, ultimosCuatro: datos.token.slice(-4) },
    });
    await tx.registroAuditoria.create({
      data: {
        actorId,
        barberiaId,
        tipoEntidad: 'CuentaPagos',
        entidadId: cuenta.id,
        accion: 'CUENTA_PAGOS_CONECTADA',
        despues: { proveedor },
      },
    });
  });
  return estadoCuenta(barberiaId);
}

// Decide si a este cliente se le pide anticipo y cuánto. Solo lee: la comparten la reserva y la
// consulta previa (D-146). `contarPorTelefono` suma las citas sin cuenta con el teléfono del perfil.
async function calcularAnticipo(
  cliente: ClienteBaseDatos,
  barberiaId: string,
  clienteId: string,
  servicioId: string,
  precio: Prisma.Decimal,
  inicio: Date,
  instante: Date,
  contarPorTelefono: boolean,
) {
  if (await anticipoPausadoPorDevoluciones(cliente, barberiaId, ahora())) return null;
  const reglas = await cliente.barberia.findFirstOrThrow({
    where: { id: barberiaId },
    select: {
      anticipoActivo: true,
      alcanceAnticipo: true,
      minutosMinCancelacion: true,
      minutosPagoAnticipo: true,
      zonaHoraria: true,
      tipoAnticipo: true,
      montoAnticipo: true,
      porcentajeAnticipo: true,
      servicios: { where: { id: servicioId }, select: { sinAnticipo: true } },
      cuentasPagos: { where: { activa: true, proveedor: configuracion.PASARELA_PAGOS } },
    },
  });
  if (!reglas.anticipoActivo || reglas.servicios[0]?.sinAnticipo || precio.isZero()) return null;
  if (reglas.alcanceAnticipo === 'CON_AUSENCIAS') {
    if (!(await funcionalidadDisponible(barberiaId, 'RIESGO_AUSENCIA', cliente, instante))) {
      return null;
    }
    const telefono = contarPorTelefono
      ? (
          await cliente.usuario.findUniqueOrThrow({
            where: { id: clienteId },
            select: { telefono: true },
          })
        ).telefono
      : null;
    const cerradas = await cliente.cita.findMany({
      where: {
        barberiaId,
        OR: [{ clienteId }, ...(telefono ? [{ clienteId: null, telefonoCliente: telefono }] : [])],
        estado: { in: ['COMPLETADA', 'AUSENTE'] },
        iniciaEn: { lt: instante },
      },
      orderBy: [{ iniciaEn: 'desc' }, { id: 'desc' }],
      take: VENTANA_CERRADAS_AUSENCIAS,
      select: { estado: true },
    });
    const ausencias = contarAusenciasRecientes(cerradas);
    const anticipacion = inicio.getTime() - instante.getTime();
    if (ausencias < MIN_AUSENCIAS_MARCA && !(ausencias === 1 && anticipacion < 2 * 60 * 60_000)) {
      return null;
    }
  }
  const cuenta = reglas.cuentasPagos[0];
  if (
    !cuenta ||
    (configuracion.PASARELA_PAGOS === 'simulada' &&
      configuracion.NODE_ENV !== 'test' &&
      !configuracion.PAGOS_SECRETO_WEBHOOK)
  )
    throw sinPasarela();
  descifrar(cuenta);
  if (
    reglas.tipoAnticipo === 'PORCENTAJE' &&
    (!reglas.porcentajeAnticipo || reglas.porcentajeAnticipo < 10 || reglas.porcentajeAnticipo > 50)
  )
    throw sinPasarela();
  const monto = calcularMontoAnticipo(precio.toFixed(2), {
    tipoAnticipo: reglas.tipoAnticipo,
    montoAnticipo: reglas.montoAnticipo?.toFixed(2) ?? null,
    porcentajeAnticipo: reglas.porcentajeAnticipo,
  });
  const venceEn = new Date(
    Math.min(inicio.getTime(), instante.getTime() + reglas.minutosPagoAnticipo * 60000),
  );
  if (venceEn <= instante) throw vencido();
  return {
    cuentaPagosId: cuenta.id,
    venceEn,
    politica: {
      monto,
      venceEn: venceEn.toISOString(),
      zonaHoraria: reglas.zonaHoraria,
      condiciones,
      minutosMinCancelacion: reglas.minutosMinCancelacion,
      devolucionHastaEn: new Date(
        inicio.getTime() - reglas.minutosMinCancelacion * 60000,
      ).toISOString(),
    },
  };
}

// Se ejecuta en la misma transacción de reserva, con los bloqueos de barbero y cliente.
export async function prepararAnticipo(
  tx: Prisma.TransactionClient,
  barberiaId: string,
  clienteId: string,
  servicioId: string,
  precio: Prisma.Decimal,
  inicio: Date,
  instante: Date,
) {
  await bloquearPausaAnticipo(tx, barberiaId);
  return calcularAnticipo(tx, barberiaId, clienteId, servicioId, precio, inicio, instante, true);
}

// T10.323, D-146: lo que se le pedirá a quien consulta si reserva ese servicio a esa hora. No
// escribe ni bloquea y no dice el motivo; al crear la cita sigue decidiendo POST /citas.
export async function anticipoPrevisto(
  usuarioId: string,
  id: string,
  consulta: EntradaConsultaAnticipoPrevisto,
): Promise<AnticipoPrevisto> {
  const instante = ahora();
  const { barberia, servicioId, precio } = await preparar(baseDatos, id, {
    servicioId: consulta.servicioId.toLowerCase(),
  });
  const anticipo = barberia.anticipoActivo
    ? await calcularAnticipo(
        baseDatos,
        barberia.id,
        usuarioId,
        servicioId,
        precio,
        new Date(consulta.iniciaEn),
        instante,
        // D-146: el teléfono no se verifica; contarlo dejaría deducir las ausencias de otro.
        false,
      )
    : null;
  if (!anticipo) return { requiereAnticipo: false };
  const { monto, devolucionHastaEn } = anticipo.politica;
  return {
    requiereAnticipo: true,
    monto,
    saldo: precio.minus(monto).toFixed(2),
    minutosParaPagar: Math.max(
      1,
      Math.floor((anticipo.venceEn.getTime() - instante.getTime()) / 60_000),
    ),
    devolucionHastaEn,
  };
}

const seleccionPago = {
  id: true,
  citaId: true,
  barberiaId: true,
  estado: true,
  monto: true,
  referenciaPasarela: true,
  cuentaPagos: true,
  transaccionPasarela: true,
  urlPago: true,
  cita: {
    select: {
      estado: true,
      anticipoVenceEn: true,
      anticipoAceptadoEn: true,
      politicaAnticipo: true,
      archivoFotoReferencia: true,
    },
  },
} satisfies Prisma.PagoSelect;
type Pago = Prisma.PagoGetPayload<{ select: typeof seleccionPago }>;
function cobroDe(pago: Pago) {
  const cuenta = pago.cuentaPagos;
  if (!cuenta || cuenta.proveedor !== configuracion.PASARELA_PAGOS || !pago.referenciaPasarela)
    throw sinPasarela();
  return {
    referencia: pago.referenciaPasarela,
    monto: pago.monto.toFixed(2),
    cuenta: descifrar(cuenta),
  };
}

async function bloquearCita(tx: Prisma.TransactionClient, citaId: string) {
  await tx.$queryRaw`SELECT id FROM citas WHERE id = ${citaId}::uuid FOR UPDATE`;
}

export async function iniciarCobro(clienteId: string, citaId: string) {
  return baseDatos.$transaction(async (tx) => {
    const cita = await tx.cita.findFirst({
      where: { id: citaId, clienteId },
      select: { barberiaId: true },
    });
    if (!cita) throw noEncontrado();
    await bloquearCita(tx, citaId);
    const pago = await tx.pago.findFirst({
      where: { citaId, barberiaId: cita.barberiaId, tipo: 'ANTICIPO' },
      select: seleccionPago,
    });
    if (!pago) throw noEncontrado();
    const instante = ahora();
    if (!pago.cita.politicaAnticipo) throw noEncontrado();
    const politica = esquemaPoliticaAnticipo.parse(pago.cita.politicaAnticipo);
    if (!pago.cita.anticipoVenceEn || pago.cita.anticipoVenceEn <= instante) throw vencido();
    if (pago.cita.estado !== 'PENDIENTE' || pago.estado !== 'PENDIENTE')
      throw new ErrorNegocio('TRANSICION_INVALIDA', 409, 'La cita ya no admite pagos');
    const cobro = cobroDe(pago);
    const enlace = (url: string) => ({
      url: configuracion.PASARELA_PAGOS === 'payphone' ? enlacePayphone(cobro) : url,
    });
    const registrarAceptacion = async () => {
      await tx.cita.update({ where: { id: citaId }, data: { anticipoAceptadoEn: instante } });
      await tx.registroAuditoria.create({
        data: {
          barberiaId: pago.barberiaId,
          actorId: clienteId,
          tipoEntidad: 'Pago',
          entidadId: pago.id,
          accion: 'POLITICA_ANTICIPO_ACEPTADA',
          despues: { politica, aceptadoEn: instante.toISOString() },
        },
      });
    };
    if (pago.urlPago) {
      // D-144: reprogramar cambia la fecha límite de devolución; se registra lo aceptado ahora, sin
      // crear otro cobro ni otro enlace.
      const ultima = await tx.registroAuditoria.findFirst({
        where: {
          barberiaId: pago.barberiaId,
          entidadId: pago.id,
          tipoEntidad: 'Pago',
          accion: 'POLITICA_ANTICIPO_ACEPTADA',
        },
        orderBy: { creadoEn: 'desc' },
        select: { despues: true },
      });
      if (fechaAceptada(ultima?.despues) !== politica.devolucionHastaEn)
        await registrarAceptacion();
      return enlace(pago.urlPago);
    }
    const url = await pasarelaActual().preparar(cobro);
    if (ahora() >= pago.cita.anticipoVenceEn) throw vencido();
    await tx.pago.update({ where: { id: pago.id }, data: { urlPago: url } });
    await registrarAceptacion();
    return enlace(url);
  }, transaccion);
}

// La fecha límite de devolución de una aceptación guardada en la auditoría.
function fechaAceptada(despues: Prisma.JsonValue | undefined): string | undefined {
  const politica = (despues as { politica?: unknown } | null | undefined)?.politica;
  return esquemaPoliticaAnticipo.safeParse(politica).data?.devolucionHastaEn;
}

async function procesarAviso(aviso: AvisoPago) {
  const identidad = await baseDatos.pago.findFirst({
    where: { referenciaPasarela: aviso.referencia, tipo: 'ANTICIPO' },
    select: seleccionPago,
  });
  if (!identidad) throw noEncontrado();
  if (!identidad.cita.anticipoAceptadoEn) throw noEncontrado();
  if (identidad.transaccionPasarela) return;
  const cobroConfirmacion = cobroDe(identidad);
  const instanteCobro = ahora();
  let aprobadoConfirmado: boolean | undefined;
  let errorConfirmacion: unknown;
  try {
    aprobadoConfirmado = await pasarelaActual().confirmar(cobroConfirmacion, aviso);
  } catch (error) {
    errorConfirmacion = error;
  }
  const resultado = await baseDatos.$transaction(async (tx) => {
    const identidadCita = { citaId: identidad.citaId, barberiaId: identidad.barberiaId };
    // Mismo bloqueo que cancelar. Releer tras esperar para serializar webhook, retorno y vencimiento.
    await bloquearCita(tx, identidad.citaId);
    const pago = await tx.pago.findFirstOrThrow({
      where: { ...identidadCita, referenciaPasarela: aviso.referencia },
      select: seleccionPago,
    });
    if (!pago.cita.anticipoAceptadoEn) throw noEncontrado();
    if (pago.transaccionPasarela) return null;
    if (errorConfirmacion !== undefined) throw errorConfirmacion;
    const cobro = cobroDe(pago);
    const aprobado = aprobadoConfirmado === true;
    const instante = ahora();
    const pendiente = pago.cita.estado === 'PENDIENTE';
    const vigente = pendiente && pago.cita.anticipoVenceEn && pago.cita.anticipoVenceEn > instante;
    const confirmar = Boolean(aprobado && vigente);
    const devolver = aprobado && !confirmar;
    const estado = confirmar ? 'APROBADO' : devolver ? 'PENDIENTE' : 'FALLIDO';
    await tx.pago.update({
      where: { id: pago.id },
      data: {
        estado,
        transaccionPasarela: aviso.transaccion,
        urlPago: null,
        anticipoCobradoEn: aprobado ? instanteCobro : null,
      },
    });
    const devolucion = devolver
      ? await solicitarDevolucion(tx, pago.citaId, pago.barberiaId, instante, true)
      : null;
    if (pendiente) {
      await tx.registroAuditoria.create({
        data: {
          barberiaId: pago.barberiaId,
          entidadId: pago.citaId,
          tipoEntidad: 'Cita',
          accion: confirmar ? 'CITA_CONFIRMADA' : vigente ? 'CITA_CANCELADA' : 'ANTICIPO_VENCIDO',
          antes: { estado: 'PENDIENTE' },
          despues: { estado: confirmar ? 'CONFIRMADA' : 'CANCELADA' },
        },
      });
      await tx.cita.update({
        where: { id: pago.citaId },
        data: confirmar
          ? { estado: 'CONFIRMADA' }
          : {
              estado: 'CANCELADA',
              canceladaEn: instante,
              archivoFotoReferencia: null,
              motivoCancelacion: vigente ? 'Pago rechazado' : 'Anticipo vencido',
            },
      });
    }
    await tx.registroAuditoria.create({
      data: {
        barberiaId: pago.barberiaId,
        entidadId: pago.id,
        tipoEntidad: 'Pago',
        accion: devolver
          ? 'ANTICIPO_TARDIO'
          : confirmar
            ? 'ANTICIPO_APROBADO'
            : 'ANTICIPO_RECHAZADO',
        despues: { citaId: pago.citaId, estado, monto: cobro.monto },
      },
    });
    return {
      citaId: pago.citaId,
      barberiaId: pago.barberiaId,
      devolucion,
      cancelada: pendiente && !confirmar,
      // D-126: los avisos dependen del cambio de estado de la cita, no del proveedor de pago.
      confirmada: confirmar,
      pagoTardio: devolver && (pendiente || pago.cita.estado === 'CANCELADA'),
      pagoRechazado: pendiente && !confirmar && Boolean(vigente) && !aprobado,
      monto: cobro.monto,
      foto: pago.cita.archivoFotoReferencia,
      ofrecerHorario: pendiente && !confirmar && vigente,
    };
  }, transaccion);
  // D-126: tras el commit y una sola vez (la segunda vía vuelve antes de llegar aquí).
  if (resultado?.confirmada) avisarCita('CITA_CREADA', resultado.citaId);
  if (resultado?.pagoTardio) avisarPagoTardio(resultado.citaId, resultado.monto);
  if (resultado?.cancelada) {
    if (resultado.ofrecerHorario)
      void import('../../tareas/ofrecer-horarios-liberados')
        .then((m) => m.ofrecerHorariosLiberados())
        .catch((error: unknown) => {
          registro.error(
            { error: error instanceof Error ? error.message : 'desconocido' },
            'No se pudo ofrecer el horario liberado por un anticipo rechazado',
          );
        });
    if (resultado.foto) eliminarFotosReferencia([resultado.foto]);
    // Un pago tardío ya avisó al cliente con su propio texto; el barbero y el panel nunca se enteran
    // de una reserva que no se confirmó.
    if (!resultado.pagoTardio)
      avisarCita('CITA_CANCELADA', resultado.citaId, resultado.devolucion !== null, {
        causa: resultado.pagoRechazado ? 'PAGO_RECHAZADO' : 'VENCIDA',
      });
  }
  if (resultado?.devolucion)
    await procesarReversoPendiente(resultado.devolucion, resultado.barberiaId);
}

export async function webhook(cuerpo: Buffer, firma: string) {
  if (configuracion.PASARELA_PAGOS === 'desactivada') throw noEncontrado();
  const payphone = configuracion.PASARELA_PAGOS === 'payphone';
  if (!payphone) verificarFirma(cuerpo, firma);
  let datos: unknown;
  try {
    datos = JSON.parse(cuerpo.toString());
  } catch {
    throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Aviso inválido');
  }
  if (payphone) {
    const aviso = esquemaNotificacion.safeParse(datos);
    if (!aviso.success) throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Aviso inválido');
    await retorno(aviso.data.ClientTransactionId, aviso.data.TransactionId);
    return { Response: true, ErrorCode: '000' };
  }
  const evento = esquemaEvento.safeParse(datos);
  if (!evento.success) throw new ErrorNegocio('DATOS_INVALIDOS', 422, 'Aviso inválido');
  await procesarAviso({ ...evento.data, transaccion: evento.data.referencia });
  return { datos: { recibido: true } };
}

export async function retorno(referencia: string, id: number) {
  if (configuracion.PASARELA_PAGOS !== 'payphone') throw noEncontrado();
  await procesarAviso({ referencia, transaccion: String(id) });
}

export async function validarPagina(referencia: string, firma: string) {
  // La pagina de prueba solo existe con la pasarela simulada (o memoria en pruebas).
  if (configuracion.PASARELA_PAGOS === 'payphone' || configuracion.PASARELA_PAGOS === 'desactivada')
    throw noEncontrado();
  if (!paginaValida(referencia, firma)) throw noEncontrado();
  const pago = await baseDatos.pago.findFirst({
    where: {
      referenciaPasarela: referencia,
      tipo: 'ANTICIPO',
      cita: { anticipoAceptadoEn: { not: null } },
    },
    select: { monto: true },
  });
  if (!pago) throw noEncontrado();
  return pago.monto.toFixed(2);
}

export async function simular(referencia: string, firma: string, aprobado: boolean) {
  await validarPagina(referencia, firma);
  const cuerpo = Buffer.from(JSON.stringify({ referencia, aprobado }));
  return webhook(cuerpo, firmarAviso(cuerpo));
}

// La salida hacia Payphone debe originarse desde el dominio registrado en Developers.
export async function abrirPayphone(referencia: string, firma: string) {
  if (configuracion.PASARELA_PAGOS !== 'payphone') throw noEncontrado();
  const pago = await baseDatos.pago.findFirst({
    where: {
      referenciaPasarela: referencia,
      tipo: 'ANTICIPO',
      estado: 'PENDIENTE',
      cita: {
        estado: 'PENDIENTE',
        anticipoVenceEn: { gt: ahora() },
        anticipoAceptadoEn: { not: null },
      },
    },
    select: seleccionPago,
  });
  if (!pago?.urlPago || !paginaValida(referencia, firma, cobroDe(pago).cuenta.token))
    throw noEncontrado();
  return pago.urlPago;
}

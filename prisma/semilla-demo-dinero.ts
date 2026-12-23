// Guarda la agenda de la semilla (D-132): bloqueos, citas, pagos (finales y anticipos de prueba) y
// la auditoría que dejaría la API al recorrer los mismos estados.
import { baseDatos } from '../src/compartido/base-datos';
import type { Prisma } from '../src/generado/prisma/client';
import { DIA_MS, enLotes, HORA_MS, idDemo, type CitaDemo } from './semilla-demo-base';
import type { Agenda } from './semilla-demo-agenda';

export async function guardarAgenda(agenda: Agenda, ahora: Date): Promise<void> {
  const citas: Prisma.CitaCreateManyInput[] = [];
  const pagos: Prisma.PagoCreateManyInput[] = [];
  const auditorias: Prisma.RegistroAuditoriaCreateManyInput[] = [];

  const auditar = (
    cita: CitaDemo,
    accion: string,
    creadoEn: Date,
    extra: Partial<Prisma.RegistroAuditoriaCreateManyInput> & {
      despues: Prisma.InputJsonValue;
    },
  ) => {
    auditorias.push({
      barberiaId: cita.barberia.id,
      accion,
      tipoEntidad: 'Cita',
      entidadId: cita.id,
      creadoEn,
      ...extra,
    });
  };

  for (const cita of agenda.citas) {
    const { anticipo, final } = cita;
    const confirmada = cita.estado === 'CONFIRMADA';
    const faltan = cita.iniciaEn.getTime() - ahora.getTime();
    citas.push({
      id: cita.id,
      barberiaId: cita.barberia.id,
      clienteId: cita.clienteId,
      perfilBarberoId: cita.barbero.perfilId,
      servicioId: cita.servicio.id,
      nombreCliente: cita.nombreCliente,
      telefonoCliente: cita.telefonoCliente,
      iniciaEn: cita.iniciaEn,
      terminaEn: cita.terminaEn,
      precioReserva: cita.servicio.precio,
      duracionReserva: cita.servicio.duracion,
      estado: cita.estado,
      notas: cita.notas,
      canceladaPorId: cita.canceladaPorId,
      canceladaEn: cita.canceladaEn,
      motivoCancelacion: cita.motivo,
      politicaAnticipo: anticipo?.politica,
      anticipoAceptadoEn: anticipo?.aceptadoEn,
      anticipoVenceEn: anticipo?.venceEn,
      // Lo que ya está dentro de la ventana del recordatorio se da por avisado.
      recordatorio24hEnviadoEn: confirmada && faltan <= DIA_MS ? ahora : null,
      recordatorio1hEnviadoEn: confirmada && faltan <= HORA_MS ? ahora : null,
      completadaEn: cita.completadaEn,
      // Sin avisos de «deja tu reseña» en cadena al encender la API.
      resenaSolicitadaEn: cita.estado === 'COMPLETADA' ? cita.completadaEn : null,
      creadoEn: cita.creadoEn,
    });

    if (anticipo) {
      const id = idDemo(`pago:${cita.id}:ANTICIPO`);
      const referencia = idDemo(`referencia:${cita.id}`);
      const caso = anticipo.devolucion;
      const cobrado = anticipo.cobradoEn !== null;
      pagos.push({
        id,
        citaId: cita.id,
        barberiaId: cita.barberia.id,
        tipo: 'ANTICIPO',
        metodo: 'TARJETA',
        monto: anticipo.monto,
        estado: anticipo.estado,
        cuentaPagosId: cita.barberia.cuentaPagosId,
        referenciaPasarela: referencia,
        // Un pago rechazado también deja la transacción de la pasarela.
        transaccionPasarela: cobrado || cita.motivo === 'Pago rechazado' ? referencia : null,
        anticipoCobradoEn: anticipo.cobradoEn,
        ...(caso && {
          reembolsoPendienteEn: caso.estado === 'REVERTIDA' ? null : caso.solicitadaEn,
          devolucionEstado: caso.estado,
          devolucionVenceEn: caso.venceEn,
          devolucionMarcadaEn: caso.marcadaEn,
          devolucionVersion: caso.eventos.length,
          devolucionRecordadaEn: caso.recordadaEn,
          devolucionVencidaAvisadaEn: caso.vencidaAvisadaEn,
        }),
        creadoEn: cita.creadoEn,
      });
      if (anticipo.aceptadoEn) {
        auditar(cita, 'POLITICA_ANTICIPO_ACEPTADA', anticipo.aceptadoEn, {
          actorId: cita.clienteId,
          tipoEntidad: 'Pago',
          entidadId: id,
          despues: {
            politica: anticipo.politica,
            aceptadoEn: anticipo.aceptadoEn.toISOString(),
          },
        });
      }
      if (anticipo.cobradoEn) {
        auditar(cita, 'ANTICIPO_APROBADO', anticipo.cobradoEn, {
          tipoEntidad: 'Pago',
          entidadId: id,
          despues: { citaId: cita.id, estado: 'APROBADO' },
        });
        auditar(cita, 'CITA_CONFIRMADA', anticipo.cobradoEn, {
          despues: { estado: 'CONFIRMADA' },
        });
      }
      if (cita.motivo === 'Pago rechazado') {
        auditar(cita, 'ANTICIPO_RECHAZADO', cita.canceladaEn!, {
          tipoEntidad: 'Pago',
          entidadId: id,
          despues: { citaId: cita.id, estado: 'FALLIDO', monto: anticipo.monto },
        });
      }
      for (const [i, evento] of (caso?.eventos ?? []).entries()) {
        auditar(
          cita,
          evento.estado === 'REVERTIDA' ? 'ANTICIPO_REEMBOLSADO' : 'DEVOLUCION_ANTICIPO',
          evento.fecha,
          {
            actorId: evento.actorId,
            tipoEntidad: 'Pago',
            entidadId: id,
            despues: {
              citaId: cita.id,
              version: i + 1,
              estado: evento.estado,
              fecha: evento.fecha.toISOString(),
              ...(evento.comprobante && { comprobante: evento.comprobante }),
            },
          },
        );
      }
    }

    if (final) {
      pagos.push({
        id: idDemo(`pago:${cita.id}:FINAL`),
        citaId: cita.id,
        barberiaId: cita.barberia.id,
        tipo: 'FINAL',
        metodo: final.metodo,
        monto: final.monto,
        motivoAjuste: final.motivoAjuste,
        estado: 'APROBADO',
        creadoEn: cita.completadaEn!,
      });
    }

    if (cita.estado === 'COMPLETADA' || cita.estado === 'AUSENTE') {
      auditar(cita, `CITA_${cita.estado}`, cita.completadaEn ?? cita.terminaEn, {
        actorId: cita.barbero.usuarioId,
        despues: { estado: cita.estado },
      });
    } else if (cita.estado === 'CANCELADA' && cita.motivo === 'Anticipo vencido') {
      auditar(cita, 'ANTICIPO_VENCIDO', cita.canceladaEn!, {
        despues: {
          estado: 'CANCELADA',
          motivoCancelacion: cita.motivo,
          canceladaEn: cita.canceladaEn!.toISOString(),
        },
      });
    } else if (cita.estado === 'CANCELADA') {
      auditar(cita, 'CITA_CANCELADA', cita.canceladaEn!, {
        actorId: cita.canceladaPorId,
        despues: {
          estado: 'CANCELADA',
          canceladaPorId: cita.canceladaPorId,
          canceladaEn: cita.canceladaEn!.toISOString(),
        },
      });
    }
  }

  await baseDatos.bloqueo.createMany({ data: agenda.bloqueos });
  await enLotes(citas, (data) => baseDatos.cita.createMany({ data }));
  await enLotes(pagos, (data) => baseDatos.pago.createMany({ data }));
  await enLotes(auditorias, (data) => baseDatos.registroAuditoria.createMany({ data }));
}

import { limitarLecturaPublicaPorIp } from './limites';
import { autenticarOpcional, sinCache } from './middleware';

// D-115: cadena unica de las ocho lecturas publicas (listado, detalle, servicios, barberos, proximos turnos
// de los barberos, perfil del barbero, portafolio y resenas). Orden: sinCache (cabecera tambien en errores) → autenticarOpcional
// (sin Authorization es invitado; con cabecera igual que autenticar) → limite por IP solo de invitados.
export const lecturaPublica = [sinCache, autenticarOpcional, limitarLecturaPublicaPorIp];

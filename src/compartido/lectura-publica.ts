import { limitarLecturaPublicaPorIp } from './limites';
import { autenticarOpcional, sinCache } from './middleware';

// D-115: cadena unica de las siete lecturas publicas (listado, detalle, servicios, barberos, perfil del
// barbero, portafolio y resenas). Orden: sinCache (cabecera tambien en errores) → autenticarOpcional
// (sin Authorization es invitado; con cabecera igual que autenticar) → limite por IP solo de invitados.
export const lecturaPublica = [sinCache, autenticarOpcional, limitarLecturaPublicaPorIp];

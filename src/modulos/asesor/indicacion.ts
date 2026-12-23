// «Dile a tu barbero» (D-128). La respuesta de la IA no es de fiar: solo pasa si es un texto plano,
// cabe completo y no trae medidas, que no se pueden sacar de una foto. Si no, quien llama usa la
// indicacion base de la ficha; nunca hace fallar el analisis.
import { limpiarTextoPlanoIa } from '../../compartido/proveedores-ia/salida-asistida';

const NUMERO_ESCRITO = '(cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho)';

const MEDIDAS: readonly RegExp[] = [
  // Cualquier cifra, tambien las de otros alfabetos y las fracciones.
  /\p{N}/u,
  /#|\bn\.?º/i,
  /\b(cm|mm|cent[ií]metros?|mil[ií]metros?|pulgadas?|n[uú]meros?)\b/i,
  /\b(un|unos|medio|dos|tres|cuatro|cinco|seis|varios|par de)\s+dedos?\b/i,
  // «lados del dos», «arriba del cuatro».
  new RegExp(`\\bdel\\s+${NUMERO_ESCRITO}\\b`, 'i'),
  // «máquina del dos», «peine al tres», «al cero».
  new RegExp(`\\b(m[aá]quina|peine|guarda)\\s+(al\\s+|del?\\s+)?${NUMERO_ESCRITO}\\b`, 'i'),
  new RegExp(`\\bal\\s+${NUMERO_ESCRITO}\\b`, 'i'),
];

export function indicacionSegura(valor: unknown, maximo: number): string | null {
  if (typeof valor !== 'string') return null;
  // Se limpia sin recortar: una indicacion cortada a la mitad no sirve.
  const limpio = limpiarTextoPlanoIa(valor, valor.length);
  // Medio emoji (sustituto suelto) no se puede guardar en la base.
  if (limpio === null || limpio.length > maximo || /\p{Cs}/u.test(limpio)) return null;
  return MEDIDAS.some((medida) => medida.test(limpio)) ? null : limpio;
}

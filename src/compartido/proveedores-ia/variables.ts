// Variables de entorno del asesor de estilo (asesor.md, Modelo; RN-29, D-23, D-39). Se agregan al
// esquema de src/compartido/configuracion.ts con ...variablesAsesorEstilo y
// .superRefine(exigirClaveGemini). Solo importa zod: configuracion.ts no puede depender de nada mas.
import { z } from 'zod';

export const variablesAsesorEstilo = {
  // simulado: ProveedorSimulado (pruebas y desarrollo); gemini: ProveedorGemini (D-39).
  // D-23: en produccion debe venir explicita (simulado sigue permitido); fuera de ella, simulado.
  // Si falta en produccion, el error solo nombra la variable.
  IA_PROVEEDOR: z.preprocess(
    (valor) => valor ?? (process.env.NODE_ENV === 'production' ? undefined : 'simulado'),
    z.enum(['simulado', 'gemini']),
  ),
  // RN-29: consultas terminadas por usuario y dia de America/Guayaquil (D-34).
  IA_LIMITE_DIARIO: z.coerce.number().int().min(1).max(100).default(5),
  // IA-10, D-36: generaciones de "Pruebatelo" terminadas por usuario y dia (el de D-34), aparte del
  // limite de consultas.
  IA_LIMITE_PRUEBATELO_DIARIO: z.coerce.number().int().min(1).max(100).default(2),
  // CU-16 A4: tiempo maximo de respuesta del proveedor.
  IA_TIEMPO_MAXIMO_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),
  GEMINI_API_KEY: z.string().min(1).optional(),
  // Modelo estable fijo para analisis de texto/JSON: un alias "latest" cambia de version sin aviso
  // y un modelo "-image" es solo para generacion de imagenes (GEMINI_MODELO_IMAGEN).
  GEMINI_MODELO: z
    .string()
    .min(1)
    .max(80)
    .default('gemini-3.8-flash')
    .refine(
      (modelo) => !/-image(?:-|$)/i.test(modelo.trim()),
      'GEMINI_MODELO no puede terminar en -image; usa GEMINI_MODELO_IMAGEN para Pruébatelo',
    ),
  // IA-10, D-23, D-36: modelo de edicion de imagenes de Google para "Pruebatelo"; tambien fijo.
  GEMINI_MODELO_IMAGEN: z.string().min(1).max(80).default('gemini-3.1-flash-image'),
};

// Con IA_PROVEEDOR=gemini la clave es obligatoria: la API no arranca sin ella.
export function exigirClaveGemini(
  valores: { IA_PROVEEDOR: 'simulado' | 'gemini'; GEMINI_API_KEY?: string | undefined },
  contexto: z.RefinementCtx,
): void {
  if (valores.IA_PROVEEDOR === 'gemini' && !valores.GEMINI_API_KEY) {
    contexto.addIssue({
      code: 'custom',
      path: ['GEMINI_API_KEY'],
      message: 'GEMINI_API_KEY es obligatoria con IA_PROVEEDOR=gemini',
    });
  }
}

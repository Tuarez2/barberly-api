// Esquema fijo de la salida de ProveedorAsesorEstilo (asesor.md, Modelo): claves extra, tipos
// distintos o textos fuera de rango la rechazan y la consulta termina en IA_NO_DISPONIBLE. Los
// limites de largo impiden que un texto enorme (por ejemplo, la imagen en base64) llegue a la base.
import { z } from 'zod';

const rasgo = z.string().trim().min(1).max(80);

export const esquemaSalidaAsesorEstilo = z.strictObject({
  imagenUtil: z.boolean(),
  rasgos: z.strictObject({
    formaRostro: rasgo,
    tipoCabello: rasgo,
    largoCabello: rasgo,
    notas: z.string().trim().max(300).nullish(),
  }),
  recomendaciones: z
    .array(
      z.strictObject({
        servicioId: z.string().max(100),
        // RN-30, T5.13: servicio.ts lo recorta a 120 sin fallar la consulta; aqui solo se descarta lo desmedido.
        motivo: z.string().trim().max(2000),
        // D-128: opcional y sin validar aqui; servicio.ts usa la indicacion base si no sirve, para
        // que nunca haga fallar el analisis.
        indicacionBarbero: z.unknown().optional(),
      }),
    )
    .max(50),
});

export type SalidaValidadaAsesorEstilo = z.infer<typeof esquemaSalidaAsesorEstilo>;

// Asesor sin barberia (D-48, D-49): recomienda codigos de ESTILOS_CORTE.
export const esquemaSalidaAsesorEstilos = z.strictObject({
  imagenUtil: z.boolean(),
  rasgos: z.strictObject({
    formaRostro: rasgo,
    tipoCabello: rasgo,
    largoCabello: rasgo,
    notas: z.string().trim().max(300).nullish(),
  }),
  recomendaciones: z
    .array(
      z.strictObject({
        codigoEstilo: z.string().max(100),
        // RN-30, T5.13: servicio.ts lo recorta a 120 sin fallar la consulta; aqui solo se descarta lo desmedido.
        motivo: z.string().trim().max(2000),
        // D-128: opcional y sin validar aqui; servicio.ts usa la indicacion base si no sirve, para
        // que nunca haga fallar el analisis.
        indicacionBarbero: z.unknown().optional(),
      }),
    )
    .max(50),
});

export type SalidaValidadaAsesorEstilos = z.infer<typeof esquemaSalidaAsesorEstilos>;

// IA-10 (D-36): salida de generarPruebatelo. Solo un Buffer no vacio, de hasta 10 MB, y JPEG o
// PNG; claves extra o cualquier otra cosa terminan en IA_NO_DISPONIBLE. Quien llama comprueba
// ademas que los bytes coincidan con tipoMime. La imagen nunca se registra (RN-IA-B).
export const TAMANO_MAXIMO_IMAGEN_PRUEBATELO = 10 * 1024 * 1024;

export const esquemaSalidaPruebatelo = z.strictObject({
  imagen: z
    .instanceof(Buffer)
    .refine(
      (imagen) => imagen.length > 0 && imagen.length <= TAMANO_MAXIMO_IMAGEN_PRUEBATELO,
      'Imagen vacia o demasiado grande',
    ),
  tipoMime: z.enum(['image/jpeg', 'image/png']),
});

export type SalidaValidadaPruebatelo = z.infer<typeof esquemaSalidaPruebatelo>;

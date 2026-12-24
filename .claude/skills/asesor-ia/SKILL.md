---
name: asesor-ia
description: "Reglas del asesor de estilo con IA en la API: ProveedorAsesorEstilo, recomendacion, Pruebatelo, limites y riesgo de ausencia. Usar al tocar src/modulos/asesor/ o src/compartido/proveedores-ia/. No usar para fotos que si se guardan (almacen-archivos)."
user-invocable: false
---

# Asesor de estilo (D-23)

- El proveedor vive detrás de `ProveedorAsesorEstilo` (DERCAS §8.7) en `src/compartido/proveedores-ia/`, con una implementación simulada para las pruebas. Las pruebas nunca llaman a Gemini.
- RN-27 y RN-IA-B: la foto del rostro y la imagen de "Pruébatelo" solo existen en memoria. Nunca en la base, en archivos, en `AlmacenArchivos`, en logs ni en auditoría. Cada cambio lleva una prueba que lo demuestre.
- Valida con Zod la salida del modelo, aplica la espera máxima de `IA_TIEMPO_MAXIMO_MS` (40 s por defecto, D-133) y responde `IA_NO_DISPONIBLE` si falla. Solo descuenta del límite una consulta que termina bien (RN-IA-A).
- Los límites y modelos salen de variables de entorno validadas en `configuracion.ts` (nunca leas `.env`); toda variable nueva va en `.env.example` y en el PR.
- Antes del push, revisión de `revisor-seguridad`: este módulo maneja fotos del rostro.

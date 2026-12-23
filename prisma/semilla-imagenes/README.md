# Imágenes de la semilla de demostración

Fotos opcionales para `npm run semilla:demo` (guía: [docs/semilla-demo.md](../../docs/semilla-demo.md)). Todo lo de esta carpeta queda fuera de git, salvo este archivo.

## Contenido del paquete (23 dic 2026)

Basado en `diccionario-cortes.json` v2.5 (111 códigos):

- 326 imágenes JPG distintas.
- 268 de portafolio en 111 carpetas, una por código, con al menos 2 cada una.
- 10 portadas y 32 retratos de profesionales.
- 8 pares de asesor (16 archivos). La semilla **no** los usa.
- 64 fotografías de los archivos aportados, recomprimidas, y 262 imágenes sintéticas.

```text
prisma/semilla-imagenes/
├── barberos/
├── portadas/
├── portafolio/<código>/     # el mismo código que en el diccionario de cortes
├── asesor/pares/<id>/       # sin uso en la semilla
├── manifest.json
├── inventario-cortes.csv
├── auditoria-originales.csv
├── asignacion-demo.json
└── README.md
```

Para instalarlo, deja las carpetas directamente dentro de `prisma/semilla-imagenes/` (sin un `semilla-imagenes/` anidado).

## Cómo las usa la semilla

- **Portadas y retratos:** los que indica `asignacion-demo.json` para cada una de sus 8 barberías. Si un archivo falta, se genera una imagen con el nombre.
- **Portafolio:** fotos de `portafolio/<código>/` (`.jpg`, `.jpeg` o `.png`) según los cortes de cada barbero, sin repetir un archivo. A quien le falten se le completa con fotos que nadie usó. La de mayor resolución aparece primero. Sin carpeta, el portafolio queda vacío: no se generan recuadros.
- Cada foto se recomprime como una subida real (máximo 1280 px, JPEG 80, sin EXIF ni XMP) y nunca se agranda.
- Un archivo que no se puede leer se omite y la semilla lo avisa.
- La carpeta `asesor/` nunca se lee: la semilla no guarda fotos de clientes ni imágenes simuladas (RN-27).

## Origen y privacidad

Los archivos `ia-*.jpg` y los pares del asesor son sintéticos, de personas y locales ficticios. Úsalos en pruebas y demostraciones, no como trabajos de barberías reales ni como datos validados para un modelo. Las fotos originales conservan sus nombres de Pexels; no se verificaron sus licencias una por una: revisa los derechos antes de publicarlas. No pongas aquí fotos de personas o clientes sin autorización.

Las etiquetas de estilo de las imágenes generadas son propuestas visuales, sin validación profesional (revisa sobre todo el corte siete, las alturas de taper y fade, los locs y los tratamientos químicos). Las de portafolio suelen medir unos 300 px por lado: sirven para miniaturas y tarjetas, y se ven borrosas en grande.

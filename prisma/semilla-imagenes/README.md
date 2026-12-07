# Imágenes opcionales para la semilla de demostración

Si quieres usar fotografías reales en lugar de las imágenes generadas automáticamente con `sharp` al correr `npm run semilla:demo`, coloca archivos `.jpg`, `.jpeg` o `.png` en estas subcarpetas:

```text
prisma/semilla-imagenes/
├── portadas/
│   └── *.jpg | *.jpeg | *.png
├── barberos/
│   └── *.jpg | *.jpeg | *.png
└── portafolio/
    ├── fade/
    ├── fade-bajo/
    ├── fade-alto/
    ├── taper/
    ├── undercut/
    ├── buzz-cut/
    ├── pompadour/
    ├── quiff/
    ├── crew-cut/
    ├── french-crop/
    ├── side-part/
    ├── slick-back/
    ├── mohicano/
    ├── cesar/
    ├── flat-top/
    ├── mullet/
    ├── texturizado/
    └── afro-natural/
```

## Cómo se usan

- La semilla rota las fotos disponibles dentro de cada subcarpeta.
- Ignora cualquier archivo que no tenga extensión `.jpg`, `.jpeg` o `.png`.
- Cada imagen se recomprime igual que una subida real (máximo 1024 px, JPEG calidad 80, sin metadatos EXIF/XMP) y se guarda en `AlmacenArchivos`.
- Si una subcarpeta (por ejemplo `portafolio/<estilo>/`) no existe o está vacía, o si algún archivo no se puede leer, la semilla avisa y usa la imagen generada automáticamente para ese caso.

## Licencia y privacidad

- Usa **únicamente fotos con licencia libre** (por ejemplo, de **Pexels** o **Unsplash**).
- No subas fotos personales ni de clientes sin permiso; esta carpeta está ignorada en git (excepto este `README.md`).

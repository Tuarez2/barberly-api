# Redes sociales profesionales

Instagram, Facebook, TikTok y YouTube son opcionales. Se guarda como máximo un enlace HTTPS de perfil por plataforma. Solo se aceptan los dominios y rutas de perfil admitidos. Quitar un enlace del formulario lo elimina al guardar.

| Espacio | Edición | Visibilidad |
| --- | --- | --- |
| Barbería | Propietario activo, en Barbería del panel | Ficha del local |
| Barbero | Su propia membresía activa, en Perfil → Mis redes («Mis *redes.*», D-114) | Portafolio visible para clientes de esa barbería |
| Propietario | Su propia membresía activa, en Perfil del panel | Redes del propietario en la ficha del local si activa Mostrar mis redes. Por defecto quedan privadas |
| Barlis | Configuración del sitio comercial | Pie de `/para-barberias` |

- `PATCH /barberias/:id` admite `redesSociales` y devuelve los enlaces guardados. `GET /barberias/:id` devuelve los enlaces del local y solo las redes de propietarios activos que aceptaron publicarlas.
- `GET /barberias/:id/mis-redes?perfil=barbero|propietario` devuelve `{ datos: { enlaces, publicar } }`. `PUT` en la misma ruta reemplaza los enlaces y actualiza la visibilidad del propietario. El servidor identifica a la persona por su sesión y valida su membresía en esa barbería. El parámetro `perfil` es opcional (por defecto sigue el rol de la membresía): un propietario que también atiende usa `?perfil=barbero` desde la app para editar las redes de su `PerfilBarbero` sin pisar sus redes de propietario (`D-150`); un propietario sin perfil activo que pide `perfil=barbero` recibe `404 NO_ENCONTRADO`, y un `BARBERO` que pide `perfil=propietario` recibe `403 ACCESO_DENEGADO`.
- El catálogo de barberos y la galería de portafolio incluyen los enlaces guardados en el perfil profesional. Se respeta el alcance y la visibilidad del portafolio (D-74). Las redes se pueden abrir desde la ficha aunque el barbero aún no tenga trabajos.
- Un enlace inválido responde `DATOS_INVALIDOS`. Una persona sin membresía activa en el local recibe `NO_ENCONTRADO`. Las redes de Barlis se muestran cuando el equipo configura enlaces oficiales.

Los enlaces oficiales se configuran en `web/src/configuracion/redes-barlis.ts`. El pie muestra únicamente los íconos de las cuentas configuradas.

# Conectar el Fitbit Air

1. Sincronizá la pulsera en la app Google Health del iPhone usando la cuenta que querés conectar a Ritmo.
2. Entrá en [Google Cloud](https://console.cloud.google.com/) con esa cuenta, creá o seleccioná un proyecto y habilitá **Google Health API**.
3. En **Google Auth Platform**, completá la información de la app. Elegí público externo en modo de prueba y agregá tu correo a **Usuarios de prueba**.
4. En **Acceso a los datos**, añadí los permisos de lectura de actividad y sueño. Sus identificadores completos son `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly` y `https://www.googleapis.com/auth/googlehealth.sleep.readonly`.
5. En **Clientes**, creá un cliente OAuth de tipo **Aplicación web**. Autorizá el origen HTTPS donde abrís Ritmo. Para GitHub Pages suele ser `https://TU-USUARIO.github.io`, sin el nombre del repositorio ni una barra final. Para un dominio propio, usá su origen exacto.
6. Copiá el **ID de cliente** que termina en `.apps.googleusercontent.com` en la conexión Fitbit de Ritmo. El secreto de cliente pertenece exclusivamente a aplicaciones con servidor y debe mantenerse fuera de GitHub. Tocá conectar, elegí la cuenta y concedé los permisos deseados.

## Qué se actualiza

Ritmo consulta los últimos 28 días de entrenamientos y sueño. Solo incorpora carreras, fútbol y entrenamientos de fuerza reconocibles por su tipo de actividad. Las distancias se convierten a kilómetros y se usa la duración activa cuando está disponible. Las horas de sueño incluyen las siestas registradas del día y excluyen los minutos despierto. Google reconcilia mediciones superpuestas antes de enviarlas. Si autorizás un solo permiso, la app usa esa categoría.

Al volver a una sesión abierta, Ritmo actualiza los datos si pasó al menos un minuto desde la última lectura. Los datos importados se guardan localmente. El permiso temporal solo se mantiene en memoria. Si iOS cierra la app o caduca el acceso, abrí la conexión y autorizá de nuevo. Una operación continua con la app cerrada requeriría un servidor con renovación de credenciales.

## Si Google impide la conexión

- **Origen incorrecto o cliente no válido.** Revisá el tipo de cliente y el origen JavaScript autorizado del paso 5.
- **Acceso denegado.** Verificá el correo de prueba, la API habilitada y los permisos del proyecto.
- **Cuenta sin vincular.** Abrí Google Health y completá el perfil con la misma cuenta antes de reintentar.
- **Ventana bloqueada.** Abrí la página directamente en Safari y conectá desde el botón de la app.

[Configuración de Google Health](https://developers.google.com/health/setup) · [Permisos](https://developers.google.com/health/scopes) · [Entrenamientos](https://developers.google.com/health/data-types/workouts) · [Sueño](https://developers.google.com/health/data-types/sleep)

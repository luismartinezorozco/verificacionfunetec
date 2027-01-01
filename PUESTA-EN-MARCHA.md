# Puesta en marcha de la corrección de seguridad

Sigue el orden: si publicas las reglas antes que la página nueva, la consulta pública y el panel dejan de funcionar.

## 1. Preparar Firebase (proyecto `generadorverificaciondiplomas`)

1. Haz una copia de seguridad de Firestore y guarda el texto de las reglas actuales.
2. **Authentication → Sign-in method:** activa "Correo electrónico/contraseña".
3. **Authentication → Users:** crea un usuario por cada administrador, con contraseña nueva. No reutilices la clave anterior: es pública.
4. Copia el **UID** de cada usuario.
5. **Firestore → Datos:** crea la colección `administradores` con un documento por administrador. El **ID del documento** debe ser el UID. Agrega un campo cualquiera, por ejemplo `nombre`.

## 2. Crear las cuentas de servicio (solo lectura)

En Google Cloud Console, repite esto en `generadorverificaciondiplomas` y en `funetec-equalsby-oficial`:

1. **IAM y administración → Cuentas de servicio → Crear**, con el rol **Visualizador de Cloud Datastore**.
2. En la cuenta creada: **Claves → Agregar clave → JSON**.

Ese archivo es secreto: no lo subas a GitHub ni lo envíes por chat. Bórralo del computador después del paso 3.

## 3. Configurar Vercel

En **Settings → Environment Variables** del proyecto, pega el contenido completo de cada JSON:

| Variable | Proyecto |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | `generadorverificaciondiplomas` |
| `FIREBASE_SERVICE_ACCOUNT_LEGACY` | `funetec-equalsby-oficial` |

En **Firewall**, crea una regla de límite de solicitudes por IP para `/api/verificar` (por ejemplo, 20 por minuto). El límite incluido en el código es solo un complemento.

## 4. Publicar y comprobar

1. Publica la página (fusiona la rama en `main`).
2. Consulta un documento real, uno de la base antigua y descarga un PDF.
3. Entra al panel con el correo nuevo.

## 5. Cerrar la base

1. **Firestore → Reglas:** reemplaza el contenido por el de `firestore.rules` y publica. Si las reglas actuales mencionan otras colecciones que uses, agrégalas antes: todo lo que no aparece queda denegado.
2. **Authentication → Sign-in method:** desactiva "Anónimo".
3. Comprueba que esta dirección responda `PERMISSION_DENIED`:
   `https://firestore.googleapis.com/v1/projects/generadorverificaciondiplomas/databases/(default)/documents/certificados?pageSize=1`
4. Repite las pruebas del paso 4, y guarda y borra un certificado de prueba.

**Hasta completar el paso 5, los datos siguen expuestos.**

## 6. Revisar los datos

Compara los certificados guardados con tus registros: mientras la base estuvo abierta, alguien pudo alterarlos.

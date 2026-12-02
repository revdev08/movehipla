# MVP local – Informe vehicular (datos simulados)

Primera versión navegable del producto: ingresar una placa, consultar el **proveedor simulado** y abrir un informe web que ayuda a decidir qué verificar antes de comprar un carro usado.

Por defecto **todo es local y simulado**. PlacApi (sandbox o datos reales) se activa solo con variables de entorno; ver "PlacApi: sandbox y prueba con datos reales". Pagos, PDF, cuentas y despliegue llegan en sus fases (ver `docs/DEVELOPMENT_ROADMAP.md`).

## Requisitos

- Node.js 22.18 o superior (el mismo que usa la PoC). Comprobar con `node -v`.
- Conexión a internet solo para la instalación inicial de dependencias.

## Arrancar

Desde la carpeta `mvehipla` (PowerShell o cualquier terminal):

```bash
npm ci            # instala las versiones exactas de package-lock.json
npm run dev       # http://localhost:3000
```

Modo producción local (más parecido al real):

```bash
npm run build
npm start         # http://localhost:3000
```

## Placas de demostración

Todas aparecen en la pantalla inicial (las adicionales dentro de "Más casos simulados"). El contrato de cada una está en `src/modules/providers/scenarios.ts` y lo verifican las pruebas. Cualquier otra placa `SIM` responde "placa inexistente"; cualquier placa real se rechaza.

| Placa | Escenario | Qué se ve |
|---|---|---|
| `SIM001` | Consulta exitosa | Datos completos; "sin registros" de prendas, limitaciones y siniestros, sin presentarlo como garantía |
| `SIM003` | Exitosa con hallazgos | Prenda (pedir paz y salvo) y pérdida total (peritaje estructural) |
| `SIM207` | Respuesta incompleta | Prendas, limitaciones, RTM y siniestros "No disponible"; informe marcado incompleto |
| `SIM404` | Placa inexistente | Estado "no encontramos un vehículo con esta placa" |
| `SIM503` | Proveedor caído | Reintento automático y error recuperable |
| `SIM301` | Hurto | Hallazgo crítico: no comprar |
| `SIM409` | Matrícula cancelada y contradicciones | Crítico + inconsistencias de clase y SOAT |
| `SIM302` | Regrabado y embargo | Peritaje de improntas y levantamiento del embargo |
| `SIM304` | Sin SOAT y RTM vencida | Vehículo de 2012: ambas alertas con acción |
| `SIM303` | RTM por vencer y siniestro menor | Alertas RTM-PROXIMA y SINIESTRO-MENOR |
| `SIM02M` | Moto con SOAT vencido | Placa de motocicleta |
| `SIM305` | Solo ficha técnica | Casi todo "No disponible" |
| `SIM206` | Fuente de siniestros caída | Incompleto solo en siniestros |
| `SIM308` | Fuentes en conflicto | Prendas "Las fuentes no coinciden"; no se elige ganador |
| `SIM306` | Datos de hace 3 días | Aviso de datos antiguos; el resumen no tranquiliza |
| `SIM307` | Vigencias sin fecha | SOAT y RTM sin fecha; ni vigentes ni vencidos |
| `SIM429`, `SIM401`, `SIM402`, `SIM408` | Errores del proveedor | Recuperables (con reintento) y no recuperables; `SIM408` tarda unos 17 s |

## Verificaciones

```bash
npm run lint          # ESLint (configuración de Next.js)
npm run typecheck     # tipos de rutas de Next + tsc --noEmit (incluye el código de la PoC)
npm test              # pruebas del MVP: flujo, escenarios, invariantes y fundamentos
npm run test:poc      # las 20 pruebas de la PoC, sin cambios
npm run scan:secrets  # busca llaves, tokens y archivos .env en docs/, poc/ y mvehipla/
npm run build         # compilación de Next.js
npm run check         # todo lo anterior en orden (lo mismo que corre la CI)
```

La CI está lista en `../.github/workflows/ci.yml` (raíz del proyecto) y se activa cuando el proyecto esté en GitHub.

## Configuración

Todas las variables son opcionales en modo simulado; ver `.env.example`. Un valor inválido detiene el arranque con un mensaje claro.

| Variable | Valores | Por defecto |
|---|---|---|
| `VEHICLE_PROVIDER` | `simulated`, `placapi-sandbox`, `placapi-live` | `simulated` |
| `DEMO_LATENCY_MS` | 0–10000 (solo simulado) | 1200 |
| `PROVIDER_TIMEOUT_MS` | 500–90000, por llamada | 8000 simulado, 30000 PlacApi |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error`, `silent` | `info` |
| `PLACAPI_API_KEY` | llave de PlacApi, **solo en la consola** | obligatoria en modos PlacApi |
| `APP_ACCESS_CODE` | código para entrar a la página, mín. 10 caracteres (lo eliges en `.env.local` o lo genera `npm run iniciar`) | obligatoria en modos PlacApi |
| `POC_ALLOW_PRODUCTION` | `si-autorizado-por-escrito` | obligatoria en `placapi-live` |
| `AUTHORIZED_PLATES` | placas autorizadas por su propietario, separadas por coma | obligatoria en `placapi-live` |
| `PLACAPI_CREDIT_BUDGET` | créditos máximos de toda la prueba | obligatoria en `placapi-live` |
| `MAX_CREDITS_PER_QUERY` | tope por informe, 1–50 | 13 |
| `ALLOW_REFERENCE_PLATE` | `si-es-mi-vehiculo` para permitir XOS43H (moto del fundador, autorizada el 2026-11-30) | bloqueada |
| `PLACAPI_ALLOW_REPEAT` | `si` para volver a pagar una placa ya consultada en 24 h | no |
| `SAVE_FULL_RESPONSE` | `si` para guardar cifrada la respuesta JSON completa y verla en `/validar/PLACA` | no |

## PlacApi: sandbox y prueba con datos reales

Un informe completo usa tres consultas: `consulta-placa` (10 créditos), `perdida-total` (2) y `reporte-hurto` (1), **13 créditos como máximo**.

**Protecciones del modo real:** solo las placas de `AUTHORIZED_PLATES` (XOS43H solo con `ALLOW_REFERENCE_PLATE=si-es-mi-vehiculo`); un solo intento por consulta (un reintento podría cobrar dos veces); presupuesto total guardado en `.data/credit-ledger.json`, que sobrevive a reinicios; una placa no se vuelve a pagar en 24 h (al recargar la página se muestra el informe ya pagado); dos clics seguidos pagan una sola vez; ninguna página gasta créditos por GET. Si el cobro de una llamada es incierto (timeout), se cuenta el peor caso.

**Evidencia:** cada consulta a PlacApi deja un archivo en `results/placapi/` con la placa enmascarada, estados por campo, forma del JSON (solo claves), conteo de trámites de `solicitudes`, latencias y créditos. Nunca guarda la llave, la placa completa ni valores del vehículo.

### Cómo probar en local (recomendado): `.env.local` + `npm run dev`

1. Copia la plantilla una sola vez: `copy .env.example .env.local`. Git ignora `.env.local` y el escaneo de secretos lo permite solo si está ignorado.
2. En `.env.local` pon tu llave (`PLACAPI_API_KEY`), inventa un código de acceso (`APP_ACCESS_CODE`, mínimo 10 caracteres) y elige el modo en `VEHICLE_PROVIDER`.
3. Arranca con `npm run dev` y abre http://localhost:3000. No hace falta compilar.
4. Para cambiar de modo, edita `VEHICLE_PROVIDER` (y en modo real descomenta sus líneas), guarda y reinicia `npm run dev` (Ctrl+C y otra vez).

Ejemplo de `.env.local` para la prueba real:

```
VEHICLE_PROVIDER=placapi-live
PLACAPI_API_KEY=tu-llave
APP_ACCESS_CODE=un-codigo-que-inventes
POC_ALLOW_PRODUCTION=si-autorizado-por-escrito
AUTHORIZED_PLATES=PLACA_CARRO,XOS43H
ALLOW_REFERENCE_PLATE=si-es-mi-vehiculo
PLACAPI_CREDIT_BUDGET=26
```

Ojo: la carpeta del proyecto está en OneDrive, así que `.env.local` (con la llave) se sincroniza con tu nube de OneDrive. Si no quieres eso, usa `npm run iniciar`, que pide la llave sin guardarla.

### Alternativa sin archivo: `npm run iniciar`

Pide el modo, la llave (oculta) y en modo real las placas y el tope; genera un código de acceso nuevo, compila y arranca. Nada queda en archivos.

Comparte los archivos de `results/placapi/` (ya vienen redactados) y el saldo que muestre tu panel de PlacApi.

### Informes reales guardados (no se paga dos veces)

Cada consulta real exitosa se guarda cifrada en `.data/informes/` (ignorada por Git). Si vuelves a escribir la misma placa, aunque hayas reiniciado el servidor, se abre el informe guardado **sin consultar ni gastar créditos**, y el informe lo indica con su fecha.

- Se guardan los datos normalizados del vehículo, sin datos del propietario, y el informe se vuelve a armar con el código actual: los cambios de diseño se ven sin pagar de nuevo.
- La clave de cifrado sale de la llave de PlacApi: sin esa llave los archivos no se pueden leer. Si cambias de llave, los informes guardados dejan de abrirse.
- Para consultar de nuevo una placa (por ejemplo, para datos actualizados), borra la carpeta `.data/informes` o el archivo de esa placa.

### Validar la respuesta completa (JSON de PlacApi)

Con `SAVE_FULL_RESPONSE=si` en `.env.local`, cada consulta (sandbox o real) guarda además la respuesta completa de PlacApi, tal como llegó, cifrada en `.data/respuestas/`.

- En el informe aparece el botón **Ver JSON completo**, que lleva a `/validar/PLACA`: una tabla campo → valor por cada servicio consultado y el JSON original. Desde ahí se descarga con **Descargar JSON**.
- Esa página y la descarga exigen sesión y nunca consultan al proveedor ni gastan créditos.
- La respuesta completa puede incluir datos del propietario y del vehículo (documento, VIN, motor, chasis). No va a la evidencia ni al log; úsala solo para validar con el dueño del vehículo y no compartas el archivo descargado.
- Solo se guarda si el modo estaba activo al consultar. Para tenerla de una placa ya consultada hay que consultarla de nuevo: borra su informe en `.data/informes` (o la carpeta) y vuelve a consultar, lo que sí gasta créditos.

### Protección de la página y de los créditos

| Riesgo | Protección |
|---|---|
| Otra persona usa la página | Código de acceso nuevo en cada arranque (solo en la consola); sesión en cookie `HttpOnly`, `SameSite=Strict`, firmada con HMAC y válida 8 h. Reiniciar con otro código invalida todas las sesiones. |
| Adivinar el código | 5 intentos fallidos bloquean el ingreso 15 minutos; comparación en tiempo constante. |
| Acceso desde otro equipo de la red | El servidor escucha solo en `127.0.0.1`, y el proxy rechaza (403) cualquier `Host` que no sea localhost (también frena DNS rebinding). |
| Abrir un enlace o recargar gasta créditos | Ninguna página consulta por GET en modo real: `/informe/PLACA` solo muestra lo ya consultado y, si no hay nada, lleva a `/confirmar/PLACA`. |
| Gasto sin querer o desde otro sitio (CSRF) | La única vía que gasta es una Server Action (POST) que Next.js solo acepta desde el mismo origen, con sesión válida y casilla de confirmación marcada. |
| Llamar las rutas sin pasar por la página | El proxy exige sesión en todas las rutas (401 en POST sin sesión) y las páginas y la acción la verifican otra vez. |
| Clics repetidos o scripts | Pausa mínima de 20 s entre consultas reales; dos clics a la vez pagan una sola vez; botón deshabilitado mientras consulta. |
| Gastar de más | Solo placas autorizadas, tope total y por informe, no se repite una placa en 24 h, un solo intento. |
| Fugas de la llave | La llave solo vive en la consola; nunca se envía al navegador ni se registra; el escaneo de secretos corre en `npm run check`. |

Las variables manuales siguen funcionando (tabla de Configuración), pero los modos PlacApi ahora exigen `APP_ACCESS_CODE` (mínimo 10 caracteres).

## Cómo está armado

Módulos según `docs/SYSTEM_ARCHITECTURE.md` (solo los que existen en esta entrega):

| Ruta | Qué hace |
|---|---|
| `src/app/page.tsx`, `PlateForm.tsx` | Pantalla de entrada: valida la placa con `poc/src/plate.ts` y lista los escenarios |
| `src/app/informe/[placa]/page.tsx`, `loading.tsx`, `error.tsx` | Consulta en el servidor; estados de carga, resultado, placa inexistente y error |
| `src/app/Report.tsx` | Informe: resumen, alertas con "Qué hacer", ficha, matrícula, SOAT/RTM, prendas, limitaciones, siniestros |
| `src/modules/queries/query-service.ts` | Caso de uso: validación, orquestador de la PoC, registro y mapeo de errores |
| `src/modules/providers/` | Proveedor simulado y catálogo de escenarios; proveedor PlacApi (`placapi-provider.ts`, hurto en `placapi-hurto.ts`), libro de créditos y selección por configuración |
| `src/modules/risk/rules.ts` | Motor de alertas: reglas de la PoC + reglas del MVP (`alerts-v1.1.0-mvp`) |
| `src/modules/reports/` | Construcción del informe con lista de permitidos y contrato que llega al navegador |
| `src/modules/config/` | Configuración validada y cabeceras de seguridad (CSP) |
| `src/modules/observability/` | Logs JSON con redacción y placa enmascarada; evidencia redactada de PlacApi |
| `src/instrumentation.ts` | Valida la configuración al arrancar |
| `scripts/scan-secrets.mjs` | Escaneo de secretos sin dependencias |
| `tests/` | `mvp`, `scenarios`, `invariants` (3.000 vehículos aleatorios), `foundations`, `placapi` (respuestas grabadas, sin red) |

El MVP **importa** el código de `../poc/src` en lugar de copiarlo; la PoC no se modificó y sus resultados de Fase 0 se conservan como evidencia. Por eso `next.config.ts` sube la raíz de Turbopack a la carpeta del proyecto.

## Reglas que respeta

- Cada dato tiene un estado visible: *Reportado por la fuente*, *Sin registros en la fuente*, *No disponible* o *No consultado*. "No disponible" nunca se muestra como "sin registros".
- Si falta cualquiera de matrícula, SOAT, RTM, prendas, limitaciones, siniestros, pérdida total u hurto, el informe se marca **incompleto** y el resumen lo dice primero.
- Nunca se dice "vehículo limpio" o "sin problemas".
- El informe y los datos enviados al navegador no incluyen nombres, documentos, VIN, chasis, motor ni el número de propietarios (prueba MVP-08).
- Datos en conflicto, vigencias sin fecha o datos antiguos impiden el resumen "no encontramos registros".
- El comprador nunca ve detalles técnicos de un error del proveedor: ve un mensaje general y una referencia que coincide con el `correlationId` del log.

## Pendiente de Fase 1 que requiere decisiones o cuentas

- Repositorio en GitHub y CI activa (la configuración ya está en `.github/workflows/ci.yml`).
- Cuentas de Vercel, Supabase y Clerk (D-09): base de datos, RLS, autenticación y despliegue de preview.
- CSP con nonce y HSTS: se activan al desplegar con HTTPS.

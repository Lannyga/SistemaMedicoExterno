export const environment = {
  production: false,
  // Relativo: en desarrollo angular.json + proxy.conf.json reenvían /api al backend independiente del Portal.
  apiUrl: '/api',
  // Estado informativo de conexión hacia INTEGRA en la nube (el control real vive en backend/.env).
  integraRemoteEnabled: false,
  integraRemoteUrl: '',
  cuentasQaPortal: [] as Array<{ patronal: string; empresa: string; nit: string }>,
};

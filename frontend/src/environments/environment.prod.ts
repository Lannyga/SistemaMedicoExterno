export const environment = {
  production: true,
  // Ajustar a la URL pública de la API del Portal si frontend y backend se sirven en orígenes separados (ej. https://api.portal.dominio.bo/api)
  apiUrl: '/api',
  integraRemoteEnabled: true,
  integraRemoteUrl: '',
  cuentasQaPortal: [] as Array<{ patronal: string; empresa: string; nit: string }>,
};

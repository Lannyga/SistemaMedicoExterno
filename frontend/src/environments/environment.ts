export const environment = {
  production: false,
  apiUrl: '/api',
  integraRemoteEnabled: true,
  integraRemoteUrl: 'http://127.0.0.1:3011/api',
  cuentasQaPortal: [
    { patronal: '730-01-0001', empresa: 'Privada · Empresa Minera Nacional S.A.', nit: '1023456789' },
    { patronal: '730-01-0002', empresa: 'Privada · Industrias Textiles Bolivia S.R.L.', nit: '2034567890' },
    { patronal: '730-01-0014', empresa: 'Pública · Consultora Integral Boliviana S.R.L.', nit: '1029000154' },
    { patronal: '730-01-0016', empresa: 'Pública · Instituto Público de Infraestructura Vial', nit: '3060901015' },
  ] as Array<{ patronal: string; empresa: string; nit: string }>,
};

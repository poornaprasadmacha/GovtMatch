import { neonConfig } from '@neondatabase/serverless';

// Translate the fixture servers' object rows to Neon's HTTP wire format.
export function installMockNeonTransport() {
  const previous = { fetchEndpoint: neonConfig.fetchEndpoint, fetchFunction: neonConfig.fetchFunction };
  neonConfig.fetchEndpoint = (host, port) => `http://${host}:${port}/sql`;
  neonConfig.fetchFunction = async (url, options) => {
    const response = await globalThis.fetch(url, options);
    if (!response.ok) return response;
    const body = await response.json(), rows = body.rows || [];
    if (body.fields) return Response.json(body);
    const names = Object.keys(rows[0] || {});
    const fields = names.map(name => {
      const value = rows[0][name];
      const dataTypeID = typeof value === 'boolean' ? 16 : typeof value === 'number'
        ? (Number.isInteger(value) ? 23 : 701) : value && typeof value === 'object' ? 3802 : 25;
      return { name, dataTypeID };
    });
    const values = rows.map(row => fields.map(({ name, dataTypeID }) => {
      const value = row[name];
      if (value == null) return null;
      if (dataTypeID === 16) return value ? 't' : 'f';
      if (dataTypeID === 3802) return JSON.stringify(value);
      return String(value);
    }));
    return Response.json({ ...body, fields, rows: values, rowAsArray: true });
  };
  return () => Object.assign(neonConfig, previous);
}

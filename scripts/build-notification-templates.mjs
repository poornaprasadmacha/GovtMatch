import { mkdir, writeFile } from 'node:fs/promises';
import { excelTemplate } from '../public/assets/js/notification-import-files.js';
import { csvTemplate } from '../public/assets/js/notification-import-fields.js';

const directory = new URL('../public/templates/', import.meta.url);
await mkdir(directory, { recursive: true });
await Promise.all([
  writeFile(new URL('GovtMatch-notifications-template.xlsx', directory), excelTemplate()),
  writeFile(new URL('GovtMatch-notifications-template.csv', directory), csvTemplate(), 'utf8'),
]);

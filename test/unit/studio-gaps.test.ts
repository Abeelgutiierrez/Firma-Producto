import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioGaps } from '../../src/views/panel-studio.js';
import { testStudio } from '../helpers.js';

test('Ajustes avisa de lo que falta en los documentos, también del titular', () => {
  const studio = { ...testStudio(), address: 'Calle Ejemplo, 1', city: 'Igualada', email: 'hola@estudio.example' };
  assert.deepEqual(studioGaps(studio), []);
  assert.deepEqual(studioGaps({ ...studio, legalName: '' }), ['titular']);
  assert.deepEqual(studioGaps({ ...studio, legalName: '', cif: '', authorization: '' }), ['titular', 'NIF', 'número de autorización']);
});

// Entorno jsdom para las pruebas de pantallas (*.test.tsx). jsdom no trae `fetch`
// ni `Response`; se pasan los de Node para que el cliente y los datos de prueba
// funcionen igual que en el navegador. `AbortController` también va el de Node:
// el `fetch` de Node rechaza las señales de jsdom.
const { TestEnvironment } = require('jest-environment-jsdom');

class JsdomWithFetch extends TestEnvironment {
  constructor(...args) {
    super(...args);
    Object.assign(this.global, {
      fetch,
      Response,
      Request,
      Headers,
      AbortController,
      AbortSignal,
      TextEncoder,
      TextDecoder,
      structuredClone,
    });
  }
}

module.exports = JsdomWithFetch;

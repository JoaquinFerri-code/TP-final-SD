// Jest con la configuración de Next (compila TypeScript con SWC y lee los .env).
// - `*.test.ts`: lógica, en entorno Node.
// - `*.test.tsx`: pantallas, en jsdom con `fetch`/`Response` de Node (jest.jsdom-env.js).
const nextJest = require('next/jest');

const createJestConfig = nextJest({ dir: './' });

const common = {
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};

module.exports = async () => {
  const [lib, ui] = await Promise.all([
    createJestConfig({
      ...common,
      displayName: 'lib',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/**/*.test.ts'],
    })(),
    createJestConfig({
      ...common,
      displayName: 'ui',
      testEnvironment: '<rootDir>/jest.jsdom-env.js',
      testMatch: ['<rootDir>/src/**/*.test.tsx'],
    })(),
  ]);
  return { projects: [lib, ui] };
};

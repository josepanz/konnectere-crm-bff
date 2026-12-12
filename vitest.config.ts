import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC emite los metadatos de decoradores que necesita la DI de NestJS (esbuild no los emite).
const plugins = [
  swc.vite({
    jsc: {
      target: 'es2023',
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
    },
  }),
];

export default defineConfig({
  plugins,
  test: {
    setupFiles: ['reflect-metadata', './test/support/setup.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/generated/**',
        'src/main.ts',
        // Script de desarrollo, se valida con el smoke.
        'src/cli/**',
      ],
      thresholds: { lines: 80 },
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['src/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['test/e2e/**/*.e2e.test.ts'],
          testTimeout: 20_000,
          // Comparten la misma base de datos: un archivo a la vez.
          fileParallelism: false,
        },
      },
    ],
  },
});

// ============================================================
// PoseArt Solarize — ESLint flat config (Solarize §26 / D24 fix)
// ------------------------------------------------------------
// Minimal, dependency-free flat config. Lints the Solarize
// runtime (js/solarize) and the test suite. Legacy app scripts
// (js/auth.js, js/app.js, etc.) are browser-globals IIFEs and
// are intentionally NOT linted here to avoid noise from the
// pre-existing codebase, except for the complexity ceiling,
// which applies to every maintained JavaScript file.
// ============================================================

// Cyclomatic complexity ceiling per function (McCabe 1976). It may go down, never up: raising it needs a
// written reason and the owner's approval. Split the function instead. The policy is in agent.md.
export const COMPLEXITY_CEILING = 10;
export const COMPLEXITY_FILES = ['js/**/*.{js,cjs,mjs}', 'scripts/**/*.{js,cjs,mjs}', 'audit_harness/**/*.{js,cjs,mjs}',
  'tests/**/*.{js,cjs,mjs}', '*.config.js'];

export default [
  {
    ignores: [
      'node_modules/',
      'audit/',
      'artifacts/',
      '.bak-*/',
      '**/*.py',
      '**/*.json',
      'docs/',
    ],
  },
  {
    files: COMPLEXITY_FILES,
    // An inline "eslint-disable" cannot hide a function from the ceiling.
    linterOptions: { noInlineConfig: true },
    rules: { complexity: ['error', { max: COMPLEXITY_CEILING, variant: 'classic' }] },
  },
  {
    files: ['js/solarize/**/*.js', 'tests/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        // Browser
        window: 'readonly',
        document: 'readonly',
        console: 'readonly',
        sessionStorage: 'readonly',
        localStorage: 'readonly',
        navigator: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearTimeout: 'readonly',
        clearInterval: 'readonly',
        fetch: 'readonly',
        atob: 'readonly',
        btoa: 'readonly',
        URL: 'readonly',
        Blob: 'readonly',
        FileReader: 'readonly',
        Worker: 'readonly',
        self: 'readonly',
        HTMLCanvasElement: 'readonly',
        HTMLElement: 'readonly',
        HTMLImageElement: 'readonly',
        Image: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
        performance: 'readonly',
        globalThis: 'readonly',
        // PoseArt app globals (set by non-module legacy scripts)
        POSES_LIBRARY: 'readonly',
        PoseArtAnalytics: 'readonly',
        PoseArtAuth: 'readonly',
        // Node
        process: 'readonly',
        module: 'readonly',
        require: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        // Vitest / Playwright
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
        vi: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-undef': 'error',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'eqeqeq': ['warn', 'smart'],
      'no-var': 'off',
    },
  },
];

// @ts-check
// ESLint of an FMC Angular project (fmc-standards, model copied by /fmc:nuovo-sito and /fmc:standardizza).
// The rules a linter already knows live here, not in check-rules: A05, A09, A11, A24, U29, X01.
// A project exception goes below, in the block marked "Project exceptions", with its reason in PROGETTO.md.
const eslint = require('@eslint/js');
const { defineConfig, globalIgnores } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = defineConfig([
  globalIgnores(['dist/', '.angular/', 'coverage/', 'node_modules/']),
  {
    files: ['**/*.ts'],
    extends: [eslint.configs.recommended, tseslint.configs.recommended, tseslint.configs.stylistic, angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'app', style: 'camelCase' }],
      '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
      // A11: no any.
      '@typescript-eslint/no-explicit-any': 'error',
      // A05: imports through the aliases (@core, @shared...), never ../
      'no-restricted-imports': ['error', { patterns: [{ group: ['../*'], message: 'A05: import through the aliases (@core, @shared...), never ../' }] }],
      // U29: never the native dialogs of the browser.
      'no-alert': 'error',
      // G08: no console.log left in the code (console.warn and console.error stay).
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      // A24: OnPush is the default of Angular 22; Eager (and the deprecated Default) is never written.
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      // A09: every button says its type.
      '@angular-eslint/template/button-has-type': 'error',
    },
  },
  // Project exceptions (each one with its reason in PROGETTO.md).
]);

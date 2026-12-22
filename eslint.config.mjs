// Checks: strict TypeScript, plus Obsidian's own rules for plugins.
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
   globalIgnores(['node_modules', 'dist', 'scripts', 'demo', 'art',
      'src/plugin/art.ts']),
   ...obsidianmd.configs.recommended,
   { languageOptions: { parserOptions: { projectService: {
      allowDefaultProject: ['eslint.config.*'] } } } },
   {
      // ----- shared with the command line, where there is no window
      files: ['src/core/**', 'src/cli/**'],
      rules: { 'obsidianmd/prefer-window-timers': 'off' },
   },
   {
      // ----- printing is what a command line does
      files: ['src/cli/**'],
      rules: { 'no-console': 'off', 'obsidianmd/rule-custom-message': 'off' },
   },
   {
      // ----- node:test waits for its own tests
      files: ['tests/**'],
      rules: { '@typescript-eslint/no-floating-promises': 'off' },
   },
]);

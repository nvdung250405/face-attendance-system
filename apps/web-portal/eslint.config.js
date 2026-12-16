import js from '@eslint/js'
import globals from 'globals'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      'react-refresh/only-export-components': [
        'warn',
        {
          allowConstantExport: true,
          allowExportNames: ['badgeVariants', 'buttonVariants', 'toast'],
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ...jsxA11y.flatConfigs.recommended,
    settings: {
      'jsx-a11y': {
        components: {
          Input: 'input',
          Textarea: 'textarea',
          Label: 'label',
          Button: 'button',
        },
      },
    },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/components/ui',
              importNames: ['NativeSelect', 'DetailDrawer'],
              message:
                'Primitive đã loại bỏ theo ui-ux.yaml: dùng SearchableCombobox thay NativeSelect và Modal thay DetailDrawer.',
            },
          ],
          patterns: [
            {
              group: [
                '**/native-select',
                '**/native-select.*',
                '**/DetailDrawer',
                '**/DetailDrawer.*',
                '**/components/ui/card',
                '**/components/ui/card.*',
                '**/components/ui/select',
                '**/components/ui/select.*',
              ],
              message:
                'Primitive legacy đã loại bỏ khỏi components/ui/: không import native-select, DetailDrawer, card hoặc select.',
            },
            {
              group: ['**/components/ui', '**/components/ui/index'],
              importNames: ['NativeSelect', 'DetailDrawer'],
              message:
                'Primitive đã loại bỏ theo ui-ux.yaml: dùng SearchableCombobox thay NativeSelect và Modal thay DetailDrawer.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXOpeningElement[name.name="select"]',
          message:
            'Cấm dùng thẻ <select> HTML trần trong src/: bắt buộc dùng SearchableCombobox.',
        },
        {
          selector:
            'JSXAttribute[name.name="className"] Literal[value=/backdrop-blur-|text-3xs|py-0\\.2/]',
          message:
            'Cấm dùng class backdrop-blur-*, text-3xs hoặc py-0.2.* trong className theo chuẩn Clean SaaS & @theme.',
        },
        {
          selector:
            'JSXAttribute[name.name="className"] TemplateElement[value.raw=/backdrop-blur-|text-3xs|py-0\\.2/]',
          message:
            'Cấm dùng class backdrop-blur-*, text-3xs hoặc py-0.2.* trong className theo chuẩn Clean SaaS & @theme.',
        },
      ],
    },
  },
])

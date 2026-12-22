// Writes a budget as version 3, for going back to an older North with every later edit kept:
//   node scripts/budget-to-v3.mjs < budget.json > budget-v3.json
// private.restore_v3_budget then puts it in place. Nothing about the budget is printed if it can't be read.
import console from 'node:console'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const { module } = await runnerImport('/src/domain/budgetDocument.ts', { configFile: false, root, logLevel: 'error' })
let copied = null
try {
  const document = module.decodeBudgetDocument(JSON.parse(readFileSync(0, 'utf8')))
  copied = document && module.exportV3Document(document)
} catch { /* Said below, without the error: it can quote the budget. */ }
if (copied) process.stdout.write(`${JSON.stringify(copied)}\n`)
else {
  console.error('This is not a budget North can read.')
  process.exitCode = 1
}

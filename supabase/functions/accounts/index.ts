import { handleAccounts } from '../_shared/handlers.ts'
import { runtimeDeps } from '../_shared/runtime.ts'

const deps = runtimeDeps()
Deno.serve(request => handleAccounts(request, deps))

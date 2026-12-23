/** The parts of Supabase's Edge Runtime the two functions use. */
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void }
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }
declare module 'npm:pg@8.23.1' {
  type Client = { query(text: string, values: unknown[]): Promise<{ rows: Record<string, unknown>[] }>; release(broken?: boolean): void }
  const pg: { Pool: new (options: Record<string, unknown>) => { connect(): Promise<Client>; on(event: 'error', use: () => void): void } }
  export default pg
}

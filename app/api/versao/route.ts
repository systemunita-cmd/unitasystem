// Versão que está no ar agora (a mesma gravada na página em next.config.js). Não expõe dados.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { versao: process.env.VERCEL_GIT_COMMIT_SHA || "local" },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

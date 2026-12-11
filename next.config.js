/** @type {import('next').NextConfig} */
const nextConfig = {
  // versão gravada na página (comparada com /api/versao para atualizar sozinha)
  env: { NEXT_PUBLIC_VERSAO: process.env.VERCEL_GIT_COMMIT_SHA || "local" },
  // pasta de build alternativa só para rodar um 2º servidor local (padrão continua .next)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // cache de disco do Turbopack (só no dev) desligado: dentro do OneDrive ele corrompe e o servidor trava
  experimental: { turbopackFileSystemCacheForDev: false },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
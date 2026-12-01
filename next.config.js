/** @type {import('next').NextConfig} */
const nextConfig = {
  // versão gravada na página (comparada com /api/versao para atualizar sozinha)
  env: { NEXT_PUBLIC_VERSAO: process.env.VERCEL_GIT_COMMIT_SHA || "local" },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
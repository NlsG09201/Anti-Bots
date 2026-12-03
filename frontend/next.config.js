/** @type {import('next').NextConfig} */
const isVercel = process.env.VERCEL === "1";
const publicApi = process.env.NEXT_PUBLIC_API_URL || "";
const vercelApiDefault = "https://anti-bots-api.vercel.app";

const apiTarget = (
  process.env.API_PROXY_TARGET ||
  (publicApi && !/localhost|127\.0\.0\.1/i.test(publicApi) ? publicApi : "") ||
  (isVercel ? vercelApiDefault : "http://localhost:8000")
).replace(/\/$/, "");

if (isVercel) {
  console.log("[next.config] API proxy ->", apiTarget);
  if (!process.env.API_PROXY_TARGET) {
    console.warn(
      "[next.config] API_PROXY_TARGET no definida; usando",
      vercelApiDefault,
      "- configura API_PROXY_TARGET si usas un dominio distinto.",
    );
  }
}

const nextConfig = {
  // Required by the production Docker image to copy only the standalone server.
  output: "standalone",
  experimental: {
    agentUpgrade: "security",
  },
  // Prevent clients holding chunks from an older Vercel deployment from
  // requesting assets or RSC payloads against the newly promoted version.
  // Vercel supplies this ID at build time when system environment variables
  // are enabled for the project.
  ...(process.env.VERCEL_DEPLOYMENT_ID
    ? { deploymentId: process.env.VERCEL_DEPLOYMENT_ID }
    : {}),
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiTarget}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;

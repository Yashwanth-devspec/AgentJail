/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Import only the Phosphor icons we use instead of the whole barrel.
  experimental: { optimizePackageImports: ["@phosphor-icons/react"] },
};

export default nextConfig;

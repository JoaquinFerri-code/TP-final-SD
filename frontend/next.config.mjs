/** @type {import('next').NextConfig} */
const nextConfig = {
  // @ovenbird/react se distribuye como paquete propio (no está en npm) y Next tiene que compilarlo.
  transpilePackages: ['@ovenbird/react'],
};

export default nextConfig;

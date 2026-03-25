import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@fleet/domain', '@fleet/event-store'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
};

export default nextConfig;

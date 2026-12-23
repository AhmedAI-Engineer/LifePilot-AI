/** API calls are proxied so the session cookie stays same-origin. */
const api = process.env.API_URL || "http://127.0.0.1:8000";
export default {
  compress: false, // keep streamed chat responses unbuffered
  async rewrites() { return [{ source: "/api/:path*", destination: `${api}/api/:path*` }]; },
};
